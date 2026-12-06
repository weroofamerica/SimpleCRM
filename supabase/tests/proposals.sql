\set ON_ERROR_STOP 1
-- Runs after security.sql's users exist. User 1 owns a company with a contact and a deal.
set role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', false);
select id as org from organizations limit 1 \gset
insert into contacts (id, org_id, name, address) values ('pc1', :'org', 'Proposal Customer', '1 Main St');
insert into deals (id, org_id, contact_id, title, value) values ('pd1', :'org', 'pc1', 'Re-roof', 18000);
insert into catalog_items (id, org_id, name, unit, unit_price) values ('pi1', :'org', 'Shingles', 'sq', 465);
insert into proposals (id, org_id, deal_id, title, lines, public_token)
  values ('pp1', :'org', 'pd1', 'Re-roof', '[{"id":"l1","description":"Shingles","qty":20,"unit":"sq","unitPrice":465}]', 'tok_aaaaaaaaaaaaaaaaaaaaaaaa'),
         ('pp2', :'org', 'pd1', 'Option B', '[]', 'tok_bbbbbbbbbbbbbbbbbbbbbbbb');
select 'numbers' as check, string_agg(number::text, ',' order by id) from proposals;

-- A customer (not signed in) can't see drafts, or any table directly.
reset role; set role anon;
select set_config('request.jwt.claim.sub', '', false);
select 'draft hidden' as check, get_public_proposal('tok_aaaaaaaaaaaaaaaaaaaaaaaa') is null as ok;
do $$ begin if (select count(*) from proposals) > 0 or (select count(*) from catalog_items) > 0 then raise exception 'anon can read proposal rows'; end if; end $$;

-- Staff send it; the customer opens it (status becomes viewed) and signs.
reset role; set role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', false);
update proposals set status = 'sent', sent_at = now() where id = 'pp1';
reset role; set role anon;
select 'customer sees' as check, p->>'status' as status, p->>'companyName' as company, p->>'customerName' as customer, p->>'jobAddress' as address
  from get_public_proposal('tok_aaaaaaaaaaaaaaaaaaaaaaaa') p;
do $$ begin perform respond_to_proposal('tok_aaaaaaaaaaaaaaaaaaaaaaaa', true, '', null); raise exception 'unsigned accept allowed';
  exception when raise_exception then if sqlerrm = 'unsigned accept allowed' then raise; end if; end $$;
select respond_to_proposal('tok_aaaaaaaaaaaaaaaaaaaaaaaa', true, 'Pat Customer', 'data:image/png;base64,iVBORw0KGgo=');
do $$ begin perform respond_to_proposal('tok_aaaaaaaaaaaaaaaaaaaaaaaa', false); raise exception 'answered twice';
  exception when raise_exception then if sqlerrm = 'answered twice' then raise; end if; end $$;
do $$ begin perform respond_to_proposal('tok_bbbbbbbbbbbbbbbbbbbbbbbb', true, 'X', 'data:image/png;base64,x'); raise exception 'draft accepted';
  exception when raise_exception then if sqlerrm = 'draft accepted' then raise; end if; end $$;

-- Signing marked the deal won, and staff can no longer edit the signed proposal.
reset role; set role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', false);
select 'after signing' as check, (select status from proposals where id = 'pp1') proposal, (select stage from deals where id = 'pd1') deal,
  (select signer_name from proposals where id = 'pp1') signer;
do $$ begin update proposals set title = 'changed' where id = 'pp1'; raise exception 'signed proposal edited';
  exception when raise_exception then if sqlerrm = 'signed proposal edited' then raise; end if; end $$;

-- An outsider can't see the company's proposals or price list.
select set_config('request.jwt.claim.sub', '33333333-3333-3333-3333-333333333333', false);
select 'outsider sees' as check, (select count(*) from proposals) proposals, (select count(*) from catalog_items) items;
select 'all proposal checks passed' as result;
