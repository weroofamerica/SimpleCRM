-- Phase 2: price list (catalog) and proposals with a customer link and e-signature.

alter table public.organizations
  add column default_tax_rate numeric(6, 3) not null default 0 check (default_tax_rate >= 0),
  add column proposal_terms text not null default
    'A 30% deposit is due when this proposal is accepted, and the balance is due when the work is complete. Prices are good for 30 days.',
  add column next_proposal_number integer not null default 1001;

create table public.catalog_items (
  id text primary key,
  org_id uuid not null references public.organizations on delete cascade,
  name text not null,
  category text not null default 'Other',
  unit text not null default 'each',
  unit_price numeric(12, 2) not null default 0,
  description text,
  updated_at timestamptz not null default now()
);
create index on public.catalog_items (org_id);

create table public.proposals (
  id text primary key,
  org_id uuid not null references public.organizations on delete cascade,
  deal_id text not null references public.deals on delete cascade,
  number integer,
  title text not null,
  status text not null default 'draft' check (status in ('draft', 'sent', 'viewed', 'accepted', 'declined')),
  -- [{id, description, qty, unit, unitPrice}]
  lines jsonb not null default '[]' check (jsonb_typeof(lines) = 'array'),
  tax_rate numeric(6, 3) not null default 0 check (tax_rate >= 0),
  discount numeric(12, 2) not null default 0 check (discount >= 0),
  terms text,
  public_token text not null unique check (length(public_token) >= 20),
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  viewed_at timestamptz,
  accepted_at timestamptz,
  declined_at timestamptz,
  signer_name text,
  signature text,
  updated_at timestamptz not null default now(),
  unique (org_id, number)
);
create index on public.proposals (org_id);
create index on public.proposals (deal_id);

create trigger catalog_touch before update on public.catalog_items for each row execute function public.touch_updated_at();
create trigger proposals_touch before update on public.proposals for each row execute function public.touch_updated_at();

-- Number proposals per company: 1001, 1002, ...
create function public.assign_proposal_number() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.number is null then
    update organizations set next_proposal_number = next_proposal_number + 1
      where id = new.org_id returning next_proposal_number - 1 into new.number;
  end if;
  return new;
end $$;
create trigger proposals_number before insert on public.proposals for each row execute function public.assign_proposal_number();

-- A signed or declined proposal can't be changed by staff (only deleted), so the customer's signature always matches what they saw.
create function public.lock_answered_proposal() returns trigger language plpgsql as $$
begin
  if old.status in ('accepted', 'declined') and current_setting('simplecrm.customer_response', true) is distinct from 'on' then
    raise exception 'This proposal was already % by the customer and can no longer be changed', old.status;
  end if;
  return new;
end $$;
create trigger proposals_lock before update on public.proposals for each row execute function public.lock_answered_proposal();

alter table public.catalog_items enable row level security;
alter table public.proposals enable row level security;
create policy "company rows" on public.catalog_items for all using (is_member(org_id)) with check (is_member(org_id));
create policy "company rows" on public.proposals for all using (is_member(org_id)) with check (is_member(org_id));

-- Customers are not signed in. They reach their proposal only through its secret link,
-- via these functions, which return or change that single proposal and nothing else.
create function public.get_public_proposal(token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare p proposals; result jsonb;
begin
  select * into p from proposals where public_token = token and status <> 'draft';
  if not found then return null; end if;
  if p.status = 'sent' then
    perform set_config('simplecrm.customer_response', 'on', true);
    update proposals set status = 'viewed', viewed_at = now() where id = p.id returning * into p;
  end if;
  select jsonb_build_object(
    'number', p.number, 'title', p.title, 'status', p.status, 'lines', p.lines,
    'taxRate', p.tax_rate, 'discount', p.discount, 'terms', p.terms,
    'sentAt', p.sent_at, 'acceptedAt', p.accepted_at, 'declinedAt', p.declined_at,
    'signerName', p.signer_name, 'signature', p.signature,
    'companyName', o.name, 'customerName', c.name, 'jobAddress', coalesce(d.address, c.address)
  ) into result
  from deals d join contacts c on c.id = d.contact_id join organizations o on o.id = p.org_id
  where d.id = p.deal_id;
  return result;
end $$;

create function public.respond_to_proposal(token text, accept boolean, signer text default null, sig text default null)
returns text
language plpgsql security definer set search_path = public as $$
declare p proposals;
begin
  select * into p from proposals where public_token = token and status in ('sent', 'viewed') for update;
  if not found then raise exception 'This proposal is not open for a response'; end if;
  perform set_config('simplecrm.customer_response', 'on', true);
  if accept then
    if coalesce(trim(signer), '') = '' or coalesce(sig, '') not like 'data:image/png;base64,%' or length(sig) > 300000 then
      raise exception 'A name and signature are required to accept';
    end if;
    update proposals set status = 'accepted', accepted_at = now(), signer_name = trim(signer), signature = sig where id = p.id;
    update deals set stage = 'won', stage_changed_at = now() where id = p.deal_id and stage <> 'won';
    return 'accepted';
  end if;
  update proposals set status = 'declined', declined_at = now() where id = p.id;
  return 'declined';
end $$;

revoke all on function public.get_public_proposal(text) from public;
revoke all on function public.respond_to_proposal(text, boolean, text, text) from public;
grant execute on function public.get_public_proposal(text) to anon, authenticated;
grant execute on function public.respond_to_proposal(text, boolean, text, text) to anon, authenticated;
revoke all on function public.assign_proposal_number() from public, anon, authenticated;

alter publication supabase_realtime add table public.catalog_items, public.proposals;
