# R6 checkpoint 5: scheduled dispatch and administrator recovery

Verified December 4, 2026 (America/Toronto) on
`MYR-53-R6-Reliable-Customer-Inquiries-and-Email-Delivery-Retries`, base
`e3669d8`. Earlier checkpoint work was preserved.

**Checkpoint 5 implementation and isolated verification are complete. R6 remains
in progress.** Production is unchanged; no hosted R6 migration, deployment,
signing-key installation, activation or external email occurred. All R6 changes
remain uncommitted.

## Scheduled delivery

Migration `20261204040000_add_inquiry_email_operations.sql` installs a named
Supabase Cron job, `myrealhub-inquiry-email-dispatch`, on a one-minute schedule.
The job and private dispatch control are disabled in the migration transaction.
The additive expansion does not revoke the old application's INSERT permission.

The dispatcher runs only when explicitly enabled, the creation contract is
complete and due work exists. An advisory lock and a recent unresolved HTTP
request check bound overlapping dispatches. Each request uses the fixed
`https://myrealhub.ca/api/internal/inquiry-email-worker` URL, exact `{}` body,
timestamp, fresh UUID nonce and HMAC-SHA256 signature from checkpoint 4.
The worker still processes at most one job per invocation.

The random 32-byte hex key will be installed privately under Vault name
`myrealhub_inquiry_worker_signing_key`, matching Production's server-only
`INQUIRY_EMAIL_WORKER_SECRET`. No real key is present in source/migrations.
Queued HTTP headers contain a short-lived signature and nonce, with no reusable
Bearer credential or signing key. Missing/mismatched keys cannot authorize work.
Preview remains disabled by the route's environment check.

Private dispatch events retain sanitized HTTP outcomes and correlate their nonce
with durable worker receipt history. HTTP 200 without that receipt is reported
as `worker_not_observed`. HTTP errors, timeouts and missing responses remain
observable; raw HTTP/SMTP errors, secrets and email recipients are not projected.
Dispatch events have a 14-day retention policy; worker nonce history uses its
existing seven-day policy.

## Administrator operations

`/admin/dashboard/email` is linked from the administrator dashboard and requires
the administrator role. Data and actions use the caller's session client rather
than a service client. Every database operation independently checks the actual
authenticated role plus canonical confirmed, non-anonymous, non-deleted,
unbanned Auth identity and administrator profile.

The page shows queue counts, overdue work, schedule/HTTP/worker health, paginated
delivery statuses and recent attempt history. A load failure is visible rather
than displayed as an empty healthy queue. It offers status refresh and a
revision-checked pause action. Activation/secrets are deployment operations;
the page provides no enable or arbitrary-destination control.

Recovery requires a current job revision and a stable administrator operation
UUID. It preserves the original inquiry, initial message, submitted snapshot and
all earlier generations/attempts. A new generation, new provider idempotency key,
audit decision and pending participant status commit together. Exact repeated
operations are read-only; stale competing operations conflict. An audit failure
rolls back the replacement job and old-state changes.

Unknown/started earlier outcomes require an explicit confirmation that the
administrator checked the email provider and established non-delivery. An
accepted attempt or successful delivery forbids recovery. Current owner validity,
private notification destination and optional-alert opt-out are rechecked under
the same context-first lock order as the worker. Changed destinations can be
snapshotted only by this reviewed new-generation operation.

The UI disables actions immediately during/successfully after submission,
refreshes status after success and focuses errors. It preserves review state
through React's native reset and keeps the operation UUID through same-row
refreshes. Unknown results require refreshing before another decision.

Administrator responses omit private recipients, submitted sender/content,
prepared MIME, provider idempotency keys, lease tokens and credentials.
Ordinary/API service roles have no direct operations-table grants or callable
private dispatcher helpers. The service-only queue-presence boolean has an
actual service-role check and returns no recipient or message data.

## Publication boundary and deferred contract

A read-only linked migration-history check confirmed that production's latest
version is `20261202030000` (41 migrations); no R6 version was applied. Therefore
the two unreleased expansion files could be corrected safely:

- Migration 42 no longer publishes the creation/receipt API before an outbox
  exists. Isolated replay through 42 proves both authenticated EXECUTE grants
  are absent and the outbox relation does not yet exist.
- Migration 43 installs the atomic outbox, then publishes both RPCs in the same
  transaction. Existing production migrations were not edited.

Pre-edit copies and the readback are retained in ignored checkpoint evidence.
The full isolated sequence now applies 45 migrations successfully.

`supabase/rollout/20261204050000_contract_inquiry_creation.sql` is deliberately
outside the migration directory. Checkpoint 6 must copy the reviewed artifact
unchanged into migrations and apply it through the migration CLI **after**
deploying the replacement creation RPC/form. It removes ordinary table and
column INSERT privileges and stamps the validated contract.

Historical R5 pending/failed rows are never automatically adopted or replayed.
An administrator may explicitly adopt one only after the contract has been in
place for 30 minutes, the request timestamp is current and non-delivery has been
reviewed. This wait allows earlier inline sends to settle; it is not proof of
non-delivery. Recovery reuses the old inquiry without inventing a submission ID.

Adopted legacy rows have null submission IDs, so this migration also fences their
old service acknowledgements using actual queue membership. The narrow helper
is VOLATILE to observe a committed adoption after a racing UPDATE/row-lock wait.
A real concurrent old-R5 acknowledgement was blocked behind adoption and then
denied; it could not mark the new queued generation as sent.

## Verification

The dedicated seed-free database remains
`myrealhub-r6-idempotency-20261203`, loopback API `55621` and DB `55622`, under
`audit-artifacts/r6/checkpoint2/isolated`. No hosted reset or owner account change
was performed.

| Check | Result |
| --- | --- |
| Fresh migration replay | 42 unpublished boundary verified; replay through 44 and apply 45 passed. |
| Full isolated SQL | **1,072 assertions / 17 suites passed**, including 82 new operations/dispatcher checks and all 990 earlier assertions. |
| Unit/action suite | **280 passed**, including nine new administrator-action checks. |
| Worker/operations integration | **25 scenarios passed** through the real handler, local Auth/PostgREST, local SMTP and real pg_net. |
| Inquiry/outbox regression | **20 real API checks passed** again. |
| Offline components | **41 passed**, including six new review, disabled-state, refresh, conflict and operation-ID cases. Fixtures stay on `about:blank`; all network is blocked. |
| Static/build | ESLint, TypeScript and production build passed. The admin email page and worker endpoint are dynamic routes. |
| Cleanup | Disposable accounts/listings/inquiries/jobs/history removed; SQL fixtures rolled back; local Vault key/HTTP adapter override removed; expansion grants restored; Cron and control disabled. |

The integration harness substitutes only the private HTTP adapter to direct
**local** pg_net to a bounded host fixture endpoint. The endpoint runs the actual
compiled POST handler and real local database/SMTP path. It verifies matching
Node/database HMAC bytes, durable replay prevention, corroborated HTTP/worker
health, disabled-handler failure, administrator pause, concurrent recovery and
exact repeated-operation safety. The deferred contract was exercised locally:
old direct customer INSERT is denied while the authorized RPC remains usable.
All temporary activation/Vault/adapter/contract metadata is restored afterward.

These are isolated tests, not real-inbox receipt or a deployed Next/browser
acceptance claim. SMTP provider acceptance is distinct from inbox delivery.
No application website was opened or automated.

Reproduction, after copying current migrations/tests into the dedicated workdir:

```powershell
supabase test db --workdir audit-artifacts/r6/checkpoint2/isolated
node scripts/test-inquiry-worker.mjs audit-artifacts/r6/checkpoint2/isolated --operations
node scripts/test-inquiry-idempotency.mjs audit-artifacts/r6/checkpoint2/isolated --outbox
npm run check
npm run test:components
```

The two API harnesses run sequentially against the empty dedicated database.
`test-inquiry-email-operations.mjs` is the guarded worker harness's helper,
not a standalone hosted test. Passwords and signing keys are random in memory;
the SQL suite's rollback-only key is a test fixture.
Sanitized logs, migration boundary evidence and manifest are ignored under
`audit-artifacts/r6/checkpoint5/`.

## Checkpoint 6 handoff

Continue on the verified R6 branch. Preserve all uncommitted earlier work.
R6 completion still requires the following ordered rollout and live checks:

1. Review/stage the final branch and additive migrations 42–45 with dispatch off.
   Recheck hosted history and configuration rather than assuming this readback
   remains current. Apply only additive migrations first.
2. Deploy the replacement application to Production with worker disabled.
   Verify its stable-ID creation and receipt paths before contracting the old
   client's INSERT surface. Preview remains disabled.
3. Add/apply the deferred contract through migration history. Adapt older tests
   tied to the removed INSERT entry point to use the authorized RPC without
   weakening their authorization checks; verify post-contract SQL/API security.
4. Install matching Production/Vault signing keys privately, configure the
   explicit worker flag and verify the deployed endpoint/configuration.
   Enable the named schedule only after these prerequisites pass.
5. Perform owner-operated deployed inquiry, status, admin recovery/pause and
   controlled real-inbox checks. Observe dispatch/worker health and retain proof
   that a notification failure does not require a new inquiry.

Pause dispatch before a rollback; a send already in progress may still finish.
Preserve pending jobs and accepted inquiries, and do not restore ordinary INSERT
privileges or roll back to an app that depends on that bypass. Pause and update
both key locations together when rotating the signing secret. Prepared payloads
are intentionally held for review when their service/signing identity changes.

The separately deferred R2 fresh-signup/resend check is unchanged.
R6 completion and the Git handoff must be announced separately when achieved.

Primary references reviewed for this checkpoint:

- [Supabase Cron](https://supabase.com/docs/guides/cron)
- [Cron job operations](https://supabase.com/docs/guides/cron/quickstart)
- [pg_net requests, response retention and post-commit dispatch](https://supabase.com/docs/guides/database/extensions/pg_net)
- [Supabase Vault](https://supabase.com/docs/guides/database/vault)
- [Queued HTTP header visibility](https://supabase.com/kb/troubleshooting/database-roles-can-read-request-headers-queued-by-pg_net-ad6357)
