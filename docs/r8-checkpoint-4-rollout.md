# R8 checkpoint 4: production rollout

Date: December 10, 2026 (America/Toronto).
Status: **Preflight complete. Waiting for the owner's R8 commit/sync before the production database/application rollout. R8 remains in progress.**

## Verified targets and preflight

| Target | Verified state |
| --- | --- |
| Workspace | `MYR-55-R8-Provider-Profile-Links-and-Messaging-Reliability`, based on `8de1c3d`. Checkpoints 1–3 remain uncommitted and preserved. |
| Repository | `My-Real-Hub/MyRealHub`, matching the live deployment's Git metadata. |
| Vercel | Team `team_d9dCftWVBDAR3KyhxTDs2HDW`, project `prj_26dN6mJjiNkyJInotHZ7Cslpp1fW` (`my-real-hub`). |
| Production | Ready deployment `dpl_4dZFKoux5trgTK1Qs9VmupMBZt9G`, source `d5a9ab01117eafec4d6f3f9cb9cadb7a07fd5843` from R7. Direct alias metadata confirms `myrealhub.ca` points to it. |
| Supabase | Linked project `eywzwkfeghbhwtsnjuti`, **54 hosted migrations**. Every hosted name/version matches the local history prefix. |
| Pending migrations | Exactly `20261210010000_add_paginated_inbox_reads.sql` and `20261210020000_add_scoped_inbox_read_marker.sql`. The linked CLI dry run lists only these two and applies nothing. |
| Production compatibility | The migrations add three indexes and five functions without replacing existing R7 functions or changing existing RLS/table grants. The old application can continue running while the database is upgraded. |
| Existing operations | Inquiry delivery, its schedule and quota cleanup are enabled. Those settings remain unchanged. |

All 30 non-document application/test sources recorded in checkpoint 3 still
match their verified hashes. The 389 unit/action tests, 28 related UI checks and
five two-session local integration scenarios are carried forward; they were
not repeated during this metadata-only preflight. The two migration files also
match the copies used by the isolated schema-56 verification.

There was no production schema migration, account/message change, email send, application
deployment, credential/configuration change or commit/sync during preflight.
No secret values or private account/message rows were requested.

## Prepared rollout checks

`supabase/operations/verify-inbox-rollout.sql` runs in a read-only transaction.
It returns migration history, the new R8 function signatures/settings/ACLs and
definition digests, the three index definitions/validity, required existing
dependency presence, approximate table sizes and the three operational flags.
It does not execute business RPCs or return private account/message data.

`scripts/check-inbox-rollout.mjs` validates the before/after states. A production
post-check requires an isolated reference and compares function definition
digests, arguments and index definitions as well as owner/security/settings/
execution grants. It also requires the existing production delivery/schedule/
cleanup settings to remain enabled.

Verified:

- Hosted before-state: schema 54; zero R8 functions/indexes; dependencies present;
  existing operations enabled.
- Isolated after-state: schema 56; five R8 functions and three valid/ready indexes;
  intended owners/settings/ACLs; local delivery/maintenance remains paused.
- Eight synthetic rejection cases: wrong history, anonymous execution, exposed
  private helper, altered function, altered index, missing dependency, unexpected
  overload and paused production delivery. These mutate JSON fixtures only.
- Targeted checker lint, Node syntax and repository whitespace checks passed.

Sanitized preflight/reference/dry-run/guard evidence is under ignored
`audit-artifacts/r8/checkpoint4/`. There is no new database migration or
application behavior change in this checkpoint's preparation.

## Next actions, in order

1. The owner commits and syncs all R8 source and verification documents on the
   current R8 branch. Suggested message: `R8 inbox history and automatic message refresh`.
   This produces the exact release revision for matching Git/Vercel metadata.
   An automatically created Preview is not the Production release.
2. Recheck that revision, the migration hashes, the linked Supabase project and
   the fresh pending-migration list. Apply only the two reviewed migrations with
   `supabase db push --linked --yes`. Do not seed/reset the hosted database.
3. Execute the catalog query again and validate the result against the isolated
   reference. Require all 56 migration names/versions, five exact function
   contracts and three valid indexes, with the operational flags still enabled.
4. The owner deploys the exact committed R8 revision using **Production** settings.
   A Preview promotion may rebuild with Production variables; verify the
   resulting Production deployment's source SHA and alias before live tests.
5. Complete the owner's manual browser acceptance below, then record completion
   and finish the final verification-note commit/sync/merge handoff on R8.

Prepared post-migration commands (not yet executed against production):

```powershell
supabase db query --linked --file supabase/operations/verify-inbox-rollout.sql --output json
node scripts/check-inbox-rollout.mjs <saved-output.json> --reference audit-artifacts/r8/checkpoint4/isolated-reference.json
```

Do not release the R8 application before both migrations and post-checks pass.
If only the first migration applies, leave the old application live and resolve
the remaining forward migration before proceeding. If the application needs
rollback afterward, the verified R7 deployment remains compatible with these
additive database objects; do not drop data or rewrite migration history.

## Live acceptance still pending

Use the existing customer/provider accounts and an existing conversation in
separate browser sessions. Reload both after the Production release is Ready.
Keep the recipient visible, or return to its tab to trigger the focus check.

- Leave a customer draft open while the provider replies. Confirm the reply
  appears once without a page reload and the draft/caret remains intact.
- Reverse the direction while the provider keeps a reply draft and optional
  rejection note. Confirm both remain while the customer reply arrives.
- Read higher in the thread while a new reply arrives. Confirm the reading
  position stays put and Show latest moves only when selected.
- Confirm Refresh messages works while preserving the selected thread and
  current page/search. Background checks leave read state unchanged; the
  explicit Mark as read control acknowledges the viewed snapshot.

The isolated checks already establish pagination beyond 100 and large-gap
handling; do not manufacture 100+ production inquiries or repeat earlier R1–R7
acceptance work. R4's stable provider URLs are inherited. The separately deferred
R2 fresh-signup/confirmation/resend test remains a launch item, not a passed R8
check. **R8 is not complete until the release and live checks above are recorded.**
