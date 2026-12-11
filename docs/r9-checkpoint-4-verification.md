# R9 checkpoint 4: retention and cleanup

Date: December 10, 2026 (America/Toronto).

**Local implementation and verification complete. R9 remains in progress.**
The proposed retention periods/history choice require owner confirmation and
final policy review before live activation. No hosted migration, production
account/file operation, email send, commit, sync or deployment was performed.
All earlier uncommitted R9 work is preserved on
`MYR-56-R9-Privacy-Terms-Support-and-Data-Lifecycle`.

## Delivered behavior

The [retention and cleanup runbook](retention-and-cleanup-runbook.md) defines
record purposes, eligibility/review periods, holds, temporary export disposal,
processor/cache/backup handling, restore replay and the operator's maintenance
cadence. The 24-hour unused-file, 90-day closed-feedback screenshot and 7-day
temporary-export defaults remain proposed. Monthly manual review handles
other data classes; no unrequested blanket inbox-expiry or email replay is added.

Two new migrations provide private policy/case/hold/file-job/event records,
reference and upload fences, bounded leased file removal, and support-assisted
account erasure. Both routine cleanup and account-erasure activation default
to **off**. No Cron job, browser erasure endpoint, new external service or
automatic production process is installed.

`scripts/privacy-maintenance.mjs` defaults to a read-only plan. Mutations need
an explicitly selected project/command, private server credentials, activated
database policy and reviewed case attestations where applicable. Private
reports use ignored operator folders; raw service errors/credentials are not
printed. The associated library is not imported into browser code.

Routine file work protects current profiles/listings, staged edits, message
photo snapshots, legacy Auth image references and active feedback. It checks
holds and signed-capability drain, detaches only due screenshot references,
fences reattachment/recreation, uses the Storage API for actual removal and
requires origin absence before recording success. Failures remain queued or
need attention, with safe errors, leases and a finite attempt budget. Separate
workers claim separate jobs; a lost response is recoverable.

The upload action now confirms the signed URL's handoff under the canonical
account lock after signing. It does not return a token when closure refuses
that confirmation. Closure records the latest reservation/signing cutoff plus
two hours and a 15-minute margin; it does not treat banning as URL revocation.

Verified customer/provider closure has `begin`, `erase` and `finish` phases.
It rejects administrators/holds and drains activity, removes direct identity
and authored content plus related notification copies, archives affected
threads, and preserves the other participant's messages. A stripped inactive
provider shell replaces the old account-to-listing cascade, retaining readable
customer history. Shared files block Auth deletion until their disposition is
reviewed. R5's canonical email invariant remains intact until hard Auth deletion
removes Auth/profile rows. A trigger independently blocks premature Auth deletion.

The checkpoint 3 review query now includes relevant privacy records and retained
history identifiers, upload signing timestamps and the reviewed schema-58
manifest. The public Privacy draft explains the proposed periods and closure
behavior without claiming the schedule is already active. Public naming and
contact remain MyRealHub, Ontario, Canada and the primary inbox only.

## Verification

| Check | Result |
| --- | --- |
| Focused case, maintenance and upload-action tests | **21 passed** (7 case/SQL-generation, 8 maintenance orchestration, 6 related upload-action tests). |
| Local maintenance integration | **8 scenarios passed**, using actual Storage uploads/removals and Auth Admin operations. |
| Updated read-only data-request SQL contracts | **7 scenarios passed** on schema 58, including teardown adapted to the protected provider relationship. |
| Final database definitions/permissions | **20 function bodies match final source**; role grants and five private tables' RLS/permissions passed. Null batch limits reject with `22023`. |
| Targeted ESLint / TypeScript | Passed. |
| Optimized Next.js 16.4.6 build | Passed, including TypeScript. |
| Changed Privacy page only | **2 focused anonymous desktop/mobile browser checks passed**: proposed periods/history text, draft/noindex, primary contact, readable layout, no overflow/page errors or serious/critical automated accessibility findings. |
| Documentation links / whitespace / branch | Passed. |

The maintenance scenarios cover disabled activation and unauthorized roles;
reference protection across all known stores; screenshot holds after detachment;
reattachment prevention; failed Storage calls and false acknowledgements;
concurrent workers; account/admin/hold/drain guards; retained shared history and
notification-copy removal; blocked shared-file closure; resume and actual Auth
removal; late/previously unused signed capabilities; and customer erasure.

Tests target only the guarded seed-disabled local project
`myrealhub-r8-inbox-20261210` at API `127.0.0.1:55821` / database `55822`, with
inactive Cron and disabled sending. Schema 56 was advanced by the two R9
migrations, with local function corrections during development. Final installed
bodies were compared with source; R1–R8 migrations/suites were not replayed.

The synthetic account deadline was advanced locally to exercise later phases
without waiting hours. Real unexpired signed tokens were then tested against
the persistent fences, including an unused upload path. This is not a waiver
of the production drain or a claim that a real two-hour expiry was waited out.
No real customers or production credentials were used in the fixtures.

All synthetic database records and actual Storage objects were removed. Final
local policy flags are off and all fixture tables are empty. The read-only
test's metadata-only fixtures remain distinct from the maintenance test's
actual files. Ignored evidence is in `audit-artifacts/r9/checkpoint4/`; the
related read-only SQL result is in `audit-artifacts/r9/checkpoint3/`.

## Handoff and remaining work

Application changes are local and uncommitted. Hosted schema remains untouched
by R9. Apply the reviewed migrations before deploying the new upload action;
then drain old instances/capabilities, complete policy review and explicitly
activate maintenance. Installing/deploying alone never authorizes a real
person's deletion. Each case still needs ownership verification, reviewed
scope, hold checks, completion response and residual-copy handling.

Subsequent [checkpoint 5 work](r9-checkpoint-5-verification.md) completes local
moderation/verification changes and prepares two tested example quarantines.
Before final R9 acceptance, confirm proposed owner choices and actual vendor
retention settings, complete the coordinated hosted rollout, and obtain
appropriate professional review/final publication in checkpoint 6.
The separate deferred R2 fresh-account confirmation/resend retest is unchanged.

During [checkpoint 6](r9-checkpoint-6-rollout.md), the owner confirmed the
other-participant-history choice and 24-hour/90-day/7-day defaults on December
11. Professional review, deployment and intentional activation remain pending;
the original local evidence and disabled production boundary above are unchanged.
