# R10 checkpoint 2 — staging and production environments

In progress, December 11, 2026 (America/Toronto).

The R10 branch is still
`MYR-57-R10-Production-Operations-Monitoring-Backups-and-Recovery` at base
`3f9e474`. Checkpoint-one notes remain uncommitted and were preserved. No earlier
R task branch was reused and no owner Git/deployment handoff was performed.

## Current outcome

The owner confirmed Free and wants any paid upgrade later. The second Free
project, `MyRealHub-Staging` / `ylughhlwfipftnqrwrim` in `us-east-1`, is active
and healthy. No upgrade, add-on or custom Vercel environment was purchased.
Backend/local setup and focused verification are complete; the owner-deployed
Preview handoff remains.

## Environment changes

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

## Verification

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

## Owner handoff and remaining acceptance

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
