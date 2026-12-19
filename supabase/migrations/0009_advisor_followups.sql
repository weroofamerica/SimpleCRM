-- Two follow-ups from Supabase's security advisor after 0005-0008. Safe to run more than once.
--
-- 1. pg_net (web requests from the database) belongs in the "extensions" schema, not "public"
--    (advisor: "Extension in Public"). pg_net can't be moved, so it's reinstalled there. Its
--    functions live in the "net" schema either way, so nothing that calls net.http_post changes.
--    Reinstalling clears requests still waiting to go out; the push and calendar retries resend them.
-- 2. org_of_path gets a fixed search_path (advisor: "Function Search Path Mutable").

do $$
begin
  if exists (select 1 from pg_extension e join pg_namespace n on n.oid = e.extnamespace
             where e.extname = 'pg_net' and n.nspname = 'public')
     and exists (select 1 from pg_namespace where nspname = 'extensions') then
    drop extension pg_net;
    create extension pg_net with schema extensions;
  end if;
end $$;

alter function public.org_of_path(text) set search_path = '';
