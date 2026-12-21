# OpportunityVault

Your personal library for career opportunities. React + TypeScript + Vite + Supabase.

## Run locally

Requirements: Node.js 20.19+ or 22.12+, npm.

```bash
npm install
npm run dev
```

Open http://localhost:5173.

## Configure Supabase cloud sync

1. In Supabase, open SQL Editor and run `supabase/schema.sql`.
2. Copy `.env.example` to `.env` (do not put credentials in `.env.example`).
3. Add your Supabase Project URL and public anon/publishable key to `.env`:

```env
VITE_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR_PUBLIC_ANON_OR_PUBLISHABLE_KEY
```

4. Stop and restart Vite (`Ctrl+C`, then `npm run dev`).
5. Click the avatar in the top-right and create an account or sign in.

Use only the public anon/publishable key in this browser app. Never use the `service_role` key. `.env` is excluded by `.gitignore`.

If Supabase is configured, the app starts with an empty cloud library rather than mixing sample records into your account. If Supabase is not configured, it runs in local preview mode using browser localStorage.

## Deploy to GitHub Pages (automatic on every push)

The workflow in `.github/workflows/deploy.yml` builds the app and publishes it to GitHub Pages whenever you push to `main`.

One-time setup in the GitHub repository:

1. **Settings > Pages > Build and deployment > Source: GitHub Actions.**
2. **Settings > Secrets and variables > Actions > New repository secret.** Add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (the same public values as in your local `.env`). Without them the live site runs in local preview mode.
3. In Supabase, open **Authentication > URL Configuration** and set **Site URL** to your Pages address (for example `https://USERNAME.github.io/opportunityvault/`). Add the same address, and `http://localhost:5173`, to **Redirect URLs**, so confirmation emails link to the live site.
4. Push to `main`. After the Actions run finishes, the site is live at `https://USERNAME.github.io/REPO/`.

A GitHub account can have many Pages sites: one user site (`USERNAME.github.io`) plus one project site per repository, so no second account is needed.

## Current functionality

- Manual opportunity create/edit.
- Opportunity library with search and category/status filters.
- Application status updates.
- Supabase email/password authentication.
- Supabase-backed opportunity create/read/update with per-user RLS.
- Local preview mode when Supabase credentials are absent.

## Known limitations / next milestones

- URL import currently pre-fills a form from the URL; it does not fetch vacancy details yet.
- Collections and notes tables exist in the database, but their UI/workflows are not yet implemented.
- Browser extension is not included yet.
- Email verification may be required depending on Supabase Auth settings.
- If you already ran an earlier version of `schema.sql`, run `supabase/002_rls_hardening.sql` as a separate migration to update the child-table ownership policies.

## Free-tier note

Supabase and Cloudflare Pages have free tiers with quotas and possible inactivity pauses. Check current provider terms before relying on them for production data.

## Setup order (cloud mode)

1. Supabase SQL Editor: run `supabase/schema.sql`, then `supabase/003_grants_and_triggers.sql` (fixes `403` errors: it grants table privileges to signed-in users, adds `updated_at` triggers and the `delete_my_account()` function).
2. Deploy the URL importer: `supabase functions deploy extract-url` (or paste `supabase/functions/extract-url/index.ts` into Dashboard → Edge Functions). Keep JWT verification on. After editing `shared/extract-core.mjs` run `npm run build:shared`.
3. Add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` as repository secrets (never the `service_role` key).
4. Push to `main`; GitHub Actions publishes the site.

## Chrome extension

Open `chrome://extensions`, enable Developer mode, **Load unpacked**, pick the `extension/` folder. In its options enter the app URL, Supabase URL and anon key, then sign in from the popup. It uses only `activeTab`, `scripting` and `storage`.

## Tests

`npm test` runs the extractor tests. Not yet built: AI extraction, email reminders, calendar sync, Google sign-in, Firefox, bulk edit, document storage.
