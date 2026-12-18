-- Guided company setup, brand colors and logo, the document library, documents on proposals,
-- and calendar connections (Google Calendar sync and Apple Calendar subscribe links).

------------------------------------------------------------------------------
-- Company profile and brand
------------------------------------------------------------------------------

alter table public.organizations
  add column phone text,
  add column email text,
  add column website text,
  add column address text,
  add column license_number text,
  add column time_zone text not null default 'America/New_York',
  -- Brand colors as #rrggbb. The app recolors itself with them.
  add column brand_primary text not null default '#10284a' check (brand_primary ~ '^#[0-9a-f]{6}$'),
  add column brand_accent text not null default '#e8622c' check (brand_accent ~ '^#[0-9a-f]{6}$'),
  -- Public web address of the logo (branding bucket), shown in the app and on customers' proposals.
  add column logo_url text check (logo_url is null or logo_url ~ '^https://'),
  -- Set when the owner finishes (or skips) the guided setup.
  add column setup_completed_at timestamptz;

-- A company made before this update has already been set up.
update public.organizations set setup_completed_at = created_at where setup_completed_at is null;

------------------------------------------------------------------------------
-- Permissions: who sees and manages company documents
------------------------------------------------------------------------------

create or replace function public.can(org uuid, perm text) returns boolean
language sql stable security definer set search_path = public as $$
  select has_role(org, case perm
    -- Customers, deals and appointments
    when 'crm.read'      then array['owner','admin','office_manager','sales_manager','salesperson','production_manager','bookkeeper']
    when 'crm.write'     then array['owner','admin','office_manager','sales_manager','salesperson']
    when 'crm.trash'     then array['owner','admin','office_manager']
    when 'schedule.write' then array['owner','admin','office_manager','sales_manager','salesperson','production_manager']
    -- Proposals and the price list (prices)
    when 'money.read'    then array['owner','admin','office_manager','sales_manager','salesperson','bookkeeper']
    when 'proposal.write' then array['owner','admin','office_manager','sales_manager','salesperson']
    when 'proposal.trash' then array['owner','admin']
    when 'proposal.void' then array['owner','admin']
    -- Company documents (contracts, work orders, product sheets, color charts, photos)
    when 'docs.read'     then array['owner','admin','office_manager','sales_manager','salesperson','production_manager','bookkeeper']
    when 'docs.write'    then array['owner','admin','office_manager']
    -- Company settings, price list, team, recycle bin
    when 'settings'      then array['owner','admin']
    when 'team'          then array['owner','admin']
    when 'bin'           then array['owner','admin']
    else array[]::text[] end)
$$;

------------------------------------------------------------------------------
-- Document library
------------------------------------------------------------------------------

create table public.documents (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations on delete cascade,
  name text not null check (length(trim(name)) between 1 and 200),
  category text not null default 'other'
    check (category in ('contract', 'work_order', 'product_info', 'color_chart', 'warranty', 'photo', 'other')),
  -- Where the file is in the company-files storage bucket: <org id>/<file>
  storage_path text not null unique,
  mime_type text not null,
  size_bytes bigint not null check (size_bytes > 0 and size_bytes <= 26214400),
  uploaded_by uuid default auth.uid() references auth.users on delete set null,
  created_at timestamptz not null default now(),
  check (split_part(storage_path, '/', 1) = org_id::text)
);
create index on public.documents (org_id);
alter table public.documents enable row level security;
create policy "read" on public.documents for select using (can(org_id, 'docs.read'));
create policy "add" on public.documents for insert with check (can(org_id, 'docs.write') and uploaded_by = auth.uid());
create policy "rename" on public.documents for update using (can(org_id, 'docs.write')) with check (can(org_id, 'docs.write'));
-- Only the name and category can be changed. Deleting goes through delete_document (it checks signed proposals first).
revoke update, delete, truncate on public.documents from anon, authenticated;
grant update (name, category) on public.documents to authenticated;

-- Documents attached to a proposal (color charts, product sheets for a roof style, warranties...).
-- They're part of the proposal, so a signed proposal keeps its attachments for good (lock_answered_proposal).
alter table public.proposals add column attachments uuid[] not null default '{}';

create function public.check_proposal_attachments() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if cardinality(new.attachments) > 20 then raise exception 'Attach at most 20 documents to a proposal'; end if;
  if exists (select 1 from unnest(new.attachments) a
             where not exists (select 1 from documents d where d.id = a and d.org_id = new.org_id)) then
    raise exception 'That document isn''t in your company''s documents';
  end if;
  return new;
end $$;
create trigger proposals_attachments before insert or update of attachments on public.proposals
  for each row execute function public.check_proposal_attachments();

-- Deletes a document. Kept if a signed proposal has it; taken off unsigned proposals first.
-- Returns the storage path, so the app removes the file too.
create function public.delete_document(document_id uuid) returns text
language plpgsql security definer set search_path = public as $$
declare d documents; n int;
begin
  select * into d from documents where id = document_id;
  if not found or not can(d.org_id, 'docs.write') then raise exception 'Document not found'; end if;
  if exists (select 1 from proposals where org_id = d.org_id and document_id = any (attachments) and status = 'accepted') then
    select min(number) into n from proposals where org_id = d.org_id and document_id = any (attachments) and status = 'accepted';
    raise exception 'Signed proposal #% includes this document, so it''s kept for your records', coalesce(n::text, '');
  end if;
  perform set_config('simplecrm.system', 'on', true);
  update proposals set attachments = array_remove(attachments, document_id)
    where org_id = d.org_id and document_id = any (attachments);
  perform set_config('simplecrm.system', 'off', true);
  delete from documents where id = document_id;
  return d.storage_path;
end $$;

------------------------------------------------------------------------------
-- File storage (Supabase Storage)
------------------------------------------------------------------------------

-- The company a stored file belongs to: the first folder of its path. Null if it isn't a company id.
create function public.org_of_path(path text) returns uuid
language plpgsql immutable as $$
begin
  return split_part(path, '/', 1)::uuid;
exception when others then
  return null;
end $$;

-- company-files: private. Team members who can see documents read them; the customer only gets a
-- short-lived link to a document attached to their proposal (files edge function).
-- branding: public (logos show on customers' proposals and in emails); only owners and admins change it.
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'storage' and table_name = 'objects') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('company-files', 'company-files', false, 26214400, null),
           ('branding', 'branding', true, 5242880, array['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml'])
    on conflict (id) do nothing;

    execute $p$ create policy "company files: team reads" on storage.objects for select to authenticated
      using (bucket_id = 'company-files' and public.can(public.org_of_path(name), 'docs.read')) $p$;
    execute $p$ create policy "company files: office uploads" on storage.objects for insert to authenticated
      with check (bucket_id = 'company-files' and public.can(public.org_of_path(name), 'docs.write')) $p$;
    execute $p$ create policy "company files: office deletes" on storage.objects for delete to authenticated
      using (bucket_id = 'company-files' and public.can(public.org_of_path(name), 'docs.write')
             and not exists (select 1 from public.documents d where d.storage_path = storage.objects.name)) $p$;
    execute $p$ create policy "branding: settings roles upload" on storage.objects for insert to authenticated
      with check (bucket_id = 'branding' and public.can(public.org_of_path(name), 'settings')) $p$;
    execute $p$ create policy "branding: settings roles replace" on storage.objects for update to authenticated
      using (bucket_id = 'branding' and public.can(public.org_of_path(name), 'settings')) $p$;
    execute $p$ create policy "branding: settings roles delete" on storage.objects for delete to authenticated
      using (bucket_id = 'branding' and public.can(public.org_of_path(name), 'settings')) $p$;
  end if;
end $$;

------------------------------------------------------------------------------
-- What a customer sees: now with the company's brand, contact details and attached documents
------------------------------------------------------------------------------

create or replace function public.get_public_proposal(token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare p proposals; result jsonb;
begin
  select * into p from proposals where public_token = token and status <> 'draft' and deleted_at is null;
  if not found then return null; end if;
  if p.status = 'sent' and p.voided_at is null then
    perform set_config('simplecrm.customer_response', 'on', true);
    update proposals set status = 'viewed', viewed_at = now() where id = p.id returning * into p;
  end if;
  select jsonb_build_object(
    'number', p.number, 'title', p.title, 'status', p.status, 'lines', p.lines,
    'taxRate', p.tax_rate, 'discount', p.discount, 'terms', p.terms,
    'sentAt', p.sent_at, 'acceptedAt', p.accepted_at, 'declinedAt', p.declined_at,
    'signerName', p.signer_name, 'signature', p.signature, 'voided', p.voided_at is not null,
    'companyName', o.name, 'customerName', c.name, 'jobAddress', coalesce(d.address, c.address),
    'company', jsonb_build_object('phone', o.phone, 'email', o.email, 'website', o.website, 'address', o.address,
      'licenseNumber', o.license_number, 'logoUrl', o.logo_url, 'brandPrimary', o.brand_primary, 'brandAccent', o.brand_accent),
    'attachments', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'mimeType', x.mime_type, 'sizeBytes', x.size_bytes) order by x.name)
      from documents x where x.id = any (p.attachments) and x.org_id = p.org_id), '[]'::jsonb)
  ) into result
  from deals d join contacts c on c.id = d.contact_id join organizations o on o.id = p.org_id
  where d.id = p.deal_id;
  return result;
end $$;

-- For the files edge function (server key): where a document attached to a customer's proposal is stored.
create function public.public_attachment_path(token text, document_id uuid) returns table (storage_path text, name text, mime_type text)
language sql stable security definer set search_path = public as $$
  select d.storage_path, d.name, d.mime_type
  from proposals p join documents d on d.id = document_id and d.org_id = p.org_id
  where p.public_token = token and p.status <> 'draft' and p.deleted_at is null and p.voided_at is null
    and document_id = any (p.attachments)
$$;

------------------------------------------------------------------------------
-- Apple Calendar (and any calendar app): a private subscribe link per person
------------------------------------------------------------------------------

create table public.calendar_feeds (
  token text primary key default encode(gen_random_bytes(24), 'hex'),
  user_id uuid not null unique references auth.users on delete cascade,
  org_id uuid not null references public.organizations on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.calendar_feeds enable row level security;
revoke all on public.calendar_feeds from anon, authenticated;

-- The signed-in person's subscribe link token (made the first time). Only roles that see the calendar get one.
create function public.my_calendar_feed() returns text
language plpgsql security definer set search_path = public as $$
declare org uuid; t text;
begin
  select org_id into org from memberships where user_id = auth.uid();
  if org is null or not can(org, 'crm.read') then raise exception 'Your role doesn''t include the calendar'; end if;
  select token into t from calendar_feeds where user_id = auth.uid() and org_id = org;
  if t is null then
    delete from calendar_feeds where user_id = auth.uid();
    insert into calendar_feeds (user_id, org_id) values (auth.uid(), org) returning token into t;
  end if;
  return t;
end $$;

-- A new link; the old one stops working (for a lost phone, or a link shared by mistake).
create function public.reset_my_calendar_feed() returns text
language plpgsql security definer set search_path = public as $$
begin
  delete from calendar_feeds where user_id = auth.uid();
  return my_calendar_feed();
end $$;

-- For the calendar edge function (server key): the appointments a subscribe link shows.
-- Nothing once the person leaves the team or their role no longer sees the calendar.
create function public.calendar_feed_events(feed_token text)
returns table (id text, title text, kind text, start_at timestamptz, duration_min int, location text, notes text,
               customer text, customer_phone text, company text, time_zone text)
language sql stable security definer set search_path = public as $$
  select a.id, a.title, a.kind, a.start_at, a.duration_min, a.location, a.notes, c.name, c.phone, o.name, o.time_zone
  from calendar_feeds f
  join memberships m on m.user_id = f.user_id and m.org_id = f.org_id
    and m.role in ('owner','admin','office_manager','sales_manager','salesperson','production_manager','bookkeeper')
  join organizations o on o.id = f.org_id
  join appointments a on a.org_id = f.org_id and a.deleted_at is null and a.start_at > now() - interval '90 days'
  left join contacts c on c.id = a.contact_id and c.deleted_at is null
  where f.token = feed_token
  order by a.start_at
$$;

------------------------------------------------------------------------------
-- Google Calendar: one company calendar, kept up to date with the CRM calendar
------------------------------------------------------------------------------

create table public.google_calendar_links (
  org_id uuid primary key references public.organizations on delete cascade,
  google_email text not null,
  calendar_id text not null,
  calendar_name text not null,
  -- Which appointment kinds go to Google
  sync_kinds text[] not null default array['inspection', 'estimate', 'job', 'follow_up', 'other'],
  connected_by uuid references auth.users on delete set null,
  connected_at timestamptz not null default now(),
  last_synced_at timestamptz,
  last_error text,
  last_error_at timestamptz
);
alter table public.google_calendar_links enable row level security;
create policy "settings roles see the connection" on public.google_calendar_links for select using (can(org_id, 'settings'));
revoke insert, update, delete on public.google_calendar_links from anon, authenticated;

-- Google's long-lived sign-in for the company calendar. No signed-in person can read it.
create table public.google_calendar_tokens (
  org_id uuid primary key references public.organizations on delete cascade,
  refresh_token text not null
);
alter table public.google_calendar_tokens enable row level security;
revoke all on public.google_calendar_tokens from anon, authenticated;

-- Appointments waiting to be copied to Google. One row per appointment, however many times it changes.
create table public.calendar_sync_queue (
  appointment_id text primary key,
  org_id uuid not null references public.organizations on delete cascade,
  queued_at timestamptz not null default now(),
  claimed_at timestamptz,
  attempts int not null default 0,
  last_error text
);
create index on public.calendar_sync_queue (queued_at);
alter table public.calendar_sync_queue enable row level security;
revoke all on public.calendar_sync_queue from anon, authenticated;

-- Calls one of this project's edge functions from the database (through pg_net, using the address
-- saved in Vault as project_url). Never blocks the change that caused it.
create function public.call_edge_function(fn_path text) returns void
language plpgsql security definer set search_path = public as $$
declare base text;
begin
  begin
    execute $q$ select decrypted_secret from vault.decrypted_secrets where name = 'project_url' limit 1 $q$ into base;
    if base is not null then
      execute $q$ select net.http_post(url := $1, body := '{}'::jsonb, headers := '{"Content-Type": "application/json"}'::jsonb) $q$
        using rtrim(trim(base), '/') || '/functions/v1/' || fn_path;
    end if;
  exception when others then
    raise warning 'SimpleCRM: could not call %: %', fn_path, sqlerrm;
  end;
end $$;

create function public.queue_calendar_sync() returns trigger
language plpgsql security definer set search_path = public as $$
declare r appointments := coalesce(new, old);
begin
  if not exists (select 1 from google_calendar_links where org_id = r.org_id) then return null; end if;
  insert into calendar_sync_queue (appointment_id, org_id) values (r.id, r.org_id)
    on conflict (appointment_id) do update set queued_at = now(), claimed_at = null, attempts = 0, last_error = null;
  return null;
end $$;
create trigger calendar_sync after insert or update or delete on public.appointments
  for each row execute function public.queue_calendar_sync();

create function public.wake_calendar_sync() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform call_edge_function('calendar/sync');
  return null;
end $$;
-- Only on insert (an upsert counts): claiming items updates the queue, and must not wake the sync again.
create trigger calendar_sync_wake after insert on public.calendar_sync_queue
  for each statement execute function public.wake_calendar_sync();

-- Puts every recent and upcoming appointment in the queue (after connecting, or changing which kinds sync).
create function public.queue_all_calendar_sync(org uuid) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  insert into calendar_sync_queue (appointment_id, org_id)
    select id, org_id from appointments where org_id = org and start_at > now() - interval '30 days'
    on conflict (appointment_id) do update set queued_at = now(), claimed_at = null, attempts = 0, last_error = null;
  get diagnostics n = row_count;
  return n;
end $$;

create function public.set_calendar_sync_kinds(org uuid, kinds text[]) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not can(org, 'settings') then raise exception 'Only owners and admins can change the calendar connection'; end if;
  if kinds is null or cardinality(kinds) = 0 or not kinds <@ array['inspection', 'estimate', 'job', 'follow_up', 'other'] then
    raise exception 'Pick at least one kind of appointment';
  end if;
  update google_calendar_links set sync_kinds = kinds where org_id = org;
  if not found then raise exception 'Google Calendar isn''t connected'; end if;
  perform queue_all_calendar_sync(org);
end $$;

-- Disconnecting stops the sync. Events already in Google stay there; the edge function also
-- asks Google to cancel its access.
create function public.disconnect_google_calendar(org uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not can(org, 'settings') then raise exception 'Only owners and admins can change the calendar connection'; end if;
  delete from google_calendar_links where org_id = org;
  delete from google_calendar_tokens where org_id = org;
  delete from calendar_sync_queue where org_id = org;
end $$;

-- For the calendar edge function (server key): up to 50 queued appointments, with what Google needs.
-- A claim that wasn't finished within 5 minutes is retried; after 8 failures an item is dropped.
create function public.claim_calendar_sync()
returns table (appointment_id text, org_id uuid, calendar_id text, refresh_token text, time_zone text,
               in_sync boolean, title text, kind text, start_at timestamptz, duration_min int, location text, notes text,
               customer text, customer_phone text)
language plpgsql security definer set search_path = public as $$
begin
  delete from calendar_sync_queue q where q.attempts >= 8;
  return query
  with claimed as (
    update calendar_sync_queue q set claimed_at = now()
    where q.appointment_id in (
      select x.appointment_id from calendar_sync_queue x
      where x.claimed_at is null or x.claimed_at < now() - interval '5 minutes'
      order by x.queued_at limit 50 for update skip locked)
    returning q.appointment_id, q.org_id
  )
  select c.appointment_id, c.org_id, l.calendar_id, t.refresh_token, o.time_zone,
         (a.id is not null and a.deleted_at is null and a.kind = any (l.sync_kinds)),
         a.title, a.kind, a.start_at, a.duration_min, a.location, a.notes, ct.name, ct.phone
  from claimed c
  join google_calendar_links l on l.org_id = c.org_id
  join google_calendar_tokens t on t.org_id = c.org_id
  join organizations o on o.id = c.org_id
  left join appointments a on a.id = c.appointment_id
  left join contacts ct on ct.id = a.contact_id and ct.deleted_at is null;
end $$;

-- Every 10 minutes: retry anything that didn't reach Google (Google down, a network hiccup).
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    execute $cron$ select cron.schedule('simplecrm-calendar-sync-retry', '*/10 * * * *',
      $job$ select public.call_edge_function('calendar/sync') where exists (select 1 from public.calendar_sync_queue) $job$) $cron$;
  end if;
end $$;

------------------------------------------------------------------------------
-- Finishing the guided setup
------------------------------------------------------------------------------

create function public.finish_company_setup(org uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not can(org, 'settings') then raise exception 'Only owners and admins set up the company'; end if;
  update organizations set setup_completed_at = coalesce(setup_completed_at, now()) where id = org;
end $$;

-- New companies start the guided setup (created_organization leaves setup_completed_at empty).

------------------------------------------------------------------------------
-- Function access
------------------------------------------------------------------------------

do $$
declare f text;
begin
  foreach f in array array[
    'delete_document(uuid)', 'my_calendar_feed()', 'reset_my_calendar_feed()', 'set_calendar_sync_kinds(uuid, text[])',
    'disconnect_google_calendar(uuid)', 'finish_company_setup(uuid)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  foreach f in array array[
    'public_attachment_path(text, uuid)', 'calendar_feed_events(text)', 'claim_calendar_sync()',
    'queue_all_calendar_sync(uuid)', 'call_edge_function(text)', 'queue_calendar_sync()', 'wake_calendar_sync()',
    'check_proposal_attachments()'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    if exists (select 1 from pg_roles where rolname = 'service_role') then
      execute format('grant execute on function public.%s to service_role', f);
    end if;
  end loop;
end $$;
revoke all on function public.can(uuid, text) from public;
grant execute on function public.can(uuid, text) to anon, authenticated;
grant execute on function public.org_of_path(text) to anon, authenticated;

alter publication supabase_realtime add table public.documents;
