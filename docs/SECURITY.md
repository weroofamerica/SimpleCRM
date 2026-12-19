# Security fixes (from Supabase's security check)

Supabase's **Advisors > Security Advisor** flagged three things on the live project. Two are fixed by
the database update `0008_security_hardening.sql`; one is a switch you turn on yourself.

## 1. Turn on the leaked password check (you, 2 minutes)

This stops people from signing up with a password that has shown up in a known data leak
(Supabase checks it against HaveIBeenPwned without sending the password itself).

1. In Supabase, open **Authentication** > **Providers** (newer screens: **Authentication > Sign In / Providers**).
2. Open **Email**.
3. Turn on **Prevent use of leaked passwords**. While you're there, set **Minimum password length** to at least `8`.
4. Press **Save**.

This needs the Pro plan, which SETUP.md already uses. Existing passwords keep working; the check
applies when someone signs up or changes their password.

## 2 and 3. Run the database update (5 minutes)

Run the updates your database doesn't have yet, **in order**, in **SQL Editor** (paste each whole file, press **Run**,
wait for "Success"). **Done on the live project on December 19** (0005 to 0009, plus the `project_url`
secret). For a new project, the list after `0004` is:

1. `0005_invite_signup.sql`
2. `0006_push_and_account_deletion.sql` (and the `project_url` step in [IPHONE.md](IPHONE.md), step 1)
3. `0007_company_setup_documents_calendars.sql`
4. `0008_security_hardening.sql`
5. `0009_advisor_followups.sql` (moves pg_net into the `extensions` schema and fixes one more
   function's search path, two warnings the advisor raised after 0006 and 0007)

What `0008` does:

- **Helper functions closed to people who aren't signed in.** The "what's my role", "am I a member",
  "am I an owner" and "can I do this" checks can no longer be called without a login. Signed-in people
  keep them, because the database's own access rules use them. Four stay open on purpose, each guarded
  by a long secret code in the link: the customer's proposal page (open, and accept or decline) and the
  invite page and sign-up a new teammate uses.
- **Every table rule is for signed-in people only**, so a request without a login gets nothing back.
- **Storage locks.** Each company's files live in a folder named with the company's id, and the rules
  check that folder against who's signed in:
  - Contracts, work orders, PDFs and photos (`company-files`, private): only the company's own team can
    open them (crew and subcontractors can't), and only owners, admins and office managers can upload or delete.
    Customers get a 10-minute link only to the documents on a proposal sent to them.
  - Logos (`branding`): only the company's owners and admins can upload, replace or delete, and only in
    their own company's folder. Logos are viewable by web address, because they appear on customers'
    proposal pages, but nobody can list another company's files.
- Three small internal functions get a fixed search path (another advisor warning).
- New functions added later aren't callable without a login unless a migration opens them on purpose.

## Check it worked

Open **Advisors > Security Advisor** and press **Rerun linter**. The "Leaked Password Protection" and
"Public Can Execute SECURITY DEFINER Function" warnings should be gone, except for the four public
functions above (`get_public_proposal`, `respond_to_proposal`, `get_invite`, `finish_invited_signup`),
which are meant to be public.

The "Signed-In Users Can Execute SECURITY DEFINER Function" notices are expected: those are the app's
actions (invite someone, void a proposal, and so on), and each one checks the person's role itself.
"RLS Enabled No Policy" is also expected on `email_secrets`, `push_devices`, `push_events`,
`calendar_feeds`, `calendar_sync_queue` and `google_calendar_tokens`: they hold passwords, sign-in
tokens and device codes, so nobody may read them directly; only the app's own checked functions and
the server can.
