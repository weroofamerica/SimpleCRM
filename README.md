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

Data is stored in the browser (localStorage) for now. A server with accounts and sync across
devices is the next step, before phase 2 (proposals, invoices, Stripe and QuickBooks).

## Run it

```sh
npm install
npm run dev           # local dev server
npm run build         # production build in dist/
npm run build:single  # whole app as one HTML file in dist-single/ (for previews)
```

## Layout

- `src/data/` types, sample data and the store (React context + localStorage)
- `src/pages/` one file per area: Dashboard, Deals, Contacts, Calendar, Settings
- `src/components/` layout (top bar, bottom tabs, add button) and small UI pieces
- `src/router.ts` a small hash router, so the app works as a single static file
