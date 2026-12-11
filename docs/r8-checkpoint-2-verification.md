# R8 checkpoint 2: inbox pagination, search and older messages

Date: December 10, 2026 (America/Toronto).
Status: **Checkpoint 2 complete locally and in isolation. R8 remains in progress.**

The workspace remains on the verified branch
`MYR-55-R8-Provider-Profile-Links-and-Messaging-Reliability`, based on `8de1c3d`.
Checkpoint 1's uncommitted work was preserved and extended. No commit, sync,
production migration or application deployment was performed.

## Application behavior

Both dashboards now use checkpoint 1's protected, complete inbox queries.
The previous dashboard query that fetched only 100 requests has been removed.
Provider grouping and totals come from the database across the complete
authorized history, rather than from grouping a truncated client list.

- The inbox shows 25 conversations per page with Previous/Next controls,
  current/total page counts, and complete overall/unread totals.
- Search inbox, or Enter in the search field, searches names, subjects and
  message bodies across authorized history. It can discover a buried message
  beyond page one even when its text is absent from the current preview.
  Search and unread changes start on page one; failed queries preserve the
  last successful list and provide a focused error with retry guidance.
- Pagination, filtering and searches keep the current conversation open.
  A shared inquiry link outside page one is resolved independently, without
  inserting the linked conversation into that page or corrupting its count.
- Conversations load the newest 50 messages. Load older messages follows the
  full-precision cursor, merges by message ID, and preserves reading position.
  Equal-millisecond timestamps retain their database microsecond ordering.
- Reply drafts and provider rejection notes are held separately for each
  stable conversation key. A provider group's newer representative inquiry
  does not move an existing draft or uncertain operation to another target.
  A late response from an earlier selection/search cannot replace the current
  view. Account keys prevent one account's component state carrying into another.
- Successful writes use the bounded thread query for their returned history.
  They retain loaded older messages and pagination progress and remove the
  optimistic placeholder. R7's operation IDs, uncertain-outcome recovery,
  quotas and saved-write semantics remain in use; the write RPCs were not rebuilt.

There is no incoming-message polling in this checkpoint. That mechanism and its
cross-browser acceptance checks are checkpoint 3 work.

## Scoped read-state integration

Additive migration `20261210020000_add_scoped_inbox_read_marker.sql` adds
`mark_my_inbox_thread_read`. Selecting an unread thread uses this mutation
after loading its snapshot. Paging, searching and older-message loading use
the read-only endpoints and do not mark other conversations read.

This addresses an integration problem with long provider groups: the old opener
made a separate read action for each inquiry and could exhaust the pair limit
while opening one visible conversation. The new endpoint:

- Derives its actor from the canonical R7 account guard and resolves only the
  caller's customer inbox or owned provider group. It does not accept an owner ID.
- Marks the full authorized group through the loaded activity timestamp, using
  R7's existing account/pair/global `conversation_activity` quota once for a
  changed snapshot. Deterministic locks serialize it with message writes.
- Records the common snapshot cutoff on older members as well. A new message
  arriving on an older inquiry remains unread when the old snapshot is reopened,
  and reopening that snapshot does not spend an extra allowance. New inquiries
  created after the snapshot are excluded from its markers.
- Does not advance a marker beyond known activity or accept infinite/null
  timestamps. Unrelated and missing inquiries have the same false outcome.
- Preserves available messages and supplies safe guidance if marker admission
  fails. A read failure cannot become a message-send failure or erase a draft.
- Keeps the public function owner/search path/timeouts and execution grants
  consistent with the new guarded read endpoints. Anonymous, service-role,
  administrator, missing-profile, unconfirmed and banned actors are denied.

An explicit successful read mutation revalidates dashboard overview counts.
Revalidation failure does not undo a confirmed marker. Neither inbox read nor
marker operations enqueue notification email or change R5/R6 delivery behavior.

## Verification

| Check | Result and boundary |
| --- | --- |
| Fresh isolated replay | **56 migrations** replayed without seed data in the dedicated R8 project. All repository migration names/versions match the resulting history. |
| SQL | **79 assertions passed** in the two R8 suites: 54 checkpoint-1 query assertions plus 25 new scoped marker/permission/quota/snapshot assertions. No earlier R1–R7 SQL or manual suites were repeated. |
| Real local API | **7 scenarios passed** through Auth/PostgREST: the five read-contract scenarios plus grouped read admission/authorization and the later-message/repeated-snapshot edge case. Three random confirmed local accounts were provisioned without sending email and removed afterward. |
| Unit/action application gate | ESLint, TypeScript, **375 unit/action tests**, and the optimized Next.js 16.4.6 production build passed. Twelve unit/action cases have been added since checkpoint 1, covering bootstrap, message merges and the new opener. |
| Rendered components | **19 passed**: 10 new inbox interaction cases, two desktop/mobile layout captures, and the seven existing write-intent/retry cases updated to the new read contract. These mount the actual components with synthetic data and blocked network; they do not log in to the website. |
| Visual review | The actual production CSS was applied to offline 1440px customer and 390px provider fixtures. Both layouts were inspected; page/search/older-message controls fit without horizontal overflow. This is not a live-browser or real-device acceptance claim. |
| Cleanup/catalog | Zero fixture accounts, profiles, listings, inquiries, messages, quota operations/events, write receipts or email jobs remain. All five R8 function owners/settings/ACLs are recorded; isolated Cron is inactive. |

The independent suites cover searches outside previews/page one, history beyond
100, drafts and notes across navigation, shared links outside the list page,
stale search/selection responses, failed page/history requests, unchanged retry
cursors, overlap deduplication, retained scroll position and retained older-page
progress after a successful reply.

Relevant commands:

```powershell
supabase test db --workdir audit-artifacts/r8/checkpoint1/isolated
node scripts/test-inbox-reads.mjs audit-artifacts/r8/checkpoint1/isolated
npm run check
$env:R8_INBOX_CAPTURE='1'
npx tsx --test tests/components/inbox-history.test.ts tests/components/conversation-quotas.test.ts
Remove-Item Env:R8_INBOX_CAPTURE
```

The API harness now requires the marker migration as well as the query migration.
Ignored evidence, logs, source hashes and synthetic layout captures are under
`audit-artifacts/r8/checkpoint2/`; `verification.json` identifies their boundaries.
The existing R6/R7 isolated stacks were left untouched.

## Remaining R8 work and rollout

Next, add deliberate incoming-message refresh with draft/selection/scroll
preservation, controlled overlap and background/error behavior. Verify new
replies from another browser and complete the coordinated migration/application
rollout and the owner's live checks before announcing R8 complete.

Migrations 55 and 56 are applied only to the R8 isolated database. The last
verified production baseline remains R7 `d5a9ab0` / schema 54; production was
not rechecked or changed in this checkpoint. R4's stable provider slug behavior
and applicable R1–R7 work remain inherited as recorded in checkpoint 1.
The separate R2 fresh-account confirmation/resend retest remains deferred.
