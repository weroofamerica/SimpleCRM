\set ON_ERROR_STOP 1
insert into auth.users values
  ('11111111-1111-1111-1111-111111111111', 'owner@example.com'),
  ('22222222-2222-2222-2222-222222222222', 'admin@example.com'),
  ('33333333-3333-3333-3333-333333333333', 'outsider@example.com');
set role authenticated;
-- User 1 creates a company and adds data.
select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', false);
select create_organization('Roofing America') as org \gset
insert into contacts (id, org_id, name) values ('c1', :'org', 'Test Customer');
insert into deals (id, org_id, contact_id, title, value) values ('d1', :'org', 'c1', 'Re-roof', 18400);
insert into appointments (id, org_id, title, start_at, contact_id, deal_id) values ('a1', :'org', 'Inspect', now(), 'c1', 'd1');
select 'owner sees' as who, (select count(*) from contacts) contacts, (select count(*) from deals) deals,
  (select role from memberships where user_id = auth.uid()) role;
-- User 3 is in no company: sees nothing and cannot write into user 1's company.
select set_config('request.jwt.claim.sub', '33333333-3333-3333-3333-333333333333', false);
select 'outsider sees' as who, (select count(*) from contacts) contacts, (select count(*) from organizations) orgs;
do $$ begin
  begin
    insert into contacts (id, org_id, name) values ('x2', (select current_setting('test.org')::uuid), 'hack');
    raise exception 'outsider insert should have failed';
  exception when insufficient_privilege or undefined_object then null;
  end;
end $$;
-- User 1 invites user 2 as an admin; user 2 accepts and sees the data.
select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', false);
select create_invite(:'org', ' Admin@Example.com ', 'admin') as tok \gset
select set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', false);
select accept_invite(:'tok');
select 'teammate sees' as who, (select count(*) from contacts) contacts, (select count(*) from deals) deals, (select role from memberships where user_id = auth.uid()) role;
-- Plain deletes do nothing: there is no delete rule. Delete means the recycle bin.
delete from contacts where id = 'c1';
do $$ begin if (select count(*) from contacts) <> 1 then raise exception 'hard delete worked'; end if; end $$;
select trash_record('contact', 'c1') as batch \gset
select 'after trash' as who, (select count(*) from contacts where deleted_at is null) contacts,
  (select count(*) from deals where deleted_at is null) deals, (select count(*) from appointments where deleted_at is null) appts;
select restore_batch(:'batch');
select 'after restore' as who, (select count(*) from contacts where deleted_at is null) contacts, (select count(*) from deals where deleted_at is null) deals;
select 'all checks passed' as result;
