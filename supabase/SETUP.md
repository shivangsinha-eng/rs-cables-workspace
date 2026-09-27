# Supabase setup — RS Cables

One-time setup (~10 minutes). Everything here happens on supabase.com; nothing to install.

## 1. Create the project

1. Go to [supabase.com](https://supabase.com) → sign in → **New project**.
2. Name: `rs-cables` · pick a region close to Bengaluru (`ap-south-1` Mumbai) · set a DB
   password (store it somewhere safe) · Free tier is fine.

## 2. Load the schema

1. Open **SQL Editor** → **New query**.
2. Paste the entire contents of [`schema.sql`](schema.sql) → **Run**. It creates all tables,
   enums, triggers, RLS policies and the demo catalogue. Re-running is safe (idempotent).

## 3. Create the team as auth users

Supabase auth replaces the app's local password check — same three accounts:

1. Go to **Authentication → Users → Add user → Create new user**.
2. For each account, set email + password and put the role/name in **Auto Confirm User**,
   then in the user's **Raw user meta data** JSON add `role` and `name` (the DB trigger
   reads these to build the profile row):

| email | password (demo) | raw_user_meta_data |
|---|---|---|
| `shweta@rscables.in` | `rs2026` | `{"role": "Sales Executive", "name": "Shweta Nair"}` |
| `gaurav@rscables.in` | `rs2026` | `{"role": "Approver", "name": "Gaurav Sharma"}` |
| `ravi@rscables.in` | `rs2026` | `{"role": "Viewer", "name": "Ravi Kumar"}` |

> Production: use real passwords and have each person change them; the role in metadata is
> what grants access, so only Approvers should be able to edit users (enforced by RLS on
> `user_profiles`).

## 4. Hand me these three values

From **Project Settings → API**:

| value | where | used for |
|---|---|---|
| **Project URL** | Project Settings → API → Project URL | all client calls |
| **anon public key** | Project Settings → API → Project API keys → `anon` | browser access under RLS |
| **service_role key** | same list → `service_role` (secret) | **only** for seeding/admin, never shipped to the browser |

Paste the URL + anon key when asked and I'll wire the app to it. Never commit the
service_role key anywhere in this repo.

## 5. What the RLS enforces (server-side mirror of the app rules)

- **Viewer** — SELECT on everything, zero writes (even via a tampered client).
- **Sales Executive** — full CRUD on products, vendors, intake, RFQs, lines, movements,
  audit/approval trail; **cannot** change workspace settings.
- **Approver** — everything, including settings and user management.
- Unauthenticated requests see nothing.

## 6. Storage of secrets in this repo

`.env` files are git-ignored; the single-file build receives only the URL + anon key
(safe to expose — RLS is the security boundary). After wiring, the app keeps working
offline against localStorage and syncs when Supabase is reachable.
