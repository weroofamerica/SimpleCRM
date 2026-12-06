\set ON_ERROR_STOP 1
-- Runs after security.sql and proposals.sql. User 1 owns the company; user 2 is an admin.
-- Each check raises an error if a rule doesn't hold.

-- expect_error(sql, part of the message): runs sql and fails unless it errors with that message.
create function pg_temp.expect_error(q text, msg text) returns void language plpgsql as $$
begin
  execute q;
  raise exception 'expected error "%" from: %', msg, q;
exception when others then
  if sqlerrm like 'expected error%' then raise; end if;
  if position(lower(msg) in lower(sqlerrm)) = 0 then raise exception 'wrong error for %: %', q, sqlerrm; end if;
end $$;
grant execute on function pg_temp.expect_error(text, text) to authenticated;
create function pg_temp.as_user(u text) returns void language sql as $$
  select set_config('request.jwt.claim.sub', u, false) $$;
grant execute on function pg_temp.as_user(text) to authenticated;

insert into auth.users values
  ('44444444-4444-4444-4444-444444444444', 'crew@example.com'),
  ('55555555-5555-5555-5555-555555555555', 'sales@example.com'),
  ('66666666-6666-6666-6666-666666666666', 'books@example.com'),
  ('77777777-7777-7777-7777-777777777777', 'office@example.com'),
  ('88888888-8888-8888-8888-888888888888', 'prod@example.com'),
  ('99999999-9999-9999-9999-999999999999', 'late@example.com');

set role authenticated;
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select id as org from organizations \gset
select create_invite(:'org', 'crew@example.com', 'crew_member') as t_crew \gset
select create_invite(:'org', 'sales@example.com', 'salesperson') as t_sales \gset
select create_invite(:'org', 'books@example.com', 'bookkeeper') as t_books \gset
select create_invite(:'org', 'office@example.com', 'office_manager') as t_office \gset
select create_invite(:'org', 'prod@example.com', 'production_manager') as t_prod \gset
select create_invite(:'org', 'late@example.com', 'salesperson') as t_late \gset

-- Invites: only for the right email, once, before they expire; admins can't make owners.
select pg_temp.as_user('55555555-5555-5555-5555-555555555555');
select pg_temp.expect_error(format('select accept_invite(%L)', :'t_crew'), 'This invite is for crew@example.com');
select accept_invite(:'t_sales');
select pg_temp.expect_error(format('select accept_invite(%L)', :'t_sales'), 'already used');
select pg_temp.expect_error(format('select create_invite(%L, %L, %L)', :'org', 'x@example.com', 'crew_member'), 'can''t invite');
select pg_temp.as_user('44444444-4444-4444-4444-444444444444'); select accept_invite(:'t_crew');
select pg_temp.as_user('66666666-6666-6666-6666-666666666666'); select accept_invite(:'t_books');
select pg_temp.as_user('77777777-7777-7777-7777-777777777777'); select accept_invite(:'t_office');
select pg_temp.as_user('88888888-8888-8888-8888-888888888888'); select accept_invite(:'t_prod');
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
select pg_temp.expect_error(format('select create_invite(%L, %L, %L)', :'org', 'boss@example.com', 'owner'), 'can''t invite');
reset role; update invites set expires_at = now() - interval '1 minute' where email = 'late@example.com'; set role authenticated;
select pg_temp.as_user('99999999-9999-9999-9999-999999999999');
select 'invite page' as check, get_invite(:'t_late') ->> 'status' as status, get_invite(:'t_late') ->> 'companyName' as company;
select pg_temp.expect_error(format('select accept_invite(%L)', :'t_late'), 'expired');
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select pg_temp.expect_error('select create_organization(''Second Co'')', 'already belong');

-- What each role can see. Owner made contacts pc1 and c1, deals pd1 and d1, a signed proposal pp1.
select pg_temp.as_user('44444444-4444-4444-4444-444444444444');
do $$ begin
  if (select count(*) from contacts) + (select count(*) from deals) + (select count(*) from proposals)
     + (select count(*) from catalog_items) + (select count(*) from appointments) + (select count(*) from activity_log) > 0 then
    raise exception 'crew member can see customers or prices';
  end if;
end $$;
select pg_temp.expect_error(format('insert into contacts (id, org_id, name) values (%L, %L, %L)', 'cx', :'org', 'x'), 'row-level security');
select 'crew sees teammates' as check, count(*) from memberships;

select pg_temp.as_user('88888888-8888-8888-8888-888888888888');
do $$ begin
  if (select count(*) from contacts) = 0 then raise exception 'production manager should see customers'; end if;
  if (select count(*) from proposals) + (select count(*) from catalog_items) > 0 then raise exception 'production manager sees prices'; end if;
  if exists (select 1 from activity_log where table_name in ('proposals', 'catalog_items')) then raise exception 'production manager sees price history'; end if;
end $$;
select pg_temp.expect_error(format('insert into contacts (id, org_id, name) values (%L, %L, %L)', 'cx', :'org', 'x'), 'row-level security');
insert into appointments (id, org_id, title, start_at) values ('ap-prod', :'org', 'Crew walk', now());

select pg_temp.as_user('66666666-6666-6666-6666-666666666666');
do $$ begin
  if (select count(*) from proposals) = 0 or (select count(*) from contacts) = 0 then raise exception 'bookkeeper should see customers and proposals'; end if;
end $$;
select pg_temp.expect_error(format('insert into contacts (id, org_id, name) values (%L, %L, %L)', 'cx', :'org', 'x'), 'row-level security');
update contacts set name = 'changed by bookkeeper' where id = 'c1';
do $$ begin if exists (select 1 from contacts where name = 'changed by bookkeeper') then raise exception 'bookkeeper edited a customer'; end if; end $$;

-- Salesperson: adds and edits, can't delete, can't touch the recycle-bin fields.
select pg_temp.as_user('55555555-5555-5555-5555-555555555555');
insert into contacts (id, org_id, name) values ('s1', :'org', 'Sales Lead');
insert into deals (id, org_id, contact_id, title, value) values ('sd1', :'org', 's1', 'Gutters', 2400);
insert into proposals (id, org_id, deal_id, title, public_token) values ('sp1', :'org', 'sd1', 'Gutters', 'tok_ssssssssssssssssssssssss');
update deals set value = 2600 where id = 'sd1';
select 'created by' as check, (select created_by from deals where id = 'sd1') = auth.uid() as ok;
select pg_temp.expect_error('select trash_record(''deal'', ''sd1'')', 'can''t delete');
select pg_temp.expect_error('update deals set deleted_at = now() where id = ''sd1''', 'recycle bin');
select pg_temp.expect_error(format('insert into contacts (id, org_id, name, deleted_at) values (%L, %L, %L, now())', 'sx', :'org', 'x'), 'recycle bin');
update catalog_items set unit_price = 1;
do $$ begin if exists (select 1 from catalog_items where unit_price = 1) then raise exception 'salesperson changed the price list'; end if; end $$;
update organizations set name = 'Hacked';
do $$ begin if exists (select 1 from organizations where name = 'Hacked') then raise exception 'salesperson changed settings'; end if; end $$;

-- Office manager: deletes deals (to the bin) but not proposals, and can't restore.
select pg_temp.as_user('77777777-7777-7777-7777-777777777777');
select pg_temp.expect_error('select trash_record(''proposal'', ''sp1'')', 'can''t delete');
select trash_record('deal', 'sd1') as batch \gset
do $$ begin
  if exists (select 1 from deals where id = 'sd1') or exists (select 1 from proposals where id = 'sp1') then
    raise exception 'office manager still sees the trashed deal';
  end if;
end $$;
select pg_temp.expect_error(format('select restore_batch(%L)', :'batch'), 'Nothing to restore');

-- Owner sees it in the bin (deal and its proposal together) and restores it.
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select 'in bin' as check, (select count(*) from deals where trash_batch = :'batch') deals, (select count(*) from proposals where trash_batch = :'batch') proposals;
update deals set title = 'edited in bin' where id = 'sd1';
do $$ begin if exists (select 1 from deals where title = 'edited in bin') then raise exception 'trashed deal was edited'; end if; end $$;
select restore_batch(:'batch');
select 'restored' as check, (select deleted_at is null from deals where id = 'sd1') deal, (select deleted_at is null from proposals where id = 'sp1') proposal;

-- Restoring a deal whose customer is still in the bin is refused.
select trash_record('deal', 'sd1') as deal_batch \gset
select trash_record('contact', 's1') as contact_batch \gset
select pg_temp.expect_error(format('select restore_batch(%L)', :'deal_batch'), 'Restore the customer first');
select restore_batch(:'contact_batch');
select restore_batch(:'deal_batch');

-- Signed proposals: never deleted, only voided by owner or admin, and the customer page shows it void.
select pg_temp.expect_error('select trash_record(''proposal'', ''pp1'')', 'Void it instead');
select pg_temp.expect_error('select trash_record(''deal'', ''pd1'')', 'signed proposal');
select pg_temp.expect_error('select trash_record(''contact'', ''pc1'')', 'signed proposal');
select pg_temp.expect_error('update proposals set voided_at = now() where id = ''pp1''', 'can no longer be changed');
select pg_temp.as_user('55555555-5555-5555-5555-555555555555');
select pg_temp.expect_error('select void_proposal(''pp1'', ''customer cancelled'')', 'can''t void');
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
select pg_temp.expect_error('select void_proposal(''pp1'', '' '')', 'reason');
select void_proposal('pp1', 'Customer cancelled');
reset role; set role anon;
select 'customer page' as check, (get_public_proposal('tok_aaaaaaaaaaaaaaaaaaaaaaaa') ->> 'voided') as voided;
reset role; set role authenticated;

-- Purge: things in the bin for more than 90 days are removed for good; recent ones stay.
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select trash_record('appointment', 'a1') as old_batch \gset
select trash_record('appointment', 'ap-prod') as new_batch \gset
reset role;
alter table appointments disable trigger appointments_guard;
update appointments set deleted_at = now() - interval '91 days' where id = 'a1';
alter table appointments enable trigger appointments_guard;
select 'purged' as check, purge_recycle_bin() as removed;
do $$ begin
  if exists (select 1 from appointments where id = 'a1') then raise exception 'old item not purged'; end if;
  if not exists (select 1 from appointments where id = 'ap-prod') then raise exception 'recent item purged'; end if;
end $$;
set role authenticated;

-- Team: roles change only by the rules; there's always an owner.
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
select pg_temp.expect_error(format('select set_member_role(%L, %L, %L)', :'org', '11111111-1111-1111-1111-111111111111', 'admin'), 'can''t change');
select pg_temp.expect_error(format('select set_member_role(%L, %L, %L)', :'org', '55555555-5555-5555-5555-555555555555', 'owner'), 'can''t change');
select set_member_role(:'org', '55555555-5555-5555-5555-555555555555', 'sales_manager');
select remove_member(:'org', '44444444-4444-4444-4444-444444444444');
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select pg_temp.expect_error(format('select set_member_role(%L, %L, %L)', :'org', '11111111-1111-1111-1111-111111111111', 'admin'), 'at least one owner');
select pg_temp.expect_error(format('select remove_member(%L, %L)', :'org', '11111111-1111-1111-1111-111111111111'), 'remove yourself');
select pg_temp.as_user('44444444-4444-4444-4444-444444444444');
select 'removed crew sees' as check, (select count(*) from organizations) orgs, (select count(*) from memberships) team;
do $$ begin begin insert into activity_log (org_id, source, table_name, record_id, action) select id, 'staff', 'x', 'x', 'added' from organizations;
  raise exception 'activity log insert allowed'; exception when insufficient_privilege then null; end; end $$;

-- The change log: every step on the gutters deal, by whom; nobody can edit or delete it.
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select 'deal history' as check, string_agg(action || ':' || coalesce(actor_email, source), ', ' order by id) as steps
  from activity_log where table_name = 'deals' and record_id = 'sd1';
select 'value change' as check, changes -> 'value' as value from activity_log where record_id = 'sd1' and action = 'changed';
select 'customer signing' as check, source, action, changes ? 'signature' as signed from activity_log
  where record_id = 'pp1' and source = 'customer' and changes ? 'status' and changes -> 'status' ->> 1 = 'accepted';
do $$ begin
  begin update activity_log set action = 'added'; raise exception 'log edited'; exception when insufficient_privilege then null; end;
  begin delete from activity_log; raise exception 'log deleted'; exception when insufficient_privilege then null; end;
end $$;
do $$ begin
  if (select string_agg(action, ',' order by id) from activity_log where table_name = 'deals' and record_id = 'sd1')
     <> 'added,changed,deleted,restored,deleted,restored' then
    raise exception 'unexpected deal history: %', (select string_agg(action, ',' order by id) from activity_log where record_id = 'sd1' and table_name = 'deals');
  end if;
end $$;
select 'all role checks passed' as result;
