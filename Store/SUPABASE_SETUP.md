# Sari-Sari Store POS — Supabase Setup

## 1. Run the SQL
Open Supabase -> SQL Editor and run `supabase/setup.sql` once.

## 2. Add the Publishable key
Open `js/supabase-client.js` and replace:

`PASTE_YOUR_SUPABASE_PUBLISHABLE_KEY_HERE`

with the **Publishable key** shown by your Supabase project's Connect/API settings.

Never use a `service_role` or `sb_secret_...` key in this file.

## 3. Create authorized accounts
In Supabase:

**Authentication -> Users -> Add user**

Create the people who are allowed to use the inventory.

The SQL trigger automatically creates a profile for each Auth user.

The first account should be changed to `Administrator` in:

**Table Editor -> profiles**

Other users can stay `Cashier` unless you want them to be administrators.

## 4. Make it invite-only
In Authentication settings, disable **Allow new users to sign up**. The login page in this project has no public sign-up form.

## 5. GitHub Pages
Upload the updated project to the same GitHub repository. GitHub Pages continues to host the website; Supabase is now the shared database/authentication layer.

## 6. Existing local data
On the first authenticated login, if the remote `pos_documents` table is empty, the adapter automatically migrates the old `sarisari_pos_data` localStorage data from that browser, except the old local `users` list. Passwords are not migrated; Supabase Auth owns passwords.

## 7. Important security note
The browser contains only the Supabase Publishable key. That is expected. Security comes from Supabase Auth + Row Level Security. Never put a service-role/secret key in the GitHub Pages files.
