# Putting SimpleCRM online

These steps take about 30 minutes. You do them once. After that, everyone on the team signs in
from their phone and sees the same data, and changes show up on other phones within a second or two.

Without these steps the app runs on one device with sample data (that's the preview).

You'll create two accounts: **Supabase** (the database, logins and file storage) and **Vercel**
(the web address the app lives at). Both are in your company's name.

## 1. Create the database (Supabase)

1. Go to [supabase.com](https://supabase.com) and sign up.
2. Create an organization, then pick the **Pro** plan ($25/month). The free plan pauses projects
   after a week without use, which isn't OK for a business app.
3. Create a new project. Name it `simplecrm`. Pick the region closest to you (for Kentucky,
   **East US (North Virginia)**). Save the database password in your password manager.
4. In the project, open **SQL Editor**. Run each file from the
   [`supabase/migrations`](../supabase/migrations) folder, in order: open the file on GitHub,
   copy all of it, paste it into a new query, press **Run**, and wait for "Success". Then the next one.
   1. `0001_init.sql`
   2. `0002_proposals.sql`
   3. `0003_roles_bin_log.sql`
   4. `0005_invite_signup.sql` (lets invited people sign up without a confirmation email)

   `0004` comes in step 5 below, `0006` with the iPhone app ([IPHONE.md](IPHONE.md)), and `0007`
   with company setup, documents and calendars ([COMPANY_SETUP.md](COMPANY_SETUP.md)). Run `0008` last
   (security fixes), and turn on the leaked password check: [SECURITY.md](SECURITY.md).
   If your database is already set up, run any of these you haven't run yet.
5. Check that the nightly recycle-bin cleanup is scheduled. In SQL Editor, run:
   `select jobname, schedule from cron.job;`
   You should see `simplecrm-purge-recycle-bin`. If you get an error instead, open
   **Database > Extensions**, turn on **pg_cron**, and run the last block of `0003_roles_bin_log.sql`
   (it starts with `-- Empty the recycle bin`) again.

## 2. Put the app online (Vercel)

1. Go to [vercel.com](https://vercel.com) and sign up with your GitHub account.
2. Choose **Add New > Project** and import the GitHub repo `weroofamerica/SimpleCRM`.
3. Before deploying, open **Environment Variables** and add these two, copied from Supabase
   (**Project Settings > API**):
   - `VITE_SUPABASE_URL`: the **Project URL**
   - `VITE_SUPABASE_ANON_KEY`: the **anon public** key

   The anon key is meant to be public; the database rules are what protect the data.
   **Never** use the `service_role` key anywhere in the app.
4. Press **Deploy**. When it finishes, Vercel shows the app's web address, something like
   `https://simplecrm-xxxx.vercel.app`. Copy it.
5. Vercel's free plan is for personal projects, so switch the team to **Pro** ($20/month)
   under **Settings > Billing** before your team relies on it.

## 3. Connect the two

In Supabase, open **Authentication > URL Configuration**:

1. Set **Site URL** to the Vercel web address from step 2.
2. Under **Redirect URLs**, add the same address followed by `/**`
   (for example `https://simplecrm-xxxx.vercel.app/**`). This lets sign-up, password-reset and
   invite links come back to the app.

## 4. Sign in and set up the company

1. On your phone, open the web address. Choose **Create an account** with your email and a password.
2. Supabase emails you a confirmation link. Open it on the same phone.
3. Enter the company name. You're the **Owner**. The guided setup walks you through your company details,
   colors, logo, documents and calendars (any step can be skipped). Your price list starts with 11 roofing items to edit.
   For documents and calendars to work, do the steps in [COMPANY_SETUP.md](COMPANY_SETUP.md).
4. To put the app on your home screen: in Safari, tap **Share > Add to Home Screen**
   (on Android Chrome, **⋮ > Add to Home screen**). It opens full screen with the SimpleCRM icon.
   For the App Store app with notifications for new jobs, see [IPHONE.md](IPHONE.md).

## 5. Send email from your own address

Invites (and later customer emails) send automatically from your own email, and every message is
saved on the person's profile. One-time setup:

1. **Add the email tables.** Supabase > **SQL Editor** > **New query**. Paste all of
   `supabase/migrations/0004_email_messages.sql` and tap **Run**. It should say "Success".
2. **Add the email sender.** Supabase > **Edge Functions** > **Deploy a new function** > **Via Editor**.
   Name it exactly `send-email`. Delete the sample code, paste all of
   `supabase/functions/send-email/index.ts`, and tap **Deploy function**. Leave "Verify JWT" on.
3. **Connect your Gmail.** In SimpleCRM open **Settings > Email** and follow the 3 steps on screen
   (turn on 2-Step Verification, create a Google app password named SimpleCRM, paste it).
   SimpleCRM sends you a test email. Check that it arrived.

## 6. Invite your team

1. Open **Settings > Team**. Enter the person's email, pick their role, and tap **Send invite**.
   The email goes out from your address. If it fails, the reason shows and **Email it again** retries.
2. They open the link on their phone, create an account with that same email, confirm it, and tap
   **Join**. They show up under **People**, where you can change their role or remove them.
3. Tap anyone's email to open their profile: every email sent to them is listed with the date,
   who sent it, and the full message. Nobody can edit or delete that record.

Supabase's built-in email sender (sign-up confirmations and password resets) is for small volumes:
a few emails an hour. That's fine for setting up a team.

## The "done" test for phase 1

- You and a test teammate sign in on two phones and see the same customers.
- A teammate with the **Crew member** role sees no prices, customers or deals, only "Your jobs".
- Delete a deal, then find it in **Settings > Recycle bin** and restore it.

## For developers

```sh
cp .env.example .env.local   # paste the URL and anon key into it
npm install
npm run dev
```

- `supabase/tests/run.sh` builds the schema on a throwaway local Postgres 16 and checks the rules:
  outsiders see nothing; each role sees and changes only what it should; invites work once, for the
  right email, before they expire; deletes go to the recycle bin and come back together; signed
  proposals can only be voided; the 90-day purge; and the change log can't be edited.
- `e2e/proposal-signing.mjs` and `e2e/phase1-roles-bin.mjs` drive the on-device build in headless
  Chrome: signing a proposal, the change log, the recycle bin, voiding, and each role's view.
