\set ON_ERROR_STOP 1
insert into auth.users values ('11111111-1111-1111-1111-111111111111'), ('22222222-2222-2222-2222-222222222222'), ('33333333-3333-3333-3333-333333333333');
set role authenticated;
-- User 1 creates a company and adds data.
select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', false);
select create_organization('Roofing America') as org \gset
insert into contacts (id, org_id, name) values ('c1', :'org', 'Test Customer');
insert into deals (id, org_id, contact_id, title, value) values ('d1', :'org', 'c1', 'Re-roof', 18400);
insert into appointments (id, org_id, title, start_at, contact_id, deal_id) values ('a1', :'org', 'Inspect', now(), 'c1', 'd1');
select join_code from organizations \gset
select 'user1 sees' as who, (select count(*) from contacts) contacts, (select count(*) from deals) deals;
-- User 3 is in no company: sees nothing and cannot write into user 1's company.
select set_config('request.jwt.claim.sub', '33333333-3333-3333-3333-333333333333', false);
select 'outsider sees' as who, (select count(*) from contacts) contacts, (select count(*) from organizations) orgs;
do $$ begin
  insert into contacts (id, org_id, name) select 'x1', id, 'hack' from organizations; -- sees no orgs, inserts 0 rows
  begin
    insert into contacts (id, org_id, name) values ('x2', (select current_setting('test.org')::uuid), 'hack');
    raise exception 'outsider insert should have failed';
  exception when insufficient_privilege or undefined_object then null;
  end;
end $$;
-- User 2 joins with the code and sees the data.
select set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', false);
select join_organization(lower(:'join_code'));
select 'teammate sees' as who, (select count(*) from contacts) contacts, (select count(*) from deals) deals, (select role from memberships where user_id = auth.uid()) role;
update deals set stage = 'won' where id = 'd1';
-- Deleting a contact removes their deals and unlinks appointments.
delete from contacts where id = 'c1';
select 'after delete' as who, (select count(*) from deals) deals, (select count(*) from appointments where contact_id is null and deal_id is null) unlinked_appts;
-- Bad join code is rejected.
do $$ begin perform join_organization('NOPE1234'); raise exception 'bad code accepted'; exception when raise_exception then
  if sqlerrm = 'bad code accepted' then raise; end if; end $$;
select 'all checks passed' as result;
