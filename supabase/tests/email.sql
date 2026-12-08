\set ON_ERROR_STOP 1
-- Runs after roles.sql. Team now: 1 owner, 2 admin, 5 sales manager, 6 bookkeeper, 7 office manager, 8 production manager.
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

set role authenticated;
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select id as org from organizations \gset

-- Only owners and admins connect the company email; the password is never readable.
select pg_temp.as_user('77777777-7777-7777-7777-777777777777');
select pg_temp.expect_error(format('select connect_email(%L, %L, %L, %L)', :'org', 'x@gmail.com', 'X', 'abcd efgh ijkl mnop'), 'Only owners and admins');
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select pg_temp.expect_error(format('select connect_email(%L, %L, %L, %L)', :'org', 'x@gmail.com', 'X', 'short'), 'app password');
select connect_email(:'org', ' Office@Gmail.com ', 'Roofing America', 'abcd efgh ijkl mnop');
select pg_temp.must((select from_email = 'office@gmail.com' and from_name = 'Roofing America' from email_accounts), 'owner sees sending address');
do $$ begin begin perform * from email_secrets; raise exception 'password readable'; exception when insufficient_privilege then null; end; end $$;
do $$ begin begin update email_accounts set from_email = 'evil@x.com'; raise exception 'address editable'; exception when insufficient_privilege then null; end; end $$;
select pg_temp.as_user('55555555-5555-5555-5555-555555555555');
select pg_temp.must((select count(*) = 0 from email_accounts), 'sales manager can''t see email settings');

-- The server writes the record; nobody else can add, edit or delete it.
reset role;
select pg_temp.must((select password = 'abcdefghijklmnop' from email_secrets), 'spaces stripped from app password');
insert into messages (org_id, kind, from_address, to_address, to_email, subject, body, status, sent_by)
values (:'org', 'invite', 'office@gmail.com', 'books@example.com', 'books@example.com', 'Join', 'Hi', 'sent', '11111111-1111-1111-1111-111111111111'),
       (:'org', 'test', 'office@gmail.com', 'office@gmail.com', 'office@gmail.com', 'Test', 'Test', 'failed', '11111111-1111-1111-1111-111111111111'),
       (:'org', 'message', 'office@gmail.com', 'cust@example.com', 'cust@example.com', 'Quote', 'Hi', 'sent', '11111111-1111-1111-1111-111111111111');
update messages set contact_id = 'c1' where to_email = 'cust@example.com';
set role authenticated;
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select pg_temp.must((select count(*) = 3 from messages), 'owner sees all messages');
select pg_temp.as_user('66666666-6666-6666-6666-666666666666');
select pg_temp.must((select count(*) = 2 and bool_or(to_email = 'books@example.com') from messages), 'bookkeeper sees own invite and customer messages');
select pg_temp.as_user('88888888-8888-8888-8888-888888888888');
select pg_temp.must((select count(*) = 1 and bool_and(contact_id = 'c1') from messages), 'production manager sees only customer messages');
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
do $$ begin
  begin insert into messages (org_id, kind, from_address, to_address, body, status) select id, 'test', 'a', 'b', 'c', 'sent' from organizations; raise exception 'message insert allowed'; exception when insufficient_privilege then null; end;
  begin update messages set body = 'x'; raise exception 'message edited'; exception when insufficient_privilege then null; end;
  begin delete from messages; raise exception 'message deleted'; exception when insufficient_privilege then null; end;
end $$;

select disconnect_email(:'org');
select pg_temp.must((select count(*) = 0 from email_accounts), 'disconnected');
reset role;
select pg_temp.must((select count(*) = 0 from email_secrets), 'password removed on disconnect');

-- Invited sign-up: the invite link confirms the account (no confirmation email needed).
set role authenticated;
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select create_invite(:'org', 'new@example.com', 'crew_member') as t_new \gset
reset role;
insert into auth.users (id, email) values ('abababab-abab-abab-abab-abababababab', 'New@Example.com');
set role anon;
select pg_temp.expect_error(format('select finish_invited_signup(%L, %L)', 'nope', 'password123'), 'no longer open');
select pg_temp.expect_error(format('select finish_invited_signup(%L, %L)', :'t_new', 'short'), 'at least 8');
select pg_temp.must(finish_invited_signup(:'t_new', 'password123') = 'confirmed', 'invite confirms the account');
select pg_temp.must(finish_invited_signup(:'t_new', 'other-password') = 'already_confirmed', 'confirmed account keeps its password');
reset role;
select pg_temp.must((select email_confirmed_at is not null and encrypted_password = crypt('password123', encrypted_password)
  from auth.users where email = 'New@Example.com'), 'password set and email confirmed');
select 'all email checks passed' as result;
