# R7 checkpoint 6: production rollout and live verification

Status: **preflight and operation rehearsal complete; awaiting owner commit/sync**.
R7 is **not complete**. Nothing has been applied or deployed to production in
this checkpoint.

Date: December 9, 2026 (America/Toronto).
Branch verified: `MYR-54-R7-Rate-Limiting-and-Abuse-Prevention`.
All earlier R7 work remains intact and uncommitted.

## Verified targets

| Target | Preflight state |
| --- | --- |
| Repository | `My-Real-Hub/MyRealHub`; current branch is R7, based on `8078ca2`. |
| Vercel | Team `team_d9dCftWVBDAR3KyhxTDs2HDW`, project `prj_26dN6mJjiNkyJInotHZ7Cslpp1fW` (`my-real-hub`). |
| Live domain | `myrealhub.ca` resolves to ready Production R6 deployment `dpl_HwdDRdN1ZZF3yMyFLCySzDMedcnj`, commit `87a673dfbecfe98ab8cdea1085bb815c9468df80`. |
| Supabase | Linked project `eywzwkfeghbhwtsnjuti`; 47 migrations, latest `20261208010000`. All existing names/versions match the local history prefix. |
| Pending migrations | Exactly `20261208020000`, `20261208030000`, `20261208040000` and `20261209010000`. Dry run confirms no additional pending migration. |
| Production configuration | Geoapify, service and worker keys are present in the expected environments. Geoapify is a Production Secret. No secret values were read. |
| Existing media | Two referenced account photos and one listing photo have owned, existing objects. No missing/unowned reference was found; no screenshot references exist. |
| Email delivery | Delivery and schedule are enabled; no queued or attention jobs. Preserve the owner's On setting. |

Only read-only hosted history, catalog and Vercel metadata were accessed.
The linked operator-role preflight also succeeded inside a read-only transaction.
There was no hosted Auth configuration change, email send, account creation,
file deletion, commit, push or deployment.

## Completed preparation

- Checkpoint 5 verified a fresh schema 51 with 1,368 SQL assertions, 330 unit/
  action tests, 64 offline component tests and 48 process/API/Auth scenarios.
  Lint, types and production build passed. R7 application code is unchanged
  during this checkpoint.
- `supabase/operations/activate-abuse-quota-cleanup.sql` checks the exact schema,
  nine actions/fences and cleanup job definition before activating only that
  maintenance job. It checks a bounded one-row expired-usage prune and leaves
  inquiry dispatch, business receipts, media and other application data alone.
- Activation was executed against the dedicated R7 database **with rollback**.
  Its temporary active state and zero-row prune succeeded; the final isolated
  cleanup job remains inactive and email dispatch remains paused.
- `supabase/operations/verify-abuse-quota-rollout.sql` returns catalog-only state.
  `scripts/check-abuse-rollout.mjs` verifies ten private tables, fifteen public
  RPC contracts, private-helper denial, protected table writes, Storage write
  closure, 45 reviewed quota rules and maintenance/delivery state.
- Catalog validation passed in isolation with the explicit isolated paused
  settings. The script's production defaults require email delivery to remain
  enabled. New operation/check files passed lint and whitespace checks.
- The four migration hashes still match the checkpoint-5 reviewed sources.
  Sanitized baseline, rules, hashes and operation outputs are retained under
  `audit-artifacts/r7/checkpoint6/` (ignored).

## Rollout order

1. **Owner commit and sync.** Commit all R7 application, SQL, tests, operation
   files and notes on the verified R7 branch. Suggested message:
   `R7 rate limiting and abuse prevention`. Keep ignored audit files, local
   environment files and credentials out of Git. Do not promote/redeploy yet.
2. **Verify the release SHA.** Confirm local/upstream commit identity, a clean
   workspace and the R7 preview's source SHA. Recheck the linked Supabase ref,
   current hosted history and dry-run set immediately before mutation. Match
   committed migration content against the reviewed hashes.
3. **Apply the four migrations.** Use only the verified linked target and the
   reviewed files. Do not use `--include-all`, `--include-seed`, migration repair,
   a broad configuration push or an unverified database URL. In particular,
   `supabase config push` is not part of this rollout.
4. **Verify before maintenance activation.** Run the read-only catalog check;
   validate it with `--expect-inactive` and the reviewed policy reference.
   The existing inquiry scheduler must stay On.
5. **Activate bounded quota cleanup.** Run the reviewed activation SQL against
   the same target. Then rerun the catalog check with normal production
   expectations. Confirm history count 51, grants/RLS, restrictive Storage
   policies, default allowances and the exact active cleanup schedule.
6. **Owner deploy the verified R7 commit to Production.** Use the R7 source,
   with the Production environment so the new Geoapify Secret is available.
   A preview rebuilt for Production is a new artifact; verify its resulting
   SHA, ready state and domain alias rather than treating the preview as the
   already-tested production build.
7. **Live checks.** Verify anonymous location autocomplete/reverse and safe
   errors, trusted-edge behavior, direct browser-role RPC denial and current
   maintenance state without flooding production or exhausting provider quotas.
   Browser account operations remain owner-operated, one check at a time.
8. **Close verification and Git handoff.** Record exact deployed SHA, database
   checks, owner results, scheduled cleanup evidence and the signed-upload
   expiry condition. Announce R7 complete only after required release checks
   are satisfied. Commit/sync final verification notes before starting R8.

The migration-first sequence preserves supported inquiry/conversation contracts.
Closing raw Storage writes makes old cached upload forms fail until users load
the new forms. Coordinate the database change and Production rebuild in a short
upload maintenance window. Existing media remains readable.

The root local Supabase configuration is not a production SMTP/Auth
configuration bundle. Native hosted settings were already reviewed and should
be preserved; no broad configuration synchronization is needed.

## Live owner checks to complete

Proceed sequentially after the new Production release is verified:

- Customer/provider/admin sessions still reach their permitted pages; logout
  ends protected access. Reuse existing accounts and keep passwords in the app.
- Account and listing photo uploads save, reload and retain their separate
  ownership. Use small test images; the quota charges a full 5 MiB reservation.
- A feedback submission with a private screenshot appears once; repeating the
  same unchanged submission recovers the original report.
- A new inquiry remains saved after refresh and has one notification job.
  Confirm the expected email once and verify a normal conversation reply.
- Check address suggestions/map matching on the deployed domain, with the
  selected provider's attribution and a retained draft on safe errors.

Existing isolated stress/concurrency and native Auth tests remain the abuse
proof. Do not run bulk signups, provider-quota exhaustion or inbox flooding in
production. Exact Geoapify key validity and the Vercel network boundary require
the new deployed release; secret metadata alone does not prove either.

## Legacy signed uploads and rollback

Previously minted signed upload capabilities can remain valid for two hours
after issuance even when ordinary write policies close. Record a conservative
database-clock bound after migration application and add two hours plus five
minutes before final launch verification. Preserve this timestamp across chats.
No upload token or signing key needs to be read or rotated for this check.

Leave the additive quota schema, receipts and tightened Storage policies in
place if the application needs a forward fix. An R6 application rollback can
restore core read/inquiry paths, but its raw upload forms are incompatible with
the new policy. Do not restore unrestricted writes, drop receipts or rewrite
applied migration history as a routine rollback.

Resend Free remains shared at 100/day and 3,000/month. Separate Auth and inquiry
limits are not reserved portions of that allowance. Preserve the durable
notification queue and review capacity without sending bulk real email.

## Current handoff

The next required action is the owner's **commit and sync** on R7.
After that, verify source identity and perform the prepared database rollout
before the owner rebuilds Production. No additional permission question is
required for the already-authorized checkpoint work.

