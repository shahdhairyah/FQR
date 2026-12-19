# FQR — Intelligent Dining System

**Scan. Order. Enjoy.** | Developed by Shah Dhairya

FQR is a standalone restaurant management application, without subscriptions or paid feature restrictions. Target: https://fqr.shahdhairyah.in

## Phase 1
Original responsive landing page, interactive sample menu, Supabase authentication entry point, protected account page, initial PostgreSQL schema and row-level security, deployment configuration and CI checks. Restaurant operations, public QR sessions, POS, KDS, payments, AI and offline support are future work. The homepage demo is local only; it never creates real orders.

## Local setup
Use Node.js 22 and npm.
1. Run `npm install`.
2. Copy `.env.example` to `.env.local` and set your Supabase URL and publishable or anon key. Never use a service-role key in the frontend.
3. Run `npm run dev`.
4. Run `npm run build` to type-check and build.

## Supabase
Create a Supabase project, apply `supabase/migrations/202612190001_foundation.sql` once using the SQL editor or CLI, and create authorized staff users in Authentication. Public self-registration is intentionally absent from the app; disable signup in Supabase for a staff-only deployment. Bootstrap the first restaurant and owner membership using the SQL editor as described in `supabase/README.md`. Add the intended site URL to Authentication settings. An authenticated account is not automatically assigned restaurant access.

## Cloudflare Pages
Connect this repository to Pages, set build command `npm run build`, output directory `dist`, Node version 22, and the two VITE variables in project settings. Add fqr.shahdhairyah.in as a custom domain in Pages before configuring DNS if necessary. The SPA fallback and security headers are in public/. The environment variables are public browser configuration; database authorization is enforced by RLS.

## Roadmap
Phase 2: staff onboarding and restaurant dashboard. Phase 3: menus, tables and secure QR sessions. Phase 4: orders and kitchen. Later: POS, payments, inventory, reservations, reports, PWA and AI.

No real database, deployment or payment integration is claimed until configured and tested.
