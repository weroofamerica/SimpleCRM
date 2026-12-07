-- Phase 1 add-on: send email from the company's own address, and keep a record of every message.
-- Emails go out through the send-email Edge Function (supabase/functions/send-email), which uses the
-- company's mail login (for Gmail: the address plus a Google app password).

------------------------------------------------------------------------------
-- The company's sending address
------------------------------------------------------------------------------

-- What staff can see: the address and when it was connected. Never the password.
create table public.email_accounts (
  org_id uuid primary key references public.organizations on delete cascade,
  from_email text not null check (from_email = lower(trim(from_email)) and from_email like '%_@_%'),
  from_name text not null,
  smtp_host text not null default 'smtp.gmail.com',
  smtp_port int not null default 465,
  connected_by uuid references auth.users on delete set null,
  connected_at timestamptz not null default now(),
  last_error text,
  last_error_at timestamptz
);
alter table public.email_accounts enable row level security;
create policy "settings roles see the sending address" on public.email_accounts for select using (can(org_id, 'settings'));
revoke insert, update, delete, truncate on public.email_accounts from anon, authenticated;

-- The password lives in its own table that no signed-in person can read or change, not even the owner.
-- Only the send-email function (running with the server key) reads it.
create table public.email_secrets (
  org_id uuid primary key references public.organizations on delete cascade,
  password text not null
);
alter table public.email_secrets enable row level security;
revoke all on public.email_secrets from anon, authenticated;

create function public.connect_email(org uuid, address text, display_name text, app_password text) returns void
language plpgsql security definer set search_path = public as $$
declare e text := lower(trim(address)); p text := regexp_replace(coalesce(app_password, ''), '\s', '', 'g');
begin
  if not can(org, 'settings') then raise exception 'Only owners and admins can connect the company email'; end if;
  if e not like '%_@_%' then raise exception 'Enter a full email address'; end if;
  if length(p) < 8 then raise exception 'Paste the app password from Google'; end if;
  insert into email_accounts (org_id, from_email, from_name, connected_by)
    values (org, e, coalesce(nullif(trim(display_name), ''), e), auth.uid())
    on conflict (org_id) do update set from_email = excluded.from_email, from_name = excluded.from_name,
      connected_by = excluded.connected_by, connected_at = now(), last_error = null, last_error_at = null;
  insert into email_secrets (org_id, password) values (org, p)
    on conflict (org_id) do update set password = excluded.password;
end $$;

create function public.disconnect_email(org uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not can(org, 'settings') then raise exception 'Only owners and admins can disconnect the company email'; end if;
  delete from email_secrets where org_id = org;
  delete from email_accounts where org_id = org;
end $$;

------------------------------------------------------------------------------
-- Communication record
------------------------------------------------------------------------------

-- One row per message sent (or tried). Written only by the server, never edited or deleted.
-- to_email ties a message to a teammate's profile, including invites sent before they joined.
-- contact_id ties it to a customer (phase 2 and later).
create table public.messages (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations on delete cascade,
  channel text not null default 'email' check (channel in ('email', 'sms')),
  kind text not null check (kind in ('invite', 'test', 'message')),
  from_address text not null,
  to_address text not null,
  to_email text check (to_email = lower(to_email)),
  contact_id text,
  invite_id uuid references public.invites on delete set null,
  subject text,
  body text not null,
  status text not null check (status in ('sent', 'failed')),
  error text,
  sent_by uuid references auth.users on delete set null,
  sent_by_email text,
  created_at timestamptz not null default now()
);
create index on public.messages (org_id, to_email, created_at desc);
create index on public.messages (org_id, contact_id, created_at desc);
alter table public.messages enable row level security;
create policy "team roles see staff messages" on public.messages for select
  using (contact_id is null and can(org_id, 'team'));
create policy "people see messages sent to them" on public.messages for select
  using (to_email is not null and exists (select 1 from memberships m
         where m.org_id = messages.org_id and m.user_id = auth.uid() and lower(m.email) = messages.to_email));
create policy "customer messages follow customer access" on public.messages for select
  using (contact_id is not null and can(org_id, 'crm.read'));
revoke insert, update, delete, truncate on public.messages from anon, authenticated;

------------------------------------------------------------------------------
-- Function access
------------------------------------------------------------------------------

revoke all on function public.connect_email(uuid, text, text, text) from public, anon;
revoke all on function public.disconnect_email(uuid) from public, anon;
grant execute on function public.connect_email(uuid, text, text, text), public.disconnect_email(uuid) to authenticated;
