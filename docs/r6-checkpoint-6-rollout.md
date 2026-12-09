# R6 checkpoint 6: staged production rollout

Status: **R6 application/deployed verification complete, including manual Resume**,
December 8, 2026 (America/Toronto). Initial rollout began December 4. Only the
final verification-note commit/sync remains.
Branch verified: `MYR-53-R6-Reliable-Customer-Inquiries-and-Email-Delivery-Retries`.
Earlier uncommitted R6 changes were preserved. See
[R6 completion and verification](r6-completion-verification.md).

## Targets and current state

| Target | Verified state |
| --- | --- |
| Repository | `My-Real-Hub/MyRealHub`; owner committed and synced the final R6 application as `87a673dfbecfe98ab8cdea1085bb815c9468df80`. Local and upstream matched; workspace was clean before these final documentation edits. |
| Vercel | Team `team_d9dCftWVBDAR3KyhxTDs2HDW`, project `prj_26dN6mJjiNkyJInotHZ7Cslpp1fW` (`my-real-hub`). |
| Live application | `myrealhub.ca` aliases ready Production R6 deployment `dpl_HwdDRdN1ZZF3yMyFLCySzDMedcnj`, commit `87a673dfbecfe98ab8cdea1085bb815c9468df80`, with the worker environment configured. Project/branch/SHA/alias verified through authenticated metadata. |
| Supabase | Linked project `eywzwkfeghbhwtsnjuti`. Hosted history now has **47 migrations**, latest `20261208010000`, including the final contract and additive manual Resume RPC. |
| Scheduled delivery | **Enabled after the owner's live Pause/Resume test.** Control revision advanced from `5` to `7`. Both earlier real emails were confirmed received once; failed history is retained and no active/attention jobs remain. Owner chose to keep provider alerts On. |
| Final contract | Copied unchanged from the reviewed rollout artifact into root migrations and applied after the verified R6 deployment and live save/receipt check. Ordinary table/column INSERT is closed; authorized creation/receipt RPC grants remain. Migrations 46–47 are committed/synced in `87a673d`. |

Only read-only Vercel metadata was accessed. Existing SMTP/service credentials
were not decrypted or changed. The worker Secret is saved as Production-only;
the explicit flag is verified as exactly `true`. The owner rebuilt Production;
the valid signed scheduled request proves the deployed worker matches Vault.
Website/browser operations remain owner-operated.

## Completed release preparation

Read-only hosted preflight confirmed compatible extensions, 41 migrations and no
existing outbox. Production has pg_cron 1.6.4 available, pg_net 0.20.4 available,
pgcrypto and Vault; the additive migration installs the needed extensions.

The four-file dry run matched exactly the reviewed R6 expansion:

1. `20261204010000_add_inquiry_submission_idempotency.sql`
2. `20261204020000_add_inquiry_notification_outbox.sql`
3. `20261204030000_add_inquiry_email_worker.sql`
4. `20261204040000_add_inquiry_email_operations.sql`

They were applied with `supabase db push --yes`, without a seed, reset or historical
email backfill. Hosted readback confirms both new inquiry RPCs published, private
queue schema/functions inaccessible to API roles, worker RPCs inaccessible to
ordinary callers, raw operations/queue tables ungranted and the fixed worker URL
restored. There are zero outbox jobs, attempts, recovery events or dispatches.
Existing inquiry count remained **22**, including two legacy sent results and no
legacy pending/failed results. No external email was sent during that expansion
step; the later scheduled-send check is recorded below.

These four files are now applied production history. Future corrections require
forward migrations; do not rewrite them.

## Contract rehearsal and tests

The dedicated seed-free local database remains
`myrealhub-r6-idempotency-20261203`, API `55621` and DB `55622`. The reviewed
contract artifact was copied unchanged into **only that isolated workdir's**
migrations and applied as `20261204050000`. Its local history now has 46 entries.
The local dispatcher remains disabled, with no retained fixture accounts/jobs.

Older conversation tests now create their valid inquiry through the authorized
atomic RPC. Their sender/recipient/administrator/private-data assertions remain
intact. Tests distinguish expansion compatibility from contracted rejection.
The older delivery-field guard and expand-to-contract transition are still
exercised using explicitly documented transaction-only fixture grants that roll
back. The new contract suite checks the real initial ACL/history phase before
its rehearsal, then verifies the supported creation path and denied callers.

| Verification | Result |
| --- | --- |
| Full SQL on expansion schema 45 | **1,097 assertions / 18 suites passed**. |
| Full SQL on contracted schema 46 | **1,097 assertions / 18 suites passed**. |
| Handler/database/SMTP/operations on schema 46 | **25 scenarios passed**. |
| Inquiry/outbox API on schema 46 | **20 checks passed**. |
| Application checks | Checkpoint 5's current application passed lint, types, 280 unit/action tests, 41 offline component tests and production build. This checkpoint changed SQL tests/documentation only. |
| Hosted verification | Read-only metadata/history/ACL checks passed after applying the four additive migrations. No hosted fixture/test account was created. |

Sanitized evidence is ignored under `audit-artifacts/r6/checkpoint6/`.
The full SQL/API suites were run in isolation; these results do not claim
deployed browser or inbox acceptance.

## Remaining live checks and rollout

The owner commit/sync and Production deployment steps are complete. Continue on
the current R6 branch. The final contract is now applied and must be retained in
the final Git handoff. R7 has not started.

Deployment identity, inquiry save/receipt recovery, queue visibility and real
email receipt are verified. Controlled administrator recovery/pause remain:

The owner-provided screenshot confirms the administrator Email delivery page
renders its status cards, all initial counts are zero, and both delivery and
schedule show **Paused**. No setup/load error is shown beyond the expected
incomplete-activation notice. This verifies the initial administrator view only.

Before the first live inquiry test, hosted metadata still shows 22 inquiries,
zero keyed submissions/jobs, 45 migrations and disabled dispatch. The owner's
Northline listing is active/accepting, uses in-app inquiries and has optional
email alerts off. The first save/receipt-recovery check will preserve that
preference and should create no email job.

The owner's refreshed customer-page screenshot shows `Your inquiry is saved`,
the conversation link and disabled `Inquiry saved` button. Hosted readback
confirms exactly one new keyed inquiry, one initial message, and no notification
job with `not_requested`, matching the alerts-off preference. Total inquiries
advanced from 22 to 23. No duplicate was created during the observed save/refresh.
This establishes live save and receipt recovery; it does not simulate a lost
connection or prove automatic retry, which retain their isolated test evidence.

After this check, the unchanged reviewed contract was copied into root migrations
and applied with the migration CLI. Hosted readback confirms 46 recorded
migrations, no ordinary/anonymous column INSERT, contract readiness/stamp,
preserved authenticated RPC grants and disabled Cron/control. The saved inquiry
remains intact. No signing key was installed or email sent.

On December 8, the owner saved the controlled test preference. Hosted readback
confirms Northline remains active/accepting with in-app delivery and optional
inbox email alerts **on**, with a private destination configured. The database
still has 46 migrations, one keyed inquiry and zero jobs; Cron/control remain
disabled. Enabling alerts did not retroactively queue the earlier opted-out
inquiry. The next check is one explicitly new customer inquiry and its queued job.
The original alert preference was off; restore it after testing unless the owner
chooses to keep alerts enabled.

The owner then explicitly started a new customer inquiry and refreshed the live
provider page. The screenshot still reports the inquiry saved and its email
notification queued. Hosted readback confirms **24 total inquiries, two keyed
submissions and exactly one notification job**. The new inquiry has one initial
message and one generation-1 `inbox_alert` job in `ready` state, with zero
attempts and no prepared SMTP payload. Its owner/private destination snapshot
matches current configuration without exposing the address in the evidence.
The earlier alerts-off inquiry remains `not_requested` with no job. The two
explicit inquiries have different submission UUIDs, and the observed refresh
created no duplicate inquiry, initial message or job.
Cron/control remain disabled and no Vault key is installed. Live administrator
visibility of this waiting job and worker setup/delivery remain to be checked.

The next owner screenshot confirms the live administrator In progress view shows
exactly one Northline notification, matching the saved inquiry ID, with status
**Waiting**, zero attempts and no earlier generations. Delivery/schedule remain
Paused. This verifies live administrator visibility of the queued work.

The new 32-byte random signing key is now installed in Supabase Vault under
`myrealhub_inquiry_worker_signing_key`. The provisioning operation checked the
contract and paused state first, refused to replace an unrelated existing key,
and verified equality server-side without returning the key. Existing SMTP and
service credentials were not retrieved or modified.

Its temporary local copy was encrypted with Windows DPAPI for the current user
inside the Git-ignored `audit-artifacts/r6/checkpoint6/worker-key/` folder, whose
ACL is restricted to that user and SYSTEM. Temporary plaintext SQL is removed
after each operation. A local `Copy-WorkerSigningKey.ps1` helper decrypts only
this newly generated key into the owner's clipboard for private Vercel entry;
it prints no key. No signing material is in application source, chat or evidence
metadata. After the matching deployed key and actual email receipt were verified,
the protected copy and both temporary setup helpers were removed. Runtime keys
remain in Vault and the Production Secret. No temporary plaintext SQL remains.

The owner's Windows PowerShell initially could not resolve the DPAPI type.
The copy helper now explicitly loads the required assembly when it is absent,
following the [PowerShell Add-Type guidance](https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.utility/add-type?view=powershell-5.1).
Its no-copy verification mode successfully decrypted/validated the same protected
key in both Windows PowerShell and PowerShell Core, without changing the stored
key, printing its value or modifying the clipboard. Provisioning uses a hex
conversion supported by both runtimes. No key rotation or production setting
change was needed for this compatibility fix.

The owner reported saving the key after using the corrected copy helper. Vercel
metadata confirms `INQUIRY_EMAIL_WORKER_SECRET` exists as a **Production-only
Secret** (`sensitive` type), with no branch override. Its value was not retrieved.
The server/local protected-copy match and the deployed worker's matching key are
verified through the successful signed native scheduled send.

Vercel metadata now confirms the Production-only Config
`INQUIRY_EMAIL_WORKER_ENABLED`, and its non-secret value was verified as exactly
`true`. The Secret's value was not retrieved. The owner then rebuilt the R6
Production deployment. Vercel metadata verifies new ready deployment
`dpl_8YZ3YkyvkNemVHKNFgnpT1g6LYXw` serving `myrealhub.ca` from the same tested
R6 source commit.

After rechecking all 46 migrations, the contract, key format, paused state and
the single controlled ready job, `set_inquiry_email_dispatch_enabled(true)`
enabled the named Cron schedule/control atomically. The **native scheduled run**
then succeeded: a signed pg_net request reached Production with HTTP 200, its
nonce was durably observed and the worker completed the matching job.

The email service accepted the real notification on **attempt 1**, with no
classified error. Job state and participant email status changed atomically to
`sent`. The immutable prepared payload is retained. The inquiry, initial message
and notification generation each remain singular. The owner separately confirmed
that the inquiry is visible in MyRealHub and the actual notification email was
received. Both the saved-message and real email checks passed.

Two additional live backend authorization probes passed:

- An unsigned POST returned **HTTP 403** before privileged work.
- A server-signed request reusing the consumed nonce (with a fresh signature
  timestamp) returned **HTTP 200 / `replayed`**. The durable dispatch count,
  accepted SMTP attempt count, inquiry and job counts all stayed at one.

The replay probe used the private signing function inside the database; no key
was returned to the caller. Its extra pg_net response is recorded separately
from the normal Cron event. These probes accessed the API endpoint only, with no
browser/HTML automation or account-session extraction.

1. **Completed:** exact local/remote/deployed SHA and `myrealhub.ca` alias verified.
   Updated Production build, configured environment and matching signed-worker
   authentication are verified.
2. **Completed:** initial administrator page, live save/receipt recovery,
   explicit new inquiry, one queued notification and its live administrator
   In progress visibility are verified. The scheduled worker has since completed
   the queued notification.
3. **Completed:** reviewed contract copied/applied through hosted migration
   history; ordinary INSERT denied. The migration awaits final Git handoff.
4. **Completed:** Vault key, Production-only Secret, exact `true` flag and rebuilt
   Production worker verified through an authenticated native scheduled send.
   Preview stays disabled. Protected temporary-copy/helper cleanup is complete.
5. **Completed:** native schedule/HTTP/worker observation, both real inbox
   receipts, duplicate prevention, administrator pause/recovery and operator
   resume verified. Owner explicitly selected provider alerts On.
6. **Git handoff remaining:** commit/sync the applied contract and completion
   notes on the current R6 branch. Verify the intended next branch before R7.

Pause delivery before rollback or key rotation. Preserve inquiries/jobs/history.
The final contract must not be reversed to revive an older client bypass.
The separately deferred R2 signup/resend check remains unchanged.

The owner clicked the live administrator pause control. Their screenshot shows
Delivery and Schedule Paused. Hosted readback confirms control `enabled=false`,
Cron `active=false` and control revision advancing from 3 to 4. At that point
there were zero active jobs, one retained sent job and one accepted attempt; the
original inquiry remained present. The pause applies to this scheduled inquiry-notification
pipeline; Auth confirmation/password-reset delivery remains separate.

The controlled recovery check will use one additional explicitly new owner test
inquiry while the schedule is paused. After its job is verified, a trusted
server-only claim/pause operation can simulate a preparation failure for that
single job before any SMTP attempt. This uses the existing lease-checked worker
API and records `needs_attention`/`payload_invalid` without changing SMTP
credentials or provider destinations. The owner will recover that notification
through the live administrator UI, preserving the inquiry and earlier history.
The owner submitted `R6 recovery test` while paused. Hosted readback confirmed
one new inquiry/initial message/job, a distinct submission ID, an unchanged valid
owner/destination snapshot, and zero attempts. Totals became 25 inquiries and
two jobs (the earlier sent notification plus this ready test job).

The controlled failure has now been injected through those existing service-only
claim/pause RPCs in one guarded transaction. It was scoped to request
`5915c985-83b6-4914-9380-1b6e93310765` and generation-1 job
`77f8a016-cf08-42ae-bbef-904be877c473`. The claim's private payload/lease stayed
inside database variables and were not returned. Post-check confirms
`needs_attention` / `payload_invalid`, public email status `failed`, revision 3,
zero SMTP attempts and the original one inquiry/message/job retained.
The earlier notification remains sent; Cron/control remain disabled.
This is a deliberately simulated preparation failure, not a genuine production
SMTP outage. No shared service credentials, destination or inquiry content were
changed. The owner's live administrator recovery action is the next check.

The owner then clicked the live administrator recovery action. Hosted readback
confirms exactly one audit record with a canonical administrator actor,
`definite_failure` resolution and expected old revision 3. The old generation
became cancelled, and exactly one generation-2 job was created with a new provider
idempotency key and unchanged message snapshot. The original inquiry, submission
ID and one initial message remained; total inquiries stayed at 25.

After verifying that only this recovered job was ready, the operator resumed
the schedule. The next native Cron/pg_net invocation returned HTTP 200 and the
worker completed the matching recovered job. Generation 2 reached `sent` on
its first SMTP attempt, with no error, while the failed generation retained
`payload_invalid` and zero attempts. There is one actual SMTP acceptance for
this inquiry, two accepted attempts across both send tests, one recovery audit,
two sent jobs and one cancelled historical generation. No active/attention jobs
remain. This demonstrates recovery without customer resubmission.

Final hosted catalog checks confirm all 46 migrations, the contracted creation
surface, RLS and private schema/table/function boundaries. Worker RPCs remain
service-only with fixed owners/search paths; administrator RPC ACLs remain
authenticated-only with their canonical administrator checks. Ordinary/anonymous
direct inquiry INSERT remains closed. The owner confirmed exactly one recovery
email arrived and explicitly chose to keep provider alerts On. A final state
check confirms both Cron/control enabled and idle without error, no
active/attention jobs, two sent jobs, one cancelled historical generation,
two accepted attempts and one administrator recovery audit. The recovery inquiry
still has one initial message.

The operator, rather than the owner's recovery button, performed the separate
Supabase resume operation after verifying the replacement job. At that point the
page exposed Pause only. Core R6 application/live checks were complete; the
owner then requested the manual Resume control described below.

## Manual Resume follow-up — December 8

The owner requested administrator control of resumption without a separate
Supabase operation. Pause has no automatic restart; recovery only queues work.
The updated page displays Resume when paused and Pause when enabled, with
immediate pending/success disabling and a refresh from saved server state.
An outdated tab cannot override a newer decision because each operation carries
the expected control revision.

The new authenticated Resume RPC uses the existing canonical administrator
check (including confirmed, nonanonymous, nondeleted, nonbanned Auth state).
Anonymous, customer, provider, missing-profile and service callers are denied.
It validates the contract/Vault/scheduler prerequisites and atomically enables
both control and Cron. The server action additionally checks that the deployed
worker is configured; no signing key is sent to the browser.

Validation: all 1,137 SQL assertions in 19 isolated suites, 284 unit/action tests,
44 offline component tests, lint, TypeScript and production build passed.
Migration `20261208010000_allow_admin_inquiry_email_resume.sql` was the only
pending migration in the guarded hosted dry run and was then applied through
history. Readback confirms 47 migrations and the expected RPC grants/owner/empty
search path. Enabled control/Cron and revision `5` were preserved; no delivery
was triggered and no preference was changed by this migration.

The owner committed/synced `87a673dfbecfe98ab8cdea1085bb815c9468df80` and deployed
it to Production. Authenticated Vercel metadata confirms that exact R6 commit is
Ready, targets Production, belongs to the intended project, and serves
`myrealhub.ca`. The local/upstream hashes matched and the workspace was clean.
Before the live controls test, hosted readback showed enabled control/Cron at
revision `5`.

The owner then confirmed both Pause/Resume buttons are working. Hosted readback
showed enabled control and Cron at revision `7`, zero active/attention jobs,
two accepted attempts and provider alerts still On. The operator performed no
toggle during this check. This verifies the owner resumed sending through the
deployed app. Evidence: `manual-resume-production-deployment.json`,
`manual-resume-deployment-baseline.json` and `manual-resume-owner-check.json` in
the ignored checkpoint artifacts.

**R6, including this follow-up, is complete.** Only these final completion notes
need commit/sync on the R6 branch; no application redeployment is required for
that documentation-only handoff. Verify the intended R7 branch before any R7
implementation.

## Sending capacity and public-launch sizing

The owner asked how overload is handled. The current rollout configuration is
one Cron dispatch per minute and at most one job/SMTP attempt per invocation:
approximately **60 automatic notification attempts per hour across the app**.
Retries consume the same capacity. A burst of 100 requested emails would take
roughly 100 minutes to drain with successful attempts and no new arrivals.
Inquiries that commit successfully are already available in MyRealHub while
their notifications wait. Sustained arrivals above the sending rate grow a
backlog, visible through waiting counts, oldest work and overdue status.

This is a conservative starting configuration, not a measured launch-capacity
guarantee. Submission/database capacity has not been established with realistic
load tests, and inquiry idempotency does not limit deliberately distinct
submissions. The current readiness plan assigns durable quotas/rate limits and
email-amplification controls to R7 and representative load checks to R11.
Before public launch, agree expected peak traffic and acceptable email delay,
then measure and tune bounded sending capacity within actual provider quotas.
This discussion changes no runtime throughput and starts no R7 implementation.
