-- Push notifications for the iPhone app, and deleting your own account (Apple requires it).
--
-- How a notification goes out:
--   1. Something happens that the team should hear about. Triggers below write it to push_events:
--      a new lead, a job sold (deal marked Won, also when a customer signs), a job put on the calendar.
--   2. A trigger on push_events asks the `push` edge function to send (through pg_net, using the
--      project's address saved in Vault as `project_url`; see docs/IPHONE.md).
--   3. The function calls claim_push_deliveries(), which hands it every unsent event with the iPhones
--      to send it to, and marks the events sent, so each goes out once.
-- Calling the function only ever delivers events the database itself recorded, so it needs no login.

------------------------------------------------------------------------------
-- Devices
------------------------------------------------------------------------------

-- One row per iPhone that allowed notifications. Nobody reads or changes this table directly:
-- the app uses register_push_device / unregister_push_device, and the push function uses the server key.
create table public.push_devices (
  token text primary key check (length(token) between 32 and 200),
  user_id uuid not null references auth.users on delete cascade,
  org_id uuid not null references public.organizations on delete cascade,
  platform text not null default 'ios' check (platform in ('ios')),
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);
create index on public.push_devices (org_id);
create index on public.push_devices (user_id);
alter table public.push_devices enable row level security;
revoke all on public.push_devices from anon, authenticated;

-- Saves this phone's push address for the signed-in person. A phone that changes hands moves to the new person.
create function public.register_push_device(device_token text, device_platform text default 'ios') returns void
language plpgsql security definer set search_path = public as $$
declare org uuid;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  select org_id into org from memberships where user_id = auth.uid();
  if org is null then raise exception 'You are not on a team'; end if;
  insert into push_devices (token, user_id, org_id, platform) values (device_token, auth.uid(), org, device_platform)
    on conflict (token) do update set user_id = excluded.user_id, org_id = excluded.org_id,
      platform = excluded.platform, last_seen_at = now();
end $$;

-- Stops notifications to this phone (turned off in Settings, or signing out).
create function public.unregister_push_device(device_token text) returns void
language sql security definer set search_path = public as $$
  delete from push_devices where token = device_token and user_id = auth.uid()
$$;

-- Whether this phone is getting notifications, for the switch in Settings.
create function public.push_device_registered(device_token text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from push_devices where token = device_token and user_id = auth.uid())
$$;

------------------------------------------------------------------------------
-- Events
------------------------------------------------------------------------------

create table public.push_events (
  id bigserial primary key,
  org_id uuid not null references public.organizations on delete cascade,
  kind text not null check (kind in ('new_lead', 'job_sold', 'job_scheduled')),
  title text not null,
  body text not null,
  -- Where tapping the notification opens the app, e.g. #/deals/<id>
  path text not null,
  -- Who caused it (null for a customer signing). They don't get a notification about their own work.
  actor uuid,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index on public.push_events (created_at) where sent_at is null;
alter table public.push_events enable row level security;
revoke all on public.push_events from anon, authenticated;

create function public.push_on_deal() returns trigger
language plpgsql security definer set search_path = public as $$
declare who text; place text;
begin
  if new.deleted_at is not null then return null; end if;
  select name into who from contacts where id = new.contact_id;
  place := nullif(trim(coalesce(new.address, '')), '');
  if tg_op = 'INSERT' then
    insert into push_events (org_id, kind, title, body, path, actor)
    values (new.org_id, 'new_lead', 'New lead',
      concat_ws(' · ', new.title, who, place), '#/deals/' || new.id, auth.uid());
  end if;
  if new.stage = 'won' and (tg_op = 'INSERT' or old.stage is distinct from 'won') then
    insert into push_events (org_id, kind, title, body, path, actor)
    values (new.org_id, 'job_sold', 'Job sold',
      concat_ws(' · ', new.title, who, place), '#/deals/' || new.id, auth.uid());
  end if;
  return null;
end $$;
create trigger push_deals after insert or update of stage on public.deals
  for each row execute function public.push_on_deal();

create function public.push_on_appointment() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.kind <> 'job' or new.deleted_at is not null then return null; end if;
  insert into push_events (org_id, kind, title, body, path, actor)
  values (new.org_id, 'job_scheduled', 'New job on the calendar',
    concat_ws(' · ', new.title, nullif(trim(coalesce(new.location, '')), '')), '#/calendar/' || new.id, auth.uid());
  return null;
end $$;
create trigger push_appointments after insert on public.appointments
  for each row execute function public.push_on_appointment();

-- Wakes the push function. Never blocks the change that caused it: if the address isn't saved yet
-- or pg_net is missing, the event waits and goes out with the next one.
create function public.wake_push_sender() returns trigger
language plpgsql security definer set search_path = public as $$
declare base text;
begin
  begin
    execute $q$ select decrypted_secret from vault.decrypted_secrets where name = 'project_url' limit 1 $q$ into base;
    if base is not null then
      execute $q$ select net.http_post(url := $1, body := '{}'::jsonb, headers := '{"Content-Type": "application/json"}'::jsonb) $q$
        using rtrim(trim(base), '/') || '/functions/v1/push';
    end if;
  exception when others then
    raise warning 'SimpleCRM push: could not wake the sender: %', sqlerrm;
  end;
  return null;
end $$;
create trigger push_wake after insert on public.push_events
  for each statement execute function public.wake_push_sender();

-- For the push function only (server key). Takes every unsent event from the last hour, marks it sent,
-- and returns one row per phone to notify: teammates who can see customers and deals, not the person
-- who made the change. Crew and subcontractors get notifications once jobs are assigned (phase 5).
create function public.claim_push_deliveries()
returns table (event_id bigint, token text, title text, body text, path text)
language plpgsql security definer set search_path = public as $$
begin
  return query
  with claimed as (
    update push_events e set sent_at = now()
    where e.id in (
      select id from push_events where sent_at is null and created_at > now() - interval '1 hour'
      order by id for update skip locked)
    returning e.*
  )
  select c.id, d.token, c.title, c.body, c.path
  from claimed c
  join memberships m on m.org_id = c.org_id
    and m.role in ('owner','admin','office_manager','sales_manager','salesperson','production_manager','bookkeeper')
    and m.user_id is distinct from c.actor
  join push_devices d on d.user_id = m.user_id and d.org_id = c.org_id
  order by c.id;
end $$;

------------------------------------------------------------------------------
-- Delete my account
------------------------------------------------------------------------------

-- Deletes the signed-in person's login. Their customers, deals and proposals stay with the company.
-- The last owner of a team must hand over ownership first. Someone alone on their team deletes the
-- company with them (every customer, deal and proposal), so the app asks them to confirm that.
create function public.delete_my_account() returns text
language plpgsql security definer set search_path = public, auth as $$
declare me uuid := auth.uid(); m memberships; others int; owners int;
begin
  if me is null then raise exception 'Sign in first'; end if;
  select * into m from memberships where user_id = me;
  if found then
    select count(*) into others from memberships where org_id = m.org_id and user_id <> me;
    select count(*) into owners from memberships where org_id = m.org_id and role = 'owner' and user_id <> me;
    if others = 0 then
      delete from organizations where id = m.org_id;
    elsif m.role = 'owner' and owners = 0 then
      raise exception 'You''re the only owner. Make someone else an owner in Settings > Team first, then delete your account.';
    end if;
  end if;
  -- Their records keep everything but "created by", which the database clears. That is a system
  -- change, so the recycle-bin guard and the signed-proposal lock let it through.
  perform set_config('simplecrm.system', 'on', true);
  delete from auth.users where id = me;
  perform set_config('simplecrm.system', 'off', true);
  return 'deleted';
end $$;

------------------------------------------------------------------------------
-- Function access
------------------------------------------------------------------------------

revoke all on function public.register_push_device(text, text) from public, anon;
revoke all on function public.unregister_push_device(text) from public, anon;
revoke all on function public.push_device_registered(text) from public, anon;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.register_push_device(text, text), public.unregister_push_device(text),
  public.push_device_registered(text), public.delete_my_account() to authenticated;
revoke all on function public.claim_push_deliveries() from public, anon, authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.claim_push_deliveries() to service_role;
  end if;
end $$;
revoke all on function public.push_on_deal() from public, anon, authenticated;
revoke all on function public.push_on_appointment() from public, anon, authenticated;
revoke all on function public.wake_push_sender() from public, anon, authenticated;

-- Supabase includes pg_net (web requests from the database); skip quietly on databases without it.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_net') then
    if exists (select 1 from pg_namespace where nspname = 'extensions') then
      create extension if not exists pg_net with schema extensions;
    else
      create extension if not exists pg_net;
    end if;
  end if;
end $$;
