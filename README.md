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

**Logins and sync:** with Supabase settings, users sign in, create a company or join one from an
invite link, and see changes from teammates live. Without them, the app runs on one device with
sample data. See [docs/SETUP.md](docs/SETUP.md).

## Phase 2 (in progress)

- **Proposals:** line items from a price list or typed in, discount, tax and terms, numbered per
  company (#1001, #1002, ...). Send by text, email or copied link.
- **Customer page:** the customer opens the link without an account, sees the proposal, and
  signs with a finger. Signing marks the proposal accepted and the deal Won. A signed proposal
  is locked so it always matches what the customer signed.
- **Price list:** a starter roofing price list (per square, linear foot, each or job) that each
  company edits in Settings.

## Build plan phase 1: logins, roles and the safety net

- **10 roles** (Owner, Admin, Office manager, Sales manager, Salesperson, Production manager,
  Crew lead, Crew member, Bookkeeper, Subcontractor), enforced by the database. Crew and
  subcontractors never see prices.
- **Invites:** owners and admins invite people by email with a role; the link works once and
  expires in 7 days. Owners and admins change roles or remove people; there's always an owner.
- **Recycle bin:** deletes go to a bin for 90 days (owners and admins restore), then a nightly job
  removes them. Nobody can hard-delete customers, deals, appointments or proposals.
- **Signed proposals** are never deleted; an owner or admin can void one with a reason.
- **Change log:** every add, edit, delete, restore and void is recorded with who and when, shown as
  Activity on customers and deals. The log can't be edited.
- In the preview, Settings has a "Preview the app as" role switcher.

The full plan is in the build plan doc; next is phase 2 (customers, properties and the pipeline).

## Company setup, documents and calendars

- **Guided setup** for each new company: details, brand colors (color chart or hex code; the app recolors),
  logo and photos, documents, and calendar connections.
- **Documents:** upload contracts, work orders, product sheets and color charts, and attach them to proposals.
  Customers open them from their proposal link.
- **Calendars:** Google Calendar (kept up to date), an Apple Calendar subscribe link, and "Add to my calendar"
  on each appointment. Server steps: [docs/COMPANY_SETUP.md](docs/COMPANY_SETUP.md).

## On iPhone

- **Home screen app:** in Safari, Share > Add to Home Screen. It opens full screen with its own icon and name.
- **App Store app** (Capacitor): the same screens bundled into a real iPhone app, with notifications for
  new leads, jobs sold and jobs scheduled, and Delete my account. Codemagic builds it in the cloud
  (no Mac needed) and uploads it to App Store Connect. Every step: [docs/IPHONE.md](docs/IPHONE.md).

## Run it

```sh
npm install
npm run dev           # local dev server
npm run build         # production build in dist/
npm run build:single  # whole app as one HTML file in dist-single/ (for previews)
npm run icons         # remake every app icon from assets/icon.svg
npm run ios:sync      # build and copy into the iPhone project (needs Node 24)
```

## Layout

- `src/data/` types, sample data, the store (React context), and the Supabase data layer (`remote.ts`)
- `supabase/` database schema with security rules, and tests for them
- `src/pages/` one file per area: Dashboard, Deals, Proposals, CustomerProposal (public page), Catalog, Contacts, Calendar, Settings, Auth
- `src/components/` layout (top bar, bottom tabs, add button) and small UI pieces
- `src/router.ts` a small hash router, so the app works as a single static file
