# R10 checkpoint 6 — Application rollback and operational safeguards

**Checkpoint 6 complete, December 19, 2026 (Toronto).** The protected Preview
rollback and restoration passed. The administrator MFA exercise and
cleanup passed on staging. Production administrator MFA enrollment and
a fresh sign-in both passed. The owner confirmed normal customer sign-in.
The owner accepted [primary incident response](#responsibilities-and-incident-record).

**No earlier Production build is approved for rollback on schema 62.**
Keep the MFA controls in place and prepare a tested fix if a release fails.
Production backup work remains on the [prelaunch checklist](final-prelaunch-deferred-items.md).

## What a rollback does

If a release breaks sign-in, for example, the owner can point the website
back to a retained deployment that worked. The database, photos, messages
and Git history stay in place. Writes already made by faulty code remain.
The older build must work with today's database, keys, upload rules and
monitoring. Suspected data loss needs a separate recovery assessment.

## Verified starting point before migration 62

The R10 branch and remote matched `3d962d4`. Use Vercel's live alias
lookup to confirm the destination immediately before acting. Historical
deployment alias lists can include names that have since moved.

| Purpose | Deployment and commit | Evidence at inspection |
| --- | --- | --- |
| Production at `myrealhub.ca` | `dpl_3HjXNdrcYZhUiF5YwhfehRhWaZcZ` • `596324d` | Ready. Trusted TLS 1.3, certificate through February 27, 2027. Homepage, service and Auth checks returned 200. Auth identified Production. |
| Prior Production build | `dpl_GgvBMpqvXrxyPSZ1Wm2L2Hdc5Vyb` • `7f1be4c` | Ready but missing the monitored service route. The [checkpoint 4 rollout](r10-checkpoint-4-monitoring.md) recorded a 404. Do not select it for this drill. |
| Current [R10 Preview](https://my-real-nsevtq85w-myrealhub2026-1861.vercel.app) | `dpl_DbiXZF423gouFioinkNguuWdcjEd` • `3d962d4` | Ready. The R10 branch alias points here. |
| Earlier [R10 Preview](https://my-real-gnbys8vcj-myrealhub2026-1861.vercel.app) | `dpl_2ghQNgR4D4NszsyiQUAQkmN7G9qK` • `596324d` | Ready. Different deployment from Production at the same commit. |
| Persistent develop Preview | `dpl_UXtXp5PpXKJJ9vgvAoeogfCAvJeJ` • `3f9e474` | Staging callback origin. Leave unchanged. |

Both unique R10 Previews and the branch alias redirected anonymous
health requests to Vercel authentication (302). Authorized requests to
`/api/supabase/health` identified staging and `/api/health` returned
200 with `ok` true on all three. Git comparison between the two commits
showed changes only in CI, documentation, drill scripts and tests. The
application, dependency lockfile and migrations match. Use deployment IDs
to prove a switch because identical screens cannot distinguish the builds.

Both databases reported 61 migrations through `20261216010000`.
Staging matched the complete version list. The read-only staging checks
confirmed the signing and dispatch fences, no worker secret, no active
schedules, no queued HTTP calls and zero rows in all six fixture counts.
Production had two active schedules and dispatch enabled. File cleanup
and account erasure were disabled in both environments.

## Controlled staging exercise — passed

The owner authorized a temporary change to the R10 Preview only.
All times below are UTC on December 19, 2026 (December 18 in Toronto).
The deployment IDs in the starting table distinguish the two builds.

| Time | Observation |
| --- | --- |
| 02:37:50 | Live alias lookup confirmed the original Preview at `3d962d4`. Requested the earlier Preview at `596324d`. |
| 02:37:53 | Vercel confirmed the alias pointed to `dpl_2ghQNgR4D4NszsyiQUAQkmN7G9qK`. |
| 02:38:00 | Health and homepage probes passed through the branch alias. A second lookup still identified the earlier Preview. |
| 02:38:01 | Requested restoration of the original Preview. |
| 02:38:04 | Live alias lookup confirmed `dpl_DbiXZF423gouFioinkNguuWdcjEd` at `3d962d4`. |
| 02:38:14–02:38:17 | Restored homepage and health checks passed. The final mapping and staging database safeguards were verified. |

Each request to confirmed mapping took about three seconds. The two
switches and intervening probes took 14 seconds through the first
confirmation of the restored mapping. These are observed check intervals,
not downtime measurements or a Production recovery guarantee.

Before, during and after the switch, anonymous health requests to the
branch alias returned 302 to Vercel sign-in. Authorized requests returned
200 for the homepage with the monitored phrase, staging Auth identity
and service health. The Production homepage and both health endpoints
returned 200 with the expected Production backend. Direct alias checks
kept `myrealhub.ca` and `develop` on the original IDs in all three phases.
After restoration the 61 staging migrations still matched, both email
fences passed, delivery, schedules and cleanup remained disabled, and
the queued request and fixture counts remained zero.

This proves routing back to a prior working Preview and returning to the
original Preview with the same application code. It did not exercise
Production Instant Rollback, incompatible schema changes or data recovery.

### Repeat the exercise

The intended test address is
`my-real-hub-git-myr-57-r10-production-c97cf5-myrealhub2026-1861.vercel.app`.
Only use this moving branch alias while it points to the current protected
Preview above. It has served Production in the past. Do not use it for
Auth callbacks or modify the persistent develop alias.

1. Agree the short routing window with the owner. Pause pushes and
   promotions. Recheck project, alias, deployment IDs, environment, Ready
   state, sign-in protection, database identity and staging fences. Stop
   on any mismatch. Record start time in UTC and original destination.
2. Reassign only the R10 Preview alias to the earlier **Preview** ID.
   Never use Promote to Production or Instant Rollback for this exercise.
   If Vercel disallows the move, stop and record that result. Never relax
   protection or substitute a live domain.
3. Read the alias back and verify the earlier deployment ID. Confirm
   anonymous protection, authorized homepage, staging Auth and service
   health through that alias. Record elapsed time and results.
4. Restore the recorded original Preview ID even if a check fails, provided
   the alias still belongs to the exercise. If another change intervenes,
   stop and notify the owner immediately. Recheck the mapping and all
   probes, staging fences and unchanged develop and Production destinations.
   Record any failed or skipped steps. Do not claim a Production switch.

## Production rollback decision after migration 62

On December 19, the live alias and Vercel history showed Ready Production
`4310c1d` on `myrealhub.ca`. Git introduced `app/admin/verify/page.tsx` at
`9b605e7`. The Production history query from that commit's timestamp
returned only the live deployment. The preceding build `596324d` lacks
the MFA screen and `7f1be4c` also lacks the monitored service endpoint.
The successful Preview switch above tested schema 61 only.

The Vercel connector returned 403 for the rollback candidate filter.
The owner's exact [Instant Rollback options](https://vercel.com/docs/instant-rollback)
remain unverified. Even if Vercel offers the preceding deployment, **do
not select it**. A Production rollback was neither attempted nor needed.

For a regression now, prepare a fix against the current schema, pass both
CI jobs and test the protected Preview before owner promotion. After a
later release, consider retaining `4310c1d` as a fallback. Before use,
check the owner's eligible list, the deployment's original configuration,
all subsequent migrations and the affected workflow. Repeat the administrator
and customer checks if access controls changed. Do not drop MFA policies
to make an old build work.

## Production incident procedure

- **Owner** decides whether to roll back and controls Vercel release actions.
  **Operator** investigates, records UTC times, deployment IDs and sanitized
  results, and verifies recovery. The owner receives Better Stack alerts at
  `myrealhub2026@gmail.com`. See the [monitoring runbook](r10-checkpoint-4-monitoring.md).
- On a critical alert or confirmed broken release, stop promotions. Check
  the live alias, failing feature, recent change, service health and provider
  status. If the cause is database failure, a compromised key or bad writes,
  contain the affected operation first. Pause delivery through R6 controls
  if duplicates are possible. Preserve evidence and escalate data loss
  or exposure to the owner. A code rollback alone cannot repair these issues.
- For an application regression, identify the exact previous healthy
  **Production** deployment. Verify Vercel eligibility, retention, schema,
  R9 upload signing, service health, worker, Auth and current credentials
  before authorizing traffic. Never undo migrations as part of switching
  versions. If compatibility is uncertain, prepare a tested forward fix.
- In Vercel's project Deployments view, the owner checks the intended
  deployment and domain before confirming **Instant Rollback**. Vercel
  requires a previously live and retained target. Plan limits apply. Stop
  unless both eligibility and application compatibility are confirmed.
- After the switch, verify the exact live ID, HTTPS, monitored homepage,
  service health, Production Auth identity and affected workflow. Check
  Better Stack recovery and the R6 queue before any separate decision to
  resume sending. Keep privacy cleanup and erasure off.
- Vercel suspends automatic production domain assignment after a rollback.
  Once the replacement has passed CI and environment checks, the owner
  uses **Manage** on the Production tile to promote the reviewed deployment.
  Verify the live ID, domain assignment, health and original failure again.
  Record impact, time to recover and follow-up owner. See
  [Vercel Instant Rollback](https://vercel.com/docs/instant-rollback).

### Responsibilities and incident record

On December 19, 2026, the owner confirmed responsibility as the primary
incident responder. The owner monitors the Better Stack alert inbox,
acknowledges incidents and authorizes recovery actions. The owner also
handles investigation and verification until a trusted operator accepts
those duties for an incident. Record any handoff and its time in UTC.
No alternate responder or round-the-clock coverage has been confirmed.

| When | Action |
| --- | --- |
| Better Stack alerts or a critical report arrives | Owner acknowledges the incident and records the UTC start, affected workflow, last healthy release and current impact. Confirm the issue independently. For suspect account access, use a trusted device and the lost-device procedure below. |
| During investigation | Operator checks both monitors, the live deployment and the [health categories](r10-checkpoint-4-monitoring.md). Record only sanitized observations, UTC actions and results. Exclude customer content, raw logs, credentials and recovery material. |
| Delivery is uncertain | Owner pauses sending when duplicates are possible. Operator checks the [R6 queue and delivery history](r6-completion-verification.md) against provider acceptance before the owner decides whether to retry or resume. |
| Data loss or exposure is suspected | Owner contains affected writes or access, preserves evidence privately and assesses notification obligations. Do not overwrite Production. Use the [isolated recovery procedure](r10-checkpoint-5-backup-recovery.md) and respect R9 holds and deletions. Production backup coverage and recovery times remain unproven. |
| Before closing | Operator verifies the original failing workflow, both monitors and the live deployment. Owner confirms recovery, records impact, recovery time and follow-up actions with owners and due dates. If any check still fails, keep the incident open. |

Review access, recovery methods and alert routing when ownership changes.
Recheck fallback compatibility after every release or migration.

## WWW domain and HTTPS — verified

On December 19, 2026 UTC (December 18 in Toronto), the existing
`www.myrealhub.ca` CNAME already pointed to `cname.vercel-dns-0.com`.
Vercel accepted the external DNS configuration. Its project-domain and
alias lookups returned 404 for `www`, and the TLS hostname check failed.

Added only `www.myrealhub.ca` to `my-real-hub` as a permanent 308 redirect
to `myrealhub.ca`. The Vercel project and alias both confirmed the rule.
No DNS, nameserver, email, application or deployment change was needed.
The initial certificate mismatch persisted briefly during issuance and
propagation. From 02:45:51 to 02:46:07 UTC two consecutive rounds across
four observed addresses passed trusted TLS 1.3 and hostname checks. The
observed `www` certificate expires March 19, 2027 UTC. The apex certificate
still expires February 27, 2027 UTC. Recheck both on renewal.

- HTTP on `www` returned 308 to HTTPS on `www`, then 308 to the same path
  on `https://myrealhub.ca`. Starting on HTTPS took one redirect.
- The homepage, `/search?q=home%20repair&area=Ontario` and
  `/privacy?source=www` returned 200 at the canonical address. Browser
  checks confirmed all three pages rendered with their paths and query
  strings intact. The Production homepage, service and Auth checks passed.
  Production, develop and R10 Preview deployment IDs stayed unchanged.
- Windows curl 8.23.0 with Schannel reported exit 56 (missing
  `close_notify`) after a 200 response when starting from HTTP on either
  hostname. Those requests used HTTP/1.0. TLS verification succeeded.
  HTTPS-first curl completed successfully. Node followed the redirects
  and read complete HTML, and browser navigation showed no certificate
  warning. Keep the HTTP-first curl result separate from the passing checks.

## Administrator MFA

**Staging MFA exercise and cleanup passed.** CI and protected Preview
health passed at `4310c1d`. Migration 62 is verified on staging and
Production. The owner confirmed independent recovery access and the
old administrator session was revoked. The Production promotion passed
verification. The owner reached the dashboard after enrollment and
completed a fresh sign-in. The database confirmed MFA for both sessions.

Initial read-only checks found one active Production administrator and none with
a verified Auth factor. Staging had no administrators. Both databases
were at migration 61. Anonymous access to the Production dashboard
redirected to login (307). No hosted account, factor, session, Auth
setting, database or deployment was changed during this review.

### What changes with migration 62

- The existing profile role still determines who may administer the
  site. Administrator pages and actions, including R6 email operations,
  also require a verified session. A missing or failed check denies access.
  Password-only administrators use `/admin/verify` to set up an
  authenticator app or enter its current six-digit code. Customers and
  providers keep their existing sign-in flow.
- [Migration 62](../supabase/migrations/20261219030000_require_administrator_mfa.sql)
  checks the signed second-factor claim against the current user's
  live Auth session, its verified TOTP factor, account status and profile.
  A stale token after session removal fails. Restrictive policies on 13
  tables including Storage and checks in 13 privileged database functions
  protect direct requests. An administrator can still read their own
  profile for setup. Review new privileged tables and functions for the
  same checks whenever changing the schema.
- The R9 case tool recognizes schema 62. Use the version matching the
  target database. No new personal data store or file category was added.
  Keep Auth credentials and enrollment details out of case exports.

Local lint, type checks, 433 unit tests and the production build passed.
Chromium tested setup, returning sign-in, errors and account changes with
simulated Auth responses. A synthetic PostgreSQL smoke test used stand-in
functions to check the migration and session denial rules.

### December 18 verification after sync (Toronto)

**CI and preflight at `4310c1d`**

- Both jobs in [GitHub Actions run 50435884614](https://github.com/My-Real-Hub/MyRealHub/actions/runs/50435884614)
  passed. The two lockfile installs, application checks, audit, component
  tests, end-to-end tests and disposable migration replay succeeded.
  [Database job 155620295008](https://github.com/My-Real-Hub/MyRealHub/actions/runs/50435884614/job/155620295008)
  passed all 1,611 assertions in 30 files, including the corrected email
  delivery test and the administrator MFA suite.
- The isolated synthetic restore took 46 seconds. The separate Supabase
  Auth drill then confirmed password-only denial, authenticator enrollment,
  verified access and a fresh challenge after signing out and back in.
  The disposable database was stopped. Production backup acceptance
  remains deferred to prelaunch.
- Vercel marked the [matching R10 Preview](https://my-real-bvnhydi7v-myrealhub2026-1861.vercel.app)
  Ready. Anonymous access to `/admin/verify` returned 302 to Vercel sign-in.
  Both protected health routes returned 200 and Auth identified staging.
- The staging link matched `ylughhlwfipftnqrwrim`. All 61 installed versions
  matched source, the staging isolation checks passed and all six fixture
  counts were zero. The dedicated staging workdir contains a matching
  copy of migration 62. The CLI dry run listed only
  `20261219030000_require_administrator_mfa.sql`. No hosted migration,
  account change or promotion took place.

**Staging migration 62 — verified**

With owner approval, the staging-only workdir applied migration 62 at
03:19:35 UTC on December 19 (22:19:35 Toronto time on December 18).
The linked project, pooler and manifest matched MyRealHub-Staging
(`ylughhlwfipftnqrwrim`). The preflight listed only migration 62.

- The migration history recorded `20261219030000` once. All 62 versions
  matched source. A subsequent dry run reported the database up to date.
- All 13 restrictive table policies, including Storage, and all 13
  privileged function checks were present. The session check returned
  false without a session. Authenticated callers have permission to run
  the check and anonymous callers do not.
- `npm run check:staging` passed. The signing and dispatch fences remained
  in place, with no worker secret, active schedules or queued HTTP calls.
  Delivery, cleanup and erasure remained disabled. All six fixture counts
  stayed at zero.
- Both health routes on the protected `4310c1d` Preview returned 200
  after the change. Auth identified staging. No account was created or
  enrolled. No Production command or deployment was performed.

**Temporary staging administrator — sign-in exercise passed**

With owner approval, one confirmed synthetic administrator was created
only in MyRealHub-Staging. No email was sent. A password sign-in returned
the administrator profile, but `admin_session_verified()` returned false
and the dashboard growth function refused access with SQLSTATE `42501`
and `administrator_mfa_required`. After signing out that session, staging
had one confirmed administrator, zero sessions and zero factors. Dispatch
was disabled with no active schedules or queued HTTP requests.

On the protected Preview, the owner showed the initial setup prompt
and reported that an incorrect code left the dashboard blocked. The
owner then confirmed that a correct code opened the dashboard. A
read-only staging check found one confirmed test administrator with
one verified TOTP factor and a live AAL2 session tied to that factor.
There were no password-only sessions at the time of the check.

After signing out and back in, the owner reported a six-digit code
prompt without another QR code. A later staging check found one verified
TOTP factor, one password-only session created after enrollment and no
verified administrator session. The password-only session was already
over 15 minutes old at that check.

On December 19 (Toronto), the owner reported that entering a fresh code
opened the administrator dashboard again. Staging confirmed one verified
TOTP factor and a live AAL2 session created after enrollment, with no
password-only sessions. The returning administrator sign-in passed.

For the ordinary-account check, the operator removed the temporary
administrator role while leaving the verified session open. Staging
confirmed one customer with a verified session and zero administrators.
The owner refreshed the administrator dashboard and reported a redirect
to the regular customer dashboard. The verified session did not preserve
administrator access after the role change.

On December 19, the operator matched the staging-only synthetic account
against its local test record and removed it through Supabase Auth.
Read-only checks found zero users, profiles, identities, administrators,
sessions, MFA factors, challenges or active test refresh tokens. The
operator closed the sign-in window and moved the encrypted test credential
and temporary helper to the Windows Recycle Bin. The working folder was
empty. Removal of the entry on the owner's authenticator is separate.

`npm run check:staging` passed after cleanup. All 62 migrations matched,
all six fixture counts returned to zero and both staging fences passed.
No worker secret, active schedules or queued HTTP calls were present.
Dispatch, routine cleanup and erasure stayed disabled.

**Earlier run at `9b605e7`**

- [GitHub Actions run 50435363136](https://github.com/My-Real-Hub/MyRealHub/actions/runs/50435363136)
  matched the R10 branch and commit `9b605e7`. The application job passed,
  including the component and end-to-end tests. The database job replayed
  the migrations and the new `admin_mfa.test.sql` passed. One of 1,610
  assertions across 30 SQL files failed. GitHub skipped the following
  restore and Auth MFA drill.
- The older email delivery test expected three private preferences for
  an administrator without a verified session. The database returned zero.
  The local test correction clears the prior simulated service claim,
  checks denial before MFA, supplies a disposable verified session and
  retains the three-row check and the server-only delivery safeguard.
  A local PGlite simulation with the preference admin policy and migration
  62 returned zero rows before MFA, three after and zero for the next
  identity. The successful rerun above verified this correction.
- Vercel reported [Preview `9b605e7`](https://my-real-pb6qzdrww-myrealhub2026-1861.vercel.app)
  Ready on the R10 branch. Anonymous `/admin/verify` redirected to Vercel
  authentication (302). Both authorized health checks returned 200 and
  the Supabase endpoint identified staging. These checks do not exercise
  a signed-in administrator.
- Supabase displayed TOTP (App Authenticator) enabled and the AAL1
  session duration limit checked on both projects. This does not establish
  that the owner enrolled. Staging matched the first 61 migrations with
  only `20261219030000` pending. The signing and dispatch fences passed,
  there was no worker secret, all six fixture counts were zero, no jobs
  were active or HTTP calls queued, and dispatch, cleanup and erasure
  remained disabled. No hosted changes were made.

### Platform owner checks — December 19

These accounts control the infrastructure independently of application
roles. The owner enrolled personally on Supabase and Vercel. The operator used
read-only checks for platform access.

| Service | Evidence | Recovery status |
| --- | --- | --- |
| Supabase | The sole owner initially appeared under MFA disabled. After enrollment, the MyRealHub team page showed the owner under MFA enabled (1 of 1). The owner reported saving the recovery codes privately and completing a fresh Incognito sign-in with an authenticator code to access the MyRealHub organization. | Enrollment and fresh sign-in checks complete. Recovery codes were not inspected or tested. |
| GitHub | The connected account had 2FA enabled and was the sole organization owner and sole repository collaborator, with administrator access. No repository invitations were pending. | Owner confirmed access to saved recovery codes without the phone. |
| Vercel | The connected account was the sole team member and owner. The owner reported enabling 2FA and testing it successfully. The API did not expose personal 2FA status. | Owner confirmed access to saved recovery codes without the phone. |
| MyRealHub Gmail | The owner confirmed receipt of monitoring notifications in checkpoint 4 and reported that 2-Step Verification is on. This inbox is the account email for Supabase and Vercel. | Owner confirmed access without the phone. |
| GitHub mailbox | The owner reported that 2-Step Verification is on for the separate mailbox used with GitHub. GitHub's own 2FA was verified separately. | Owner confirmed access without the phone. |

On December 19 the owner confirmed access to all three platforms' recovery
codes and both mailboxes without the usual phone. No recovery codes were
inspected or consumed and no account recovery drill was performed.

The December 19 read-only Production check found 61 migrations, one
confirmed active MyRealHub administrator, zero enrolled or pending factors
and one administrator session record with no past expiry. The owner
subsequently recognized the session and authorized its removal.

The repository belongs to the My-Real-Hub organization. Its sole owner
is a single point of failure even if the sign-in email changes.
[GitHub recommends at least two trusted owners](https://docs.github.com/en/organizations/collaborating-with-groups-in-organizations/best-practices-for-organizations).
No membership or account changes were made in this review.

Use [Supabase account security](https://supabase.com/dashboard/account/security)
for the platform owner. The [Supabase MFA guide](https://supabase.com/docs/guides/platform/multi-factor-authentication)
explains that enabling MFA signs out other dashboard sessions. The owner
should store recovery codes privately before closing the setup dialog
and ensure they remain accessible if the phone is lost. Record only the
outcome here.

### Production preflight — December 19

- The local and remote R10 branch matched `4310c1d`. CI passed and the
  [tested Preview](https://vercel.com/myrealhub2026-1861/my-real-hub/DN69fvfHAdLXvt5WRZcvnifJZsXC)
  was Ready. The live apex still pointed to Ready Production `596324d`.
  Both health endpoints returned 200, Auth identified Production and
  anonymous dashboard access redirected to login.
- The Production Auth dashboard showed TOTP enabled. All 61 installed
  migration versions matched source. The 13 target tables had row level
  security enabled and all 13 expected privileged functions were present.
  Two schedules and dispatch remained active. Routine cleanup and erasure
  were disabled.
- The dedicated Production operator link and pooler matched the manifest.
  Migration 62 matched the tested staging file byte for byte. The CLI
  dry run listed only `20261219030000_require_administrator_mfa.sql`.
  No migration, promotion or enrollment took place during preflight.

### Production administrator session revocation — December 19

The owner recognized the sole password-only mobile session and approved
its removal. The operator verified the Production link and the session's
role, login time, device class and unchanged refresh history before
removing exactly that session. The associated refresh token was removed
by the database cascade. No other session was targeted.

The follow-up check found one confirmed active administrator, zero
administrator sessions, zero active administrator refresh tokens and no
enrolled or pending factors. Both health endpoints returned 200 and an
anonymous dashboard request redirected to login. The dry run still listed
only migration 62. Production remained on schema 61 and build `596324d`.

Recheck sessions and factors immediately before cutover. A session
revocation stops refresh, but [previously issued access tokens can remain
valid until expiry](https://supabase.com/docs/guides/auth/signout).
Migration 62 additionally checks for a live session. Before starting the
maintenance window, confirm the owner is ready to promote `4310c1d`
and enroll immediately.

**Owner follow-up — open.** The owner deferred the administrator password
update on December 19. Track it separately from MFA enrollment. The owner
should set a unique password privately and confirm a fresh sign-in with
MFA. Record only the outcome. No password change was performed.

### Production migration 62 — verified December 19

With the owner's approval, the dedicated Production operator applied
only `20261219030000_require_administrator_mfa.sql` at 17:09:10 UTC.
Immediately before the change the sole administrator had no sessions,
active refresh tokens or factors. The dry run listed only migration 62
and the file matched the tested staging copy.

- The database recorded migration 62 once. All 62 versions matched
  source and a second dry run found no pending migrations.
- Verified all 13 expected restrictive policies and all 13 privileged
  function guards. The verification function returned false without a
  session. Authenticated users could call it and anonymous users could not.
- The homepage and both health endpoints returned 200. Auth identified
  Production. The anonymous administrator dashboard request redirected to
  login (307). Both schedules and dispatch remained active. File cleanup
  and account erasure remained disabled.
- This database change did not promote an application or enroll a factor.
  The owner was asked to promote the tested `4310c1d` Preview immediately.

### Production application promotion — verified December 19

At 17:20 UTC after the owner's promotion, Vercel showed `myrealhub.ca`
on Ready Production deployment `dpl_CqzCVDkPVPbmoAM2SoEjcexmeQT1`.
The source branch was `MYR-57-R10-Production-Operations-Monitoring-Backups-and-Recovery`
at `4310c1d4362889f9311ee470cfe382dd88f353e4`, matching the tested Preview.

- The homepage, login, `/api/health` and `/api/supabase/health` returned
  200 over HTTPS. Both health checks passed and Auth identified Production.
- Anonymous requests to `/admin/dashboard` and `/admin/verify` redirected
  to login (307).
- The read-only database check confirmed all 62 migrations, 13 restrictive
  policies and 13 guarded functions. Both schedules and dispatch remained
  enabled. Routine file cleanup and account erasure remained disabled.
- Before enrollment, the sole active administrator had no unexpired
  sessions and no pending or verified factors.

### Production administrator enrollment — passed December 19

The owner reported reaching the administrator dashboard after entering
the authenticator code. A read-only Production check found one administrator,
one verified authenticator (TOTP), no pending factors and one unexpired
session at assurance level two (AAL2) linked to that authenticator.
This was the enrollment session.

### Production administrator returning sign-in — passed December 19

After signing back in, the owner reported a six-digit prompt without a
new QR code and successful access after entering the code. The follow-up
read-only check found one unexpired administrator session, created after
the authenticator was enrolled. It was at AAL2 and linked to the sole
verified TOTP factor. There were no pending factors.

Both health endpoints returned 200 with successful checks. Auth identified
Production. The public homepage, search and login pages returned 200
without the administrator challenge.

### Production customer sign-in — owner confirmed December 19

The owner reported that a regular customer signed in and went directly
to the customer dashboard without a code prompt. No customer session
details were collected. This check covers an existing customer account.
The deferred R2 signup and confirmation test remains separate.

### Production configuration review — December 19

- Rechecked the live Production alias at `4310c1d`. HTTPS requests to
  the homepage, login and search succeeded. The www search request returned
  308 to the apex with its query intact. Both health endpoints passed and
  Auth identified the Production project.
- The three public pages and 14 distinct linked scripts contained the
  Production Supabase origin and a public key binding. No staging reference,
  service-role JWT or Supabase secret-key pattern was detected in that
  sample. This was a targeted check of the served assets.
- Vercel metadata showed separate Production and nonproduction Supabase
  records. Both server keys were marked sensitive, one scoped to Production
  and the other to Preview. SMTP and worker signing records were confined
  to Production. No environment values were decrypted. The build checks
  configured site origins against the environment manifest.
- The passing service check covered Auth, server access to the database
  and Storage bucket metadata, runtime, queue, dispatch, quota, enabled
  worker signing configuration and SMTP configuration. It does not prove
  inbox delivery. Reuse the [R5 delivery evidence](r5-completion-verification.md)
  and [R6 worker evidence](r6-completion-verification.md). No new message
  was sent for this review.

### Rollout and verification

1. Check both CI jobs on the synced revision. Require the disposable
   database tests and the separate MFA result after the recovery drill.
   Check that a password alone fails, enrollment succeeds and a fresh
   sign-in needs another code. Never run the synthetic drill on a hosted
   project.
2. Confirm TOTP enrollment and verification are enabled on the intended
   hosted project. Local configuration does not establish hosted settings.
   With owner approval, target staging only, check that 62 is the only
   pending migration, apply it and recheck staging isolation. Use the
   protected Preview built from the same revision. Keep delivery, cleanup
   and public signup disabled.
3. Use a temporary, confirmed staging-only administrator under owner
   control. Check password-only denial, setup, rejection of a wrong code,
   dashboard access after verification, sign-out and a second sign-in.
   Verify that a normal account cannot access the dashboard. Revoke test
   sessions, remove temporary privileges and fixtures, and confirm the
   baseline counts. Record outcomes only.
4. Before Production, verify the owner can independently recover Supabase,
   Vercel, GitHub and both mailboxes, with MFA enabled and recovery
   materials stored securely offline where available. Check who can
   administer each service. Review existing app sessions and factors
   privately and resolve unexpected access first. Confirm the owner
   controls the sole administrator account and can enroll immediately.
   Arrange session revocation with the owner before
   first enrollment. Do not leave initial enrollment unattended.
5. With explicit Production approval, coordinate migration 62 and the
   owner's promotion of the tested build in one maintenance window.
   Recheck target, pending versions and TOTP settings. Expect interrupted
   administrator access while the versions differ. The owner scans the QR
   code privately, verifies, checks the dashboard, signs out and verifies
   again after a fresh login. Record only results and aggregate counts.
   Recheck Production health and normal user access.

After 62, the previously tested builds `596324d` and `3d962d4` lack
the MFA screen. Use a verified MFA-compatible rollback candidate or fix
forward. Keep the database controls in place if enrollment fails.

### Lost device or unexpected factor

Stop administrator work. The owner uses independent project access to
confirm identity and account ownership, contain unauthorized access and
revoke sessions. Secure the mailbox and reset a compromised password
before permitting enrollment. Remove a lost or compromised factor only
through authorized Supabase administration with the owner ready to
re-enroll privately. Repeat the fresh sign-in checks and review recent
privileged activity. If ownership cannot be established, keep access
blocked and use the platform's account recovery process. Never create
a bypass administrator or share QR codes, secrets, recovery links or
one-time codes in messages, logs or evidence.

See [Supabase Auth enrollment](https://supabase.com/docs/reference/javascript/auth-mfa-enroll)
and [session management](https://supabase.com/docs/guides/auth/sessions).

## Follow-up after checkpoint 6

- The [administrator password update](final-prelaunch-deferred-items.md#r10-administrator-password-follow-up)
  remains a separate owner follow-up. Production backup acceptance also
  remains open on that checklist.
- Recheck Vercel eligibility when a compatible earlier Production release
  exists. Until then, test and release a fix against the current schema.
