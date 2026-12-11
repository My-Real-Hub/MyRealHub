# R9 checkpoint 3: privacy request handling

Date: December 10, 2026 (America/Toronto).

**Checkpoint 3 complete for the agreed support-assisted scope. R9 remains in
progress.** This checkpoint defines intake, ownership verification, access/export
review and deletion planning. Actual account/file erasure and the retention
policy remain checkpoint 4 work; professional review/final publication remain
checkpoint 6. No live customer's information was retrieved or deleted.

The branch remains
`MYR-56-R9-Privacy-Terms-Support-and-Data-Lifecycle`, based on the R8 merge
`8844abc57932273add18bef38c442deea485f7a9`. All earlier uncommitted R9 work was
preserved. No commit, sync, deployment or hosted migration was performed.

## Delivered process and operator tools

- [Privacy request runbook](privacy-data-request-runbook.md): monitor the
  primary MyRealHub inbox; log receipt and response targets; verify ownership
  and recipient; assess third-party and internal information; supplement the
  database review with files, legacy identities, support/processor/log copies;
  deliver reviewed material securely; record residual retention/holds and
  temporary-copy cleanup. It does not publish personal operator details.
- `scripts/prepare-data-request.mjs` and `scripts/lib/data-request.mjs` create
  opaque private case templates and validated SQL files only. They do not
  connect to Supabase or execute SQL, send email, download files or erase data.
  Generated cases/SQL stay in ignored `audit-artifacts/r9/data-requests/`;
  sensitive results must use restricted encrypted operator storage outside
  the repository. JSON attestation is not independent identity proof.
- `supabase/operations/review-data-request.sql` is an operator-only template,
  not a migration, public endpoint or callable database function. Plan mode
  returns counts/impact flags; review mode requires case verification and
  matches the current confirmed Auth email digest. A changed destination or
  unconfirmed/absent subject fails. The actual project must still be verified
  by the operator before execution.
- Explicit field lists exclude Auth passwords/tokens, sessions, worker leases,
  fingerprints and prepared SMTP transport/raw MIME. Related shared context
  is labelled for review rather than automatically treated as releasable.
  Missing-profile accounts remain eligible for investigation. Provider cascade
  effects, surviving customer snapshots, unfinished notifications, metadata
  outside the allowlist and supplemental sources are flagged.
- Queries use one read-only repeatable-read transaction, operator-role and
  exact migration-version manifest guards, timeouts and rollback. More than
  5,000 rows or 25 MiB of record data blocks the entire record packet and
  retains scope counts; it does not silently return a partial export.

The helper deliberately has no deletion command. Its plan reports
`execution_ready: false`. The runbook explains provider/customer cascade
differences, last-administrator continuity, immutable email copies, Storage API
requirements, outstanding JWT/signed-upload tokens, holds and backup restores.
Account deletion must not be represented as complete until checkpoint 4's
approved execution and reconciliation have actually succeeded.

## New verification only

| Check | Result |
| --- | --- |
| `npx tsx --test tests/data-request.test.ts` | 7 tests passed: pending case creation, safe identifiers, verification/destination attestations, bounded read-only SQL generation, normalized email binding, non-overwriting case writes, changed schema manifest rejection. |
| `node scripts/test-data-request-review.mjs` | 7 scenarios passed against the existing disposable local schema-56 database. |
| Targeted ESLint | Passed for the two helper files, isolated harness and focused tests. |
| `npx tsc --noEmit` | Passed. |
| `git diff --check` and documentation-link checks | Passed. |

The SQL scenarios cover plan confidentiality; subject-linked customer records
and secret/unrelated-data exclusion; provider pending edits/private preferences
and destructive shared-history impact; administrator authorship and absent
profile flags; row/byte overflow; wrong/unconfirmed recipient, missing subject,
anon/authenticated/service-role and changed-history denial; and unchanged table
fingerprints after all review/denial paths.

Isolation gates verify the dedicated seed-disabled project
`myrealhub-r8-inbox-20261210`, localhost API `55821`/database `55822`, empty fixture
tables, inactive Cron and disabled email delivery. Only synthetic `.invalid`
accounts and local metadata fixtures were created. No file bytes, signed
tokens, SMTP sends or production requests were used. Synthetic Storage metadata
cleanup uses a transaction-local override only in this harness; real object
cleanup must use the Storage API. All owned fixture tables were empty again
after the run. Ignored verification evidence is in
`audit-artifacts/r9/checkpoint3/`.

R1–R8 suites were not repeated. The application pages did not change in this
checkpoint, so checkpoint 2's build/public-page browser evidence is carried
forward. Separately, the owner's latest report completes checkpoint 2's real
support receipt/reply check; that report is recorded in its checkpoint notes.

## Remaining R9 acceptance

Subsequent [checkpoint 4 verification](r9-checkpoint-4-verification.md) records
the completed local maintenance implementation/drill and the updated schema-58
review query. Its owner policy choices and live activation remain pending.
The schema-56 results above remain the original checkpoint 3 evidence.

Checkpoint 4 must establish retention periods/holds and implement/test safe
account/content/file cleanup, including late uploads, shared references and
external residual copies. Checkpoint 5 covers moderation/verification wording
and hosted sample listings. Checkpoint 6 covers professional review and final
live policy publication. This checkpoint does not claim any of those results
or completion of a real access/deletion case.
