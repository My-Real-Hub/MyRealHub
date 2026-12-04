# R6 checkpoint 6: staged production rollout

Status: **in progress**, December 4, 2026 (America/Toronto).
Branch verified: `MYR-53-R6-Reliable-Customer-Inquiries-and-Email-Delivery-Retries`.
Earlier uncommitted R6 changes were preserved. **R6 is not complete.**

## Targets and current state

| Target | Verified state |
| --- | --- |
| Repository | `My-Real-Hub/MyRealHub`; local base `e3669d8`. R6 changes are uncommitted. |
| Vercel | Team `team_d9dCftWVBDAR3KyhxTDs2HDW`, project `prj_26dN6mJjiNkyJInotHZ7Cslpp1fW` (`my-real-hub`). |
| Live application | `myrealhub.ca` still aliases ready R5 deployment `dpl_3pxDimsYXRjkcx2iNBJvC4CLnT5F`, commit `fe8217b9d2b1fabb8053cbb430047f38e6915b62`. No R6 deployment was created. |
| Supabase | Linked project `eywzwkfeghbhwtsnjuti`. Hosted history advanced from 41 to **45 migrations**, latest `20261204040000`. |
| Scheduled delivery | One named Cron job installed **inactive**, private control **disabled**, no Vault worker key, no dispatches/attempts/jobs. |
| Final contract | Still deferred under `supabase/rollout/`. It is not in root migrations and has not been applied to hosted Supabase. Ordinary INSERT remains available for the current R5 app. |

Only read-only Vercel metadata was accessed. Existing SMTP/service credentials
were not decrypted or changed. The new worker variables are not yet configured.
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
legacy pending/failed results. No external email was sent by this rollout work.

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

## Next owner handoff and remaining rollout

Continue on the current R6 branch. In VS Code, review and commit the R6 changes
and Sync Changes. Suggested message: `R6 reliable inquiries and email retries`.
Do not switch to R7 or place the deferred contract in root migrations yet.

After the source commit is synced:

1. Verify the exact pushed SHA and create a Production build from that R6 commit
   with worker dispatch disabled. Confirm it serves `myrealhub.ca`.
2. Owner-check stable-ID inquiry saving, receipt recovery and administrator queue
   visibility. Saved inquiries may wait pending while the worker is disabled.
3. Copy the tested contract into root migrations, apply through recorded hosted
   migration history and verify old ordinary INSERT is denied. Preserve this
   migration in the final Git handoff.
4. Configure matching private Production/Vault signing keys and the explicit
   server-only worker flag. Keep Preview disabled. Rebuild Production for changed
   environment values before activation.
5. Activate the named dispatcher and verify real schedule/HTTP/worker observation
   plus controlled owner-inbox receipt, duplicate prevention, recovery and pause.
6. Record the final deployed commit/history and acceptance evidence. Announce R6
   completion separately from any remaining Git handoff; verify the next branch
   before starting R7.

Pause delivery before rollback or key rotation. Preserve inquiries/jobs/history.
The final contract must not be reversed to revive an older client bypass.
The separately deferred R2 signup/resend check remains unchanged.
