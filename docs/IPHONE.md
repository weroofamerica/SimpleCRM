# SimpleCRM on iPhone

There are two ways to put SimpleCRM on an iPhone. You can use both.

| | Home screen app | App Store app |
|---|---|---|
| What it is | The website, saved to the home screen | A real iPhone app from the App Store |
| Cost | Free | $99 a year (Apple Developer Program) |
| Setup | 1 minute per phone | About 2 hours once, plus Apple's review |
| Notifications for new jobs | No | Yes |
| Updates | Instant, every time the website updates | A new build and an Apple review each time the screens change |

Before either one, finish [SETUP.md](SETUP.md) (Supabase and Vercel), so the app has a web address.

---

## Part 1: Home screen app (every phone, no Apple account)

1. On the iPhone, open **Safari** and go to your SimpleCRM web address (for example
   `https://simplecrm-xxxx.vercel.app`).
2. Sign in.
3. Tap the **Share** button (the square with an arrow pointing up).
4. Scroll down and tap **Add to Home Screen**. The name already says **SimpleCRM**. Tap **Add**.
5. Open it from the home screen. It opens full screen with no Safari bars, and has the SimpleCRM icon.

On Android: open the address in Chrome, tap **⋮**, then **Add to Home screen** (or **Install app**).

---

## Part 2: App Store app

You need a Windows PC, Mac or Chromebook with a web browser for these steps. Everything is done on
websites. **You don't need a Mac or Xcode**: Codemagic builds the app on its own Macs.

Have these ready:

- **An Apple Developer account** ($99/year). Sign up at
  [developer.apple.com/programs/enroll](https://developer.apple.com/programs/enroll). To have
  **Roofing America** shown as the seller instead of your own name, enroll as an **Organization**.
  That needs a free D-U-N-S number for the business and can take a week or two.
  Wait for Apple's "Welcome" email before step 2.
- **A free Codemagic account**: [codemagic.io](https://codemagic.io). The free plan includes 500 build
  minutes a month. One build takes about 15 minutes.

Where the steps say **Notepad**, any plain text app works (TextEdit on a Mac).

### Step 1: Update the database (Supabase, 10 minutes)

1. In Supabase, open **SQL Editor** > **New query**. Paste all of
   `supabase/migrations/0006_push_and_account_deletion.sql` and press **Run**. It should say "Success".
2. In a new query, paste this line. Replace the address with your **Project URL** (the same one as
   `VITE_SUPABASE_URL` in Vercel). Press **Run**.

   ```sql
   select vault.create_secret('https://YOUR-PROJECT.supabase.co', 'project_url');
   ```

   This tells the database where to send "a new job came in".
3. Open **Edge Functions** > **Deploy a new function** > **Via Editor**. Name it exactly `push`.
   Delete the sample code, paste all of `supabase/functions/push/index.ts`, and tap **Deploy function**.
4. Open the `push` function's **Details** (or **Settings**) and turn **Verify JWT** **OFF**. Save.
   (The database calls this function without a login. That's safe: all it can do is send
   notifications the database already recorded, and it sends each one once.)

### Step 2: Register the app with Apple (5 minutes)

1. Go to [developer.apple.com/account](https://developer.apple.com/account) and sign in.
2. Open **Certificates, Identifiers & Profiles** > **Identifiers**, then press the blue **+**.
3. Choose **App IDs** > **Continue** > **App** > **Continue**.
4. **Description**: `SimpleCRM`. **Bundle ID**: choose **Explicit** and type exactly
   `com.roofingamerica.simplecrm`
5. In the list of capabilities, tick **Push Notifications**. Press **Continue**, then **Register**.

### Step 3: Create the push notification key (5 minutes)

1. Still in **Certificates, Identifiers & Profiles**, open **Keys** and press the blue **+**.
2. **Key Name**: `SimpleCRM push`. Tick **Apple Push Notifications service (APNs)**.
   If it asks for an environment, choose **Sandbox & Production**. Press **Continue**, then **Register**.
3. Press **Download**. You get a file named like `AuthKey_AB12CD34EF.p8`. **Apple lets you download
   it only once.** Save it in your password manager or a safe folder.
4. Write down the **Key ID** shown on that page (10 letters and numbers, also in the file name).
5. Write down your **Team ID**: it's at the top right of the page, or under **Membership details**.
6. In Supabase, open **Edge Functions** > **Secrets** (sometimes under **Manage secrets**) and add these four:

   | Name | Value |
   |---|---|
   | `APNS_KEY_ID` | the Key ID from step 4 |
   | `APNS_TEAM_ID` | the Team ID from step 5 |
   | `APNS_PRIVATE_KEY` | open the `.p8` file in Notepad and copy **everything**, including the `-----BEGIN` and `-----END` lines |
   | `APNS_BUNDLE_ID` | `com.roofingamerica.simplecrm` |

### Step 4: Create the app in App Store Connect (5 minutes)

1. Go to [appstoreconnect.apple.com](https://appstoreconnect.apple.com) > **Apps** > the blue **+** > **New App**.
2. **Platforms**: iOS. **Name**: the name shown on the App Store. It must not be in use by any
   other app, so plain "SimpleCRM" is probably taken. Try something like `Roofing America CRM`.
   (The name under the icon on the phone stays **SimpleCRM**.)
3. **Primary language**: English (U.S.). **Bundle ID**: pick `SimpleCRM - com.roofingamerica.simplecrm`.
   **SKU**: `simplecrm`. **User Access**: Full Access. Press **Create**.

### Step 5: Let Codemagic upload apps for you (5 minutes)

1. In App Store Connect, open **Users and Access** > **Integrations** > **App Store Connect API**.
   If it asks, press **Request Access** and accept. It's usually approved right away.
2. Under **Team Keys**, press **+** (or **Generate API Key**). **Name**: `Codemagic`.
   **Access**: **App Manager**. Press **Generate**.
3. Press **Download API Key**. You get a file named like `AuthKey_XYZ987.p8`. **This one also
   downloads only once.** Keep it safe. (It's a different key from step 3.)
4. Write down the **Issuer ID** (at the top of the page) and this key's **Key ID**.

### Step 6: Set up Codemagic (20 minutes)

1. Sign up at [codemagic.io](https://codemagic.io) with **GitHub**, and allow it to see the
   `weroofamerica/SimpleCRM` repository.
2. Press **Add application** > **GitHub** > `SimpleCRM`. When asked for the project type, choose
   **Other** (or **Ionic Capacitor**). It finds the `codemagic.yaml` file in the repo.
3. **Connect the App Store key.** Open **Team settings** (or your **Personal account** settings) >
   **Team integrations** > **Developer Portal** > **Manage keys** > **Add key**:
   - **App Store Connect API key name**: type exactly `SimpleCRM`
   - **Issuer ID** and **Key ID**: from step 5
   - **API key**: upload the `.p8` file from step 5
   - Press **Save**.
4. **Make the signing certificate.** Still in Team settings, open **codemagic.yaml settings** >
   **Code signing identities** > **iOS certificates** > **Generate certificate**.
   Pick the `SimpleCRM` key, type **Apple Distribution**, reference name `SimpleCRM distribution`.
   Press **Create certificate**. If it offers a download and a password, save both in your password manager.
5. **Make the provisioning profile** (Apple's permission slip linking the app, the certificate and push).
   Back on [developer.apple.com/account](https://developer.apple.com/account) > **Profiles** > blue **+**:
   - Choose **App Store Connect** (under Distribution) > **Continue**
   - **App ID**: `SimpleCRM (com.roofingamerica.simplecrm)` > **Continue**
   - Pick the certificate Codemagic just made (type **Distribution**, the newest one) > **Continue**
   - **Name**: `SimpleCRM App Store` > **Generate**. (No need to download it.)
6. In Codemagic, **Code signing identities** > **iOS provisioning profiles** > **Fetch profiles**.
   Tick `SimpleCRM App Store` and press **Download selected**. Reference name: `SimpleCRM App Store`.
7. **Add the app's settings.** Open the SimpleCRM app in Codemagic > **Environment variables**.
   Add these three. For each, set **Group** to `simplecrm_web` (type it the first time), and tick **Secure**:

   | Name | Value |
   |---|---|
   | `VITE_SUPABASE_URL` | same as in Vercel |
   | `VITE_SUPABASE_ANON_KEY` | same as in Vercel |
   | `VITE_PUBLIC_APP_URL` | your Vercel web address, e.g. `https://simplecrm-xxxx.vercel.app` |

   The last one is the address customers and teammates open: proposal links, invite links and email
   confirmations sent from the iPhone app use it.

### Step 7: Build the app (15 minutes of waiting)

1. In Codemagic, open the SimpleCRM app and press **Start new build**.
2. **Branch**: `main`. **Workflow**: **iPhone app to App Store Connect**. Press **Start new build**.
3. Wait for the green check (about 15 minutes). If a step turns red, open it: the first lines in red
   say what's wrong. "Missing VITE_..." means step 6.7; "No matching profiles" means steps 6.4 to 6.6.
4. Apple then processes the upload for 10 to 30 minutes. You get an email when it's ready in **TestFlight**.

### Step 8: Try it on your iPhone (10 minutes)

1. On the iPhone, install **TestFlight** from the App Store.
2. In App Store Connect, open your app > **TestFlight** > **Internal Testing** > **+** to make a group
   (for example `Office`), and add yourself (and anyone else on your App Store Connect team).
3. Open the TestFlight email on the iPhone (or the TestFlight app) and tap **Install**.
4. Open SimpleCRM and sign in. On the home screen, tap **Turn on** under "Get notified about new jobs",
   then **Allow**.
5. Ask a teammate to add a new lead from their phone. Within a few seconds you get
   **"New lead"** with the job and customer name. Tap it: the app opens that deal.

You get a notification when someone else (not you) adds a lead, marks a deal **Won** (or a customer
signs a proposal), or puts a **Job** on the calendar. Each person turns it on or off on their phone in
**Settings > Notifications**. Crew and subcontractors don't get these yet; that comes with job assignments.

### Step 9: Send it to Apple for review (1 hour, then 1 to 3 days)

In App Store Connect, open your app, choose the version on the left (**1.0 Prepare for Submission**), and fill in:

1. **Screenshots**: Apple needs at least 3 for the 6.9-inch iPhone size. On a recent iPhone
   (Pro Max or Plus), open the TestFlight app and press the **side button and volume up** together on the
   Home, Deals and a proposal. Drag them into the iPhone screenshot box.
2. **Description** (for example: "SimpleCRM keeps a roofing company's leads, proposals, customer
   signatures and job schedule on every phone, and notifies the team the moment a new lead or job comes in."),
   **Keywords** (`roofing,crm,contractor,leads,proposals`), **Support URL** (your website).
3. **Privacy Policy URL**: required. A page on your website saying what the app keeps (team members'
   names and emails, and your customers' names, phone numbers, addresses and proposals), that it's used
   only to run your business, never sold, and how to ask for deletion. Accounts can be deleted in the app
   under **Settings > Delete my account**.
4. **App Privacy** (left menu): press **Get Started**. Choose **Yes, we collect data**, then tick
   **Contact Info** (name, email address, phone number, physical address) and **User Content** (other user content).
   For each: used for **App Functionality**, **linked to the user**, **not used for tracking**.
5. **Category**: Business. **Age rating**: answer **None** to every question. **Price**: Free (on the **Pricing and Availability** page).
6. **App Review Information**: this matters most. Apple must be able to sign in:
   - Create a demo login: in SimpleCRM, **Settings > Team**, invite an email address you can open (for
     example a spare Gmail) as **Salesperson**. Open the invite on that address, set a password, and add
     a few sample customers and deals. Leave this login active while Apple reviews every version.
   - Enter that email and password under **Sign-in information**.
   - **Notes**: "SimpleCRM is the CRM our roofing company's staff use in the field. Sign in with the demo
     account. Native features: push notifications when a new lead, sold job or scheduled job comes in
     (Settings > Notifications), and in-app account deletion (Settings > Delete my account)."
7. Under **Build**, press **+** and pick the build Codemagic uploaded.
8. Press **Add for Review**, then **Submit to App Review**. Apple usually answers in 1 to 3 days.

**If Apple says the app is only for one company** (guideline 3.2), reply that you'd like it released
as an **Unlisted app**, or switch **Pricing and Availability** to **Private distribution** for your
company through Apple Business Manager. Your team installs it the same way; it just isn't in App Store search.

### Updating the iPhone app later

The App Store app carries its screens inside it, so changes to the website don't reach it by themselves.
For a new version:

1. In App Store Connect, press **+** next to **iOS App** and type the new version (for example `1.1`).
2. In Codemagic, press **Start new build** (build numbers go up automatically).
3. Pick the new build in App Store Connect and press **Submit to App Review**.

Database and server changes (Supabase) reach the iPhone app right away, without a new build.

---

## For developers

- `capacitor.config.ts`: app ID `com.roofingamerica.simplecrm`, name, and the `dist` folder bundled into the app.
- `ios/`: the Xcode project. It's committed with the changes the app needs: push hooks in
  `AppDelegate.swift`, `App.entitlements` (push), iPhone-only portrait layout, no export-compliance
  question, and the app icon. `npx cap sync ios` copies the web build in; it needs Node 24.
- `codemagic.yaml`: the cloud build (Node 24, latest Xcode, App Store signing, upload to TestFlight).
- `assets/icon.svg` is the one icon source. `npm run icons` remakes every size for the web app
  (`public/icons`) and the iPhone app (no transparency, as Apple requires).
- Notifications: `src/native/push.ts` (permission, saving the phone, opening a tapped notification),
  `src/pages/Notifications.tsx` (Home card, Settings switch, Delete my account),
  `supabase/migrations/0006_push_and_account_deletion.sql` (what's sent and to whom) and
  `supabase/functions/push` (sends through Apple).
- Tests: `supabase/tests/push.sql` (run by `supabase/tests/run.sh`), and `e2e/iphone-push-mock.mjs`, which
  runs the app in Chrome posing as the iPhone app against a stand-in server.
