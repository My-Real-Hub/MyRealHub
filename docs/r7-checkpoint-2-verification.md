# R7 checkpoint 2: shared durable quota foundation

Status: **checkpoint 2 complete in isolation**, December 8, 2026
(America/Toronto). R7 is not complete; application integration, hosted Auth/
provider checks and the reviewed production rollout remain.

Branch: `MYR-54-R7-Rate-Limiting-and-Abuse-Prevention`, based on `8078ca2`.
Checkpoint 1's uncommitted notes were preserved. No commit, sync, deployment or
hosted migration was performed during this checkpoint.

## Implemented foundation

Pending migration `20261208020000_add_shared_abuse_quota_engine.sql` adds:

- Private action/scope/rule configuration for the checkpoint-1 policy, plus
  private accepted-operation/event history and configuration audit records.
- Exact rolling-window count and cost admission using database time.
  Upload-ticket cost is fixed by trusted configuration at 5 MiB, without a
  caller-selected cost argument.
- A single fixed synchronization row for each of nine actions. A real row
  update serializes all scopes/windows for that action across processes.
  Rejected requests create no subject/IP-specific synchronization rows.
- Payload/scope-bound operation replay, namespaced by canonical account or
  trusted network identity where applicable. A changed payload or recipient
  binding under an existing operation key conflicts.
- A soft decision for future worker deferral and a transactional helper that
  raises `PT429` with safe retry-after seconds when new business work is limited.
  A later failure rolls the quota admission back with the business transaction.
- Canonical account/server/operator guards; private helpers and tables have
  fixed ownership/search paths, RLS, and no raw API-role privileges. This
  migration adds **no public generic consume/reset endpoint**.
- An operator-only allowance update with expected-revision checks, validated
  values, mandatory reasons and audited edits. Policy updates retain usage.
- Bounded cleanup of operations older than 48 hours, cascading only their quota
  events. The named ten-minute Cron job is installed **inactive** for later
  reviewed activation. Each call removes at most 1,000 expired operations.

Admission writes the synchronization row even for a replay or denial, but a
denial adds no accepted-operation event and does not extend an existing wait.
The row write also detects stale repeatable-read snapshots through a PostgreSQL
serialization error. Lock waits are bounded to two seconds; timeout/configuration
failures cannot return an allowed decision.

For initial traffic, serialization per action keeps the enforcement and metadata
bound simple. Different actions have separate rows. This is not a measured
production-throughput claim; R11 must evaluate contention and tune the design
before any scale claim.

## Policy clarifications

The seed policy preserves the proposed user-facing limits. Two additional
global safety limits bound activity and public-search usage:

| Operation | Global allowance |
| --- | --- |
| Conversation read/status activity | 2,000/minute, 50,000/day |
| Location-filtered directory requests | 300/minute, 10,000/day |

Every action has a required global rule. Global identity is injected by the
private engine, so no caller can choose a different global bucket. Optional
verified-account and screenshot scopes must be derived by their future trusted
wrappers. SMTP/geocoder policy values remain provisional until upstream limits
are checked. None of these rules is connected to live feature traffic yet.

## Verification

| Check | Result |
| --- | --- |
| New quota SQL suite | **82 assertions passed**, using transaction/rollback fixtures. |
| Full SQL regression | **1,219 assertions / 20 suites passed** on schema 48, including existing role, RLS, listing, account, email and R6 inquiry/worker/recovery tests. |
| Independent-process integration | **15 scenarios passed** against real local PostgREST and two independently spawned loopback HTTP adapter processes. |
| Existing application unit/action tests | **284 passed**. |
| ESLint | Passed for the repository, including both new JavaScript test scripts. |
| Diff consistency | `git diff --check` passed. |

The process test observed an actual database lock wait, rather than relying only
on simultaneous Promise creation. Eight requests across two distinct PIDs used
exactly three allowances; five received 429 and matching `Retry-After` values.
A restarted process saw the same exhausted allowance. Other scenarios verified:

- Exact replay at the limit and changed-payload conflicts.
- Account-scoped UUIDs, caller-ID rejection by the fixture adapter, shared
  global limits, and retained usage after increasing/decreasing policy.
- Transaction rollback after admission and recovery after a lost HTTP response.
- An overlapping repeatable-read transaction aborting with `40001`; retry in a
  fresh transaction succeeding.
- A competing request failing closed on bounded lock timeout.
- Anonymous denial at the trusted fixture bridge.

The SQL suite also verifies canonical customer/provider/admin identities,
missing/banned/unconfirmed/anonymous/deleted accounts, service-role impersonation,
raw table/helper restrictions, rolling expiration, the longest violated wait,
byte costs, conditional screenshot scopes, optional account scopes, configuration
failure, policy audit/CAS, and bounded retention cleanup.

These are foundation tests. The HTTP adapters are isolated test fixtures, not
two deployed Next.js instances or proof that inquiry/message forms already
enforce quotas. No browser was automated and no production inbox was used.

## Isolation, cleanup and reproduction

Dedicated stack: `myrealhub-r7-quotas-20261208` under
`audit-artifacts/r7/checkpoint2/isolated`, API `127.0.0.1:55721` and DB
`127.0.0.1:55722`. Seed execution is disabled. Only configuration, reviewed
migrations, SQL tests and email templates were copied; hosted credentials or
root linked-project state were not copied.

The process harness rejects any other project/API/DB address. Generated local
keys stay in memory and pass to child processes over IPC, not command-line
arguments or logs. Its temporary public service-only bridge exists only in this
stack and is removed afterwards. Fixture usage is cleaned only after assertions;
fixture policy changes are restored through the audited configuration helper.
Audit history remains.

Final isolated readback: 48 migrations, latest `20261208020000`; zero Auth
accounts, inquiries, quota operations or quota events; nine fixed fences; no
temporary fixture RPC; quota cleanup inactive. The previous R6 isolated stack
and hosted project were not reset or altered.

```powershell
supabase test db --workdir audit-artifacts/r7/checkpoint2/isolated
node scripts/test-abuse-quotas.mjs audit-artifacts/r7/checkpoint2/isolated
npm test
npm run lint
```

Ignored evidence: `quota-sql.log`, `sql-suite.log`, `quota-process.log`,
`unit-tests.log`, `lint.log` and `verification.json` under the checkpoint artifact
directory. Migration 48 is pending the later hosted rollout; do not run a linked
push as part of checkpoint 2.

## Integration contract for later checkpoints

**Quota replay is not a business receipt or permission to repeat a side effect.**
Business RPCs must recover their durable existing inquiry/message/report result
before charging again. They must preserve business idempotency beyond quota
history cleanup. Upload replay recovers the existing immutable reservation;
an actual fresh upstream request/SMTP attempt needs its own trusted operation
identity. Clients never choose identities/costs/subjects for a server-only meter.

Validate roles and ownership and acquire required business-context locks before
the relevant quota fences, using a consistent order across all alternate paths.
When a transaction needs multiple action budgets, acquire those actions in a
consistent order and raise on a denied business admission so earlier admissions
also roll back. HTTP attempt charging and worker deferral have separate,
documented semantics.

Checkpoint 3 will connect inquiry and conversation/message operations, including
legacy RPCs and rejection notes, and test preserved R6 receipt recovery and
notification deferral. Later checkpoints cover feedback/uploads, network
identity/location/Auth, user-facing errors and production activation.
