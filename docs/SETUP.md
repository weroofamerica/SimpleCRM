# Setting up SimpleCRM with logins and sync

Without these steps the app runs on one device with sample data. With them, everyone on the
team signs in and sees the same data, and changes show up on other phones within a second or two.

## 1. Create the database (Supabase, free to start)

1. Go to [supabase.com](https://supabase.com), sign up, and create a new project.
   Pick the region closest to you (for Kentucky, East US). Save the database password somewhere safe.
2. In the project, open **SQL Editor**, paste the whole of
   [`supabase/migrations/0001_init.sql`](../supabase/migrations/0001_init.sql), and press **Run**.
3. Open **Authentication > URL Configuration** and set **Site URL** to where the app will live
   (for example `https://simplecrm.vercel.app`). Password-reset and confirmation emails link there.
4. Open **Project Settings > API** and copy the **Project URL** and the **anon public** key.
   The anon key is meant to be public; the security rules in the SQL file are what protect the data.
   Never put the **service_role** key in the app.

## 2. Run it

```sh
cp .env.example .env.local   # paste the URL and anon key into it
npm install
npm run dev
```

## 3. Put it online (Vercel, free to start)

1. At [vercel.com](https://vercel.com), import the GitHub repo `weroofamerica/simplecrm`.
2. Add the environment variables `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`.
3. Deploy. On a phone, open the site and use **Share > Add to Home Screen** so it opens like an app.

## How the team works

- The first person to sign up creates the company and becomes its owner.
- Everyone else creates an account and enters the company's **join code**, shown in Settings.
- Each company only ever sees its own data. This is enforced by the database
  (row-level security), not just by the app.

## Checking the database rules

`supabase/tests/run.sh` builds the schema on a local Postgres 16 and checks that outsiders
see nothing, teammates see everything, and deletes clean up related records.
