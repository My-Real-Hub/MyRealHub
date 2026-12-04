# R6 checkpoint 2: inquiry submission identity

This is the checkpoint-2 snapshot. The current application integration is
recorded in [checkpoint 3](r6-checkpoint-3-verification.md).

December 3, 2026 (America/Toronto). Verified on
`MYR-53-R6-Reliable-Customer-Inquiries-and-Email-Delivery-Retries`, based on
`e3669d8` (merged R5). The earlier R5 documentation/Git handoff is complete.

**Checkpoint 2 implementation and isolated verification are complete. R6 remains
open.** These changes are uncommitted for the owner's review/Git handoff.
No hosted migration, deployment, production account change or email send occurred.

## Implemented foundation

- Expand migration `20261204010000_add_inquiry_submission_idempotency.sql` adds a
  nullable submission UUID and immutable database-computed binding, with
  `UNIQUE(sender_user_id, submission_id)`. Legacy inquiries are not backfilled.
- `create_inquiry_submission` derives the sender from Auth, locks/rechecks the
  confirmed, unbanned account and existing customer/provider profile, normalizes
  the input, and serializes matching account/key pairs. It returns the original
  receipt for a matching retry; changed provider/content returns `PT409`/HTTP 409.
  The unique constraint independently rejects duplicates.
- The existing transaction trigger creates the first conversation message.
  Duplicate requests create neither another inquiry nor another initial message.
  A failure in that trigger rolls back the parent and releases the submission key.
- `get_inquiry_submission_receipt` recovers a saved result without resubmitting
  personal details. Lookup is sender-scoped, including after a provider pauses or
  unlists. A missing receipt returns null; it does not authorize rotating the key.
- Both public RPCs have fixed owners/empty search paths and authenticated-only
  grants. Canonical Auth/profile checks deny administrators, missing profiles,
  missing/deleted/banned/unconfirmed identities and anonymous Auth users.
  Anonymous and service-role API callers cannot invoke these user operations.
- Private helpers have no anonymous/authenticated/service schema or function
  grants. The receipt includes only inquiry/provider/submission IDs, creation
  time, channel, public email state and the created/reused flag. It includes no
  private notification address or submitted message.
- Reusable TypeScript helpers distinguish saved, conflict, invalid, denied and
  unknown outcomes. A transport failure never implies a new submission ID.
  The intent store persists only opaque IDs/state in injected tab session storage,
  scoped to account/provider. Reloads preserve pending/saved IDs; only an explicit
  new intent after a saved receipt can rotate one. Blocked/corrupt storage and
  stale responses fail closed.

The submission key does not prevent legitimate account deletion. Existing
`ON DELETE SET NULL` behavior retains the inquiry with an anonymized sender.

## Verification

Dedicated, seed-free Supabase project: `myrealhub-r6-idempotency-20261203`;
loopback API `55621`, database `55622`. It was created separately from the stopped
R5 test project. All 42 source migrations applied from scratch, including the new
R6 migration. No production seed or hosted connection was used.

| Check | Result |
| --- | --- |
| Full isolated SQL suite | **827 assertions / 14 suites passed**, including 81 new inquiry assertions and all 746 existing assertions. |
| Real local Auth/PostgREST harness | **14 checks passed**. Generated customer/provider/admin/missing-profile accounts and anonymous/service API calls exercised actual grants and role checks. |
| Concurrent duplicate API calls | A local-only slow trigger forced overlap; `pg_stat_activity` confirmed an advisory lock wait. Both requests returned the same ID, with one created flag, one inquiry and one initial message. The trigger was removed. |
| Lost HTTP responses | A loopback proxy deliberately cut responses before forwarding and after a confirmed database commit. Recovery/retry reused the key and left one inquiry/message. |
| Conflict/ownership | Changed text/target returned real HTTP 409; another account could not recover the original receipt. A separate explicit intent could reuse identical text. |
| Transaction failure | An injected initial-message exception rolled back the parent and child; retry with the original ID succeeded once. |
| Cleanup | Temporary accounts, listings, private destinations, inquiries, messages and the API slow-trigger function were removed. SQL fixtures rolled back. |
| Unit/action suite | **238 passed**, including 19 new normalization, receipt, unknown-outcome and intent-storage tests. |
| Static/build checks | ESLint, TypeScript and production build passed. |

SQL role fixtures cover anonymous Auth, unconfirmed, banned, deleted and
nonexistent Auth users in addition to actual API accounts. These cases are not
claimed as new real-inbox tests or owner-operated application browser tests.
No component or live-site browser check was needed for this unwired foundation.

Commands, after preparing the dedicated local stack with seed disabled and
current migrations/tests/templates copied into its workdir:

```powershell
supabase test db --workdir audit-artifacts/r6/checkpoint2/isolated
node scripts/test-inquiry-idempotency.mjs audit-artifacts/r6/checkpoint2/isolated
npm test
npm run lint
npm run typecheck
npm run build
```

The API harness refuses a different project/API/database port, requires an empty
Auth database, creates random in-memory credentials and performs cleanup.
Sanitized logs and the verification manifest are ignored under
`audit-artifacts/r6/checkpoint2/`.

## Boundary and next checkpoint

**Do not deploy this foundation on its own.** The current public form/action still
uses R5's unkeyed INSERT and inline mail path. It is intentionally not connected
to the new RPC yet. Legacy unkeyed INSERT remains allowed in this expand phase,
so duplicate prevention is not claimed for the current deployed website.

Checkpoint 3 adds the private durable outbox atomically to creation and connects
the form/action to stable IDs and receipt recovery. Subsequent work implements
the leased worker, retry policy, signed scheduling, operator visibility and
deployment/contract checks. The final contract revokes ordinary direct INSERT
and closes legacy acknowledgement bypasses. Outbox/worker, actual retry delivery,
deployed interruption tests and R6 acceptance remain unverified.

Continue on the same R6 branch. Commit/sync is separate from these passing local
checks and has not been performed by the agent. The owner's deferred R2
fresh-signup/resend/consumed-link manual retest remains unchanged.
