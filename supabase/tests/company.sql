\set ON_ERROR_STOP 1
-- Runs after push.sql. Team: 1 owner, 2 admin, 6 bookkeeper, 7 office manager, 8 production manager, a crew member.
-- Company setup and brand, the document library and its files, documents on proposals, calendar links and Google sync.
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

select id as org from organizations where name <> 'Solo Roofing' limit 1 \gset
insert into storage.buckets (id, name, public) select 'company-files', 'company-files', false where not exists (select 1 from storage.buckets);
insert into storage.buckets (id, name, public) select 'branding', 'branding', true where (select count(*) from storage.buckets) = 1;

-- Setup: companies made before the update count as set up; a new one starts the guided setup.
-- (Here the companies are made after the update ran; on a live database the update marks existing ones set up.)
update organizations set setup_completed_at = now() where id = :'org';
insert into auth.users (id, email) values ('cccccccc-cccc-cccc-cccc-cccccccccccc', 'new@example.com');
set role authenticated; select pg_temp.as_user('cccccccc-cccc-cccc-cccc-cccccccccccc');
select create_organization('New Roofing') as neworg \gset
select pg_temp.must((select setup_completed_at is null from organizations where id = :'neworg'), 'new company starts setup');
update organizations set phone = '555-0100', email = 'office@newroofing.com', website = 'https://newroofing.com',
  address = '1 Shop Rd', license_number = 'KY-123', time_zone = 'America/Chicago',
  brand_primary = '#0a5c36', brand_accent = '#f2b705' where id = :'neworg';
select pg_temp.expect_error(format('update organizations set brand_primary = %L where id = %L', 'green', :'neworg'), 'check constraint');
select pg_temp.expect_error(format('update organizations set logo_url = %L where id = %L', 'javascript:alert(1)', :'neworg'), 'check constraint');
select finish_company_setup(:'neworg');
select pg_temp.must((select setup_completed_at is not null and brand_primary = '#0a5c36' from organizations where id = :'neworg'), 'setup finished');
-- Someone else can't finish or rebrand another company.
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select pg_temp.expect_error(format('select finish_company_setup(%L)', :'neworg'), 'Only owners and admins');
update organizations set brand_primary = '#000000' where id = :'neworg';
-- The office manager can't change the brand of their own company either (owners and admins only).
select pg_temp.as_user('77777777-7777-7777-7777-777777777777');
update organizations set brand_primary = '#000000' where id = :'org';
reset role;
select pg_temp.must((select brand_primary = '#0a5c36' from organizations where id = :'neworg'), 'other company untouched');
select pg_temp.must((select brand_primary = '#10284a' from organizations where id = :'org'), 'office manager cannot rebrand');

-- Documents: the office manager uploads; the team reads; crew don't; production can't upload.
set role authenticated; select pg_temp.as_user('77777777-7777-7777-7777-777777777777');
insert into storage.objects (bucket_id, name) values ('company-files', :'org' || '/contract.pdf');
select pg_temp.expect_error(format('insert into storage.objects (bucket_id, name) values (%L, %L)', 'company-files', :'neworg' || '/x.pdf'), 'row-level security');
select pg_temp.expect_error(format('insert into storage.objects (bucket_id, name) values (%L, %L)', 'company-files', 'not-a-company/x.pdf'), 'row-level security');
select pg_temp.expect_error(format('insert into storage.objects (bucket_id, name) values (%L, %L)', 'branding', :'org' || '/logo.png'), 'row-level security');
insert into documents (id, org_id, name, category, storage_path, mime_type, size_bytes)
  values ('d0000000-0000-0000-0000-000000000001', :'org', 'Roofing contract', 'contract', :'org' || '/contract.pdf', 'application/pdf', 120000),
         ('d0000000-0000-0000-0000-000000000002', :'org', 'Shingle colors', 'color_chart', :'org' || '/colors.pdf', 'application/pdf', 90000),
         ('d0000000-0000-0000-0000-000000000003', :'org', 'Metal roof sheet', 'product_info', :'org' || '/metal.pdf', 'application/pdf', 50000);
select pg_temp.expect_error(format('insert into documents (org_id, name, storage_path, mime_type, size_bytes) values (%L, %L, %L, %L, 1)',
  :'org', 'Sneaky', :'neworg' || '/x.pdf', 'application/pdf'), 'check constraint');
update documents set name = 'Roofing contract (2027)' where id = 'd0000000-0000-0000-0000-000000000001';
select pg_temp.expect_error('update documents set storage_path = ''x'' where id = ''d0000000-0000-0000-0000-000000000001''', 'permission denied');
select pg_temp.expect_error('delete from documents', 'permission denied');
select pg_temp.as_user('66666666-6666-6666-6666-666666666666');
select pg_temp.must((select count(*) from documents) = 3 and (select count(*) from storage.objects where bucket_id = 'company-files') = 1, 'bookkeeper reads documents and files');
select pg_temp.as_user('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa');
select pg_temp.must((select count(*) from documents) = 0 and (select count(*) from storage.objects) = 0, 'crew see no documents');
select pg_temp.as_user('88888888-8888-8888-8888-888888888888');
select pg_temp.expect_error(format('insert into documents (org_id, name, storage_path, mime_type, size_bytes) values (%L, %L, %L, %L, 1)',
  :'org', 'x', :'org' || '/y.pdf', 'application/pdf'), 'row-level security');
-- A file that's in the library is deleted through delete_document, not directly.
select pg_temp.as_user('77777777-7777-7777-7777-777777777777');
delete from storage.objects where name = :'org' || '/contract.pdf';
select pg_temp.must((select count(*) from storage.objects) = 1, 'library file not deleted directly');
-- Owners upload the logo.
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
insert into storage.objects (bucket_id, name) values ('branding', :'org' || '/logo.png');
update organizations set logo_url = 'https://abc.supabase.co/storage/v1/object/public/branding/' || :'org' || '/logo.png' where id = :'org';

-- Documents on a proposal. Only the company's own documents can be attached.
insert into contacts (id, org_id, name) values ('doc-c1', :'org', 'Alex Kim');
insert into deals (id, org_id, contact_id, title, value) values ('doc-d1', :'org', 'doc-c1', 'Metal roof', 30000);
insert into proposals (id, org_id, deal_id, title, lines, public_token, attachments)
  values ('doc-p1', :'org', 'doc-d1', 'Metal roof', '[]', 'tok_doc_p1_aaaaaaaaaaaaaaaa',
          array['d0000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000002']::uuid[]),
         ('doc-p2', :'org', 'doc-d1', 'Option B', '[]', 'tok_doc_p2_bbbbbbbbbbbbbbbb',
          array['d0000000-0000-0000-0000-000000000003']::uuid[]);
select pg_temp.expect_error(format('update proposals set attachments = array[%L]::uuid[] where id = %L', gen_random_uuid(), 'doc-p2'), 'isn''t in your company');
-- The customer can't see a draft or its files yet.
reset role;
select pg_temp.must((select count(*) from public_attachment_path('tok_doc_p1_aaaaaaaaaaaaaaaa', 'd0000000-0000-0000-0000-000000000001')) = 0, 'draft files hidden');
set role authenticated; select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
update proposals set status = 'sent', sent_at = now() where id in ('doc-p1', 'doc-p2');
reset role; set role anon; select set_config('request.jwt.claim.sub', '', false);
select get_public_proposal('tok_doc_p1_aaaaaaaaaaaaaaaa') as pub \gset
select pg_temp.must((:'pub'::jsonb -> 'attachments') @> '[{"name": "Shingle colors"}]' and jsonb_array_length(:'pub'::jsonb -> 'attachments') = 2, 'customer sees attachments');
select pg_temp.must((:'pub'::jsonb #>> '{company,logoUrl}') like 'https://%/logo.png' and (:'pub'::jsonb #>> '{company,brandPrimary}') = '#10284a', 'customer sees the brand');
select pg_temp.must(not (:'pub'::jsonb::text like '%storage_path%' or :'pub'::jsonb::text like '%contract.pdf%'), 'no storage paths exposed');
select pg_temp.expect_error('select * from public_attachment_path(''tok_doc_p1_aaaaaaaaaaaaaaaa'', ''d0000000-0000-0000-0000-000000000001'')', 'permission denied');
reset role;
select pg_temp.must((select storage_path from public_attachment_path('tok_doc_p1_aaaaaaaaaaaaaaaa', 'd0000000-0000-0000-0000-000000000001')) = :'org' || '/contract.pdf', 'attached file found');
select pg_temp.must((select count(*) from public_attachment_path('tok_doc_p1_aaaaaaaaaaaaaaaa', 'd0000000-0000-0000-0000-000000000003')) = 0, 'file not on this proposal is refused');
select pg_temp.must((select count(*) from public_attachment_path('wrong-token-xxxxxxxxxxxxxxx', 'd0000000-0000-0000-0000-000000000001')) = 0, 'wrong link refused');

-- The customer signs proposal 1: its documents are kept with it.
set role anon;
select respond_to_proposal('tok_doc_p1_aaaaaaaaaaaaaaaa', true, 'Alex Kim', 'data:image/png;base64,AAAA');
reset role; set role authenticated; select pg_temp.as_user('77777777-7777-7777-7777-777777777777');
select pg_temp.expect_error('select delete_document(''d0000000-0000-0000-0000-000000000001'')', 'Signed proposal');
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select pg_temp.expect_error('update proposals set attachments = ''{}'' where id = ''doc-p1''', 'already accepted');
-- Deleting a document on an unsigned proposal takes it off the proposal.
select pg_temp.as_user('77777777-7777-7777-7777-777777777777');
select pg_temp.must(delete_document('d0000000-0000-0000-0000-000000000003') = :'org' || '/metal.pdf', 'delete returns the file path');
select pg_temp.must((select attachments = '{}' from proposals where id = 'doc-p2'), 'removed from the unsigned proposal');
select pg_temp.as_user('66666666-6666-6666-6666-666666666666');
select pg_temp.expect_error('select delete_document(''d0000000-0000-0000-0000-000000000002'')', 'not found');

-- Apple Calendar: a private subscribe link per person, for roles that see the calendar.
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select my_calendar_feed() as feed1 \gset
select pg_temp.must(my_calendar_feed() = :'feed1' and length(:'feed1') = 48, 'same link each time');
insert into appointments (id, org_id, title, kind, start_at, contact_id, location) values
  ('cal-a1', :'org', 'Tear-off', 'job', now() + interval '1 day', 'doc-c1', '5 Oak St'),
  ('cal-a2', :'org', 'Inspect', 'inspection', now() + interval '2 days', null, null);
select pg_temp.as_user('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa');
select pg_temp.expect_error('select my_calendar_feed()', 'doesn''t include the calendar');
reset role;
select pg_temp.must((select count(*) from calendar_feed_events(:'feed1') where id in ('cal-a1', 'cal-a2')) = 2, 'feed lists appointments');
select pg_temp.must((select customer = 'Alex Kim' and location = '5 Oak St' from calendar_feed_events(:'feed1') where id = 'cal-a1'), 'feed has the customer');
select pg_temp.must((select count(*) from calendar_feed_events('nope')) = 0, 'unknown link shows nothing');
set role authenticated; select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select reset_my_calendar_feed() as feed2 \gset
reset role;
select pg_temp.must(:'feed2' <> :'feed1' and (select count(*) from calendar_feed_events(:'feed1')) = 0, 'old link stops working');
select pg_temp.expect_error('set role authenticated; select * from calendar_feed_events(''x'')', 'permission denied');
reset role;

-- Google Calendar: nothing is queued until the company connects.
select pg_temp.must((select count(*) from calendar_sync_queue) = 0, 'no queue before connecting');
insert into google_calendar_links (org_id, google_email, calendar_id, calendar_name) values (:'org', 'owner@gmail.com', 'cal123@group.calendar.google.com', 'SimpleCRM');
insert into google_calendar_tokens values (:'org', 'refresh-xyz');
select queue_all_calendar_sync(:'org') as n \gset
select pg_temp.must(:n >= 2, 'connecting queues the calendar');
delete from calendar_sync_queue; delete from net.requests;
set role authenticated; select pg_temp.as_user('77777777-7777-7777-7777-777777777777');
update appointments set title = 'Tear-off (day 1)' where id = 'cal-a1';
update appointments set location = '5 Oak Street' where id = 'cal-a1';
insert into appointments (id, org_id, title, kind, start_at) values ('cal-a3', :'org', 'Follow up', 'follow_up', now());
select pg_temp.expect_error('select count(*) from calendar_sync_queue', 'permission denied');
select pg_temp.expect_error('select count(*) from google_calendar_tokens', 'permission denied');
select pg_temp.expect_error(format('select set_calendar_sync_kinds(%L, array[%L])', :'org', 'job'), 'Only owners and admins');
reset role;
select pg_temp.must((select count(*) from calendar_sync_queue) = 2, 'one queue row per appointment');
select pg_temp.must((select count(*) from net.requests where url like '%/functions/v1/calendar/sync') between 1 and 3, 'sync woken');
select count(*) as before_claim from net.requests \gset
create temp table got as select * from claim_calendar_sync();
select pg_temp.must((select count(*) from got) = 2 and (select bool_and(in_sync and refresh_token = 'refresh-xyz' and calendar_id like 'cal123%') from got), 'claimed with what Google needs');
select pg_temp.must((select customer from got where appointment_id = 'cal-a1') = 'Alex Kim', 'event has the customer');
select pg_temp.must((select count(*) from net.requests) = :before_claim, 'claiming does not wake the sync again');
select pg_temp.must((select count(*) from claim_calendar_sync()) = 0, 'claimed items are not handed out twice');

-- Only jobs: the rest is removed from Google; deleted appointments are removed too.
set role authenticated; select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select set_calendar_sync_kinds(:'org', array['job']);
select pg_temp.expect_error(format('select set_calendar_sync_kinds(%L, array[%L])', :'org', 'party'), 'Pick at least one');
select trash_record('appointment', 'cal-a3');
reset role;
drop table got; create temp table got as select * from claim_calendar_sync();
select pg_temp.must((select in_sync from got where appointment_id = 'cal-a1'), 'job stays');
select pg_temp.must(not (select in_sync from got where appointment_id = 'cal-a2'), 'inspection comes off');
select pg_temp.must(not (select in_sync from got where appointment_id = 'cal-a3'), 'deleted appointment comes off');

-- The settings roles see the connection (not the token); disconnecting stops everything.
set role authenticated; select pg_temp.as_user('66666666-6666-6666-6666-666666666666');
select pg_temp.must((select count(*) from google_calendar_links) = 0, 'bookkeeper doesn''t see the connection');
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
select pg_temp.must((select google_email from google_calendar_links) = 'owner@gmail.com', 'admin sees the connection');
select disconnect_google_calendar(:'org');
reset role;
select pg_temp.must((select count(*) from google_calendar_tokens) + (select count(*) from calendar_sync_queue) = 0, 'disconnected');
select 'all company setup checks passed' as result;
