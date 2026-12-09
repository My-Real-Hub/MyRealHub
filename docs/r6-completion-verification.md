# R6 completion and verification

**R6 application work and deployed acceptance checks are complete**, including
the manual Resume follow-up, verified December 8, 2026 (America/Toronto).
Application/tests/migrations are committed and synced in `87a673d` and deployed
to Production. The owner confirmed both controls work; hosted readback confirms
delivery and Cron enabled at revision `7` after the earlier revision-5 baseline.
Only this final documentation commit/sync remains. R7 implementation has not
started.

## Verified release and final state

| Item | Evidence |
| --- | --- |
| Branch/source | `MYR-53-R6-Reliable-Customer-Inquiries-and-Email-Delivery-Retries`; deployed application commit `87a673dfbecfe98ab8cdea1085bb815c9468df80`. Local/upstream matched and workspace was clean before these final notes. |
| Production | `myrealhub.ca`, ready Production deployment `dpl_HwdDRdN1ZZF3yMyFLCySzDMedcnj`. Owner performed the deployment; project/commit/branch/alias were verified. |
| Database | Supabase `eywzwkfeghbhwtsnjuti`, **47 migrations**, latest `20261208010000`. |
| Sending | Named one-minute Supabase Cron schedule and private dispatch control enabled; revision `7` after the owner's live Pause → Resume test. |
| Final queue | No ready/processing/retry/attention jobs. Two sent jobs, one retained cancelled failure generation, two accepted SMTP attempts and one administrator recovery audit. |
| Provider preference | Owner explicitly chose to keep optional inbox email alerts **On**. No preference rollback is required. |
| Secrets | Signing key in private Vault and Production-only Vercel Secret; enabled flag exactly `true`. Preview worker remains disabled. Temporary DPAPI key copy, setup helpers and private SQL were removed. No secret value was printed or committed. |

The four additive migrations were applied before deploying the new inquiry API
client. After a verified live save/refresh check, the reviewed contract was copied
unchanged into migrations and applied through history. Ordinary and anonymous
table/column inquiry INSERT are closed; authorized creation/receipt RPCs remain
available. Existing historical inquiries were not automatically queued or replayed.

## Acceptance evidence

| Requirement | Verified result |
| --- | --- |
| Repeated submissions do not duplicate inquiries | Account-scoped submission UUID, normalized payload binding and database uniqueness; actual Auth/API concurrency and lost-response tests passed. Live save/refresh retained one inquiry, one initial message and one initial notification job. |
| Interrupted creation is recoverable | Commit-before-disconnect and request/response loss tests recovered the same receipt/key in the isolated real API harness. The deployed customer form recovered saved receipts after refresh. |
| Inquiry survives notification failure | A controlled preparation failure held one owner test notification before any SMTP attempt. Its inquiry and initial message remained saved while public email status showed failure. |
| Retry without resubmitting | The owner used the live administrator recovery action. One audit and one replacement generation were created with the original inquiry/message snapshot preserved. Native scheduled processing accepted that notification once. |
| Failures are observable | Private job/attempt/error history, queue age, HTTP/worker health, safe administrator projection and Needs attention view verified. The earlier failed generation and error remain stored after recovery. |
| Delivery and controls work live | Actual Cron → pg_net → HMAC-protected Production route → database/SMTP → acknowledgement succeeded. Owner confirmed one initial notification and exactly one recovery email, plus the saved MyRealHub messages. |
| Restricted worker/admin operations | Full isolated role/ACL checks passed. Hosted catalog confirms private schema/tables/functions ungranted to API roles, service-only worker RPCs, administrator RPC grants/checks, fixed owners/search paths and RLS. Unsigned live HTTP returned 403; signed nonce replay returned `replayed` without another send. |
| Pause and resume | Initial recovery test used owner-operated Pause and a separate operator Supabase resume. After the follow-up deployment, the owner used the application's Pause/Resume controls and confirmed both work. Hosted revision advanced from `5` to `7` with control and Cron enabled; no additional SMTP attempt or active job appeared. Recovery/status reads do not resume delivery automatically. |

The live failure was a **deliberate, single-job preparation-failure simulation**
through the existing service-only claim/pause RPCs, not a real SMTP outage.
Shared SMTP settings and provider destinations were not changed. Temporary SMTP
rejection, permanent rejection, socket loss, acknowledgement loss, retry timing,
fencing and window expiry were exercised in isolated tests.

## Automated verification

- **1,097 SQL assertions / 18 suites** passed on both expansion schema 45 and
  contracted schema 46 in the dedicated seed-free local database.
- **25** real local handler/database/SMTP/operations scenarios passed, including
  native pg_net signing/dispatch and competing administrator recovery.
- **20** real Auth/API inquiry/outbox checks passed.
- Current application passed ESLint, TypeScript, **280** unit/action tests,
  **41** offline component tests and production build at checkpoint 5. Later
  checkpoint work changed SQL tests, the reviewed contract and documentation;
  the core release remained the deployed tested commit.
- The manual Resume follow-up passed ESLint, TypeScript, **284** unit/action
  tests, **44** offline component tests and production build. On isolated schema
  47, all **1,137 SQL assertions / 19 suites** passed, including 40 new assertions
  for administrator permissions, canonical Auth checks, stale revisions,
  deployment prerequisites, atomic Cron/control changes and no automatic resume.

Full SQL suites and generated-account tests ran only in isolation. Production
checks used owner-operated browser steps, narrowly scoped operations on the
owner's test inquiries and read-only catalog/state checks. No new production
test account or known-password administrator was created.

Evidence and reproduction are in
[checkpoint 5](r6-checkpoint-5-verification.md) and
[checkpoint 6 rollout](r6-checkpoint-6-rollout.md), with ignored sanitized logs
under `audit-artifacts/r6/checkpoint6/`.

## Operating controls and remaining release work

The provider alert preference determines whether an optional inquiry notification
is requested. The global schedule controls processing of requested notifications.
They are separate settings.

The updated administrator page offers **Pause scheduled delivery** while on,
and **Resume scheduled delivery** while paused. Delivery stays paused until an
administrator explicitly resumes it. Opening the page, refreshing status and
recovering a failed notification do not turn it back on.

Resume verifies the current administrator and expected control revision in the
server action and database. It requires a configured Production worker, a
recorded insertion contract, a valid private signing key and the named Cron
schedule. Control and Cron activation commit together. Stale forms require a
fresh review; credentials never reach the client. The action disables immediately,
and saved server state refreshes the page to show the opposite control.

Migration `20261208010000` was applied after an isolated pass and a dry run showing
only that migration. Hosted readback confirms 47 migrations and constrained
Resume RPC ownership/search path/grants. Dispatch and Cron both stayed enabled,
revision stayed `5`, accepted attempts stayed two, and provider alerts stayed On.
After committing/deploying `87a673d`, the owner confirmed both live controls work.
Readback then showed revision `7`, dispatch enabled, Cron active, two accepted
attempts, no active/attention jobs, and provider alerts On. The operator did not
toggle delivery during this owner check. A notification already sending when
paused may finish. Auth confirmation/password-reset emails follow their
separate flow.

Public-launch capacity remains a later gate: the conservative current schedule
attempts at most one notification per minute across the app (about 60 attempts
per hour, including retries). Agree peak traffic/delay targets, add the planned
R7 durable quotas/abuse controls and complete R11 representative load checks
before treating volume capacity as established.

The separately deferred R2 fresh-signup/resend retest remains unchanged.

Commit `87a673d` contains the application, tests, migrations 46–47 and the earlier
notes. Its Production deployment and owner-operated controls check are complete.
Only the completion/rollout/readiness documentation updated after that test
needs commit/sync. No application redeployment is needed for this documentation
handoff.

Keep the current R6 branch through that handoff. Verify a clean workspace and
the intended R7 branch before any R7 implementation. Pause dispatch before an
operational rollback/key rotation; preserve inquiries/history and the final
ordinary-INSERT restriction.
