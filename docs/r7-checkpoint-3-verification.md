# R7 checkpoint 3: inquiry, conversation and notification integration

Status: **checkpoint 3 complete locally/in isolation**, December 8, 2026
(America/Toronto). R7 is still in progress.

Branch verified: `MYR-54-R7-Rate-Limiting-and-Abuse-Prevention`.
All earlier uncommitted R7 work was preserved. No hosted migration, deployment,
Git commit/sync or real-inbox email was performed during this checkpoint.
Migrations 48 and 49 remain pending the reviewed hosted rollout.

## Resulting behavior

| Surface | Implemented result |
| --- | --- |
| Inquiry creation | Canonical account and account/provider quotas are charged in the same transaction as a new inquiry, initial message and requested outbox job. A fresh UUID cannot reset the allowance. |
| Inquiry recovery | Exact saved submission replay and receipt reads occur before quota consumption. Recovery works at the limit and after the listing is unavailable. Changed saved payloads still conflict. The post-trigger R6 receipt is preserved, including initial notification failures. |
| Conversation messages | New keyed RPC returns a checked, durable receipt. It recovers an existing reply before quota checks, including after later archive and quota-history cleanup. Changed text or target under the same operation conflicts. |
| Canonical conversation scope | Multiple inquiry/request IDs for the same customer/listing share a pair budget. The budget is scoped by sending actor, so a provider's replies and the customer's replies have their own allowances. The bounded pair key uses a deterministic UUID digest, never email/text. |
| Rejection notes and legacy RPCs | Notes share the message budget; rejection/status activity and its note commit or roll back together. All retained legacy message/status signatures enter the same gate. Their implementation functions are moved to the private schema with API execution revoked. A legacy unkeyed call represents a new operation; retry-safe clients use the new keyed interfaces. |
| Read markers | Genuine read-marker writes use the activity allowance. Already-read requests do not write/spend another mutation allowance. Saved messages still load if marking read is throttled, with a safe notice. |
| Client retry handling | Tab storage retains only opaque IDs, state and a digest. The draft stays in the form during uncertain sends; no message/note text is persisted in intent storage. Reload/re-enter/retry reuses the pending key. Changed uncertain work must check its earlier receipt before a new operation can start. |
| Quota errors | Recognized denials give safe retry guidance and retain the draft. A definite rate denial allows an edited retry with a fresh intent. Session changes, malformed receipts and unknown transport outcomes cannot be reported as success. |
| Saved write / failed refresh | A checked committed receipt remains a success even if the subsequent read/cache refresh fails. The user is told it is saved, rather than encouraged to submit another message. |
| SMTP allowance | The final SQL send gate checks global and provider budgets before starting an attempt. Exhaustion leaves the inquiry pending and reschedules the existing job with `notification_quota_wait`; no SMTP attempt or first-attempt window is consumed. Its lease is released. |
| R6 delivery safety | Waiting preserves immutable payload, recipient and email identity. Becoming eligible clears the resolved quota-wait reason. A proposed delay beyond the existing 23-hour safe retry window stops for review instead of extending the window or inventing a new email key. |

The new private business-receipt table is separate from the temporary quota
ledger. It stores identity/binding hashes and minimal receipt metadata, not a
copy of the message/note. Auth-account or conversation deletion cascades the
corresponding receipts; quota cleanup does not.

## Migration and application changes

Pending `20261208030000_enforce_inquiry_and_conversation_quotas.sql`:

- Retains the existing inquiry RPC signature and inserts the shared gate only
  for genuinely new work, preserving R6's post-trigger receipt refresh.
- Adds keyed message/status RPCs and a caller-scoped receipt lookup. The Auth
  account, current role and conversation ownership are checked canonically.
- Keeps legacy response shapes behind public metered wrappers, with private
  base implementations inaccessible to anonymous/authenticated/service API roles.
- Acquires Auth/profile/context locks before action fences; status activity is
  charged before its message budget, consistently across keyed/legacy paths.
- Extends the existing service-only worker start gate with soft quota deferral.
  Its existing `handled` response works with the current worker, which does not
  call SMTP or acknowledge delivery on that result.

The application uses the keyed interfaces through user-bound Supabase clients.
Server actions also compare the form's expected account to the current session.
The client prevents repeat clicks while pending, focuses errors, preserves
drafts, and distinguishes saved, confirmed-denied and uncertain results.
No service credential was added to client code.

## Verification

| Check | Result |
| --- | --- |
| New inquiry/conversation/worker SQL integration suite | **61 assertions passed** against the default quotas, with rollback-only policy adjustments for focused thresholds. |
| Full SQL suite on schema 49 | **1,280 assertions / 21 suites passed**. |
| Real Auth/API business workflow harness | **8 scenarios passed**, including two independent authenticated HTTP adapter processes with observed database overlap. |
| Shared-store process regression | **15 scenarios passed again** on schema 49, including restart, concurrency, lost-response, lock-timeout and repeatable-read checks. |
| Application unit/action tests | **303 passed**. |
| Offline component suite | **51 passed**, including seven new message/rejection/draft/storage/retry cases. Network was blocked and pages remained `about:blank`. |
| Application check | ESLint, TypeScript and production build passed via `npm run check`. |
| Consistency | `git diff --check` passed; source/tested migration hashes match. Fixture policy values were verified restored to baseline. |

The business harness used generated confirmed local Auth accounts, real
PostgREST calls and two distinct process IDs. A test-only insert delay established
actual lock overlap. Four competing new inquiries admitted exactly the default
pair allowance of two; the others returned HTTP 429 with numeric retry metadata.
Receipt/replay stayed available. A lost message response recovered through the
other process without another reply/charge. The legacy signature and a second
request ID could not evade the same pair limit.

Provider reply/rejection-note checks proved separate sender budgets, one saved
note on replay and rollback of an activity admission when its message budget
was denied. Unrelated accounts could neither send nor discover a receipt.
Real worker RPC checks proved deferral and later eligibility of the same job.
The harness exercises SQL send permits only; it never invokes an SMTP transport.

These adapter processes are test fixtures, not two deployed Next.js instances.
The actual server actions have separate authentication/receipt/failure tests,
and the actual conversation component is exercised in offline React fixtures.
Owner-operated deployed smoke checks remain a later checkpoint.

## Regression fixture changes

Three older R6 integrity suites intentionally create many successful inquiries
or SMTP attempts in a single transaction. Their rollback-only setup now raises
the relevant isolated allowance through the audited helper so the original
integrity/retry scenarios can finish. These are **not** production policy
changes, and the new R7 suites/harness exercise the restrictive defaults.

Three missing-profile expectations now name the earlier canonical
`abuse_account_required` denial, still SQLSTATE 42501. No security assertion was
changed to allow the operation.

## Isolation, cleanup and reproduction

The dedicated seed-free R7 stack remains under
`audit-artifacts/r7/checkpoint2/isolated`, API `127.0.0.1:55721` and DB
`127.0.0.1:55722`. The disposable database was rebuilt from all reviewed
migrations after refining the pending migration; neither the previous R6
isolated stack nor the hosted project was reset.

Final readback: **49 migrations**, latest `20261208030000`; zero Auth users,
inquiries, messages, email jobs, business receipts, quota operations and events;
nine fixed action fences; no temporary fixture functions; cleanup Cron inactive.
Synthetic actors, keys and passwords were never printed or committed. Policy
changes were restored and only isolated fixture data was removed after assertions.

```powershell
supabase test db --workdir audit-artifacts/r7/checkpoint2/isolated
node scripts/test-abuse-quotas.mjs audit-artifacts/r7/checkpoint2/isolated
node scripts/test-abuse-workflows.mjs audit-artifacts/r7/checkpoint2/isolated
npm run check
npm run test:components
```

Evidence is ignored under `audit-artifacts/r7/checkpoint3/`:
`final-sql-suite.log`, `foundation-process.log`, `final-business-api.log`,
`application-check.log`, `final-components.log`, `final-state.json` and
`verification.json`. Earlier exploratory logs show failures encountered and
resolved; the final logs above are the checkpoint result.

## Remaining work and release boundary

Checkpoint 4 covers feedback and image/screenshot uploads, including direct
Storage bypasses and signed-capability lifetime/cleanup rules. Later work covers
trusted network identity, location/geocoder quotas, hosted Auth abuse settings,
complete retry/error presentation and the reviewed production rollout.

SMTP/geocoder ceilings remain provisional pending upstream verification.
Network request/invalid-attempt defenses are distinct from successful business
operation quotas. Do not describe every raw public read as protected by these
business limits.

Apply the reviewed database additions before releasing the client that depends
on the new keyed RPCs; legacy interfaces remain metered during that handoff.
Verify the exact Production commit/configuration and perform the owner's live
checks before closing R7. No deploy or linked migration push belongs to this
checkpoint.
