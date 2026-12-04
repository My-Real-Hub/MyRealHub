# R6 checkpoint 3: atomic outbox and inquiry form

This is the checkpoint-3 snapshot. Current worker progress is recorded in
[checkpoint 4](r6-checkpoint-4-verification.md).

December 3, 2026 (America/Toronto). Branch verified:
`MYR-53-R6-Reliable-Customer-Inquiries-and-Email-Delivery-Retries`, base
`e3669d8`. Earlier uncommitted R6 work was preserved.

**Checkpoint 3 implementation and isolated verification are complete. R6 is
still in progress.** No production migration, deployment, credentials change,
account change or real email send occurred. Changes remain uncommitted.

## Saved inquiry and durable notification

Migration `20261204020000_add_inquiry_notification_outbox.sql` adds
`app_private.inquiry_email_jobs`. A keyed inquiry with requested email creates
one job through an AFTER INSERT trigger in the same transaction as the inquiry
and its existing trigger-created initial message. The unique submission key and
job generation constraints prevent duplicate inquiries/messages/jobs on replay.
An outbox persistence error rolls the whole creation back.

The queue snapshots the private destination, provider identity and original
message details. It stores state, next-attempt time, sanitized error code,
attempt/lease fields and a stable provider idempotency key. The original snapshot
cannot be changed; the rendered delivery payload becomes immutable once the
future worker prepares it. Jobs start with no send attempts or rendered payload.

Missing/invalid private email configuration produces a saved inquiry with a
generic failed-notification state and a job needing attention. There is no
fallback to a login/public listing email. Email opt-out saves with
`not_requested` and no job; relay still requests email independently of the
optional inbox-alert switch.

The queue has RLS, no ordinary/service table grants and no exposed Data API
schema. Customers, providers, application administrators, anonymous users and the
generic service client cannot read/edit raw jobs. The existing R5 service
acknowledgement and direct service result writes are blocked for keyed inquiries;
the future worker must use its own validated lease operation.

Legacy unkeyed inquiries are not adopted or replayed. Their existing behavior
remains compatible during expansion; final direct-INSERT revocation is later.

## Application integration

The inquiry action now calls the authenticated creation RPC. It never resolves a
private recipient, loads a service credential or sends SMTP inline. It verifies
the expected signed-in account, validates/normalizes fields, lets the database
enforce ownership/availability, and returns only the minimal saved receipt and
appropriate conversation link. A cache-refresh failure cannot undo the save.

The form now:

- Disables Send until it has a safely persisted account/provider-scoped ID and an
  authenticated receipt lookup has completed.
- Keeps the same pending ID through errors, uncertain responses, reloads and
  revalidation. Unknown outcomes use receipt recovery; unavailable recovery
  blocks Send and offers a status check.
- Shows the saved receipt and conversation link, with Submit disabled immediately.
  Notification delay/failure never asks the customer to resubmit the inquiry.
- Allows a new ID only through the explicit **Send another inquiry** control.
  The new intent clears the old draft deliberately.
- Prevents React's automatic native form reset from discarding failed/conflicting
  edits. Retained text remains readable/copyable during a blocked status check.
  A conflict shows that the current edits were not sent.
- Stores only opaque IDs/state, without contact details or message text. A
  restored saved receipt does not show empty/default fields as the old inquiry.
  Changing accounts remounts the scope; late old-account responses cannot settle
  the new account's form.

## Verification

The existing dedicated, seed-free R6 stack was upgraded locally from 42 to 43
migrations (latest `20261204020000`). Project:
`myrealhub-r6-idempotency-20261203`; API `55621`, database `55622`.
The earlier R5 test stack/data were preserved.

| Check | Result |
| --- | --- |
| Full isolated SQL suite | **878 assertions / 15 suites passed**: 51 new outbox assertions plus the 827 earlier assertions. |
| Real local Auth/PostgREST harness | **20 checks passed** with `--outbox`, including overlapping duplicate requests, real lost HTTP responses, one job per inquiry, private-schema denial, opt-in/out and blocked legacy acknowledgements. |
| Queue persistence failure over the API | An injected queue error left no parent, initial message or consumed key. Retrying the same ID after removing the failure created one inquiry/message/job. |
| Missing email destination | Inquiry/message persisted; a private job recorded `recipient_unavailable`, no send attempt and no unsafe address fallback. |
| Unit/action suite | **245 tests passed**, including updated action coverage that forbids inline delivery/admin-client imports and verifies recovery/account binding. |
| Offline React components | **35 tests passed**, including 13 new inquiry checks. Double-submit, commit-before-reload, lost responses, storage failure, conflict text preservation, account switching and React native resets were exercised. |
| Static/build checks | ESLint, TypeScript and production build passed. |
| Cleanup | Generated Auth accounts, listings, conversations, private preferences, jobs and failure/slow-trigger helpers were removed. SQL fixtures rolled back. |

Component fixtures run on `about:blank` with all network blocked and explicit
local action/storage substitutes. Real API checks use the isolated database,
not the application website. This is not a claim of live browser/email testing
or a deployed worker. No owner credentials or real inboxes were used.

Reproduction commands after copying the current migrations/tests/templates into
the dedicated seed-free workdir:

```powershell
supabase migration up --local --workdir audit-artifacts/r6/checkpoint2/isolated
supabase test db --workdir audit-artifacts/r6/checkpoint2/isolated
node scripts/test-inquiry-idempotency.mjs audit-artifacts/r6/checkpoint2/isolated --outbox
npm test
npm run test:components
npm run lint
npm run typecheck
npm run build
```

Sanitized local evidence/manifest: `audit-artifacts/r6/checkpoint3/` (ignored).
The checkpoint-2 SQL fixture now supplies a valid inbox notification destination
so its pending-alert assertion remains meaningful with the outbox installed.

## Handoff

**Do not promote this intermediate checkpoint to production.** The changed form
requires the R6 RPC/outbox migrations, and queued jobs still need the worker.
Production continues to use the previously deployed R5 path.

Next is checkpoint 4: leased worker operations, immutable SMTP preparation,
attempt/error records, controlled retries and safe handling of changed
preferences/ambiguous outcomes. Signed scheduling, operator visibility, final
legacy access restrictions and deployed owner-operated checks must also pass
before R6 completion. The new public form and backend must be rolled out as a
complete working bundle; no standalone checkpoint-2/3 migration is authorized
or applied here.

The rollout must also prevent publishing the new creation RPC before its outbox
trigger is installed, and check that every keyed inquiry requesting email has a
job before activation. Resolve that migration/permission sequence before hosted
expansion; this checkpoint upgraded only the isolated stack.

Stay on the current R6 branch. No staging, commit, push or branch switch was
performed by the agent. The separate R2 manual signup/resend retest remains
deferred as requested.
