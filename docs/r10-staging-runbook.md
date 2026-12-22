# R10 staging and production separation

Updated December 19, 2026 (America/Toronto). Checkpoints 2 through 4 are complete.
See the [environment acceptance record](r10-checkpoint-2-environments.md) and
the [checkpoint 3 build evidence](r10-checkpoint-3-ci.md). Use the protected
`develop` alias for staging callbacks. Always check where a moving branch alias
points before using it for tests.

## Current deployment boundaries

Production `dpl_CqzCVDkPVPbmoAM2SoEjcexmeQT1` serves `myrealhub.ca` with healthy
Production Auth and service checks at `4310c1d` as of December 19.
It replaced `dpl_3HjXNdrcYZhUiF5YwhfehRhWaZcZ` at `596324d`, which predates
administrator MFA. [Do not roll back to it after migration 62](r10-checkpoint-6-operations.md#production-rollback-decision-after-migration-62).
Production and staging both match all 62
migrations after the [administrator MFA update](r10-checkpoint-6-operations.md#administrator-mfa).
The [protected R10 Preview at `4310c1d`](https://my-real-bvnhydi7v-myrealhub2026-1861.vercel.app)
passed administrator enrollment, returning sign-in and loss of dashboard
access after role removal. The temporary account was removed and staging
returned to its empty baseline on December 19. The older Production deployment
`dpl_GgvBMpqvXrxyPSZ1Wm2L2Hdc5Vyb` at `7f1be4c` has no service health
route. See the [rollout record](r10-checkpoint-4-monitoring.md#production-application-rollout-december-18).
The verified checkpoint 3 Preview for `283b695` is
`https://my-real-53pik88m5-myrealhub2026-1861.vercel.app`
(`dpl_HCcf1zWFEMjZ53AFdoNFgHUWaiRx`). The owner redeployed it without the
existing build cache. Its staging Auth health returned 200 and its disabled
worker returned 503 with `worker_disabled`.

The R10 branch alias
`my-real-hub-git-myr-57-r10-production-c97cf5-myrealhub2026-1861.vercel.app`
pointed to Production on December 15. On December 16 it moved through the
`db67973`, `5395b19` and `283b695` Git Previews, then to the verified
`283b695` redeployment above. At checkpoint 4 entry the alias pointed
to Ready Git Preview `dpl_F6KRHCh5YsxxFXcPCaaidMjs3kwv` at `a7cdef2`.
After `54ed874` it moved to Ready Git Preview `596324d` at
`https://my-real-gnbys8vcj-myrealhub2026-1861.vercel.app`
(`dpl_2ghQNgR4D4NszsyiQUAQkmN7G9qK`). Staging then matched all 61 migrations.
The [checkpoint 4 checks](r10-checkpoint-4-monitoring.md#verified-staging-rollout-december-16)
confirmed both health endpoints and disabled mail. The R10 branch alias
moved to Production during the December 18 promotion. After checkpoint 5,
direct lookup confirmed it returned to protected Preview `3d962d4`
(`dpl_DbiXZF423gouFioinkNguuWdcjEd`). The develop alias stayed on its
protected baseline. The [checkpoint 6 exercise](r10-checkpoint-6-operations.md#controlled-staging-exercise--passed)
temporarily routed the R10 alias to the earlier `596324d` Preview and
verified its return to `3d962d4`. Production and develop stayed unchanged.
Immediately after the December 19 Production promotion, alias lookup showed
`3d962d4` for R10 and the earlier develop baseline. At that time neither
alias served the MFA build.
Keep this changing alias out of the staging callback list. Reconfirm its
target after every sync.

After PR 46 merged on December 19, the persistent develop alias pointed to
Ready Preview `dpl_4Vrm199emYu9bj4k432fQ9aNvMek` at `a678ab5`. Both
authenticated health checks returned 200 and Auth identified staging.
Production remained at `4310c1d`. The callback origin did not change.

### Earlier develop baseline before PR 46

The develop alias previously pointed to Ready Preview `dpl_UXtXp5PpXKJJ9vgvAoeogfCAvJeJ`,
source `redeploy`, branch `develop`, SHA `3f9e4741f560eaaa7a85f356862cfe107ab93c1e`.
Its unique URL is `https://my-real-7r3kivdh9-myrealhub2026-1861.vercel.app`.
It replaces old build `dpl_EbAmnnQMrA57HtFuH8T7LrnpyQXy` at the same source SHA.
Both new origins redirect anonymous access to Vercel SSO. Authenticated checks
of the baseline return healthy staging Auth (200), login (200) and the disabled
worker (503 / `worker_disabled`). All eleven inspected login scripts contain
staging public bindings with no production host or server credential detected.
Production alias/backend health was rechecked and remains unchanged.
Preview base URL variables use that baseline; no branch override was made.
Dashboard readback confirms the Site URL is that develop origin. Redirects
allow `/auth/callback` and `/auth/callback?next=**` for it, localhost:3000 and
127.0.0.1:3001 only. Public signup/anonymous login are off; email confirmation
and secure email changes remain on. The persistent develop origin is now
approved for controlled staging use. That rebuild retained `3f9e474`.
R10's additional configuration guard reached develop through PR 46.
The R10 unique Preview remains diagnostic-only for now; its origin is not an
approved Auth callback.

Older Previews are quarantined: no staging/test/login use, keep Vercel
authentication and do not share bypass links. Their original production
bindings are not retroactively changed. The old develop unique URL and R9
Preview anonymous requests redirect to SSO. Fifteen aliases were audited; only `myrealhub.ca` is a
custom alias and it targets current Production. No deployments were deleted;
retain R9 Production `dpl_HYDpoHoGafgmCdjbVTJ3kcfzW1LB` pending checkpoint 6's
compatibility drill. An R8 application is not assumed compatible with schema 60.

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
| `APP_BASE_URL`, `NEXT_PUBLIC_SITE_URL` | Verified baseline: `https://my-real-hub-git-develop-myrealhub2026-1861.vercel.app`. Register exact observed branch overrides and callbacks where test origins differ. |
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
On December 15 the actual checkout was verified at
`C:/Users/jabou/Desktop/MyRealHub`. This laptop initially had production local
bindings and a production CLI link despite the earlier laptop's separation.
Both now select staging, the staging workdir was reconstructed, and
`npm run check:staging` passed for all 60 migrations, disabled/fenced controls
and zero fixture counts. The local server file has restricted permissions;
the previous environment was backed up with this user's DPAPI CurrentUser
encryption under ignored `audit-artifacts/r10/staging-credentials/`. Earlier
recovery copies are machine/user-bound and must not be assumed decryptable here.
Never include credentials or recovery copies in Git or a public export. Restart
an old local application process to load new bindings.

Local Supabase mail capture is permitted only with a loopback backend and
loopback SMTP host. Offline CI may use a synthetic unrelated backend; even CI
cannot use the production backend outside a Production deployment. This check
prevents configuration mistakes; it does not replace database authorization,
platform access control or protected CI secrets.

`scripts/setup.mjs` now reads the staging reference from the manifest and rejects
production for normal development setup. The repository's default CLI link is
staging. Production operations require a separately targeted
`audit-artifacts/r10/production-operator` workdir and the relevant checkpoint's
authorization. The Production workdir was reconstructed on this laptop
for the December 16 preflight and approved migration 61. Recheck its target and private
access before every operation. Use absolute SQL file paths when changing
CLI workdirs. Configure hosted staging
Auth through its dedicated workdir; the root Auth configuration remains for
local development, with different signup/callback defaults.

The workdir reconstructed on December 15 contains only a minimal project
identity for linking and guarded database verification. Before any `config push`,
read back hosted Auth settings and prepare/review the staging-specific config;
the minimal local file is not an approved hosted Auth configuration.

## Acceptance proof

- Verified: distinct project references/key scopes and configured callbacks,
  without publishing credentials; future Preview builds receive no production
  credentials from these bindings.
- Verified: all 60 migration versions match and the final staging dataset is
  empty. No production accounts, messages or uploaded objects were copied.
- Verified: temporary staging login/profile/file operations worked. Production
  rejected its server key/session and did not contain the test file. Fixtures
  were removed; observed production aggregates are unchanged.
- Verified: database dispatch is fenced; the fresh deployed Preview worker is
  disabled, access is protected and inspected browser artifacts contain staging
  public bindings without a server credential.
- Verified: owner commit/sync and separate Production/Preview deployments use
  exact `7f1be4c`; Production health selects its intended backend. Obsolete
  Previews are quarantined without deleting rollback candidates.
- Verified on continuation: staging Auth health recovered and exact hosted
  callback settings match the develop/local baseline; no Auth setting changed.
- Verified: the owner rebuilt the persistent develop Preview as
  `dpl_UXtXp5PpXKJJ9vgvAoeogfCAvJeJ`; direct alias mapping, staging health,
  protected access, disabled worker and inspected browser credential separation
  pass. Old unique Preview URLs remain operationally quarantined.
- Historical: production operating controls and aggregate counts were unchanged
  in the December 11 checks; that is not a new business-data audit.

The owner synced the checkpoint 2 evidence in `db67973`. The eventual R10
merge brings its guard into develop. Earlier deferred acceptance items
retain their existing status.
