# R10 checkpoint 6 — Application rollback and operational safeguards

**In progress, December 18, 2026 (Toronto).** The owner-authorized
protected Preview switch and restoration passed. Production routing
was unchanged. No deployment was built or promoted. Production
backup work remains on the [prelaunch checklist](final-prelaunch-deferred-items.md).

## What a rollback does

If a release breaks sign-in, for example, the owner can point the website
back to a retained deployment that worked. The database, photos, messages
and Git history stay in place. Writes already made by faulty code remain.
The older build must work with today's database, keys, upload rules and
monitoring. Suspected data loss needs a separate recovery assessment.

## Verified starting point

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
  requires a previously live and retained target. Plan limits apply. The
  connector returned 403 on the rollback-candidate filter and no Vercel
  CLI was available here. Eligibility remains unverified. A Ready status
  alone does not establish it.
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

**Synced at `9b605e7`. A CI test correction, hosted enforcement and
enrollment are pending verification.**
Read-only checks found one active Production administrator and none with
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
  identity. The full SQL suite and Auth drill still need a new CI run.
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
   Vercel, GitHub and the recovery mailbox, with MFA enabled and recovery
   materials stored securely offline where available. Check who can
   administer each service. Review existing app sessions and factors
   privately and resolve unexpected access first. Confirm the owner
   controls the sole administrator account, has a unique password and can
   enroll immediately. Arrange session revocation with the owner before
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

## Remaining verification

- Verify the owner's available Production rollback options separately.
- Vercel metadata showed separate Production and Preview Supabase records,
  a sensitive Preview service key and Production-only SMTP and worker
  signing records. No values were requested. Production service health
  checks Auth, Storage, database, dispatch and mail configuration. It does
  not send an email. Reuse R5 and R6 evidence and finish the configuration
  review without sending customer messages.
- Complete the [MFA rollout](#rollout-and-verification) and platform
  recovery checks. Finish incident and responsibility review with the
  owner before closing checkpoint 6.
