# Company setup, documents and calendars

This update adds:

- **Guided setup** for each new company: company name and details, brand colors (from a color
  chart or a hex code, and the whole app changes to match), logo and photos, company documents,
  and calendar connections. Every step can be skipped and done later in **Settings**.
- **Company documents:** contracts, work orders, product sheets, warranties, color charts and photos,
  up to 25 MB each. Owners, admins and office managers upload them in **Settings > Documents**.
- **Documents on proposals:** in a proposal, tick the documents to send with it (for example the
  brochure for a roofing style, or a shingle color chart). The customer opens them from their proposal link.
  Documents on a signed proposal can't be deleted, so the signed copy always has them.
- **Google Calendar:** every appointment is added to a company Google calendar and kept up to date
  (changed and deleted appointments too).
- **Apple Calendar:** each person gets a private subscribe link, so the iPhone's Calendar app shows the
  schedule and updates by itself. On any appointment, **Add to my calendar** adds just that one.

Your customers' proposal pages also show your logo, colors, phone, website and license number.

The steps below are for you (or whoever runs the Supabase project). They take about 30 minutes.
**Where the steps say "your Project URL"** it's the same address as `VITE_SUPABASE_URL` in Vercel,
like `https://abcdefgh.supabase.co`.

---

## Part 1: Update the database (Supabase, 5 minutes)

1. In Supabase, open **SQL Editor** > **New query**. Paste all of
   `supabase/migrations/0007_company_setup_documents_calendars.sql` and press **Run**.
   It should say "Success". (Run `0005` and `0006` first if you haven't; `0006` is in [IPHONE.md](IPHONE.md), step 1.)
   Then run `0008_security_hardening.sql` the same way: it locks down storage and helper functions
   ([SECURITY.md](SECURITY.md)).
2. Check that the database knows its own address. In a new query, run:

   ```sql
   select name from vault.decrypted_secrets where name = 'project_url';
   ```

   - If you see one row, go on to step 3.
   - If you see no rows, run this line with your Project URL in it:
     `select vault.create_secret('https://YOUR-PROJECT.supabase.co', 'project_url');`
3. Check the retry timer. Run `select jobname from cron.job;`. You should see
   `simplecrm-calendar-sync-retry` in the list. (If not, open **Database > Extensions**, turn on
   **pg_cron**, and run the 0007 file again.)
4. Open **Storage**. You should see two new buckets: `company-files` (private: only your team can open
   these, and customers only through a proposal) and `branding` (public: logos).

Existing companies are treated as already set up, so they don't see the guided setup. To walk
through it anyway, open **Settings > Guided setup**.

## Part 2: Add the two new server functions (Supabase, 10 minutes)

Do this twice: once for `calendar`, once for `files`.

1. In Supabase, open **Edge Functions** > **Deploy a new function** > **Via Editor**.
2. Name it exactly `calendar`. Delete the sample code, paste all of
   `supabase/functions/calendar/index.ts`, and tap **Deploy function**.
3. Open the function's **Details** (or **Settings**), turn **Verify JWT** **OFF**, and save.
   (Calendar apps and Google can't log in. The function checks who's asking itself: the subscribe links
   use a long private code, and connecting Google needs a signed-in owner or admin.)
4. Repeat steps 1 to 3 with the name `files` and the file `supabase/functions/files/index.ts`.
   (This is how customers open the documents on their proposal. It only works for documents that are on
   a proposal that was sent to them, and each link lasts 10 minutes.)
5. Open **Edge Functions > Secrets** (or **Project Settings > Edge Functions**) and add:
   - `APP_URL` = your app's web address, like `https://simplecrm-xxxx.vercel.app` (where people land after
     connecting Google).

After this, the Apple Calendar subscribe links and "Add to my calendar" work. Google Calendar needs Part 3.

## Part 3: Set up Google Calendar (Google Cloud, 15 minutes, once)

This makes the **Connect Google Calendar** button work for every company on your app. You do it once;
each company then connects its own Google account with one tap.

1. Go to [console.cloud.google.com](https://console.cloud.google.com) and sign in with a Google account
   that will own the app setup (a company account is best, not a personal one).
2. At the top, click the project picker > **New project**. Name it `SimpleCRM` > **Create**. Make sure the
   new project is selected at the top.
3. Turn on the Calendar API: in the search bar type **Google Calendar API**, open it, and click **Enable**.
4. Set up the sign-in screen people will see: open **APIs & Services > OAuth consent screen**
   (newer screens call it **Google Auth Platform > Branding**). Click **Get started**.
   - App name: `SimpleCRM`. User support email: yours.
   - Audience: **External**.
   - Contact email: yours. Agree to the policy > **Create**.
5. Open **Data Access** (or **Scopes**) > **Add or remove scopes**. Paste
   `https://www.googleapis.com/auth/calendar.app.created` into "Manually add scopes", click
   **Add to table** > **Update** > **Save**. Also tick `openid` and `.../auth/userinfo.email`.
   (The first one lets SimpleCRM create its own calendar and manage only that calendar. It can't read
   anyone's other calendars.)
6. Open **Audience** and click **Publish app** > **Confirm**, so it's "In production".
   **Don't skip this.** While it says "Testing", Google disconnects everyone after 7 days.
   Google may say the app needs verification. You can still use it: until it's verified, people see a
   "Google hasn't verified this app" screen when they connect, and they click **Advanced > Go to SimpleCRM**.
   To remove that screen, follow Google's verification steps (it asks for your website and privacy policy).
7. Open **Clients** (or **Credentials > Create credentials > OAuth client ID**) > **Create client**.
   - Application type: **Web application**. Name: `SimpleCRM`.
   - Under **Authorized redirect URIs** click **Add URI** and paste your Project URL followed by
     `/functions/v1/calendar/google/callback`, like
     `https://abcdefgh.supabase.co/functions/v1/calendar/google/callback`
   - Click **Create**. Copy the **Client ID** and **Client secret** into Notepad.
8. Back in Supabase, **Edge Functions > Secrets**, add:
   - `GOOGLE_CLIENT_ID` = the Client ID
   - `GOOGLE_CLIENT_SECRET` = the Client secret

   Keep the secret private: never put it in Vercel, Codemagic or the app.

**Test it:** in the app, open **Settings > Calendars > Connect Google Calendar**, sign in to Google and
allow access. You come back to the app with "Google Calendar is connected", and a new calendar called
"*Your company* (SimpleCRM)" appears in Google Calendar with your appointments. Change an appointment's
time in SimpleCRM; within a minute it moves in Google Calendar too.

## Part 4: Use it on the iPhone

**Apple Calendar (each person, 1 minute):**

1. In SimpleCRM on the iPhone, open **Settings > Calendars** and tap **Subscribe on this iPhone**.
2. The iPhone asks "Subscribe to this calendar?". Tap **Subscribe**, then **Done**.
3. To make it update more often: iPhone **Settings > Apps > Calendar > Calendar Accounts > Fetch New Data**,
   and set **Fetch** to **Every 15 minutes**. (iPhones refresh subscribed calendars on their own schedule;
   this is the fastest.)

The link is private to that person. If it's ever shared by mistake, tap **Make a new link**: the old one stops working.

**App Store app:** the "Add to my calendar" button in the iPhone app opens the phone's own New Event screen,
filled in. That needs a new build: in Codemagic, press **Start new build** (see [IPHONE.md](IPHONE.md),
step 9, "Updating the app"). The home screen (web) version works now with no new build.

In the App Store app, **Connect Google Calendar** opens Safari to sign in (Google doesn't allow its sign-in
inside apps). After allowing access, switch back to SimpleCRM.

---

## If something doesn't work

- **"The calendar connection isn't set up on the server yet"**: the `calendar` function isn't deployed
  (Part 2), or its name isn't exactly `calendar`.
- **"Google Calendar isn't set up on the server yet"**: add `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` (Part 3, step 8).
- **Google says "redirect_uri_mismatch"**: the redirect URI in Part 3, step 7 must match exactly, with
  `https://`, your Project URL, and `/functions/v1/calendar/google/callback`.
- **Google Calendar stopped updating after a week**: the app is still in "Testing". Do Part 3, step 6,
  then connect again in **Settings > Calendars**.
- **Appointments aren't showing in Google**: Settings > Calendars shows the last problem, if any. Tap
  **Copy everything again**. Failed updates are tried again every 10 minutes, up to 8 times.
- **A customer can't open a document**: the `files` function needs Verify JWT **off** (Part 2, step 3).
- **Upload fails**: files must be 25 MB or less (logos 5 MB). For a big PDF, save a smaller copy.

## Who can do what

| | Owner, admin | Office manager | Sales, production, bookkeeper | Crew, subcontractor |
|---|---|---|---|---|
| Guided setup, company details, colors, logo | Yes | No | No | No |
| Upload, rename, delete documents | Yes | Yes | No | No |
| See documents, attach them to proposals | Yes | Yes | Yes (salespeople attach) | No |
| Connect or disconnect Google Calendar | Yes | No | No | No |
| Own Apple Calendar subscribe link | Yes | Yes | Yes | No |
