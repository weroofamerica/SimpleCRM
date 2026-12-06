-- Phase 1 of the build plan: the 10 roles, email invites, the recycle bin,
-- void-only signed proposals, and a permanent change log.

------------------------------------------------------------------------------
-- Roles
------------------------------------------------------------------------------

alter table public.memberships drop constraint if exists memberships_role_check;
update public.memberships set role = 'admin' where role = 'member';
alter table public.memberships
  alter column role drop default,
  add constraint memberships_role_check check (role in (
    'owner', 'admin', 'office_manager', 'sales_manager', 'salesperson',
    'production_manager', 'crew_lead', 'crew_member', 'bookkeeper', 'subcontractor')),
  add column email text,
  add column invited_by uuid references auth.users on delete set null;

-- A person belongs to one company.
create unique index memberships_one_company on public.memberships (user_id);

-- The caller's role in a company, or null. Used by every policy below.
create function public.my_role(org uuid) returns text
language sql stable security definer set search_path = public as $$
  select role from memberships where org_id = org and user_id = auth.uid()
$$;

create function public.has_role(org uuid, roles text[]) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(my_role(org) = any (roles), false)
$$;

-- Permission groups, one place to change them. They follow the Roles table in the back-end spec.
create function public.can(org uuid, perm text) returns boolean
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
    -- Company settings, price list, team, recycle bin
    when 'settings'      then array['owner','admin']
    when 'team'          then array['owner','admin']
    when 'bin'           then array['owner','admin']
    else array[]::text[] end)
$$;

-- Old helpers are kept for compatibility but now mean "any role" / "owner".
-- (is_member and is_owner from 0001 still work.)

------------------------------------------------------------------------------
-- Who made each record, and soft delete (recycle bin)
------------------------------------------------------------------------------

alter table public.contacts
  add column created_by uuid default auth.uid() references auth.users on delete set null,
  add column deleted_at timestamptz, add column deleted_by uuid references auth.users on delete set null, add column trash_batch uuid;
alter table public.deals
  add column created_by uuid default auth.uid() references auth.users on delete set null,
  add column deleted_at timestamptz, add column deleted_by uuid references auth.users on delete set null, add column trash_batch uuid;
alter table public.appointments
  add column created_by uuid default auth.uid() references auth.users on delete set null,
  add column deleted_at timestamptz, add column deleted_by uuid references auth.users on delete set null, add column trash_batch uuid;
alter table public.proposals
  add column created_by uuid default auth.uid() references auth.users on delete set null,
  add column deleted_at timestamptz, add column deleted_by uuid references auth.users on delete set null, add column trash_batch uuid,
  add column voided_at timestamptz, add column voided_by uuid references auth.users on delete set null, add column void_reason text;

create index on public.contacts (trash_batch) where trash_batch is not null;
create index on public.deals (trash_batch) where trash_batch is not null;
create index on public.appointments (trash_batch) where trash_batch is not null;
create index on public.proposals (trash_batch) where trash_batch is not null;

-- Staff can't set the delete, void or creator fields by editing a row; only the functions below can.
create function public.guard_system_fields() returns trigger language plpgsql as $$
begin
  if current_setting('simplecrm.system', true) is distinct from 'on' then
    if tg_op = 'INSERT' then
      if new.deleted_at is not null or new.trash_batch is not null then
        raise exception 'New records can''t start in the recycle bin';
      end if;
      new.created_by := auth.uid();
    else
      if (new.deleted_at, new.deleted_by, new.trash_batch) is distinct from (old.deleted_at, old.deleted_by, old.trash_batch)
         or new.created_by is distinct from old.created_by then
        raise exception 'Use delete or restore to move records in or out of the recycle bin';
      end if;
    end if;
  end if;
  return new;
end $$;
create trigger contacts_guard before insert or update on public.contacts for each row execute function public.guard_system_fields();
create trigger deals_guard before insert or update on public.deals for each row execute function public.guard_system_fields();
create trigger appointments_guard before insert or update on public.appointments for each row execute function public.guard_system_fields();
create trigger proposals_guard before insert or update on public.proposals for each row execute function public.guard_system_fields();

-- Signed or declined proposals stay locked. The customer's response and our own
-- delete/void functions are the only things allowed to change them.
create or replace function public.lock_answered_proposal() returns trigger language plpgsql as $$
begin
  if current_setting('simplecrm.customer_response', true) = 'on' or current_setting('simplecrm.system', true) = 'on' then
    return new;
  end if;
  if old.status in ('accepted', 'declined') then
    raise exception 'This proposal was already % by the customer and can no longer be changed', old.status;
  end if;
  if new.voided_at is distinct from old.voided_at or new.voided_by is distinct from old.voided_by or new.void_reason is distinct from old.void_reason then
    raise exception 'Use Void to void a proposal';
  end if;
  return new;
end $$;

------------------------------------------------------------------------------
-- Row-level security by role
------------------------------------------------------------------------------

drop policy "members update their company" on public.organizations;
create policy "settings roles update the company" on public.organizations for update
  using (can(id, 'settings')) with check (can(id, 'settings'));

drop policy "owners remove teammates" on public.memberships;
-- Membership changes go through set_member_role / remove_member / accept_invite only.

drop policy "company rows" on public.contacts;
drop policy "company rows" on public.deals;
drop policy "company rows" on public.appointments;
drop policy "company rows" on public.catalog_items;
drop policy "company rows" on public.proposals;

-- Trashed rows are visible only to people who can restore them (owner, admin).
-- Nobody can hard-delete customers, deals, appointments or proposals: there is no delete policy.
create policy "read" on public.contacts for select
  using (can(org_id, 'crm.read') and (deleted_at is null or can(org_id, 'bin')));
create policy "add" on public.contacts for insert with check (can(org_id, 'crm.write'));
create policy "edit" on public.contacts for update
  using (can(org_id, 'crm.write') and deleted_at is null) with check (can(org_id, 'crm.write'));

create policy "read" on public.deals for select
  using (can(org_id, 'crm.read') and (deleted_at is null or can(org_id, 'bin')));
create policy "add" on public.deals for insert with check (can(org_id, 'crm.write'));
create policy "edit" on public.deals for update
  using (can(org_id, 'crm.write') and deleted_at is null) with check (can(org_id, 'crm.write'));

create policy "read" on public.appointments for select
  using (can(org_id, 'crm.read') and (deleted_at is null or can(org_id, 'bin')));
create policy "add" on public.appointments for insert with check (can(org_id, 'schedule.write'));
create policy "edit" on public.appointments for update
  using (can(org_id, 'schedule.write') and deleted_at is null) with check (can(org_id, 'schedule.write'));

create policy "read" on public.proposals for select
  using (can(org_id, 'money.read') and (deleted_at is null or can(org_id, 'bin')));
create policy "add" on public.proposals for insert with check (can(org_id, 'proposal.write'));
create policy "edit" on public.proposals for update
  using (can(org_id, 'proposal.write') and deleted_at is null) with check (can(org_id, 'proposal.write'));

create policy "read" on public.catalog_items for select using (can(org_id, 'money.read'));
create policy "add" on public.catalog_items for insert with check (can(org_id, 'settings'));
create policy "edit" on public.catalog_items for update using (can(org_id, 'settings')) with check (can(org_id, 'settings'));
create policy "remove" on public.catalog_items for delete using (can(org_id, 'settings'));

------------------------------------------------------------------------------
-- Team: create company, invites, roles
------------------------------------------------------------------------------

drop function public.join_organization(text);
alter table public.organizations drop column join_code;

create or replace function public.create_organization(org_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare new_id uuid;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if exists (select 1 from memberships where user_id = auth.uid()) then
    raise exception 'You already belong to a company';
  end if;
  if coalesce(trim(org_name), '') = '' then raise exception 'Enter a company name'; end if;
  insert into organizations (name) values (trim(org_name)) returning id into new_id;
  insert into memberships (org_id, user_id, role, email)
    values (new_id, auth.uid(), 'owner', (select email from auth.users where id = auth.uid()));
  return new_id;
end $$;

create table public.invites (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations on delete cascade,
  email text not null check (email = lower(trim(email)) and email like '%_@_%'),
  role text not null check (role in (
    'owner', 'admin', 'office_manager', 'sales_manager', 'salesperson',
    'production_manager', 'crew_lead', 'crew_member', 'bookkeeper', 'subcontractor')),
  token text not null unique default encode(gen_random_bytes(24), 'hex'),
  invited_by uuid references auth.users on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days',
  accepted_at timestamptz,
  accepted_by uuid references auth.users on delete set null,
  revoked_at timestamptz
);
create index on public.invites (org_id);
alter table public.invites enable row level security;
create policy "team roles see invites" on public.invites for select using (can(org_id, 'team'));

-- Only an owner can make or manage another owner. Admins manage everyone else.
create function public.may_assign(org uuid, target_role text) returns boolean
language sql stable security definer set search_path = public as $$
  select case when target_role = 'owner' then my_role(org) = 'owner' else can(org, 'team') end
$$;

create function public.create_invite(org uuid, invite_email text, invite_role text) returns text
language plpgsql security definer set search_path = public as $$
declare e text := lower(trim(invite_email)); t text;
begin
  if not may_assign(org, invite_role) then raise exception 'You can''t invite someone with that role'; end if;
  if exists (select 1 from memberships m where m.org_id = org and lower(m.email) = e) then
    raise exception 'That person is already on your team';
  end if;
  -- A new invite to the same email replaces any open one.
  update invites set revoked_at = now() where org_id = org and email = e and accepted_at is null and revoked_at is null;
  insert into invites (org_id, email, role, invited_by) values (org, e, invite_role, auth.uid()) returning token into t;
  return t;
end $$;

create function public.revoke_invite(invite_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare i invites;
begin
  select * into i from invites where id = invite_id;
  if not found or not may_assign(i.org_id, i.role) then raise exception 'Invite not found'; end if;
  update invites set revoked_at = now() where id = invite_id and accepted_at is null;
end $$;

-- What the invite page shows before the person signs up. Works without signing in.
create function public.get_invite(invite_token text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'companyName', o.name, 'email', i.email, 'role', i.role,
    'status', case when i.revoked_at is not null then 'revoked'
                   when i.accepted_at is not null then 'used'
                   when i.expires_at < now() then 'expired' else 'open' end)
  from invites i join organizations o on o.id = i.org_id
  where i.token = invite_token
$$;

create function public.accept_invite(invite_token text) returns uuid
language plpgsql security definer set search_path = public as $$
declare i invites; my_email text;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  select * into i from invites where token = invite_token for update;
  if not found or i.revoked_at is not null then raise exception 'This invite is no longer valid. Ask for a new one.'; end if;
  if i.accepted_at is not null then raise exception 'This invite was already used'; end if;
  if i.expires_at < now() then raise exception 'This invite has expired. Ask for a new one.'; end if;
  select lower(email) into my_email from auth.users where id = auth.uid();
  if my_email is distinct from i.email then
    raise exception 'This invite is for %. Sign in with that email to accept it.', i.email;
  end if;
  if exists (select 1 from memberships where user_id = auth.uid()) then
    raise exception 'You already belong to a company';
  end if;
  insert into memberships (org_id, user_id, role, email, invited_by) values (i.org_id, auth.uid(), i.role, i.email, i.invited_by);
  update invites set accepted_at = now(), accepted_by = auth.uid() where id = i.id;
  return i.org_id;
end $$;

create function public.set_member_role(org uuid, member uuid, new_role text) returns void
language plpgsql security definer set search_path = public as $$
declare current_role_ text;
begin
  select role into current_role_ from memberships where org_id = org and user_id = member for update;
  if not found then raise exception 'That person is not on your team'; end if;
  if not (may_assign(org, current_role_) and may_assign(org, new_role)) then
    raise exception 'You can''t change that person''s role';
  end if;
  if current_role_ = 'owner' and new_role <> 'owner'
     and (select count(*) from memberships where org_id = org and role = 'owner') = 1 then
    raise exception 'The company needs at least one owner. Make someone else an owner first.';
  end if;
  update memberships set role = new_role where org_id = org and user_id = member;
end $$;

create function public.remove_member(org uuid, member uuid) returns void
language plpgsql security definer set search_path = public as $$
declare current_role_ text;
begin
  select role into current_role_ from memberships where org_id = org and user_id = member for update;
  if not found then raise exception 'That person is not on your team'; end if;
  if member = auth.uid() then raise exception 'You can''t remove yourself'; end if;
  if not may_assign(org, current_role_) then raise exception 'You can''t remove that person'; end if;
  if current_role_ = 'owner' and (select count(*) from memberships where org_id = org and role = 'owner') = 1 then
    raise exception 'The company needs at least one owner';
  end if;
  delete from memberships where org_id = org and user_id = member;
end $$;

------------------------------------------------------------------------------
-- Recycle bin
------------------------------------------------------------------------------

-- Moves a record (and what belongs to it) to the recycle bin. Returns the batch id used to restore it.
create function public.trash_record(kind text, record_id text) returns uuid
language plpgsql security definer set search_path = public as $$
declare org uuid; batch uuid := gen_random_uuid(); me uuid := auth.uid();
begin
  if kind = 'contact' then
    select org_id into org from contacts where id = record_id and deleted_at is null;
    if org is null or not can(org, 'crm.trash') then raise exception 'You can''t delete this customer'; end if;
    if exists (select 1 from proposals p join deals d on d.id = p.deal_id where d.contact_id = record_id and p.status = 'accepted') then
      raise exception 'This customer has a signed proposal, so they''re kept for your records';
    end if;
  elsif kind = 'deal' then
    select org_id into org from deals where id = record_id and deleted_at is null;
    if org is null or not can(org, 'crm.trash') then raise exception 'You can''t delete this deal'; end if;
    if exists (select 1 from proposals where deal_id = record_id and status = 'accepted') then
      raise exception 'This deal has a signed proposal, so it''s kept for your records. Mark it Lost instead.';
    end if;
  elsif kind = 'appointment' then
    select org_id into org from appointments where id = record_id and deleted_at is null;
    if org is null or not can(org, 'crm.trash') then raise exception 'You can''t delete this appointment'; end if;
  elsif kind = 'proposal' then
    select org_id into org from proposals where id = record_id and deleted_at is null;
    if org is null or not can(org, 'proposal.trash') then raise exception 'You can''t delete this proposal'; end if;
    if (select status from proposals where id = record_id) = 'accepted' then
      raise exception 'Signed proposals can''t be deleted. Void it instead.';
    end if;
  else
    raise exception 'Unknown record type %', kind;
  end if;

  perform set_config('simplecrm.system', 'on', true);
  if kind = 'contact' then
    update proposals set deleted_at = now(), deleted_by = me, trash_batch = batch
      where deleted_at is null and deal_id in (select id from deals where contact_id = record_id);
    update deals set deleted_at = now(), deleted_by = me, trash_batch = batch where contact_id = record_id and deleted_at is null;
    update contacts set deleted_at = now(), deleted_by = me, trash_batch = batch where id = record_id;
  elsif kind = 'deal' then
    update proposals set deleted_at = now(), deleted_by = me, trash_batch = batch where deal_id = record_id and deleted_at is null;
    update deals set deleted_at = now(), deleted_by = me, trash_batch = batch where id = record_id;
  elsif kind = 'appointment' then
    update appointments set deleted_at = now(), deleted_by = me, trash_batch = batch where id = record_id;
  else
    update proposals set deleted_at = now(), deleted_by = me, trash_batch = batch where id = record_id;
  end if;
  perform set_config('simplecrm.system', 'off', true);
  return batch;
end $$;

create function public.restore_batch(batch uuid) returns void
language plpgsql security definer set search_path = public as $$
declare org uuid;
begin
  select org_id into org from (
    select org_id from contacts where trash_batch = batch union all
    select org_id from deals where trash_batch = batch union all
    select org_id from appointments where trash_batch = batch union all
    select org_id from proposals where trash_batch = batch) x limit 1;
  if org is null or not can(org, 'bin') then raise exception 'Nothing to restore'; end if;
  -- Something can't come back while what it belongs to is still in the bin.
  if exists (select 1 from deals d join contacts c on c.id = d.contact_id
             where d.trash_batch = batch and c.deleted_at is not null and c.trash_batch is distinct from batch) then
    raise exception 'Restore the customer first';
  end if;
  if exists (select 1 from proposals p join deals d on d.id = p.deal_id
             where p.trash_batch = batch and d.deleted_at is not null and d.trash_batch is distinct from batch) then
    raise exception 'Restore the deal first';
  end if;
  perform set_config('simplecrm.system', 'on', true);
  update contacts set deleted_at = null, deleted_by = null, trash_batch = null where trash_batch = batch;
  update deals set deleted_at = null, deleted_by = null, trash_batch = null where trash_batch = batch;
  update appointments set deleted_at = null, deleted_by = null, trash_batch = null where trash_batch = batch;
  update proposals set deleted_at = null, deleted_by = null, trash_batch = null where trash_batch = batch;
  perform set_config('simplecrm.system', 'off', true);
end $$;

-- Permanently removes what has been in the bin for more than 90 days. Runs daily (scheduled below).
create function public.purge_recycle_bin() returns integer
language plpgsql security definer set search_path = public as $$
declare cutoff timestamptz := now() - interval '90 days'; n integer := 0; c integer;
begin
  perform set_config('simplecrm.system', 'on', true);
  delete from proposals where deleted_at < cutoff and status <> 'accepted'; get diagnostics c = row_count; n := n + c;
  delete from appointments where deleted_at < cutoff; get diagnostics c = row_count; n := n + c;
  delete from deals d where d.deleted_at < cutoff
    and not exists (select 1 from proposals p where p.deal_id = d.id); get diagnostics c = row_count; n := n + c;
  delete from contacts ct where ct.deleted_at < cutoff
    and not exists (select 1 from deals d where d.contact_id = ct.id); get diagnostics c = row_count; n := n + c;
  perform set_config('simplecrm.system', 'off', true);
  return n;
end $$;

create function public.void_proposal(proposal_id text, reason text) returns void
language plpgsql security definer set search_path = public as $$
declare p proposals;
begin
  select * into p from proposals where id = proposal_id and deleted_at is null for update;
  if not found or not can(p.org_id, 'proposal.void') then raise exception 'You can''t void this proposal'; end if;
  if p.voided_at is not null then raise exception 'This proposal is already void'; end if;
  if p.status <> 'accepted' then raise exception 'Only signed proposals are voided. Delete or edit this one instead.'; end if;
  if coalesce(trim(reason), '') = '' then raise exception 'Give a reason for voiding'; end if;
  perform set_config('simplecrm.system', 'on', true);
  update proposals set voided_at = now(), voided_by = auth.uid(), void_reason = trim(reason) where id = proposal_id;
  perform set_config('simplecrm.system', 'off', true);
end $$;

-- Customers can't open or answer a proposal that is in the bin or void.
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
    'companyName', o.name, 'customerName', c.name, 'jobAddress', coalesce(d.address, c.address)
  ) into result
  from deals d join contacts c on c.id = d.contact_id join organizations o on o.id = p.org_id
  where d.id = p.deal_id;
  return result;
end $$;

create or replace function public.respond_to_proposal(token text, accept boolean, signer text default null, sig text default null)
returns text
language plpgsql security definer set search_path = public as $$
declare p proposals;
begin
  select * into p from proposals
    where public_token = token and status in ('sent', 'viewed') and deleted_at is null and voided_at is null for update;
  if not found then raise exception 'This proposal is not open for a response'; end if;
  perform set_config('simplecrm.customer_response', 'on', true);
  if accept then
    if coalesce(trim(signer), '') = '' or coalesce(sig, '') not like 'data:image/png;base64,%' or length(sig) > 300000 then
      raise exception 'A name and signature are required to accept';
    end if;
    update proposals set status = 'accepted', accepted_at = now(), signer_name = trim(signer), signature = sig where id = p.id;
    update deals set stage = 'won', stage_changed_at = now() where id = p.deal_id and stage <> 'won';
    return 'accepted';
  end if;
  update proposals set status = 'declined', declined_at = now() where id = p.id;
  return 'declined';
end $$;

------------------------------------------------------------------------------
-- Change log (shown as Activity). Rows are only ever added, never changed or removed.
------------------------------------------------------------------------------

create table public.activity_log (
  id bigserial primary key,
  org_id uuid not null references public.organizations on delete cascade,
  at timestamptz not null default now(),
  actor uuid,
  actor_email text,
  source text not null check (source in ('staff', 'customer', 'system')),
  table_name text not null,
  record_id text not null,
  action text not null check (action in ('added', 'changed', 'deleted', 'restored', 'voided', 'purged', 'removed')),
  contact_id text,
  deal_id text,
  label text,
  -- added: the new values; changed: {field: [old, new]}; deleted/removed/purged: the old values
  changes jsonb not null default '{}'
);
create index on public.activity_log (org_id, at desc);
create index on public.activity_log (contact_id) where contact_id is not null;
create index on public.activity_log (deal_id) where deal_id is not null;
alter table public.activity_log enable row level security;
-- Price changes (proposals, price list) are visible only to roles that see money.
create policy "read" on public.activity_log for select using (
  can(org_id, 'crm.read') and (table_name not in ('proposals', 'catalog_items') or can(org_id, 'money.read')));
revoke insert, update, delete, truncate on public.activity_log from anon, authenticated;

create function public.log_change() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  o jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  n jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  r jsonb := coalesce(n, o);
  noise text[] := array['updated_at', 'deleted_at', 'deleted_by', 'trash_batch', 'voided_by', 'signature'];
  diff jsonb := '{}';
  act text;
  k text;
  org uuid;
  contact text;
  deal text;
  who text;
begin
  if tg_op = 'INSERT' then
    act := 'added';
    diff := n - noise;
  elsif tg_op = 'DELETE' then
    act := case when (o->>'deleted_at') is not null then 'purged' else 'removed' end;
    diff := o - noise;
  else
    if (o->>'deleted_at') is null and (n->>'deleted_at') is not null then act := 'deleted';
    elsif (o->>'deleted_at') is not null and (n->>'deleted_at') is null then act := 'restored';
    elsif (o->>'voided_at') is null and (n->>'voided_at') is not null then act := 'voided';
    else act := 'changed';
    end if;
    for k in select jsonb_object_keys(n) loop
      if not (k = any (noise)) and (o->k) is distinct from (n->k) then
        diff := diff || jsonb_build_object(k, jsonb_build_array(o->k, n->k));
      end if;
    end loop;
    if (o->>'signature') is distinct from (n->>'signature') then
      diff := diff || jsonb_build_object('signature', jsonb_build_array(null, 'signed'));
    end if;
    if act = 'changed' and diff = '{}' then return null; end if;
  end if;

  if tg_table_name = 'organizations' then org := (r->>'id')::uuid; else org := (r->>'org_id')::uuid; end if;
  if tg_table_name = 'contacts' then contact := r->>'id';
  elsif tg_table_name = 'deals' then contact := r->>'contact_id'; deal := r->>'id';
  elsif tg_table_name = 'appointments' then contact := r->>'contact_id'; deal := r->>'deal_id';
  elsif tg_table_name = 'proposals' then deal := r->>'deal_id'; select contact_id into contact from deals where id = deal;
  end if;
  select email into who from auth.users where id = auth.uid();

  -- The company itself is being deleted: its log goes with it.
  if tg_op = 'DELETE' and not exists (select 1 from organizations where id = org) then return null; end if;

  insert into activity_log (org_id, actor, actor_email, source, table_name, record_id, action, contact_id, deal_id, label, changes)
  values (
    org, auth.uid(), who,
    case when current_setting('simplecrm.customer_response', true) = 'on' then 'customer'
         when auth.uid() is null then 'system' else 'staff' end,
    tg_table_name,
    coalesce(r->>'id', r->>'user_id'),
    act, contact, deal,
    coalesce(r->>'name', r->>'title', r->>'email'),
    diff);
  return null;
end $$;

create trigger log_contacts after insert or update or delete on public.contacts for each row execute function public.log_change();
create trigger log_deals after insert or update or delete on public.deals for each row execute function public.log_change();
create trigger log_appointments after insert or update or delete on public.appointments for each row execute function public.log_change();
create trigger log_proposals after insert or update or delete on public.proposals for each row execute function public.log_change();
create trigger log_catalog after insert or update or delete on public.catalog_items for each row execute function public.log_change();
create trigger log_organizations after update on public.organizations for each row execute function public.log_change();
create trigger log_memberships after insert or update or delete on public.memberships for each row execute function public.log_change();

------------------------------------------------------------------------------
-- Function access
------------------------------------------------------------------------------

do $$
declare f text;
begin
  foreach f in array array[
    'may_assign(uuid, text)',
    'create_invite(uuid, text, text)', 'revoke_invite(uuid)', 'accept_invite(text)',
    'set_member_role(uuid, uuid, text)', 'remove_member(uuid, uuid)',
    'trash_record(text, text)', 'restore_batch(uuid)', 'void_proposal(text, text)', 'create_organization(text)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
-- Policies call these as the visitor, so even someone not signed in must be able to run them (they answer no).
revoke all on function public.my_role(uuid) from public;
revoke all on function public.has_role(uuid, text[]) from public;
revoke all on function public.can(uuid, text) from public;
grant execute on function public.my_role(uuid), public.has_role(uuid, text[]), public.can(uuid, text) to anon, authenticated;
revoke all on function public.get_invite(text) from public;
grant execute on function public.get_invite(text) to anon, authenticated;
revoke all on function public.purge_recycle_bin() from public, anon, authenticated;
revoke all on function public.log_change() from public, anon, authenticated;
revoke all on function public.get_public_proposal(text) from public;
revoke all on function public.respond_to_proposal(text, boolean, text, text) from public;
grant execute on function public.get_public_proposal(text) to anon, authenticated;
grant execute on function public.respond_to_proposal(text, boolean, text, text) to anon, authenticated;

alter publication supabase_realtime add table public.memberships, public.invites;

-- Empty the recycle bin of anything older than 90 days, every night at 3 AM Eastern (07:00 UTC).
-- Supabase includes pg_cron; skip quietly on databases without it.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    execute $cron$ select cron.schedule('simplecrm-purge-recycle-bin', '0 7 * * *', 'select public.purge_recycle_bin()') $cron$;
  end if;
end $$;
