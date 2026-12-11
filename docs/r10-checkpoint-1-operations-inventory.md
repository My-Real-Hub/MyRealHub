# R10 checkpoint 1 — operations inventory and gap plan

Reviewed December 11, 2026 (America/Toronto). This checkpoint inventories the
current system and defines the remaining R10 proof requirements. It does not
change application behavior, hosted configuration or production data.

## Branch and accepted operating targets

The workspace was clean on
`MYR-57-R10-Production-Operations-Monitoring-Backups-and-Recovery` at
`3f9e4741f560eaaa7a85f356862cfe107ab93c1e` before these notes. That commit merges
R9 PR #45, including final R9 notes `8687071`. R9 technical work and its Git
handoff are complete; the [deferred prelaunch items](final-prelaunch-deferred-items.md)
remain open.

| Decision | Owner-confirmed target | Current evidence |
| --- | --- | --- |
| Operational alert recipient | `myrealhub2026@gmail.com` | Designated monitored inbox; no operational test alert sent in this checkpoint. |
| Recovery point objective | At most 24 hours of lost data | Target for backup coverage and freshness; not yet demonstrated. |
| Recovery time objective | Recover within four hours | Target for a timed, controlled recovery drill; not yet demonstrated. |
| Operational responsibility | MyRealHub operator | Secondary responder, access recovery and escalation responsibilities need documentation in checkpoint 6. |

An email-service acceptance response, a working health endpoint or an available
backup command does not establish these recovery and alerting targets.

## Environment inventory

| Surface | Observed configuration | Gap / boundary |
| --- | --- | --- |
| Production application | Vercel project `my-real-hub`; `myrealhub.ca` aliases `dpl_HYDpoHoGafgmCdjbVTJ3kcfzW1LB`, the verified R9 release. Project Node version is `24.x`. | Preserve the working release while preparing staging. Git production-branch mapping was not exposed by the reviewed metadata. |
| Hosted backend | One project visible to the connected account: `eywzwkfeghbhwtsnjuti`, MyRealHub, `us-east-1`, `ACTIVE_HEALTHY`. Repository link matches. | No separate hosted staging backend was visible. This is scoped to the connected account. |
| Vercel Preview | The same environment-variable records for `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` target both Production and Preview. No branch override was shown. | Preview currently shares production backend configuration, including the privileged server key. It is not an isolated testing environment. |
| Preview integrations | SMTP, geocoding, worker signing/enablement and application URL variables are Production-only. | Preview also lacks equivalent integration configuration; a successful Preview build does not prove those workflows. |
| Local development | `.env.local` points to `eywzwkfeghbhwtsnjuti.supabase.co`; it contains the public connection/key names and no service-role key. | Ordinary local development can reach production through the public API and an authenticated user's permissions. Separate its backend before write testing. |
| Existing disposable stack | Prior R8/R9 seed-free local workdir at `audit-artifacts/r8/checkpoint1/isolated`. | Not verified running now; prior migration tests are not a maintained hosted staging environment or backup restoration proof. |
| CI database | Workflow starts disposable local Supabase on the GitHub runner. | Current startup/replay step fails before the SQL suite; repair and prove this environment in checkpoint 3. |

Only environment-variable names, types and scopes were requested from Vercel
(`decrypt=false`). No secret values were retrieved. The project reports SSO
protection for `all_except_custom_domains`; enforcement and actual staging
access still need a deliberate check. A non-null password-protection object
alone is insufficient to establish an active protection policy. Account plan
and any separately configured custom environments were not established by the
limited metadata response.

### Production-bound scheduled work

Read-only hosted evidence confirms 60 applied migration entries, PostgreSQL
17.6, approximately 18 MB of database data and ten managed Storage objects.
Email delivery is enabled. Routine file cleanup and account erasure remain off
as agreed in R9; this inventory does not activate them.

The active inquiry dispatch runs every minute; quota maintenance runs every
ten minutes. The observed preceding 24 hours contain 1,439 successful dispatch
schedule executions and 144 successful quota executions, with no failed runs
for those jobs. These counts establish scheduler execution, not email receipt.
Notification state contains three `sent` jobs and one `cancelled` job.

`app_private.post_inquiry_email_dispatch(jsonb)` currently targets
`https://myrealhub.ca/api/internal/inquiry-email-worker` in its definition.
Changing only a staging frontend URL would leave that production destination
in place. Checkpoint 2 must fence scheduled and outbound operations before any
staging replay/restore can run them, then establish the correct environment
target and separate signing credentials. Production data, accounts and keys
must not become staging fixtures.

## CI and reproducible deployment

The existing [GitHub Actions run](https://github.com/My-Real-Hub/MyRealHub/actions/runs/48860256015)
for this branch and base revision failed in both jobs. It is actual remote
execution evidence, not a new local rerun of completed readiness suites.

| Check | Observed result | Required follow-up |
| --- | --- | --- |
| Lockfile install | `npm ci` succeeded in both jobs. Lockfile version 3 and root dependency declarations match `package.json`. | Preserve lockfile installation and prove the complete clean sequence. |
| Application checks | `npm run check` failed: `app/signup/page.tsx:13`, `Cannot find name 'PageProps'.` | Generate route types before standalone type checking, following the installed Next.js guide; verify without cached `.next` output. |
| Later application steps | Dependency audit, browser installation, component suite and E2E suite were skipped after that failure. | Skipped checks are not passes. Complete them on the repaired revision. |
| Disposable database | The Supabase startup/migration replay step failed; SQL tests were skipped. Cleanup succeeded. | Obtain authenticated job logs and diagnose the exact startup failure. Public log retrieval returned HTTP 403; the underlying cause is not yet known. |
| Runtime consistency | CI application Node is 22; Vercel is 24.x; local Node is 24.16.0. No package engine or Node version file is set. | Select and pin a supported common runtime in checkpoint 3. |
| CLI consistency | Lockfile Supabase CLI is 2.101.0; the workstation global CLI is 2.106.0. | Use the pinned project tool for reproducible checks; account for command/version differences in runbooks. |
| Action runtime | GitHub warns that the current `@v4` actions target deprecated Node 20 and are forced onto Node 24. | Review supported action versions and immutable pinning separately from the application Node selection. |

The installed Next guide
`node_modules/next/dist/docs/01-app/03-api-reference/05-config/02-typescript.md`
states that global `PageProps` types are generated by `next dev`, `next build`
or `next typegen`. The current `check` script runs TypeScript before the build;
cached local generated types can conceal the clean-checkout failure. No source
or workflow repair was made in this inventory.

## Monitoring, alerts and logs

Existing R6/R7 controls already provide durable delivery attempts, scheduler
status, bounded retries and an administrator delivery page. Retain those
controls and connect operational signals to them rather than rebuilding them.

| Signal / control | Current evidence | Remaining work |
| --- | --- | --- |
| Public health | One GET to `/api/supabase/health` returned HTTP 200 with configured/ok GoTrue status. | This probes Auth only. Define appropriate application/database/queue/storage signals without publishing private diagnostics. |
| Error collection | No central application error integration was found in reviewed source/dependencies; no Vercel drains are configured. | Verify native account capabilities and add suitable error capture/retention. Absence of a drain does not establish the state of every native alert. |
| Independent alerting | Recipient confirmed; native alert configuration and owner receipt are unverified. | Test critical failure and recovery notifications, including detection when the application itself cannot send. |
| Log safety | Worker paths use generic diagnostics. Admin growth/feedback loading logs raw SDK error objects; the health catch returns raw `error.message`. | Introduce bounded, redacted diagnostics and test token/password/PII exclusion. No actual credential leak was demonstrated by this review. |
| Capacity and stale work | Existing outbox and quotas expose useful state. | Define failure/staleness thresholds for queued mail, worker heartbeat, quota/dependency failures and backup age. Reuse established service allowances. |

Checkpoint 4 must document alert ownership and evidence that a controlled alert
actually reaches the monitored inbox. No email, external message or failure
simulation was triggered in checkpoint 1.

## Backup and controlled recovery

The reviewed repository does not establish a scheduled full backup, a verified
recoverable backup catalog or a successful backup restoration report. Hosted
plan/managed-backup availability and retention remain unverified. Existing R9
status snapshots and isolated migration replay do not substitute for a backup.

Supabase documents that database backups contain Storage metadata but do not
contain uploaded object bytes. Recovery therefore needs both the database and
managed files, plus a separately protected configuration/access inventory.
[Supabase database backup scope](https://supabase.com/docs/guides/platform/backups),
[backup and restore guidance](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore).

Checkpoint 5 must establish:

- A secure destination, encryption and recoverable access, backup frequency,
  retention, completion evidence and stale/failed-backup alerting.
- Coverage for application/private schemas, required Auth records, grants and
  database roles, Storage metadata and object bytes. Document provider-managed
  elements, credentials and other configuration that need separate recovery.
- A controlled isolated restore with outbound email, dispatch, cleanup and
  production-targeted Cron fenced before restored jobs can execute.
- Integrity, authorization, file and application checks on restored data;
  apply the R9 deletion/hold disposition process and preserve quarantined
  fixtures rather than reintroducing deleted identities or test listings.
- A measured recovery report against the 24-hour data-loss and four-hour
  restoration targets, followed by safe disposal of temporary copies.

No backup was exported, database started, data restored or real file deleted
during this checkpoint. Recovery must never use a production reset or seed.

## Rollback, production configuration and administrator protection

| Area | Observation | Proof still required |
| --- | --- | --- |
| Primary domain | `myrealhub.ca` passes trusted hostname validation with TLS 1.3; observed certificate expiry is February 27, 2027. | Monitor renewal and verify the final deployed configuration. |
| `www` domain | `www.myrealhub.ca` fails certificate validation with hostname mismatch (verification code 62). Expected Vercel project-domain lookup returns 404. | Establish the intended `www` association, valid certificate and canonical redirect. No validation bypass or DNS change was made. |
| Application rollback | The working R9 production deployment is identified. | Rehearse a compatible working revision → test revision → working revision in staging, recording source, aliases and checks. Available rollback features depend on the account. |
| Database compatibility | Current hosted migration history is 60 entries; R9 added the upload-signing acknowledgment contract. | A Vercel application rollback does not restore the database/files. Choose a compatible baseline; do not assume an R8 application is compatible with schema 60. |
| Application administrators | One active administrator; zero administrators with a verified Supabase Auth MFA factor. Canonical account guard exists; no application MFA gate was found. | Reuse R1/R2 role/session checks and review step-up protection, enrollment/recovery and privileged session handling in checkpoint 6. |
| Platform access | Vercel deployment-protection metadata is available. | GitHub/Vercel/Supabase owner MFA, membership, recovery access and least-privilege settings are not established by application role checks. |
| URLs, keys and mail | R5 mail and R9 release evidence already exists. Only metadata/public health was inspected now. | Verify final per-environment configuration and administrator access without exposing or copying secret values. |

## Remaining checkpoints and acceptance evidence

| Checkpoint | Work to complete | Required proof |
| --- | --- | --- |
| 2 — environment separation | Dedicated staging backend/Auth/Storage, distinct keys, local/Preview bindings, callbacks and fenced worker targets. | Staging writes/auth/files and scheduled work cannot affect production; protected staging app reaches only its backend. |
| 3 — CI and deployments | Repair actual application/database CI failures, align tools and build from the lockfile. | Clean full GitHub jobs and reproducible staging deployment on the exact revision; no skipped required checks counted as passes. |
| 4 — monitoring | Redacted application diagnostics, independent failure detection and owner alerts using existing delivery/health signals. | Controlled failure/recovery captured and alert received; sensitive-data exclusion tested. |
| 5 — recovery | Establish protected backups and restore database/files/configuration into an isolated target. | Timestamped backup coverage and successful timed restoration with integrity and isolation checks. |
| 6 — operational release | Compatible app rollback drill, domain/config/admin verification, incident and responsibility runbooks. | Successful rollback; correct HTTPS/URLs/keys; reviewed administrator safeguards and usable recovery/escalation procedures. |

Reuse [R5 completion](r5-completion-verification.md),
[R6 delivery evidence](r6-completion-verification.md),
[R7 rollout](r7-checkpoint-6-rollout.md), the R8 history/refresh work and
[R9 rollout](r9-checkpoint-6-rollout.md). R10 verifies new operational boundaries
and exact release behavior; it does not restart their completed feature work.
Professional review remains on the separate deferred prelaunch list. No paid
engagement or outside communication is authorized by this inventory.

## Checkpoint completion boundary

Checkpoint 1 is complete as an inventory and gap plan. R10 remains in progress.
Only this report and the readiness-plan status were changed in tracked files.
Sanitized evidence is local and ignored under `audit-artifacts/r10/checkpoint1/`:
CI metadata/annotations, toolchain, environment scopes, hosted operations,
local connection metadata and public TLS/health results. No credentials,
message bodies, backup contents or user exports are included.

No application build/test suite was repeated for these documentation changes.
Existing remote CI results were read, not rerun. There was no application,
migration, cloud configuration, DNS, deployment, email, cleanup or Git handoff
mutation. The owner retains commit/sync/deployment control; continue on the
verified R10 branch for checkpoint 2.
