# SimpleCRM

An all-in-one CRM for roofing contractors, built to replace DripJobs for Roofing America.
It is phone-first: every screen is designed to be used one-handed from a truck or a roof.

## Phase 1 (this version)

- **Dashboard home screen:** open pipeline value, sales this month, new leads, win rate,
  today's appointments, proposals waiting for a follow-up, and pipeline value by stage.
- **Deals pipeline:** stages (New lead, Inspection, Proposal draft, Proposal sent, Won, Lost),
  deal cards with Call and Map buttons, lead source, time in stage and value.
  A new lead and its customer are created on one screen.
- **Contacts and businesses** with tags, lead sources, notes, and Call, Text, Map and Email buttons.
- **Calendar** with a two-week day strip and an agenda of inspections, estimates, jobs and follow-ups.
- **Settings:** company name, contact tags and lead sources.

**Logins and sync:** with Supabase settings, users sign in, create or join a company with a
join code, and see changes from teammates live. Without them, the app runs on one device with
sample data. See [docs/SETUP.md](docs/SETUP.md).

## Phase 2 (in progress)

- **Proposals:** line items from a price list or typed in, discount, tax and terms, numbered per
  company (#1001, #1002, ...). Send by text, email or copied link.
- **Customer page:** the customer opens the link without an account, sees the proposal, and
  signs with a finger. Signing marks the proposal accepted and the deal Won. A signed proposal
  is locked so it always matches what the customer signed.
- **Price list:** a starter roofing price list (per square, linear foot, each or job) that each
  company edits in Settings.

Next: invoices, Stripe payments, QuickBooks, and subscription billing for selling SimpleCRM.

## Run it

```sh
npm install
npm run dev           # local dev server
npm run build         # production build in dist/
npm run build:single  # whole app as one HTML file in dist-single/ (for previews)
```

## Layout

- `src/data/` types, sample data, the store (React context), and the Supabase data layer (`remote.ts`)
- `supabase/` database schema with security rules, and tests for them
- `src/pages/` one file per area: Dashboard, Deals, Proposals, CustomerProposal (public page), Catalog, Contacts, Calendar, Settings, Auth
- `src/components/` layout (top bar, bottom tabs, add button) and small UI pieces
- `src/router.ts` a small hash router, so the app works as a single static file
