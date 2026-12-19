\set ON_ERROR_STOP 1
-- Runs after email.sql. Team: 1 owner, 2 admin, 5 sales manager, 6 bookkeeper, 7 office manager, 8 production manager.
-- Push notifications (devices, events, who gets them) and deleting your own account.
create function pg_temp.expect_error(q text, msg text) returns void language plpgsql as $$
begin
  execute q;
  raise exception 'expected error "%" from: %', msg, q;
exception when others then
  if sqlerrm like 'expected error%' then raise; end if;
  if position(lower(msg) in lower(sqlerrm)) = 0 then raise exception 'wrong error for %: %', q, sqlerrm; end if;
end $$;
grant execute on function pg_temp.expect_error(text, text) to authenticated, anon;
create function pg_temp.as_user(u text) returns void language sql as $$ select set_config('request.jwt.claim.sub', u, false) $$;
grant execute on function pg_temp.as_user(text) to authenticated;
create function pg_temp.must(ok boolean, what text) returns void language plpgsql as $$
begin if not coalesce(ok, false) then raise exception 'failed: %', what; end if; end $$;
grant execute on function pg_temp.must(boolean, text) to authenticated, anon;

-- A crew member joins: crew don't get notifications until jobs are assigned to them.
insert into auth.users (id, email) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'crew2@example.com');
set role authenticated;
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select id as org from organizations \gset
select create_invite(:'org', 'crew2@example.com', 'crew_member') as t_crew \gset
select pg_temp.as_user('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'); select accept_invite(:'t_crew');

-- Phones register for notifications. Nobody reads the device list directly.
select pg_temp.as_user('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'); select register_push_device(repeat('a', 64));
select pg_temp.as_user('11111111-1111-1111-1111-111111111111'); select register_push_device(repeat('1', 64));
select pg_temp.as_user('55555555-5555-5555-5555-555555555555'); select register_push_device(repeat('5', 64));
select pg_temp.as_user('88888888-8888-8888-8888-888888888888'); select register_push_device(repeat('8', 64));
select pg_temp.must(push_device_registered(repeat('8', 64)), 'device registered');
select pg_temp.must(not push_device_registered(repeat('5', 64)), 'someone else''s phone reads as not registered');
select pg_temp.expect_error('select count(*) from push_devices', 'permission denied');
select pg_temp.expect_error('select count(*) from push_events', 'permission denied');
select pg_temp.expect_error('select * from claim_push_deliveries()', 'permission denied');
select pg_temp.expect_error('select register_push_device(''short'')', 'check constraint');
-- Registering the same phone again (another person signs in on it) moves it to them.
select pg_temp.as_user('66666666-6666-6666-6666-666666666666'); select register_push_device(repeat('8', 64));
select pg_temp.as_user('88888888-8888-8888-8888-888888888888'); select register_push_device(repeat('8', 64));
reset role;
select pg_temp.must((select count(*) from push_devices) = 4, 'four phones');
select pg_temp.must((select user_id from push_devices where token = repeat('8', 64)) = '88888888-8888-8888-8888-888888888888', 'phone moved back to user 8');

-- Someone not signed in can't register a phone.
set role anon; select set_config('request.jwt.claim.sub', '', false);
select pg_temp.expect_error('select register_push_device(repeat(''z'', 64))', 'permission denied');
reset role;

-- Leads added by the earlier checks made events too; start clean.
delete from push_events;

-- A new lead, before the project address is saved: the event is recorded and the lead still saves.
set role authenticated;
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
insert into contacts (id, org_id, name, address) values ('push-c1', :'org', 'Pat Lee', '9 Elm St');
insert into deals (id, org_id, contact_id, title, value, address) values ('push-d1', :'org', 'push-c1', 'Storm damage', 9000, '9 Elm St');
reset role;
select pg_temp.must((select count(*) from net.requests) = 0, 'no wake-up without the project address');
select pg_temp.must((select body from push_events where kind = 'new_lead') = 'Storm damage · Pat Lee · 9 Elm St', 'lead text');

-- Save the address (docs/IPHONE.md); the next event wakes the sender, which gets both events.
insert into vault.decrypted_secrets values ('project_url', 'https://abc.supabase.co/');
set role authenticated;
select pg_temp.as_user('55555555-5555-5555-5555-555555555555');
update deals set stage = 'won' where id = 'push-d1';
update deals set title = 'Storm damage (full)' where id = 'push-d1';  -- not a stage change: no event
insert into appointments (id, org_id, title, kind, start_at, location) values ('push-a1', :'org', 'Tear-off', 'job', now(), '9 Elm St');
insert into appointments (id, org_id, title, kind, start_at) values ('push-a2', :'org', 'Walk the roof', 'inspection', now());
reset role;
select pg_temp.must((select count(*) from net.requests) = 2 and (select bool_and(url = 'https://abc.supabase.co/functions/v1/push') from net.requests), 'sender woken at the push function');
select pg_temp.must((select string_agg(kind, ',' order by id) from push_events) = 'new_lead,job_sold,job_scheduled', 'three events');

create temp table got as select * from claim_push_deliveries();
-- New lead by the owner: sales manager and production manager, not the owner, not crew.
select pg_temp.must((select string_agg(left(token, 1), ',' order by token) from got where title = 'New lead') = '5,8', 'lead goes to teammates, not its maker or crew');
-- Job sold and job scheduled by the sales manager: the owner and production manager.
select pg_temp.must((select string_agg(left(token, 1), ',' order by token) from got where title = 'Job sold') = '1,8', 'job sold recipients');
select pg_temp.must((select path from got where title = 'New job on the calendar' limit 1) = '#/calendar/push-a1', 'tap opens the job');
select pg_temp.must((select count(*) from claim_push_deliveries()) = 0, 'each event goes out once');
select pg_temp.must((select count(*) from push_events where sent_at is null) = 0, 'events marked sent');

-- A customer signing marks the deal Won: everyone who can see deals hears about it.
set role authenticated; select pg_temp.as_user('55555555-5555-5555-5555-555555555555');
insert into contacts (id, org_id, name) values ('push-c2', :'org', 'Sam Roe');
insert into deals (id, org_id, contact_id, title, value) values ('push-d2', :'org', 'push-c2', 'Re-roof', 15000);
insert into proposals (id, org_id, deal_id, title, lines, public_token, status)
  values ('push-p2', :'org', 'push-d2', 'Re-roof', '[]', 'tok_push_ppppppppppppppppppp', 'sent');
reset role; delete from push_events; set role anon; select set_config('request.jwt.claim.sub', '', false);
select respond_to_proposal('tok_push_ppppppppppppppppppp', true, 'Sam Roe', 'data:image/png;base64,AAAA');
reset role;
select pg_temp.must((select string_agg(left(token, 1), ',' order by token) from claim_push_deliveries()) = '1,5,8', 'customer signing notifies the team');

-- Turning notifications off removes the phone; one person can't remove another's.
set role authenticated;
select pg_temp.as_user('11111111-1111-1111-1111-111111111111'); select unregister_push_device(repeat('5', 64));
select pg_temp.as_user('88888888-8888-8888-8888-888888888888'); select unregister_push_device(repeat('8', 64));
reset role;
select pg_temp.must((select string_agg(left(token, 1), ',' order by token) from push_devices) = '1,5,a', 'only own phone removed');

-- Delete my account. The only owner must hand over first.
set role authenticated;
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select pg_temp.expect_error('select delete_my_account()', 'only owner');
-- The sales manager made deals and a proposal the customer signed. Their login goes; the records stay.
select pg_temp.as_user('55555555-5555-5555-5555-555555555555');
select pg_temp.must(delete_my_account() = 'deleted', 'account deleted');
reset role;
select pg_temp.must(not exists (select 1 from auth.users where id = '55555555-5555-5555-5555-555555555555'), 'login gone');
select pg_temp.must(not exists (select 1 from memberships where user_id = '55555555-5555-5555-5555-555555555555'), 'left the team');
select pg_temp.must(not exists (select 1 from push_devices where user_id = '55555555-5555-5555-5555-555555555555'), 'phone forgotten');
select pg_temp.must((select status = 'accepted' and created_by is null from proposals where id = 'push-p2'), 'signed proposal kept');
select pg_temp.must((select count(*) from deals where id in ('push-d1', 'push-d2')) = 2, 'deals kept');
-- The guards still work for everyone else afterwards.
set role authenticated; select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select pg_temp.expect_error('update proposals set title = ''x'' where id = ''push-p2''', 'already accepted');

-- Someone alone on their team deletes the company with them.
reset role;
insert into auth.users (id, email) values ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'solo@example.com');
set role authenticated; select pg_temp.as_user('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb');
select create_organization('Solo Roofing') as solo \gset
insert into contacts (id, org_id, name) values ('solo-c1', :'solo', 'Lonely Customer');
select pg_temp.must(delete_my_account() = 'deleted', 'solo account deleted');
reset role;
select pg_temp.must(not exists (select 1 from organizations where id = :'solo'), 'solo company deleted');
select pg_temp.must(not exists (select 1 from contacts where id = 'solo-c1'), 'its customers deleted');
select pg_temp.must(exists (select 1 from organizations where id = :'org'), 'other company untouched');
select 'all push checks passed' as result;
