# MyRealHub

MyRealHub is a full-stack real estate services directory. It helps people find
real estate agents, mortgage brokers, home inspectors, lawyers, appraisers,
insurance brokers, contractors, photographers, stagers, property managers,
movers, cleaners, and other real estate-related professionals.

## Tech Stack

- Next.js
- React
- TypeScript
- Tailwind CSS
- Supabase for database, auth, and storage

## New Device Setup

Install Node.js 24.x with npm. From the repository root, run

```bash
npm run setup
```

The setup script will:

1. Create `.env.local` from `.env.example` if needed.
2. Install dependencies from `package-lock.json` with `npm ci`.
3. Offer to log into Supabase and link the staging project.
4. Offer to check/apply database migrations.
5. Offer to run lint and typecheck.

After setup, fill in `.env.local` if the values are still placeholders:

```bash
NEXT_PUBLIC_SUPABASE_URL=https://your-project-ref.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-supabase-publishable-or-anon-key
```

Use local Supabase or the staging project listed in the
[staging runbook](docs/r10-staging-runbook.md). Keep production credentials out
of local setup. Review existing ignored files and CLI links on each machine.

Address search and map tiles have safe development defaults. Before
production, replace `GEOCODER_USER_AGENT` with a value that identifies your
deployed application and contact URL. `GEOCODER_BASE_URL`,
`NEXT_PUBLIC_MAP_TILE_URL`, and `NEXT_PUBLIC_MAP_ATTRIBUTION` can point to
self-hosted or contracted services.

## Email Delivery

Email delivery has two separate configurations: Supabase Auth SMTP and the
application's server-only `SMTP_*` environment variables. Production links need
`APP_BASE_URL=https://myrealhub.ca`; keep SMTP passwords and the Supabase service
key in server secret settings. See [R5 email setup](docs/r5-checkpoint-4-setup.md)
for the current setup status and required sender-domain verification.

Run `npm run check:email` in the server environment to check configuration without
sending mail. Add `-- --verify-smtp` to check SMTP connectivity and authentication;
this still does not prove sender acceptance or inbox receipt.

## Start The App

```bash
npm run dev
```

Open:

- App: [http://localhost:3000](http://localhost:3000)
- Supabase health check: [http://localhost:3000/api/supabase/health](http://localhost:3000/api/supabase/health)

## Manual Setup

If `.env.local` is missing, copy `.env.example` to it and set the local or
staging values before running the app. An existing staging project needs no
migration replay for a new laptop. To use staging without the setup script, run

```bash
npm ci
npx --no-install supabase login
npx --no-install supabase link --project-ref ylughhlwfipftnqrwrim
npm run lint
npm run typecheck
npm run dev
```

## Common Commands

See the [production readiness plan](docs/production-readiness-plan.md) for release
gates. To reproduce CI without accessing hosted resources, use the
[isolated test settings](docs/r10-checkpoint-3-ci.md) before running these checks.

```bash
npm run check
npm audit --audit-level=high
npx --no-install playwright install chromium
npm run test:components
npm run test:e2e
```

`check` runs lint, TypeScript, all unit/workflow/security-invariant tests, and a
production build. Browser tests use that build on port 3100; they require the
server port to be free. Backend checks and dedicated staging-role tests are
opt-in, as described in the readiness plan. `npm run test:db` requires a
disposable local Supabase instance with Docker; it does not target the linked
hosted project.

```bash
npm run dev
```

Starts the local development server.

```bash
npm run lint
```

Runs ESLint.

```bash
npm run typecheck
```

Generates Next.js route types and runs TypeScript without emitting JavaScript.

```bash
npm run db:dry-run
```

Shows which Supabase migrations would be pushed.

```bash
npm run db:push
```

Applies pending Supabase migrations only. Demo seed data must never be loaded into a production database.

```bash
npm run db:migrations
```

Shows local and remote Supabase migration history.

## Supabase Notes

- Development uses local Supabase or staging `ylughhlwfipftnqrwrim`.
- Database migrations live in `supabase/migrations`.
- Automatic seeding is disabled. The legacy `supabase/seed.sql` is incompatible
  with the current schema and must stay out of hosted environments.
- The current schema is documented in `docs/database.md`.
- Supabase Auth owns `auth.users`; app-specific user data lives in
  `public.profiles`.

Do not commit `.env.local` or any real Supabase keys.

## Database Setup

The MVP database migration creates:

- `profiles`
- `provider_profiles`
- `categories`
- `languages`
- `specialties`
- `provider_languages`
- `provider_specialties`
- `canadian_subdivisions`
- `service_regions`
- `provider_service_regions`
- `saved_providers`
- `contact_requests`

To apply database changes:

```bash
npm run db:dry-run
npm run db:push
```

Use `db:dry-run` first so you can see what will change.

## Important Next.js Note

This project uses Next.js 16. Before changing Next.js-specific APIs, routing,
or file conventions, read the local docs in:

```bash
node_modules/next/dist/docs/
```

The repo also has `AGENTS.md` with this same instruction for coding agents.
