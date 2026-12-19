\set ON_ERROR_STOP 1
-- Runs last. Checks migration 0008: helpers closed to people who aren't signed in, the public pages still work.
create function pg_temp.must(ok boolean, what text) returns void language plpgsql as $$
begin if not coalesce(ok, false) then raise exception 'failed: %', what; end if; end $$;
grant execute on function pg_temp.must(boolean, text) to authenticated, anon;

-- No function in public is callable without signing in, except the three public pages.
select pg_temp.must(not exists (
  select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.prokind = 'f' and has_function_privilege('anon', p.oid, 'execute')
    and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e') -- extensions' own
    and regexp_replace(p.oid::regprocedure::text, '^public\.', '') not in
        ('get_public_proposal(text)', 'respond_to_proposal(text,boolean,text,text)', 'get_invite(text)',
         'finish_invited_signup(text,text)')
), 'only the public pages are open to anon');
-- Functions made later aren't open to anon either.
create function public.zz_new_helper() returns int language sql as 'select 1';
select pg_temp.must(not has_function_privilege('anon', 'public.zz_new_helper()', 'execute'), 'new functions closed to anon');
drop function public.zz_new_helper();

-- Signed-in people keep the helpers; service-only functions stay service-only.
select pg_temp.must(has_function_privilege('authenticated', 'public.can(uuid,text)', 'execute'), 'signed in: can()');
select pg_temp.must(has_function_privilege('authenticated', 'public.my_role(uuid)', 'execute'), 'signed in: my_role()');
select pg_temp.must(not has_function_privilege('authenticated', 'public.claim_push_deliveries()', 'execute'), 'service-only stays closed');
select pg_temp.must(not has_function_privilege('authenticated', 'public.calendar_feed_events(text)', 'execute'), 'feed is service-only');

-- Every table rule is for signed-in users.
select pg_temp.must(not exists (select 1 from pg_policies where schemaname = 'public' and 'public' = any (roles)), 'no table rule for everyone');

-- Not signed in: helpers refuse, tables come back empty (not an error), the customer page still works.
set role anon;
select set_config('request.jwt.claim.sub', '', false);
do $$ begin
  perform public.can('00000000-0000-0000-0000-000000000000', 'crm.read');
  raise exception 'anon should not run can()';
exception when insufficient_privilege then null; end $$;
do $$ begin
  perform public.my_role('00000000-0000-0000-0000-000000000000');
  raise exception 'anon should not run my_role()';
exception when insufficient_privilege then null; end $$;
select pg_temp.must((select count(*) from contacts) = 0, 'anon sees no contacts');
select pg_temp.must((select count(*) from organizations) = 0, 'anon sees no companies');
select pg_temp.must((select count(*) from documents) = 0, 'anon sees no documents');
select pg_temp.must((select count(*) from storage.objects) = 0, 'anon lists no files');
reset role;
select public_token as tok from proposals where status <> 'draft' and voided_at is null limit 1 \gset
set role anon;
select pg_temp.must(public.get_public_proposal(:'tok') is not null, 'customer page still opens');
reset role;

-- Branding: a team can read its own company's files, not another company's.
insert into storage.objects (bucket_id, name) select 'branding', o.id || '/logo-1.png' from organizations o;
set role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', false);
select pg_temp.must((select count(*) from storage.objects where bucket_id = 'branding') >= 1, 'team sees its own branding');
select pg_temp.must(not exists (select 1 from storage.objects where bucket_id = 'branding'
  and split_part(name, '/', 1)::uuid not in (select org_id from memberships where user_id = auth.uid())), 'team sees no other company''s branding');
reset role;

-- Fixed search_path on the trigger functions.
select pg_temp.must((select bool_and(proconfig is not null) from pg_proc where proname in ('touch_updated_at', 'guard_system_fields', 'lock_answered_proposal')), 'search_path fixed');
select 'all hardening checks passed' as result;
