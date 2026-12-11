# R10 staging and production separation

Updated December 11, 2026. The separate Free staging backend and local setup
are installed and verified; a fresh owner-deployed Preview is still required.
See the [checkpoint 2 record](r10-checkpoint-2-environments.md) for actual status.

## Environment ownership

Production remains the existing Vercel Production environment and Supabase
project `eywzwkfeghbhwtsnjuti`. The application origin is
`https://myrealhub.ca`. Production keys and SMTP credentials stay scoped to
Production. Do not pull them into local development or Preview.

Hosted staging uses `ylughhlwfipftnqrwrim` / `MyRealHub-Staging`, with separate Auth users,
database, Storage, public key and server key. Use protected Vercel Preview for
the staging application. A Preview branch is supported on all Vercel plans;
a paid custom environment is unnecessary for this setup.
[Vercel environment guidance](https://vercel.com/docs/deployments/environments).

The current Vercel account reports zero custom-environment slots. Supabase
organization was confirmed Free before creating its second project. The owner
requested that any paid upgrade wait until later.
Supabase grants two active Free projects across eligible organizations, while
projects created in a paid organization incur that organization's applicable
charges. Do not upgrade or create paid resources as part of this procedure.
[Supabase billing scope](https://supabase.com/docs/guides/platform/billing-on-supabase).

## Provision the separate backend

1. Confirm the organization's current plan and available Free-project capacity.
   Create `MyRealHub Staging` without add-ons. Prefer `us-east-1` to match the
   production backend for operational comparisons. This project is now created.
   Keep its new database
   password private and recoverable; never paste credentials into chat or Git.
2. Verify the new project reference differs from production. Record only this
   nonsecret reference in `config/deployment-environments.json` as
   `stagingSupabaseProjectRef`. This reference is now registered; a null
   reference intentionally blocks Preview.
3. Use a dedicated Supabase workdir with its own configuration, link and cache;
   do not reuse the production repository link. Check the resolved project
   reference immediately before every hosted command. Never use a production
   reset, seed, database dump or credential as a shortcut.
4. Review and replay the repository migrations into the empty staging project
   with no seed. Existing migrations install inquiry and quota schedules
   inactive and their default controls disabled. Confirm those defaults before
   adding any accounts or test inquiries. Review the migration-history prefix.
5. Install the staging-only outbound fence described below, then verify it and
   the disabled controls. Do this before any staged application can write.
6. Configure Auth for the exact protected Preview callback URLs and local test
   callbacks. Start with public signup, anonymous login and SMS disabled, and
   email/password login enabled for existing controlled accounts. Create
   controlled staging-only accounts through authorized server operations.
   Keep confirmation and secure email-change requirements. Do not copy
   production users, sessions, templates containing secrets or SMTP credentials.
   The current Free/default-mailer project keeps default Auth templates; no
   custom template or real-mail service is required while staging mail is off.

### Required staging outbound fence

The historical dispatch function contains the production worker URL. Replaying
the schema alone is insufficient. In staging only, replace
`app_private.post_inquiry_email_dispatch(jsonb)` with a function that raises
`staging_email_delivery_disabled` before any HTTP request. Preserve its private
grants. Verify the installed definition contains no `net.http_post` call or
production destination, and call it inside an expected-error check to prove no
request is queued.

Keep dispatch control and its Cron job disabled, install no Vault worker
signing secret, and keep both privacy-cleanup flags off. Confirm quota
maintenance is inactive until intentionally enabled for staging tests. The
application worker also remains disabled in Preview under its existing R6
guard. This is a documented staging-only definition overlay, not an edit to a
historical migration. Reapply and verify it after future staging migration
replays or restores that could replace the function. The installed
[`fence.sql`](../supabase/environments/staging/fence.sql) and
[`verify.sql`](../supabase/environments/staging/verify.sql) implement this.

```powershell
# Both commands validate the staging workdir link against the manifest first.
npm run staging:fence
npm run check:staging
```

The dedicated linked workdir is `audit-artifacts/r10/staging-workdir`.
The check compares all migration versions with source and verifies the disabled
controls, absent signing secret and empty HTTP request queue. It writes
sanitized local evidence and does not repeat the earlier feature suites.

No genuine outbound email is enabled by this procedure. A later deliberate
mail-testing lane needs its own controlled recipients and isolated transport.
Production-bound dispatch must never be enabled to test a staging inbox.

## Bind the application

For new Vercel Preview deployments, configure only staging values:

| Variable | Staging / Preview value |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | New staging project's HTTPS origin. |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | New staging project's public key. |
| `SUPABASE_SERVICE_ROLE_KEY` | New staging server key, stored as a Secret. |
| `APP_BASE_URL`, `NEXT_PUBLIC_SITE_URL` | Baseline: `https://my-real-hub-git-develop-myrealhub2026-1861.vercel.app`. Rebuild/verify that alias first; register exact observed branch overrides and callbacks where test origins differ. |
| `INQUIRY_EMAIL_WORKER_ENABLED` | Exact `false`. |
| `INQUIRY_EMAIL_WORKER_SECRET` | Absent. |
| `SMTP_HOST`, `SMTP_USER`, `SMTP_PASSWORD` | Absent. |
| `GEOAPIFY_API_KEY` | A separate restricted staging key when geocoding is intentionally enabled; do not copy the production key. |

Read back names/scopes without decrypting values. Verify Preview protection
with an unauthenticated request. Environment edits affect newly built
deployments; an old Preview retains its old bindings. Retire or explicitly
quarantine earlier production-connected Preview URLs after the replacement is
verified. Never use them for staging tests or promote a staging-configured
build directly into production.

The owner retains Git commit/sync and application deployment control. Rebuild
Preview with the new bindings before validating it. Public Supabase variables
are embedded at build time; changing settings alone does not update a running
browser bundle. Production deployment must build with Production bindings.

## Local development and the configuration guard

Next.js loads `assertEnvironmentIsolation` from `next.config.ts` for development,
build and server configuration. The guard rejects production Supabase outside
Vercel Production, an unrelated Production backend, a Preview backend that
does not match the registered staging reference, legacy JWT keys for the wrong
project, production links in nonproduction and hosted-staging SMTP/worker
credentials. Error messages contain diagnostic codes rather than values.

Local development uses local Supabase or the registered staging backend. Use
`.env.development.local` for local development overrides and `.env.local` for
shared local settings; both are ignored. Existing shell variables take
precedence. Review all effective configuration before starting a process.
The existing local environment was replaced with staging bindings. Its server
key is in the ignored local server file, whose ACL permits the current user,
SYSTEM and administrators. The previous local environment and staging
credential recovery copies are DPAPI CurrentUser encrypted under ignored
`audit-artifacts/r10/staging-credentials/`. Never include them in a commit or
public export. Restart an old local application process to load new bindings.

Local Supabase mail capture is permitted only with a loopback backend and
loopback SMTP host. Offline CI may use a synthetic unrelated backend; even CI
cannot use the production backend outside a Production deployment. This check
prevents configuration mistakes; it does not replace database authorization,
platform access control or protected CI secrets.

`scripts/setup.mjs` now reads the staging reference from the manifest and rejects
production for normal development setup. The repository's default CLI link is
staging. Production operations require the separately targeted
`audit-artifacts/r10/production-operator` workdir and the relevant checkpoint's
authorization. Its connection metadata contains no copied password. Use
absolute SQL file paths when changing CLI workdirs. Configure hosted staging
Auth through its dedicated workdir; the root Auth configuration remains for
local development, with different signup/callback defaults.

## Acceptance proof

- Verified: distinct project references/key scopes and configured callbacks,
  without publishing credentials; future Preview builds receive no production
  credentials from these bindings.
- Verified: all 60 migration versions match and the final staging dataset is
  empty. No production accounts, messages or uploaded objects were copied.
- Verified: temporary staging login/profile/file operations worked. Production
  rejected its server key/session and did not contain the test file. Fixtures
  were removed; observed production aggregates are unchanged.
- Verified: database dispatch is fenced; the actual local application worker
  is disabled and browser artifacts contain only staging public bindings.
- Remaining: deploy the exact owner-approved Preview, verify protected access
  and its backend binding, register its exact branch callback/base URL as needed,
  and retire/quarantine obsolete Preview snapshots.
- Verified before handoff: production alias and operating controls are unchanged.

Checkpoint 2 remains open until this evidence exists. The separate CI failures
and deployment checks are checkpoint 3; old skipped checks are not passes.
