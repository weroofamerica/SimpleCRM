-- Security hardening, from Supabase's security advisor on the live project.
-- Run after 0007. Safe to run more than once.
--
-- 1. Helper functions ("what's my role", "am I a member", "can I do X") can no longer be called by
--    people who aren't signed in. Signed-in users keep them: the database's own access rules use them.
--    Four stay open on purpose, each guarded by a long secret token: a customer's proposal page
--    (view, then accept or decline), and the invite page and sign-up a new teammate uses before
--    they have a login.
-- 2. Every access rule on the app's tables now applies to signed-in users only, so a request without
--    a login gets nothing back (instead of an error from a helper it may no longer call).
-- 3. Storage: the branding (logo) folder gets a read rule for the company's own team, and the
--    helper that reads a company id from a file path is for signed-in users only. Contracts,
--    work orders and other documents were already private to each company (migration 0007).
-- 4. Three trigger functions get a fixed search_path (advisor: "Function Search Path Mutable").
--
-- The leaked-password check is a Supabase Auth setting, not SQL: see docs/SECURITY.md.

-- 1. Functions ------------------------------------------------------------------------------------

-- New functions are runnable by everyone by default (PostgreSQL), and Supabase also grants them to anon.
-- Stop both for functions made later. Signed-in users and the server keep Supabase's own default grant;
-- a future function meant for the public needs its own "grant execute ... to anon".
alter default privileges revoke execute on functions from public;
alter default privileges in schema public revoke execute on functions from anon;
do $$ begin
  -- Same default for the local test database, which doesn't have Supabase's grants.
  if not exists (select 1 from pg_default_acl a join pg_namespace n on n.oid = a.defaclnamespace
                 where n.nspname = 'public' and a.defaclobjtype = 'f'
                   and array_to_string(a.defaclacl, ',') like '%authenticated=X%') then
    alter default privileges in schema public grant execute on functions to authenticated;
  end if;
end $$;

do $$
declare
  f record;
  -- Callable without signing in, on purpose. Each checks a long secret token itself.
  open_to_public constant text[] := array[
    'get_public_proposal(text)', 'respond_to_proposal(text,boolean,text,text)', 'get_invite(text)',
    'finish_invited_signup(text,text)'];
  signed_in_could boolean;
begin
  for f in
    select p.oid::regprocedure as fn, regexp_replace(p.oid::regprocedure::text, '^public\.', '') as sig
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prokind = 'f'
      and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e') -- skip extensions' own
  loop
    if f.sig = any (open_to_public) then
      execute format('grant execute on function %s to anon, authenticated', f.fn);
      continue;
    end if;
    -- Keep signed-in access exactly as it was (service-only functions stay service-only).
    signed_in_could := has_function_privilege('authenticated', f.fn::oid, 'execute');
    execute format('revoke execute on function %s from public, anon', f.fn);
    if signed_in_could then
      execute format('grant execute on function %s to authenticated', f.fn);
    end if;
  end loop;
end $$;

-- The server functions (push, calendar, files) use the service role.
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on all functions in schema public to service_role;
  end if;
end $$;

-- 2. Table access rules: signed-in users only ------------------------------------------------------

do $$
declare
  p record;
begin
  for p in
    select schemaname, tablename, policyname from pg_policies
    where schemaname = 'public' and roles = array['public']::name[]
  loop
    execute format('alter policy %I on %I.%I to authenticated', p.policyname, p.schemaname, p.tablename);
  end loop;
end $$;

-- 3. Storage --------------------------------------------------------------------------------------

do $$
begin
  if to_regclass('storage.objects') is not null then
    if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects'
                   and policyname = 'branding: team reads') then
      -- Customers see the logo through its public web address; this lets the team list and
      -- replace their own company's files, and only their own.
      execute $p$ create policy "branding: team reads" on storage.objects for select to authenticated
        using (bucket_id = 'branding' and public.is_member(public.org_of_path(name))) $p$;
    end if;
  end if;
end $$;

-- 4. Fixed search_path on trigger functions -------------------------------------------------------

alter function public.touch_updated_at() set search_path = public;
alter function public.guard_system_fields() set search_path = public;
alter function public.lock_answered_proposal() set search_path = public;
