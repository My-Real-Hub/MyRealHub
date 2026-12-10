# R8 checkpoint 4: production rollout

Date: December 10, 2026 (America/Toronto).
Status: **R8 functional verification is complete, including all four owner-run live messaging checks. Production serves the verified R8 release at schema 56. The verified local alignment fix and these final notes await the owner's commit/sync/deployment, live visual confirmation and merge handoff. R8 is not yet closed.**

## Verified targets and preflight

| Target | Verified state |
| --- | --- |
| Workspace | `MYR-55-R8-Provider-Profile-Links-and-Messaging-Reliability`; reviewed source committed as `2af7a2d592c2cf5eb4a3663bca9a472a3392fbc4`. The workspace was clean before migration. |
| Repository | `My-Real-Hub/MyRealHub`, matching the live deployment's Git metadata. |
| Vercel | Team `team_d9dCftWVBDAR3KyhxTDs2HDW`, project `prj_26dN6mJjiNkyJInotHZ7Cslpp1fW` (`my-real-hub`). |
| Production | Ready R8 deployment `dpl_Hn7jj3n5vE9dkkkYRMkDVJXUYbXz`, source `8b3d0c9ef1dc244bc823db5fabf5153fe15bfd5e`. Direct alias metadata confirms `myrealhub.ca` points to it. The local alignment fix is not included yet. |
| Supabase | Linked project `eywzwkfeghbhwtsnjuti`, now **56 hosted migrations**. Every hosted name/version matches the complete local history. |
| Applied migrations | `20261210010000_add_paginated_inbox_reads.sql` and `20261210020000_add_scoped_inbox_read_marker.sql`. Fresh pre-apply validation/dry run confirmed these were the only pending migrations. |
| Production compatibility | The migrations add three indexes and five functions without replacing existing R7 functions or changing existing RLS/table grants. The old application can continue running while the database is upgraded. |
| Existing operations | Inquiry delivery, its schedule and quota cleanup are enabled. Those settings remain unchanged. |

At the rollout preflight, all 30 non-document application/test sources recorded
in checkpoint 3 matched their verified hashes. The 389 unit/action tests, 28 related UI checks and
five two-session local integration scenarios are carried forward; they were
not repeated during this metadata-only preflight. The two migration files also
match the copies used by the isolated schema-56 verification.

Initial preflight was read-only. The subsequent database rollout added only the
reviewed objects/history records. Account/message data, SMTP credentials and
delivery controls were preserved. The owner subsequently deployed R8 as recorded below.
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

## Verified production database rollout

Before apply, the branch, local commit, clean workspace and linked project were
verified. All **37** reviewed files are tracked and their hashes match the
preflight record. A fresh hosted catalog check passed for schema 54 and the
fresh dry run listed only the two reviewed R8 migrations. Both migrations
applied successfully with `supabase db push --linked --yes`; no seed/reset was
used.

The production post-check passed against the isolated reference: **56** matching
migration names/versions, **five** exact function definitions/signatures with
the intended owners/settings/permissions, and **three** valid/ready indexes.
Delivery, its schedule and quota cleanup remain enabled. A separate migration
listing confirms both new versions are recorded remotely. The application
release followed this additive database rollout.

The reviewed application release is `2af7a2d`. The owner committed the rollout
notes as `8b3d0c9` and published the R8 branch. Local HEAD, the upstream tracking
ref and GitHub's branch were verified at `8b3d0c9`, containing `2af7a2d`; the
intervening changes were the two verification documents only. The owner then
deployed that revision using Production settings. The Ready deployment and
direct `myrealhub.ca` alias metadata match the exact source revision above.

Sanitized apply, post-validation, history, remote-head and Vercel metadata are
saved under `audit-artifacts/r8/checkpoint4/` alongside the original preflight.

## Final handoff, in order

1. On `MYR-55-R8-Provider-Profile-Links-and-Messaging-Reliability`, the owner
   commits/syncs the local inbox alignment correction and these final notes.
2. Deploy that new revision using **Production** settings; verify its source SHA
   and `myrealhub.ca` alias. No additional database migration is required.
3. Reload the live inbox and confirm the count badges and the unread status row
   are aligned. The completed messaging tests below do not need repeating for
   this styling-only correction.
4. Record R8 closure and finish the owner-managed merge handoff. Before starting
   R9, name and verify its intended branch and preserve any remaining R8 work.

Post-migration verification used:

```powershell
supabase db query --linked --file supabase/operations/verify-inbox-rollout.sql --output json
node scripts/check-inbox-rollout.mjs audit-artifacts/r8/checkpoint4/hosted-after-apply.json --reference audit-artifacts/r8/checkpoint4/isolated-reference.json
```

The database prerequisites have passed. If the application needs rollback,
the verified R7 deployment remains compatible with these additive database
objects; do not drop data or rewrite migration history.

## Verified live application and owner acceptance

The release was verified through deployment/alias metadata. A signed-out POST
to the actual refresh endpoint returned HTTP 401 with the expected sign-in
message, private/no-store caching and no conversation data. Authenticated live
checks used the owner's existing customer/provider accounts in separate browser
sessions; results below are owner reports, not automated production sessions.

| Check | Result |
| --- | --- |
| Provider reply reaches the customer | Appeared once automatically; the customer's unsent draft remained. |
| Customer reply reaches the provider | Appeared automatically; both the provider reply draft and optional rejection note remained. |
| Incoming reply while reading older messages | Reading position stayed put; selecting Show latest revealed the new reply once. |
| Explicit Refresh messages | Selected conversation, inbox search, reply draft and optional rejection note remained unchanged. |

Caret retention, independent inbox-page retention and refresh read-state rules
are covered by the existing automated checks; they were not additional manual
claims. All four live messaging acceptance checks passed.

## Local alignment correction

The inbox count badges no longer stretch their text toward the top of the
Refresh messages button. Controls are vertically centered, and the status row
centers New/In-app messaging beside Mark as read. The correction is confined to
styling classes in `components/messages/conversation-center.tsx`.

Targeted ESLint and the optimized production build including TypeScript passed.
The existing desktop/mobile visual checks passed. An additional offline check
using the actual component and current compiled CSS made an incoming reply
unread, displayed Mark as read and verified both badge and text centers on
desktop/mobile. Both passed, with no horizontal overflow; captures were visually
inspected. Evidence is under `audit-artifacts/r8/checkpoint4/alignment/`.
This styling correction remains local until the final handoff above.

The isolated checks already establish pagination beyond 100 and large-gap
handling; do not manufacture 100+ production inquiries or repeat earlier R1–R7
acceptance work. R4's stable provider URLs are inherited. The separately deferred
R2 fresh-signup/confirmation/resend test remains a launch item, not a passed R8
check. **R8 functional verification is complete; final alignment deployment,
visual confirmation and Git handoff remain.**
