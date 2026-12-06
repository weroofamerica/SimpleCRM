-- SimpleCRM schema. Every row belongs to an organization (a roofing company),
-- and row-level security lets a signed-in user see only their own company's rows.

create extension if not exists pgcrypto;

create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  join_code text not null unique default upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)),
  contact_tags text[] not null default array['Homeowner','Builder','Company','General Contractor','Property Manager','Other'],
  lead_sources text[] not null default array['Google','Facebook','Word of Mouth','Angi','Yard Sign','Repeat Customer','Website','Instagram','Storm Canvassing'],
  created_at timestamptz not null default now()
);

create table public.memberships (
  org_id uuid not null references public.organizations on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  role text not null default 'member' check (role in ('owner', 'member')),
  created_at timestamptz not null default now(),
  primary key (org_id, user_id)
);
create index on public.memberships (user_id);

create table public.contacts (
  id text primary key,
  org_id uuid not null references public.organizations on delete cascade,
  kind text not null default 'person' check (kind in ('person', 'business')),
  name text not null,
  company text,
  phone text,
  email text,
  address text,
  tags text[] not null default '{}',
  lead_source text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.contacts (org_id);

create table public.deals (
  id text primary key,
  org_id uuid not null references public.organizations on delete cascade,
  contact_id text not null references public.contacts on delete cascade,
  title text not null,
  value numeric(12, 2) not null default 0,
  stage text not null default 'new'
    check (stage in ('new', 'inspection', 'proposal_draft', 'proposal_sent', 'won', 'lost')),
  lead_source text,
  address text,
  notes text,
  created_at timestamptz not null default now(),
  stage_changed_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.deals (org_id);
create index on public.deals (contact_id);

create table public.appointments (
  id text primary key,
  org_id uuid not null references public.organizations on delete cascade,
  title text not null,
  kind text not null default 'other' check (kind in ('inspection', 'estimate', 'job', 'follow_up', 'other')),
  start_at timestamptz not null,
  duration_min integer not null default 60 check (duration_min > 0),
  contact_id text references public.contacts on delete set null,
  deal_id text references public.deals on delete set null,
  location text,
  notes text,
  updated_at timestamptz not null default now()
);
create index on public.appointments (org_id, start_at);

-- Keep updated_at current.
create function public.touch_updated_at() returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;
create trigger contacts_touch before update on public.contacts for each row execute function public.touch_updated_at();
create trigger deals_touch before update on public.deals for each row execute function public.touch_updated_at();
create trigger appointments_touch before update on public.appointments for each row execute function public.touch_updated_at();

-- Membership check used by every policy. security definer so it can read memberships under RLS.
create function public.is_member(org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from memberships where org_id = org and user_id = auth.uid())
$$;

create function public.is_owner(org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from memberships where org_id = org and user_id = auth.uid() and role = 'owner')
$$;

alter table public.organizations enable row level security;
alter table public.memberships enable row level security;
alter table public.contacts enable row level security;
alter table public.deals enable row level security;
alter table public.appointments enable row level security;

create policy "members read their company" on public.organizations for select using (is_member(id));
create policy "members update their company" on public.organizations for update using (is_member(id)) with check (is_member(id));

create policy "members see teammates" on public.memberships for select using (is_member(org_id));
create policy "owners remove teammates" on public.memberships for delete using (is_owner(org_id) and user_id <> auth.uid());

create policy "company rows" on public.contacts for all using (is_member(org_id)) with check (is_member(org_id));
create policy "company rows" on public.deals for all using (is_member(org_id)) with check (is_member(org_id));
create policy "company rows" on public.appointments for all using (is_member(org_id)) with check (is_member(org_id));

-- A new user either creates a company (and becomes its owner) or joins one with its join code.
create function public.create_organization(org_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare new_id uuid;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  insert into organizations (name) values (trim(org_name)) returning id into new_id;
  insert into memberships (org_id, user_id, role) values (new_id, auth.uid(), 'owner');
  return new_id;
end $$;

create function public.join_organization(code text) returns uuid
language plpgsql security definer set search_path = public as $$
declare found uuid;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  select id into found from organizations where join_code = upper(trim(code));
  if found is null then raise exception 'That join code was not found'; end if;
  insert into memberships (org_id, user_id) values (found, auth.uid()) on conflict do nothing;
  return found;
end $$;

revoke all on function public.create_organization(text) from public, anon;
revoke all on function public.join_organization(text) from public, anon;
grant execute on function public.create_organization(text) to authenticated;
grant execute on function public.join_organization(text) to authenticated;

-- Live sync: phones get changes from teammates as they happen.
alter publication supabase_realtime add table public.contacts, public.deals, public.appointments, public.organizations;
