# R10 checkpoint 2 — staging and production environments

Checkpoint 2 complete, verified December 15, 2026 (America/Toronto). R10 remains
in progress. See the [checkpoint 3 record](r10-checkpoint-3-ci.md) for follow-up.

## Checkpoint outcome — December 15

The owner synced this evidence with checkpoint 3 in `db67973` on December 16.
The R10 branch alias then moved from Production to Preview. Use the
[staging runbook](r10-staging-runbook.md) for the updated mapping.

The owner's commit/sync is verified: the clean entry checkout at
`C:/Users/jabou/Desktop/MyRealHub` and `git ls-remote` both identify
`7f1be4cb3976e24d28ee4f31912aa546e5f6cada` on
`MYR-57-R10-Production-Operations-Monitoring-Backups-and-Recovery`. This commit
contains checkpoint-one notes and checkpoint-two implementation. The old
commit/sync request below is historical, not another required handoff.

| Deployment | Verified metadata and runtime |
| --- | --- |
| Production | Ready `dpl_GgvBMpqvXrxyPSZ1Wm2L2Hdc5Vyb`, source `redeploy`, exact `7f1be4c` SHA. Deployment URL `my-real-fx903pzzm-myrealhub2026-1861.vercel.app`; direct alias lookup confirms `myrealhub.ca` points here. Health returns HTTP 200 and the production Supabase origin. |
| Fresh Preview | Ready `dpl_Gb2iwGp3oWZbxdYDZdox2TJfhRzo`, source `git`, same exact SHA. Deployment URL `my-real-3wlj1k83x-myrealhub2026-1861.vercel.app`. Anonymous access redirects to Vercel SSO (302); authenticated `/login` returns 200. |
| R10 branch alias | `my-real-hub-git-myr-57-r10-production-c97cf5-myrealhub2026-1861.vercel.app` directly resolves to the **Production** deployment above. It is not a staging origin and must not be registered as a staging callback. |
| Persistent develop alias | `my-real-hub-git-develop-myrealhub2026-1861.vercel.app` now directly resolves to Ready Preview `dpl_UXtXp5PpXKJJ9vgvAoeogfCAvJeJ`, source `redeploy`, branch `develop`, exact SHA `3f9e4741f560eaaa7a85f356862cfe107ab93c1e`. Unique URL `my-real-7r3kivdh9-myrealhub2026-1861.vercel.app`. This replaces the alias's old build `dpl_EbAmnnQMrA57HtFuH8T7LrnpyQXy` at the same source SHA. |

The owner redeployed develop to Preview, and the replacement build passed all
deployed checks. Anonymous requests to both its persistent and unique origins
redirect to Vercel SSO (302). Through protected access, `/api/supabase/health`
returns 200 with `https://ylughhlwfipftnqrwrim.supabase.co`, `/login` returns 200,
and an unsigned worker POST returns 503 / `worker_disabled`. All eleven login
scripts return 200 and contain the staging host, no production host, no actual
staging server key, no service-role JWT and no `sb_secret_` credential pattern.
Production's direct alias remains on `dpl_GgvBMpqvXrxyPSZ1Wm2L2Hdc5Vyb`; its
health still returns 200 with `https://eywzwkfeghbhwtsnjuti.supabase.co`.
The December 16 review of the Vercel build log confirmed this redeploy skipped
the build cache. Clean lockfile and CI proof belongs to checkpoint 3.
Sanitized results are recorded locally in
`audit-artifacts/r10/checkpoint2/develop-preview-acceptance-20261215.json`.

Earlier in the December 15 verification, the fresh Preview's health request
returned HTTP 502 because staging Auth returned **526 / Invalid SSL certificate**.
Direct staging Auth health/settings requests also failed while management
metadata reported `ACTIVE_HEALTHY`. On continuation at approximately 8:47 p.m.
Toronto time, direct Auth health/settings and the deployed Preview health all
returned HTTP 200 with the correct staging origin. The dashboard also showed
Healthy after refresh. No configuration change or restart was performed. Record
this as recovered, with the cause unconfirmed, rather than a diagnosed repair.

The R10 Preview's unsigned worker POST returns 503 / `worker_disabled`. All eleven
scripts loaded by `/login` were fetched: the staging host is present, the
production host is absent, and no staging server key, service-role JWT or
`sb_secret_` marker was found. Scope metadata confirms production-only
credentials and a separate sensitive Preview staging server key, with no SMTP
credentials or worker signing secret and the worker flag `false`.
`APP_BASE_URL` and `NEXT_PUBLIC_SITE_URL` still use the develop baseline;
no branch override was made. After the owner signed in, dashboard readback
confirmed the staging Site URL is that same develop origin. Its six redirect
entries are `/auth/callback` and `/auth/callback?next=**` for each of the develop
origin, `http://localhost:3000` and `http://127.0.0.1:3001`. No production or R10
branch alias is allowed. Public signup and anonymous login are disabled, email
login and confirmation are enabled, and secure two-address email changes remain
enabled. No hosted Auth setting was changed. The deployed R10 Preview's unique
origin is verified for health/worker/bundle diagnostics; it is not configured
for email-link callback acceptance.
Protected probes used connector-managed temporary share access; no access link
or token was exposed or saved in the evidence.

### Current laptop and database verification

Identical tracked files did not preserve machine isolation: this laptop's
`.env.local` and default Supabase CLI link initially still selected production.
The local environment was restored to staging using privately retrieved
staging CLI credentials, with restricted file permissions. The previous local
file was backed up using this user's DPAPI CurrentUser encryption under ignored
`audit-artifacts/r10/staging-credentials/`. The root CLI link and reconstructed
`audit-artifacts/r10/staging-workdir` now select staging.

`npm run check:staging` passed: all 60 migration versions match, active schedules
are zero, dispatch and both cleanup flags are off, signing is fenced, no worker
signing secret or queued HTTP requests exist, and Auth/profile/provider/inquiry/
message/Storage counts are zero. No hosted schema, application environment or
production configuration was changed by the assistant. The owner performed the
develop Preview redeployment. No business-record write, assistant deployment,
commit or push was performed during this verification. Application source is
unchanged; completed feature suites were not repeated.

### Legacy Preview quarantine and checkpoint closure

Older Preview snapshots remain forbidden staging, test and login URLs. Keep
Vercel authentication enabled and do not distribute bypass links. Fifteen
aliases were audited; the only custom alias, `myrealhub.ca`, belongs to current
Production. Anonymous checks of old develop and R9 Preview URLs redirect to
Vercel SSO (302). No deployment was deleted. Retain the R9 Production release
`dpl_HYDpoHoGafgmCdjbVTJ3kcfzW1LB` as a rollback candidate pending checkpoint 6's
compatibility drill; an R8 release is not assumed compatible with schema 60.

The replacement develop Preview now uses the current staging bindings and is
approved as the persistent protected staging application. Its source remains
`3f9e474`, the schema-60 R9 merge; this refresh does not merge R10 or include its
new source-level configuration guard. The R10 guard is separately deployed and
verified at `7f1be4c`; carry it into develop through the owner's eventual R10 Git
handoff. Callback/base-URL configuration already matches the persistent develop
origin, so no hosted adjustment was needed. The old develop unique URL still
redirects anonymous requests to SSO and remains operationally quarantined with
the other older snapshots; their original backend bindings are not rewritten.
Production and Preview builds are distinct; do not promote a staging-configured
build into Production.

**Checkpoint 2 is complete; R10 remains in progress.** Application/database and
deployed separation acceptance is verified. The eventual R10
merge remains owner-managed. Staging email/geocoding stay intentionally off,
and earlier deferred R2/prelaunch acceptance items remain unperformed.
The owner subsequently authorized checkpoint 3 on December 16.

### Checkpoint-three inputs as of December 15

The current exact-SHA [CI run 48879107231](https://github.com/My-Real-Hub/MyRealHub/actions/runs/48879107231)
failed in both jobs. Both `npm ci` steps passed; application checking failed at
`app/signup/page.tsx:13` with missing `PageProps`, and disposable Supabase startup/
migration replay failed before SQL assertions. Audit, component, browser and
SQL checks were skipped. Detailed database logs return 403 without authenticated
access, so that startup cause remains unestablished. This supersedes the older
run cited in checkpoint-one history.

This device has Node `24.16.0`, npm `11.13.0` and working project Supabase CLI
`2.101.0`; CI still selects Node 22. Installed Next is `16.2.6` while the lockfile
requires `16.4.6`, so restore dependencies with `npm ci` before relying on the
installed guides or builds. Docker is absent; `wsl.exe` reports WSL is not
installed. GitHub, Vercel and global Supabase CLIs were not found. No tool was
installed and no CI fix was made. Docker is needed for the later local
disposable database/restore work, not the hosted checks above.

## December 11 checkpoint history

The following records retain the original preparation and verification boundary;
the December 15 outcome above supersedes their handoff and current-state text.

The R10 branch is still
`MYR-57-R10-Production-Operations-Monitoring-Backups-and-Recovery` at base
`3f9e474`. Checkpoint-one notes remain uncommitted and were preserved. No earlier
R task branch was reused and no owner Git/deployment handoff was performed.

### Outcome at the original handoff

The owner confirmed Free and wants any paid upgrade later. The second Free
project, `MyRealHub-Staging` / `ylughhlwfipftnqrwrim` in `us-east-1`, is active
and healthy. No upgrade, add-on or custom Vercel environment was purchased.
Backend/local setup and focused verification are complete; the owner-deployed
Preview handoff remains.

### Environment changes

- Vercel reports no custom environments and an account limit of zero. A
  protected Preview workflow can provide staging without purchasing an upgrade.
- The existing Production/Preview shared Supabase URL, public-key and service-key
  records were changed to target Production only. Their values were not changed
  or decrypted. This removes production credentials from future Preview builds.
- Added a nonsecret production/staging reference manifest and a Next.js
  configuration guard against environment-crossing connections, keys, links
  and mail settings. The manifest now registers the staging reference.
- Preview/Development use new staging public connection/key records. Preview's
  staging service key is a separate Secret. Production records retain their
  original IDs, values and Production-only scope. Preview has no SMTP credentials
  or worker signing secret; its worker flag is exact `false`.
- `.env.local` now points to staging. Its server key is in an ignored,
  access-restricted local server file; recovery copies/passwords use Windows
  DPAPI CurrentUser encryption. No credential value entered tracked files or
  chat. The old local configuration was backed up encrypted before replacement.
- The repository's CLI link and development setup default now select staging.
  A separate production operator workdir retains the production reference and
  nonsecret connection metadata for explicitly targeted operations. Production
  credentials were not copied into staging.
- All 60 migrations replayed without seed into the empty staging project.
  The guarded [staging-only overlay](../supabase/environments/staging/fence.sql)
  disables schedules/cleanup and replaces the historical production-targeted
  HTTP dispatcher with an exception. Its signing-key function returns null.
  No Vault worker signing secret exists in staging. This overlay is outside
  production migration history; reapply it after staging replay/restore.
- Staging Auth has public signup and anonymous login off, email/password login
  for controlled existing accounts on, confirmation required, secure two-address
  email changes, minimum password length eight and TOTP available. The site URL
  is the observed protected `develop` Preview alias; six exact/local callback
  entries are configured. SMS and custom SMTP are off. Free/default-mailer
  restrictions prevent custom template changes, so staging retains default
  templates and no paid feature was enabled.

### Verification

| Check | Result / boundary |
| --- | --- |
| New automated tests | 13 passed: nine application-configuration scenarios and four database target-guard scenarios. Production/unrelated links are rejected before the staging helper issues a database command. |
| Static checks | Focused ESLint and strict TypeScript passed, matching the repository's `allowJs` behavior for the operator helper. Documentation links and whitespace are checked at handoff. |
| Build | `npm run build` passed on Next.js 16.4.6 using staging. This does not close the clean GitHub CI failures in checkpoint 3. |
| Actual Next configuration | The installed loader accepted loopback/current staging configuration and rejected a production connection outside Production. |
| Local runtime | A temporary production-mode server returned healthy Auth with the staging URL; its worker returned HTTP 503 / `worker_disabled`. The server was stopped after probing. |
| Browser artifacts | Built browser files contain the staging origin, no production Supabase origin and no staging server key. |
| Hosted schema/controls | All 60 migration versions match source; both schedules, delivery and both cleanup flags are off. The expected dispatch exception executes; no HTTP request is queued. |
| Real isolated writes | A temporary synthetic staging customer was server-created/confirmed without email, logged in, read its own profile, and uploaded/downloaded a tiny test image. Production rejected the staging server key and session with HTTP 401; the image was absent from production. Both fixtures were removed. |
| Final staging state | Zero Auth users, profiles, providers, inquiries, messages and Storage objects; no fixture or production data remains. |
| Production preservation | Before/after counts match: 19 Auth/profile records, 13 quarantined providers, 26 inquiries, 32 messages, ten Storage objects, four email jobs and three attempts. Delivery stays on, both cleanup flags off, and the live alias still serves R9. |
| Preview access | The existing `develop` Preview alias redirects anonymous access to Vercel authentication (HTTP 302). That old deployment retains its old backend snapshot and is not the replacement staging app. |

Existing R1–R9 business/security suites were not repeated. These checks address
the new environment boundary. No production application migration,
business-record change, email send or Git/deployment mutation occurred.

### Owner handoff and remaining acceptance at that time

Commit/sync on this R10 branch and let Vercel build a fresh **Preview**. No paid
upgrade is needed. Verify the exact source, protected access, backend bindings
and disabled worker there. Register its observed callback origin and any
necessary branch-specific base URL before testing email-link callbacks; do not
guess a generated branch hostname. The persistent `develop` staging alias also
needs a fresh build with the new bindings before it can be used for testing.

Earlier Preview snapshots retain production connections. They remain behind
Vercel authentication and are not approved staging URLs. Retire or explicitly
quarantine them while preserving compatible production rollback candidates.
Scope edits do not retroactively isolate a deployment.

Staging geocoding and real email remain intentionally unconfigured. Use
separate restricted credentials/controlled recipients if later enabled;
production's real email evidence is not a staging mail pass.

**Checkpoint 2 backend/local work is verified. Its Preview deployment and
legacy-Preview handoff remain; checkpoint 2 and R10 are not yet complete.**
Sanitized evidence is local/ignored under `audit-artifacts/r10/checkpoint2/`.
The [staging runbook](r10-staging-runbook.md) records current targets and commands.
