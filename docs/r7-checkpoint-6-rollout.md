# R7 checkpoint 6: production rollout and live verification

Status: **`f5c4c16` and schema 53 verified live; form clearing, saved-report
navigation and sender status/privacy checks passed. Separate replies are
verified locally and await commit, migration 54 and Production rebuild**.
R7 is **not complete**. All six R7 migrations are applied to hosted Supabase.
`myrealhub.ca` serves the verified `f5c4c16` release.

Date: December 9, 2026 (America/Toronto).
Branch verified: `MYR-54-R7-Rate-Limiting-and-Abuse-Prevention`.
All earlier R7 work is preserved in synced commit
`8974947b281d61d4d7042655fad8929c1e1567ad`. The optional feedback URL change
and earlier verification notes are preserved in synced commit
`a4884c189289ce08875f032502e40124f29c87a3`. Form reset and private feedback
history/status are preserved in synced commit
`f5c4c162d5be10cd2a57455d81e818ea985b9d4b`. Subsequent edits include the requested
sender-visible reply feature and rollout notes.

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

The baseline inspection used read-only hosted history, catalog and Vercel
metadata. The linked operator-role preflight also succeeded inside a read-only
transaction. The production changes subsequently applied are recorded below.
There was no hosted Auth configuration change, email send, account creation,
file deletion or application deployment during the database rollout.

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

## Verified production database rollout

The owner committed and synced the R7 branch. Local HEAD, its upstream and the
remote branch all match `8974947b281d61d4d7042655fad8929c1e1567ad`; the workspace
was clean before rollout. Vercel preview
`dpl_AwBkPVpbiYYfWqDcZ8zXvFhhTrwv` is Ready for that exact source revision.
Production Geoapify and required service/worker credentials remain configured;
their values were not read.

The linked project and all 47 hosted migration names/versions were rechecked.
The four committed migration hashes match the reviewed checkpoint-5 sources,
and the fresh dry run listed only those four migrations. Applying them with
`supabase db push --linked --yes` succeeded.

Production catalog validation passed before and after the guarded cleanup
activation: schema 51, ten private tables, fifteen public RPC contracts,
45 reviewed quota rules, closed protected raw writes/private helpers and
restrictive Storage write policies. The exact ten-minute quota cleanup job is
active under `postgres`. Inquiry delivery and its schedule remain enabled.
No historical inquiries were submitted or queued by the rollout.

The conservative post-migration database timestamp is
`2026-12-09T16:52:12Z`. Previously issued signed upload capabilities must be
allowed to expire before final launch verification: the recorded bound,
including five minutes of margin, is **December 9, 2026 at 1:57:12 p.m.
America/Toronto** (`2026-12-09T18:57:12Z`). Keep this original bound when
continuing; do not restart the timer for later catalog queries.

Sanitized production apply, history, activation and catalog results are saved
under ignored `audit-artifacts/r7/checkpoint6/`.

## Verified Production release and live API checks

The owner rebuilt R7 for Production. Authenticated Vercel metadata confirms
Ready Production deployment `dpl_FwyGdSmDPjg53CF25H3gvJS7iGjg` serves
`myrealhub.ca` with source
`8974947b281d61d4d7042655fad8929c1e1567ad` in the intended project/team.
The workspace remains on the R7 branch; subsequent changes are verification
notes only.

Production catalog validation still passes with schema 51 and the reviewed
permissions, policies, rules and active cleanup/delivery state. The database
check at December 9, 2026, 5:01 p.m. America/Toronto confirms 31 successful
scheduled quota-cleanup runs, zero failures and a successful most recent run
at 5:00 p.m. The recorded legacy signed-upload expiry bound has passed.

Thirteen low-volume live HTTP checks passed:

- Two synthetic Toronto autocomplete requests and one public-landmark reverse
  lookup returned HTTP 200 with the expected Canadian service-region shape.
  This confirms the Production Geoapify configuration through the application.
- Short input, out-of-bounds coordinates, an oversized body and malformed JSON
  returned the expected 400/422/413/400 responses with safe messages and
  `no-store` caching.
- Anonymous direct calls to the three server-only location admission RPCs and
  empty raw writes to inquiry, message and feedback tables each returned
  HTTP 401 with PostgreSQL permission code `42501`.

The corresponding private-ledger aggregate contains exactly three location
request admissions and three upstream admissions. All three network-scope
events share one subject despite differing forged forwarding headers; all
three also consumed the global budget, and no account scope was assigned to
these anonymous requests. Invalid input and denied direct calls added no
admissions. Raw network identities, keys, account data and query/coordinate
values were not printed from the quota ledger.

These checks did not upload media, mutate Auth, create business records or send
email. Production quota exhaustion and outage simulation remain covered by the
isolated suites. Browser checks are owner-operated. The owner confirmed
customer, provider and administrator login, session persistence after refresh
and protected-dashboard denial after logout passed on the live site. Safe
deployment, HTTP and ledger evidence is retained in ignored checkpoint artifacts.

## Optional reported page URL follow-up

The owner requested an optional, user-entered MyRealHub page URL instead of
automatically capturing where Feedback was opened. The field now starts blank,
ignores legacy `from` query parameters/referrers and permits HTTPS links only
on the exact `myrealhub.ca` or `www.myrealhub.ca` hosts. Accepted aliases
normalize to `https://myrealhub.ca`. Other websites, disguised hosts,
credentials, ports, HTTP, relative paths, control characters and oversized URLs
are rejected. The URL is never fetched by the application.

Validation runs in the browser, authenticated server action and database RPC.
Migration `20261209020000_make_feedback_page_url_optional.sql` makes the column
nullable, adds a private normalizer and guards new inserts/explicit URL changes
with a trigger. Existing reports keep their saved values. The administrator
view labels the value Reported page and renders only validated MyRealHub links;
omitted or unsafe historical values show Not provided.

An unchanged retry retains its submission ID and recovers the original receipt.
An independent fresh tab can generate a different ID and create a separate
report with identical text. This change does not add content-based merging;
new IDs still share the same durable account/global feedback limits. Unit, SQL
and real API tests explicitly verify this boundary.

Verification passed against fresh isolated schema 52:

| Check | Result |
| --- | --- |
| Full application check | ESLint, TypeScript, 335 unit/action tests and production build passed. |
| Offline component tests | 66 passed; optional field starts empty, external host is blocked, draft retained and corrected URL can submit. |
| SQL regression suite | 1,405 assertions / 24 suites passed, including 37 optional URL, permission, trigger, receipt and quota assertions. |
| Real isolated Auth/Storage/API | 10 scenarios passed, including null/blank URL recovery, direct RPC domain rejection and concurrent receipt recovery. |
| Catalog and activation | Schema-52 private helpers, optional column, enabled URL guard, 45 reviewed rules and permissions passed. Activation rehearsal rolled back. |
| Cleanup | Zero fixture users, reports, Storage objects, quota operations/events; nine fixed fences remain. |

The linked production dry run listed only migration 52 as pending. It is now
applied and verified; the new application is now verified on Production. Source
hashes and sanitized test evidence are saved under ignored
`audit-artifacts/r7/checkpoint6/feedback-url/`.

Follow-up release order:

1. Completed: owner committed/synced `a4884c1` on the existing R7 branch.
2. Completed: remote/local source matched with a clean workspace; the migration
   hash matched the reviewed source, all 51 hosted history names/versions
   matched, and only migration 52 was pending.
3. Completed: migration 52 applied and schema-52 catalog passed, including the
   nullable URL column, enabled URL trigger and private helper permissions.
   Inquiry delivery, its schedule and quota cleanup remain active. No
   Auth/configuration push, seed or maintenance reactivation was performed.
4. Production rebuild completed: the exact `a4884c1` source is Ready and the
   live alias matches. The owner confirmed a blank URL and a MyRealHub URL both
   submitted and appeared in the administrator view; an incorrect URL showed
   the MyRealHub-only warning. Administrator display also passed: the blank
   report shows Not provided, the supplied URL is shown and its link opens the
   correct page. The administrator also confirmed the uploaded screenshot opens.
   Follow-up unchanged retry remains.

Vercel preview `dpl_C4NU84jF2fDo2xFhN4JE3Lqrote9` is Ready for exact source
`a4884c189289ce08875f032502e40124f29c87a3`. Read-only production checks confirmed
null/blank URL support, canonical MyRealHub alias handling and rejection of
eight unsafe URL cases. Existing feedback and receipt counts both remain one.
The normal production catalog validator passed: schema 52, ten private tables,
fifteen public RPCs, 45 reviewed rules and closed raw/helper access. The URL
guard is active. The owner rebuilt the follow-up; deployment
`dpl_AyyDjzeqn2yCndsas94UTUoLeJm3` is Ready/Production for exact commit
`a4884c189289ce08875f032502e40124f29c87a3` in the intended project/team.
A direct alias lookup independently confirms `myrealhub.ca` points to that
deployment. Post-deployment schema-52 catalog validation also passed with
cleanup and inquiry delivery active.

Live form verification confirms the two accepted cases created exactly two
reports, two receipts and two feedback admissions. One report stores a null
URL, one stores a canonical MyRealHub URL and none stores an external URL.
Read-only aggregate checks returned no report content, addresses or identities.
The owner also confirmed both accepted reports are visible to the administrator.

The prior signed-upload expiry bound remains satisfied; this migration changes
no Storage capabilities. Retain the earlier role/photo results and finish the
remaining inquiry/reply and location UI checks afterward. R7 stays open.

## Form reset and private sent-feedback status follow-up

The owner completed the unchanged customer retry on `a4884c1`. Read-only
production metadata confirms exactly one `R7 retry test` report, one receipt
and one feedback admission, with a null URL. Success was correct: the repeat
recovered an already saved report. The owner then requested a cleared form on
success and a way to reopen sent feedback and see its status.

Confirmed saves now clear title, description, type, optional URL and screenshot
path/name/file selection, focus the confirmation and link to the saved report.
Failed or uncertain saves retain the draft and stable retry ID. Recovering an
earlier uncertain submission preserves a changed draft. Already-sent receipts
use a clear acknowledgement rather than a failure. Blank required fields
prevent an accidental second submission after clearing.

The Feedback page now offers My feedback. Authenticated customers, providers
and administrators can reopen their own reports at `/feedback/history` and
`/feedback/history/[feedbackId]`. The list is paginated at twenty entries and
shows status and dates. Details include the submitted description, optional
reported-page link, own private screenshot and current status. Refresh status
loads a fresh view. Existing historical reports remain available to their
sender; no report is deleted when the form clears.

Migration `20261209030000_add_private_feedback_history.sql` adds two bounded
owner-scoped RPCs. Both require a canonical confirmed account/profile and derive
the sender from Auth; callers cannot choose another user. A missing or unrelated
report returns no content. Explicit response fields exclude internal notes,
reviewer identifiers and reporter snapshots. Existing column permissions are
unchanged; administrator-only raw fields remain denied. Screenshot signing uses
the sender's authenticated client and existing Storage RLS. The app's protected
route capability admits all three roles to their own history only.

Verification passed on fresh isolated schema 53:

| Check | Result |
| --- | --- |
| Full application check | ESLint, TypeScript, 346 unit/action tests and production build passed. |
| Offline components | 67 passed, including confirmed reset of every field/file, failure draft retention, stable retries and saved-report link. |
| SQL regression | 1,435 assertions / 25 suites passed; history pagination, account isolation, missing/unconfirmed profiles, notes privacy and status visibility covered. |
| Real isolated Auth/Storage/API | 12 scenarios passed, including own-history access, denial to other/anonymous/service callers and admin status changes visible without internal notes. |
| Catalog and activation | Schema 53, seventeen public RPC contracts, ten private tables, 45 unchanged rules and administrator-field denial passed. Activation rehearsal rolled back. |
| Final isolated state | Zero users, feedback, Storage objects, quota operations/events; nine fixed fences remain. |

The linked hosted dry run listed only migration 53. It is now applied and
verified; the application changes are now deployed and verified. Evidence and the
reviewed migration hash are in ignored
`audit-artifacts/r7/checkpoint6/feedback-history/`.

The owner committed/synced `f5c4c16` on R7. Local/remote source identity and a
clean workspace were verified; the migration hash matches the reviewed source.
Preview `dpl_DBUVPx19thDGkuKjinpiC9g6BsHd` is Ready for that exact commit.
All 52 hosted history names/versions matched and the fresh dry run listed only
the reviewed migration. Applying migration 53 succeeded.

Production catalog validation passed for schema 53, seventeen public RPCs,
ten private tables, 45 unchanged quota rules and denied raw administrator-field
access. Both owner-history functions are present with the reviewed grants.
Post-migration metadata confirms all four existing feedback reports and four
receipts remain intact. Inquiry delivery, its schedule and quota cleanup remain
active. No record creation, historical backfill, seed, Auth/configuration push
or maintenance toggle was performed by this rollout.

The owner rebuilt `f5c4c16` for Production. Deployment
`dpl_ERJKqmdVK2k3ytqi6dvgqGsHbUG5` is Ready/Production for exact source
`f5c4c162d5be10cd2a57455d81e818ea985b9d4b` in the intended project/team.
A direct `myrealhub.ca` alias lookup points to the same deployment.
Post-deployment catalog validation also passed for schema 53 with delivery and
cleanup active. Next, manually check reset, reopening own historical/new reports,
attachments, status refresh after an admin update and another account's denied
detail access. Finish inquiry/reply and location UI checks afterward.
No broad Auth/configuration push, seed or restart of the old upload expiry
timer is part of this follow-up. R7 remains open.

## Separate replies and private internal notes

The owner confirmed the deployed status-refresh/privacy check passed, then
requested a separate Reply to user field. The administrator form now keeps
Internal notes explicitly private and provides an independent reply textarea,
limited to 3,000 characters. Saving publishes the reply in the sender's report
details, with its updated date; My feedback marks reports with Reply received.
The latest reply can be edited or cleared. This is an in-app response field.
No reply email or conversation thread is introduced.

Migration `20261209040000_add_feedback_replies.sql` adds nullable reply and
reply-timestamp columns, with independent length/consistency constraints. New
administrator RPCs check the canonical confirmed profile and administrator role.
Status, private notes and reply save in one update. A row lock and full-precision
expected update timestamp reject stale forms with a conflict. The form remounts
when the saved version changes, so it shows current values after refresh.
Legacy moderation RPCs retain their contracts and preserve replies.

Owner history returns only the explicit reply, reply date and presence flag;
private notes/reviewer identity remain excluded. Other accounts receive no
report detail. Raw client reply reads and writes remain closed, and React
renders the reply as escaped text. No historical note is copied into a reply.

Verification passed on fresh isolated schema 54:

| Check | Result |
| --- | --- |
| Application | ESLint, TypeScript, 354 unit/action tests and production build passed. |
| Offline components | All 67 passed; actual website browser checks remain owner-operated. |
| SQL | 1,488 assertions / 26 suites passed, including authorization, sender isolation, atomic failures, stale saves, reply edit/clear and legacy compatibility. |
| Real isolated Auth/Storage/API | 15 scenarios passed; explicit replies reach only their sender, private notes stay separate and forged/stale requests fail. |
| Catalog | Nineteen public RPC contracts, ten private tables, 45 unchanged rules, reply constraints and raw-column denial passed. |
| Activation and cleanup | Activation rehearsal rolled back; final isolated users, feedback, Storage objects and quota operations/events are zero. Nine fixed fences remain. |
| Linked dry run | Only migration `20261209040000` is pending. No hosted mutation was performed. |

Evidence and the normalized reviewed migration hash are retained under
`audit-artifacts/r7/checkpoint6/feedback-replies/`. Production still runs schema
53 and `f5c4c16`. After the owner commits/syncs on R7, recheck exact source,
target/history and hash, apply only migration 54, then rebuild that committed
source for Production and verify the domain alias. Preserve inquiry delivery
and its schedule On, cleanup activation and the original signed-upload expiry
bound. This follow-up does not change Storage or require an expiry wait.

The live check after deployment is: administrator saves a reply and a different
internal note, then the sending customer refreshes that report. The reply and
status should appear, with no internal note. Check reply editing/clearing and
denial from another existing account without sending new feedback.

## Owner browser verification

Confirmed checks below use the original deployed R7 commit `8974947` at
`https://myrealhub.ca`. The URL follow-up requires its own deployed checks.

| Check | Result |
| --- | --- |
| Customer login, refresh/session persistence and logout/protected-dashboard denial | Passed; owner confirmed all three steps. |
| Provider login, refresh/session persistence and logout/protected-dashboard denial | Passed; owner repeated the session check and confirmed protected access requires login. |
| Administrator login, refresh/session persistence and logout/protected-dashboard denial | Passed; owner repeated the session check and confirmed protected access requires login. |
| Provider personal account photo upload/save/reload; listing photo unchanged | Passed; owner confirmed the new personal photo saved and the business listing photo stayed unchanged. |
| Provider listing photo upload/save/reload; personal photo unchanged | Passed; owner confirmed the business photo changed and the personal account photo stayed unchanged after the requested save/refresh check. |
| Feedback submission with a private screenshot | Passed; owner received success. Read-only production metadata confirms one report, one receipt, one existing screenshot and a matching owned reservation in the private bucket. |
| Unchanged feedback retry recovers the original report | Passed; owner received success on the unchanged retry. A second read-only production check still found exactly one report, one receipt and one private screenshot with its owned reservation. |
| Administrator sees one feedback report | Passed; owner confirmed the report appears once in the administrator view. |
| Administrator can open the feedback screenshot | Passed; owner confirmed View screenshot opens the uploaded image on the deployed follow-up. |
| Optional entered page URL: blank, MyRealHub and external cases | Passed live; owner confirmed both valid cases submitted/appeared to the administrator and the incorrect URL showed a warning. Read-only metadata confirms one null URL, one MyRealHub URL, no external URL, two receipts and two admissions. |
| Administrator Reported page display for blank and supplied URLs | Passed; owner confirmed Not provided for the blank case, the actual URL for the supplied case and that the link opens the correct page. |
| Updated release: unchanged feedback retry with optional URL blank | Passed; owner received success again. Read-only production metadata confirms one report, one receipt and one feedback admission. |
| Confirmed form reset and saved-report link | Passed for the submitted live test; owner confirmed fields cleared, View sent feedback appeared and a feedback page opened. Read-only metadata confirms one saved report and receipt. This report has no screenshot. |
| Own history/detail contents and initial status | Passed; owner confirmed the title/description, New status, return navigation and report appearing in My feedback. |
| Sender attachment reopening and reset with an attachment | Pending; the latest reset test did not include a screenshot. |
| Sender status refresh after an administrator change; internal notes hidden | Passed; owner confirmed the status and privacy check before requesting the separate reply field. |
| Separate sender-visible reply, edit/clear and internal-note separation | Pending live; schema-54 isolated tests passed. |
| Another account cannot open the sender's report detail | Pending live; isolated authorization tests passed. |
| Inquiry save/refresh, one notification and a conversation reply | Pending. |
| Deployed address suggestions/map matching and attribution | Pending; API path passed separately. |

## Initial rollout order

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

The separate Reply to user feature is locally verified. The owner should commit
and sync all current R7 changes, then report completion. Apply migration 54
after exact source/hash/target checks and before the owner rebuilds Production.
The current live `f5c4c16` and schema 53 remain unchanged. After the release,
perform the reply/privacy check described above. No additional permission
question is required for the authorized work.

Sender attachment checks, live account isolation and remaining inquiry/reply/
location UI checks remain. R7 is not complete; preserve all earlier verification
notes during this commit and finish the remaining checks before an R8 handoff.

