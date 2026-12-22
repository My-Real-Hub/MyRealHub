# MyRealHub readiness review and release plan

Reviewed October 28, 2026. Target: a reliable private demo, followed by a public release by January 4, 2027 if the acceptance gates below pass.

## R5 status update — December 3, 2026

R5 application and deployed acceptance work is complete. Commit `fe8217b` is live
on `myrealhub.ca`; real recovery, provider relay, inbox alerts, opt-out, settings
save behavior and two-address email synchronization were verified. See
[R5 completion and evidence](r5-completion-verification.md). The owner completed
the documentation/Git handoff; PR #41 is merged in base commit `e3669d8`.
The separate R2 fresh-signup/resend manual retest remains deferred and is not
counted as passed. The original audit and estimates below remain historical;
other R tasks retain their own acceptance gates.

## R6 status update — December 8, 2026

The R6 branch was verified before implementation:
`MYR-53-R6-Reliable-Customer-Inquiries-and-Email-Delivery-Retries`.
[Checkpoint 1 design](r6-checkpoint-1-design.md),
[checkpoint 2 submission identity](r6-checkpoint-2-verification.md),
[checkpoint 3 atomic outbox/form integration](r6-checkpoint-3-verification.md),
[checkpoint 4 worker/retry policy](r6-checkpoint-4-verification.md) and
[checkpoint 5 scheduled dispatch/administrator recovery](r6-checkpoint-5-verification.md)
are complete locally. The worker uses durable leases, immutable MIME, classified
attempt history and bounded retries. The signed Supabase Cron/pg_net dispatcher
was installed inactive. Administrators can monitor delivery, pause dispatch and
recover failed notifications without duplicating inquiries or losing history.
Verification passed 1,072 SQL assertions, 280 unit/action tests, 25 complete local
handler/database/SMTP/operations scenarios, 20 inquiry API checks and 41 offline
component checks, plus lint, types and the production build. The unreleased
42→43 migration publication gap was closed after verifying that production then
had only 41 migrations. The final INSERT-revocation contract was reviewed under
`supabase/rollout/`, outside automatically applied migrations until the replacement
application is deployed.

[Core R6 application work and deployed verification are complete](r6-completion-verification.md).
The [checkpoint 6 rollout](r6-checkpoint-6-rollout.md) records the evidence. Additive
migrations 42–45 and the final contract migration 46 are now applied to hosted
Supabase; no historical email was queued. The owner rebuilt Production with its
private worker Secret and exact `true` flag. The scheduler/control were enabled:
the native signed dispatch returned HTTP 200, its durable nonce was observed and
the first notification was accepted by SMTP on attempt 1. Unsigned access and
signed nonce replay were rejected without additional attempts. Live administrator-page and inquiry-save/refresh
checks passed. An explicit second inquiry after enabling the provider's optional
alert saved one new inquiry, one initial message and one queued notification.
The first alerts-off inquiry remains saved without a job; observed refreshes
created no duplicate records. The live administrator view shows the one waiting
notification, which has now reached `sent` with one attempt.
The owner committed/synced `3148c58` and deployed it to Production; Vercel metadata
confirms the R6 branch/SHA serves `myrealhub.ca`. The 1,097 SQL assertions pass both
before and after the final contract locally, and all 25 worker/operations plus
20 inquiry API scenarios pass against the contracted isolated database.
The owner confirmed the MyRealHub message and real notification email were
received. The temporary local signing-key copy and setup helpers were removed.
The owner paused scheduled delivery, then recovered a third explicit test inquiry
after a controlled, zero-SMTP preparation-failure simulation. One administrator
audit and one replacement generation were created without another inquiry or
message. The schedule was resumed and its next run completed that notification
with one SMTP acceptance; prior failure history remains intact. No active or
attention jobs remain, and final hosted permission checks pass. The owner
confirmed exactly one recovery email and chose to keep provider alerts On.
Scheduled delivery is enabled and idle without error. Core R6 application/live
work is complete. The owner then requested a manual Resume button. That
follow-up is implemented and locally verified (1,137 SQL assertions / 19 suites,
284 unit/action tests, 44 offline components, lint, types and build).
Additive migration 47 is applied; the owner committed/synced `87a673d` and
deployed it to Production. Authenticated metadata confirms that exact R6 commit
is Ready and serves `myrealhub.ca`. The owner confirmed both live controls work;
hosted control/Cron are enabled at revision `7` after the revision-5 baseline,
with no extra SMTP attempts or active jobs. **R6 is complete**, including this
follow-up. Only the final verification-note commit/sync remains; no application
redeployment is needed for those notes. Keep the R6 branch through that handoff,
and verify the intended R7 branch before implementation.

## R7 status update — December 8, 2026

**Current outcome — December 10:** R7 is complete, including its Git handoff.
Application work is verified in Production at `d5a9ab0` / schema 54. The owner
committed/synced final notes as `e8840ea` and merged PR #43 into `develop`
at `8de1c3d`. No redeploy was needed for those notes. The R8 branch was then
verified before its implementation, as recorded below.
[Final R7 verification](r7-checkpoint-6-rollout.md) records the release evidence.

The following checkpoint history retains its original boundaries and dates.

Checkpoints 1–5 are complete locally/in isolation. The branch is verified as
`MYR-54-R7-Rate-Limiting-and-Abuse-Prevention`, based on the R6 merge `8078ca2`,
with a clean workspace before the checkpoint notes.
[Entry points, starting limits and verification requirements](r7-checkpoint-1-policy.md)
cover shared account/pair/global quotas, direct RPCs, alternate message creation,
quota-controlled Storage tickets, location/geocoder budgets, native Auth
verification and email deferral that preserves the saved inquiry.

Hosted read-only metadata confirms 47 migrations, closed ordinary writes to
inquiries/messages/feedback, and the current Storage restrictions. No runtime or
hosted configuration changed. Auth production limits, the actual Resend allowance
and production geocoder suitability remain explicit later checks. The current
Photon fallback is a demo endpoint; our proposed limits do not establish its
permission/capacity for regular public use.

[Checkpoint 2 verification](r7-checkpoint-2-verification.md) records the private
rolling quota engine, audited configuration, atomic count/byte admission,
account-scoped replay and bounded cleanup. All 1,219 SQL assertions / 20 suites,
15 independent-process scenarios, 284 unit/action tests and lint passed.
Migration 48 is applied only to the dedicated seed-free isolated database.
At the end of checkpoint 2 its maintenance job was inactive and feature
integration was still pending; checkpoint 3 subsequently connected inquiries
and conversation/message paths.
No hosted migration, deployment, commit/sync or live behavior change was made
during checkpoint 2. Earlier checkpoint-1 notes are preserved.

[Checkpoint 3 verification](r7-checkpoint-3-verification.md) records transactional
inquiry/message/activity enforcement, durable keyed message/status receipts,
legacy RPC coverage and SMTP budget deferral that preserves the saved inquiry.
All 1,280 SQL assertions / 21 suites, 8 real Auth/API business scenarios,
15 shared-store process scenarios, 303 unit/action tests, 51 offline components,
lint, types and production build passed. The dedicated stack has schema 49;
both pending R7 migrations remain unapplied to the hosted project by this work.
No production deployment or real-inbox email was performed. R7 remains in
progress; checkpoint 4 covers feedback and uploads/Storage access.

[Checkpoint 4 verification](r7-checkpoint-4-verification.md) records durable
feedback receipts and limits, canonical fixed-cost image reservations,
server-only signed upload issuance, closed raw Storage writes and image-purpose
validation for account and listing saves. All 1,338 SQL assertions / 22 suites,
318 unit/action tests, 60 offline components, 9 real Auth/Storage scenarios,
the earlier 23 process/business scenarios, lint, types and production build
passed. The dedicated stack has schema 50 and no remaining account/file/data
fixtures. Migrations 48–50 remain unapplied to the hosted project by this work;
there was no production deployment or commit/sync. R7 remains in progress.
Checkpoint 5 covers location/geocoding, remaining network protections and
hosted Auth/upstream configuration verification. The checkpoint-4 report also
records coordinated rollout and existing signed-capability expiry requirements.

[Checkpoint 5 verification](r7-checkpoint-5-verification.md) records shared
location/search/upstream quotas, trusted network identity, the owner-selected
Geoapify adapter, safe retry guidance and native Auth abuse verification.
All 1,368 SQL assertions / 23 suites, 330 unit/action tests, 64 offline components,
8 location integration scenarios, 8 native Auth scenarios and the earlier
32 process/API scenarios passed, together with lint, types and production build.
The owner saved the Geoapify Production Secret; metadata confirms its presence
without revealing its value. Hosted Auth was reviewed without configuration
changes. Resend remains on its shared 100/day, 3,000/month free allowance;
Auth and inquiry caps do not reserve separate provider capacity.
The dedicated stack has schema 51. Migrations 48–51 and the R7 application
remain pending production rollout; no commit/sync or deployment was performed.
R7 remains in progress. Checkpoint 6 covers Git handoff, hosted migration and
maintenance activation, coordinated deployment and real-account/location checks.

[Checkpoint 6 rollout](r7-checkpoint-6-rollout.md) has reached the Production
application handoff. The owner committed/synced `8974947` on the R7 branch;
the remote source matches and its preview is Ready. Fresh hosted preflight
and all four reviewed migration hashes passed. Migrations 48–51 are now applied
to production. Catalog validation passed for ten private tables, fifteen RPCs,
45 reviewed rules, protected raw writes and restrictive Storage policies.
Quota cleanup is active; inquiry email delivery and its schedule remain On.
The owner rebuilt `8974947` for Production; authenticated metadata confirms
that exact Ready commit serves `myrealhub.ca`. Thirteen live HTTP checks passed
for Geoapify autocomplete/reverse, invalid inputs and anonymous RPC/raw-write
denial. Private-ledger aggregates confirm three request/upstream admissions
and one shared network identity despite forged forwarding headers.
At 5:01 p.m. America/Toronto, quota cleanup had 31 successful scheduled runs and
zero failures; the legacy signed-upload expiry bound had passed.
The owner confirmed customer, provider and administrator login, refresh/session
persistence and logout/protected-dashboard denial passed on the live site.
The provider's new personal account photo saved and remained after refresh;
the owner also confirmed the business listing photo stayed unchanged.
The owner also confirmed the business listing photo changed after draft save/
reload while the personal account photo stayed unchanged. Both photo checks
passed. A screenshot-backed feedback submission returned success; read-only
production metadata confirms one report, one receipt and an existing screenshot
with an owned reservation in the private bucket. The unchanged retry also
returned success, and a second read-only check confirmed exactly one report,
one receipt and the original private screenshot remained. The owner confirmed
the administrator view shows the feedback once. Administrator screenshot
opening, inquiry/reply and location UI checks remain, starting with opening
View screenshot on that report.
The owner then requested an optional entered MyRealHub page URL in place of
automatic page context. This follow-up is implemented locally with exact HTTPS
host validation in the form/action/database, nullable URL storage, guarded
direct writes and safe administrator links/Not provided display. All 335 unit/
action tests, 66 components, 1,405 SQL assertions / 24 suites, ten isolated real
API scenarios, lint, types and build passed on fresh isolated schema 52.
An unchanged submission ID still recovers one report; an independent fresh ID
can create identical text, subject to the same shared feedback limits.
The owner committed/synced `a4884c1` on R7; local/remote source and the reviewed
migration hash matched, and its Vercel preview is Ready. A fresh hosted dry run
listed only migration `20261209020000`; it is now applied. Production schema-52
catalog checks passed, including optional URL storage, the active URL guard,
private helper closure and unchanged active cleanup/inquiry delivery.
Read-only normalization checks rejected eight unsafe URL cases, with the
existing single feedback report and receipt preserved. The owner rebuilt
`a4884c1` for Production; its exact source is Ready, and a direct alias lookup
confirms `myrealhub.ca` targets deployment `dpl_AyyDjzeqn2yCndsas94UTUoLeJm3`.
Post-deployment schema-52 catalog validation passed with cleanup and inquiry
delivery active. The owner confirmed live feedback submitted with both a blank
URL and a MyRealHub URL, and an incorrect URL showed the MyRealHub-only warning.
Both accepted reports appear in the administrator view. Read-only metadata
confirms exactly two new reports/receipts/admissions: one null URL, one
MyRealHub URL and no external URL. The owner confirmed the administrator
Reported page display shows Not provided for the blank case, the actual URL
for the supplied case and a working link to the correct page. The URL form/
display change is verified live. The owner also confirmed the administrator
screenshot link opens the uploaded image. The customer unchanged retry also
passed; production metadata confirms one report, one receipt and one admission.
The owner then requested clearing confirmed submissions and private sent
feedback history with status. This is implemented locally: known saves reset
all fields/files and link to the sent report, errors retain drafts, and My
feedback provides paginated owner-only reports, private attachments and current
status with refresh. New RPCs expose no administrator notes or reviewer fields.
All 346 unit/action tests, 67 components, 1,435 SQL assertions / 25 suites,
twelve isolated API/Storage scenarios, lint, types, build and schema-53 catalog/
activation rehearsal passed. Isolated fixtures were cleaned up.
The owner committed/synced `f5c4c16` on R7. Remote/local identity, a clean tree
and the reviewed migration hash matched; its exact Vercel preview is Ready.
The hosted history prefix matched all 52 existing migrations and only
`20261209030000` was pending. It is now applied. Schema-53 catalog/grant checks
passed; both owner-history RPCs are present and all four existing reports/
receipts remain intact. Inquiry delivery and quota cleanup remain active.
The owner rebuilt `f5c4c16` for Production. Its exact source is Ready at
`dpl_ERJKqmdVK2k3ytqi6dvgqGsHbUG5`; a direct alias lookup confirms
`myrealhub.ca` points there. Post-deployment schema-53 validation passed with
delivery and cleanup active. The owner confirmed a live submission cleared the
fields, showed View sent feedback and opened a feedback page. Read-only
metadata confirms one new saved report/receipt with New status and no attached
screenshot. The owner confirmed correct title/description, New status, return
navigation and the report appearing in My feedback. The owner then confirmed
the status refresh/privacy check passed: the changed status is visible and
internal notes stay private.

The requested separate Reply to user field is now verified locally. Its value
appears only in the sender's report details (with a reply date), and the history
list marks Reply received. Internal notes remain separate and administrator-only.
Admin status, notes and reply save atomically with a stale-form check. Replies
can be edited/cleared; no internal note is copied into a reply and no reply
email is sent. Raw reply-column access and unauthorized reply writes are denied.
All 354 unit/action tests, 67 offline components, 1,488 SQL assertions / 26 suites,
15 isolated Auth/Storage/API scenarios, lint, types, build, schema-54 catalog
and rolled-back activation rehearsal passed. Isolated fixtures are zero.
The owner committed/synced/deployed `1225cc1`. Its exact source is Ready at
`dpl_HQ5nih4mpWxN9HTbjWSeUeg2Cppb` and a direct alias lookup confirms
`myrealhub.ca` points there. All 53 hosted migration names/versions and the
reviewed hash matched; a fresh dry run listed only
`20261209040000_add_feedback_replies.sql`. It is now applied and schema-54
production catalog/grant checks passed. All five reports and five receipts
remain intact; inquiry delivery, its schedule and quota cleanup remain active.
No redeploy is needed because the correct code is already live. The owner
confirmed the explicit reply appears in the sender's report and internal notes
stay hidden; the supplied screenshot shows the reply and its updated date.
Reply editing also passed live after the owner logged back in; the live Refresh
status click was not performed. An isolated loopback browser test of the actual
GET button, detail page and loader passed: edited/cleared replies and changed
status appear without logout, with fresh reads and private notes excluded.
Auth/database transports were fixtures; all 13 targeted history/page tests
passed. No application change or redeploy was needed. Reply clearing also
passed live: the supplied sender screenshot shows No reply yet and no previous
reply/date. The live account-privacy check passed: signed-out access goes to
login and the unrelated signed-in account receives page not found, without
report content. The attachment/reset check also passed live: text and selected
file cleared after submission, and the correct private screenshot opened from
sent feedback. The normal inquiry check passed live: owner confirmed one inquiry
in Messages and one notification email. The supplied customer conversation
screenshot also shows one provider reply in that inquiry and status Responded.
The owner confirmed location suggestions, selection, map matching and provider
search, but reported the address disappearing after search and requested less
branding. The local fix uses Next Form navigation without remounting the
selected location; matching results retain address/pin, and changing area or
Clear filters clears them. Exact locations remain out of URLs and browser
storage. The powered-by paragraph and optional Leaflet label/flag are removed;
the current Free plan's required Geoapify/OSM credits remain compact on the map.
All 354 unit/action tests, 68 component tests (including an actual disposable
Next/Leaflet navigation fixture), lint, types and production build passed.
The owner committed/synced/deployed `d5a9ab0` and confirmed the fixes work live.
All six reviewed application/test hashes match the committed source; local,
upstream and remote SHAs match and the workspace was clean before new notes.
Ready Production deployment `dpl_4dZFKoux5trgTK1Qs9VmupMBZt9G` serves that exact
commit and a direct alias lookup confirms `myrealhub.ca` points there.
Post-deployment schema-54 catalog/rule/permission checks passed; delivery and
cleanup remain active and the remote database has no pending migration.
The owner passed map-pin reverse lookup and searching the newly matched area.
Final read-only metadata confirms one test inquiry/submission ID, one original
message, one provider reply/receipt, one notification job/generation and one
accepted delivery attempt. No waiting/attention jobs remain; cleanup and
dispatch are active with recent successful runs and zero failures over the
preceding day. Final schema-54 permissions/rules and the unchanged Production
source/alias are verified. The legacy signed-upload expiry bound has passed.
R7 application work is complete. Commit/sync final verification notes on R7 and
finish its normal Git handoff; no note-only deployment is needed. Verify the
intended R8 branch before implementation. The separately deferred R2 fresh
signup/confirmation/resend test remains an outside-R7 launch item.

## R8 status update — December 10, 2026

The workspace was clean on the owner-created branch
`MYR-55-R8-Provider-Profile-Links-and-Messaging-Reliability`, based on `8de1c3d`,
before implementation. [Checkpoint 1 verification](r8-checkpoint-1-verification.md)
records the completed server query foundation: complete authorized inbox
pagination/search, provider grouping before pagination, and cursor-based older
messages. R4 already preserves provider slugs on rename; that completed work
and the applicable R1–R7 interfaces are reused without repeating their manual
acceptance checks. R9–R12 remain future tasks.

All 54 new SQL assertions, five authenticated local API scenarios, nine new
unit/action tests and the required application check (363 tests, lint, types,
production build) passed. A new seed-free isolated R8 stack has schema 55 and
no remaining fixture data. At checkpoint 1, migration 55 had not yet been
applied to production and no deployment or commit/sync had been performed;
the live baseline was R7 at `d5a9ab0` / schema 54.

[Checkpoint 2 verification](r8-checkpoint-2-verification.md) records the completed
dashboard integration: 25-conversation pages, search across the full authorized
history, unread filtering, independent older shared links, and 50-message cursor
pages. Navigation retains the open thread and its own reply/rejection drafts;
stale responses and failed reads preserve the last usable state. Successful
replies retain loaded history and older-page progress, using R7's existing
operation identities and duplicate prevention.

A scoped snapshot read marker replaces per-inquiry read calls for one visible
provider group. It reuses R7's shared activity quotas, charges one changed thread
snapshot, and leaves newer activity unread. All 79 R8 SQL assertions, seven
authenticated local API scenarios, 375 unit/action tests, 19 related offline
component/layout checks, lint, types and build passed. The isolated R8 stack is
now schema 56 with zero remaining fixture data. At checkpoint 2, migrations
55–56 remained unapplied to production; there was no deployment or commit/sync.

[Checkpoint 3 verification](r8-checkpoint-3-verification.md) records the completed
incoming-message refresh. Visible/online inboxes refresh about every 15 seconds,
on focus/reconnect and through a manual control. Hidden/offline work pauses;
errors back off and stale requests cannot overwrite a new page, selection or
write. Drafts, notes, caret and reading anchors are preserved. Large gaps are
joined through bounded cursor pages, with no missing or duplicate replies;
background reads do not mark history read or trigger notification work.

All 389 unit/action tests, 28 related offline UI/layout checks, lint, types and
build passed. Five two-session integration scenarios passed through the actual
components/refresh handler/actions and local Auth/PostgREST/SQL, using explicit
fixture session/cache/action transport. There was no schema change: checkpoint
2's 79 R8 SQL assertions are inherited, not repeated. Schema 56 and final fixture
cleanup are verified locally. No production change or Git handoff was performed.

**R8 is complete, verified in Production and merged in PR #44.** All four
owner-run live messaging checks passed, followed by live confirmation of the
alignment correction. The separate R2 fresh-account confirmation/resend retest
remains deferred, not passed.

[Checkpoint 4 rollout and live acceptance](r8-checkpoint-4-rollout.md) records the
completed Production database and application release.
The owner committed reviewed R8 source as `2af7a2d`. The branch, clean workspace,
all 37 preflight file hashes, linked project, fresh schema-54 catalog and exact
two-migration dry run were verified before apply. Both migrations applied
successfully. Hosted schema 56 now matches all local names/versions; the five
function definitions/signatures/ACLs and three valid indexes match the isolated
reference. Delivery, scheduling and quota cleanup remain enabled. Account and
message data were preserved during migration. The owner then published the
rollout notes as `8b3d0c9`, containing application commit `2af7a2d`, and deployed
that revision to Production. GitHub, the Ready deployment
`dpl_Hn7jj3n5vE9dkkkYRMkDVJXUYbXz` and the direct `myrealhub.ca` alias metadata
were verified against `8b3d0c9`.

The owner confirmed automatic replies in both directions, preserved customer
and provider drafts/rejection notes, retained reading position with an explicit
Show latest jump, and manual Refresh messages retaining the selected thread,
search and drafts. Isolated pagination beyond 100, large-gap recovery and
existing stable provider URLs are inherited without repeating completed work.

The final local correction centers the inbox count controls and the
New/In-app messaging badges beside Mark as read. Targeted lint, the production
build including TypeScript, existing desktop/mobile visual checks and an unread
status-row layout check on both viewports passed. The owner committed/synced it
as `e8c308d` and deployed it to Production. Deployment
`dpl_92gWnFh6rQWTkPEf918biXthFxKx`, its source SHA and the direct live alias were
verified; the owner confirmed correct alignment. The clean R9 branch includes
merge `8844abc` (PR #44), completing the R8 handoff.

## R9 status update — December 11, 2026

**Current outcome: R9 technical implementation and deployed checks are complete.**
The final owner photo upload/save/reload passed, and one new production signing
acknowledgment matches the saved profile and stored image. See
[R9 technical completion](r9-technical-completion-verification.md). The owner committed/synced
`58cf954`, whose exact Ready preview and 52 reviewed source hashes were verified.
All four migrations applied successfully; Production now serves that exact R9
source. Professional review/final policy acceptance and cleanup activation remain
deferred; verification-note commit/sync is outstanding. Full original R9
acceptance is not claimed while those items remain open. The checkpoint
history below retains its original preparation boundaries.

**Checkpoints 1–3 are complete; checkpoints 4–5 implementation and local tests are complete. R9 remains in progress.** The owner-created branch
`MYR-56-R9-Privacy-Terms-Support-and-Data-Lifecycle` was clean and included the
completed R8 merge before review. [The data and privacy inventory](r9-checkpoint-1-data-inventory.md)
records actual data flows/copies, public versus private fields, connected
services, existing retention and the remaining R9 decisions. Existing R1–R8
controls and tests are carried forward without duplication.

The owner confirmed the unregistered MyRealHub brand and Ontario, Canada as
the operating location; the city is intentionally omitted. The latest public
contact preference is MyRealHub and `myrealhub2026@gmail.com` only, with no
personal names or secondary email address. Provider approval
reviews listing information only, with no independent identity, licence or
insurance checks. Read-only service metadata establishes Supabase's primary
`us-east-1` region and current Vercel deployment region `iad1` for the policy
review; it does not establish every provider's log/backup lifetime or location.

Checkpoint 1 changed documentation only. Policy/support pages and the request
procedure are recorded below. Local retention/file-cleanup work is also recorded
below; moderation/verification wording and example quarantines are also prepared
locally. Policy confirmation, live rollout and professional review remain.

[Checkpoint 2 policy and support pages](r9-checkpoint-2-policy-pages.md) are now
implemented locally at `/privacy`, `/terms` and `/support`, with footer links,
contact/data-request email drafts, readable page navigation and the confirmed
MyRealHub inbox. Privacy and Terms remain visibly marked as drafts and are not indexed.
Targeted lint, the production build including TypeScript, three anonymous HTTP
checks and eight focused desktop/mobile browser checks passed. Those browser
contexts block external traffic and unrelated route prefetches; no existing
account or business write was exercised. The owner selected MyRealHub-only
public naming, the primary email only and accounts for adults at their local
age of majority; both policy drafts now include those decisions. The owner
confirmed receipt of a test email and the reply on December 10. Professional
review and final publication remain pending. No deployment or database change
was performed.


[Checkpoint 3 request handling](r9-checkpoint-3-verification.md) adds the internal
[privacy request runbook](privacy-data-request-runbook.md), private case-log/SQL
generation and a bounded, read-only operator review query. Seven focused tests
and seven new isolated database scenarios passed, together with targeted lint
and TypeScript. Identity/destination verification, shared-context review and
supplemental searches are required before release. No real customer export,
deletion, email or production change occurred. The read-only tool has no deletion command and returns execution_ready=false.
Checkpoint 4 adds a separate controlled execution path, recorded below. Earlier
R1–R8 tests were not repeated. All R9 work remains local and uncommitted.


[Checkpoint 4 retention and cleanup](r9-checkpoint-4-verification.md) adds the
[operating schedule and runbook](retention-and-cleanup-runbook.md), two inactive
maintenance contracts, reference-aware Storage cleanup and verified account
erasure that preserves the other participant's history. Twenty-one focused
tests, eight local maintenance scenarios with actual files/Auth operations,
seven updated read-only SQL scenarios, twenty function/permission checks, the
production build and two focused public Privacy page checks passed. The local
database is schema 58; all fixtures are removed, Cron/sending remain off and
both cleanup flags are off. The proposed policy periods/history choice await
owner confirmation and professional review before live activation. No hosted
migration, real account/file cleanup or deployment occurred. Subsequent checkpoint
5 work is recorded below; schema 58 remains checkpoint 4's original evidence.

[Checkpoint 5 moderation and examples](r9-checkpoint-5-verification.md) adds the
[reporting/review procedure](moderation-and-provider-review-runbook.md), public
report links, accurate listing-review/licence disclosures and an honest empty
homepage. Read-only hosted review found twelve exact source fixtures (seven
active) and one other active listing. The owner confirmed that additional
Northline Realty Group listing is a test to hide, preserving the real account.
Two targeted quarantine migrations are prepared and tested only locally;
hosted schema remains 56 with no listings changed. Twelve new database/page-flow
scenarios, three additional account-preserving test-listing scenarios, seven
focused schema-manifest tests, four native Terms/Support page checks, lint,
types and build passed. Final isolated schema is 60; all fixtures are removed
and cleanup/Cron/sending stay disabled. No earlier R1–R8 suite was repeated.
All R9 work remains uncommitted. Checkpoint 6 preparation is recorded below;
coordinated rollout and final publication remain. R9 is not complete.

[Checkpoint 6 review and release](r9-checkpoint-6-rollout.md) now records the
owner's confirmed other-participant-history choice and 24-hour/90-day/7-day
cleanup defaults. The owner confirmed professional review has not occurred and
requested a [review package](r9-professional-review-brief.md). The brief, readable
policy/support copies, [processor-retention worksheet](r9-processor-retention-review.md)
and staged release procedure are prepared. Hosted read-only preflight passed
for the exact schema-56 prefix and existing enabled operations; the isolated
schema-60 reference validates 23 functions, five private tables and eleven
guards. Eight synthetic unsafe-metadata rejection cases passed; cleanup remains
off locally and uninstalled on hosted schema 56. No earlier suites were repeated.
Professional review/findings, material processor-settings gaps, the final
reviewed wording, owner Git handoff, live migrations/activation and deployed
public checks remain open. **R9 is not complete.**

The owner subsequently requested that professional review and comparable
external engagements wait until the final prelaunch stage. They are recorded in
the [deferred prelaunch list](final-prelaunch-deferred-items.md); independent
technical work can continue. This does not claim that the review passed, waive
applicable legal obligations, authorize external spending/messages or change
the current deployment/cleanup state. Final status must distinguish verified
technical work from remaining Git/deployment handoff and deferred review.

The owner then authorized continuing R9's remaining technical steps while the
professional review stays deferred. The [technical rollout sequence](r9-checkpoint-6-rollout.md)
now separates that lane from final policy publication: owner commit/sync,
reviewed migrations, owner Production deployment, draft-page/upload/operator
checks and preservation of disabled cleanup. A fresh dry run lists only the
four expected migrations; their hashes match the isolated verification. The
next handoff is the owner's R9 commit/sync. No hosted change, email pause,
cleanup activation or deployment occurred during this preparation.

The owner then authorized the live migrations. Fresh history/dry-run/source
checks passed, and [hosted rollout verification](r9-checkpoint-6-rollout.md)
confirms schema 60 with 23 matching functions, five private tables and eleven
active guards. Thirteen approved test listings are hidden; twelve fixture
owners are banned from new login and the real owner remains unbanned. All 26
inquiries, 32 messages and four notification jobs remain, with no additional
delivery attempt. Existing email/schedule were temporarily paused and restored
On; quota maintenance stayed enabled. Both new cleanup flags remain off.
The read-only production maintenance preview passed using the trusted SQL
operator; the local CLI still needs a privately configured server key before
use. No credential was retrieved or added. The next action is the owner's
Production deployment of `58cf954`, then the affected public-page/upload checks.
Only verification notes changed locally after the release commit.

The owner deployed `58cf954`. Ready Production metadata and a direct alias
lookup confirm `myrealhub.ca` serves `dpl_HYDpoHoGafgmCdjbVTJ3kcfzW1LB` from the
R9 branch. Thirteen focused desktop/mobile anonymous public checks passed for
the policy/support pages, correct brand/contact/date/canonical metadata,
draft/noindex retention, report/footer links, disclosures, empty directory and
hidden test profile. No account/session, email send, business submission or
geocoding was used. A fresh read-only check confirms schema 60, existing
operations enabled and new cleanup disabled. The remaining manual technical
check is a new account-photo upload/save/reload on the live application, to
exercise the new signing acknowledgment. Professional review remains deferred.

That final owner-run photo check subsequently passed: the new photo stayed after
reload with no error. Read-only production metadata confirms one new signing
acknowledgment, a matching saved profile path and an existing stored image.
R9's technical work is complete. Only final verification documentation needs the
owner's commit/sync; no application redeploy is needed for those notes. The actual
Git checkout is still Desktop/MyRealHub; the newly selected Documents folder was
empty/non-Git. Deferred professional/prelaunch items remain explicitly open.

R9's final notes were subsequently committed/synced as `8687071` and merged
through PR #45 into `3f9e474`. **R9 technical work and its Git handoff are
complete.** No application redeploy was needed for those notes. The separate
professional/prelaunch items remain deferred and are not counted as passed.

## R10 completion record — December 19, 2026

**R10 is complete for the agreed scope. Full Production recovery acceptance
remains open.** The owner accepted primary incident response on December 19.
The [operations runbook](r10-checkpoint-6-operations.md#responsibilities-and-incident-record)
records who receives alerts, investigates, authorizes recovery and verifies
the result. No alternate responder has been confirmed.

- **Verified release.** Production serves `4310c1d`. Both environments
  match all 62 migrations. Both [CI jobs](https://github.com/My-Real-Hub/MyRealHub/actions/runs/50435884614)
  passed at that revision, including 1,611 database assertions. The
  [environment runbook](r10-staging-runbook.md) identifies the separate targets.
- **Recovery limits.** The rollback drill used protected Preview before
  migration 62. No earlier Production build supports the required MFA flow.
  Test a fix on the current schema until a compatible fallback is verified.
- **Deferred.** The [prelaunch checklist](final-prelaunch-deferred-items.md)
  tracks Production backups, an isolated restore with uploaded files,
  proof of the recovery targets and the separate owner password update.
- **Git handoff complete.** The [documentation push](https://github.com/My-Real-Hub/MyRealHub/actions/runs/50518306068)
  passed at `a62bf14`. The separate [PR run](https://github.com/My-Real-Hub/MyRealHub/actions/runs/50518365370)
  passed application checks but hit a registry data limit pulling a
  database image. Its SQL and recovery checks were skipped.
  [PR 46](https://github.com/My-Real-Hub/MyRealHub/pull/46) merged as
  `a678ab5` with the same tree. Both jobs passed on
  [develop](https://github.com/My-Real-Hub/MyRealHub/actions/runs/50518467443).
  Production stayed at `4310c1d`.

### Evidence by checkpoint

The [inventory](r10-checkpoint-1-operations-inventory.md) and
[environment separation](r10-checkpoint-2-environments.md) are complete. The
[CI and deployment record](r10-checkpoint-3-ci.md#final-verification)
confirms both GitHub jobs passed at `283b695`. The application passed
418 unit, 87 component and 72 browser tests. Two optional component captures
and twelve opt-in browser checks were skipped. All 60 migrations replayed
without demo data. All 1,569 tests across 28 SQL files passed, including
the corrected R4 test for R9 ownership rules.

The owner redeployed that revision to protected Preview without the existing
build cache. Vercel ran `npm ci` and compiled Next.js 16.4.6. Staging Auth
and the disabled worker passed verification. Production and develop aliases
stayed unchanged. The owner synced the completion notes at `a7cdef2`.

**[Checkpoint 4](r10-checkpoint-4-monitoring.md) passed.** The owner
selected Better Stack Free. The owner confirmed receipt of the test email
on December 16. On December 18 both homepage and service keyword monitors
reported Up with three-minute checks.
Both GitHub jobs passed at `596324d`. Staging and Production then had all
61 migrations. The protected Preview verified staging Auth, healthy
services and disabled mail. Production database health and permissions
passed on December 18. Production reached Ready at `596324d`. The homepage,
Auth and service health checks returned 200 after promotion. Better Stack
detected the planned keyword failure and resolved the incident automatically.
The temporary monitor is paused. Both live monitors remained Up. The owner
confirmed receipt of the incident and recovery emails. A synthetic error
on the protected Preview produced one fixed-category event. The response
and available runtime logs contained none of the test values. This
evidence is limited to the inspected paths and samples.

The owner synced the checkpoint 4 documentation at `fa8e29a`. Both
[CI jobs](https://github.com/My-Real-Hub/MyRealHub/actions/runs/50384930459) passed.

**[Checkpoint 5](r10-checkpoint-5-backup-recovery.md) passed the synthetic
drill. Production backup acceptance is deferred to prelaunch.**
After the initial file recovery failure at `2c8aa05`, both
[CI jobs at `3d962d4`](https://github.com/My-Real-Hub/MyRealHub/actions/runs/50388513409)
passed. The encrypted synthetic Supabase restore took 43 seconds and
verified four tables, two recovered files, one excluded file, login,
access controls and isolation. Cleanup passed. On December 18 the owner
deferred all remaining backup decisions and work to the
[mandatory prelaunch checklist](final-prelaunch-deferred-items.md).
The 24-hour and four-hour targets remain unproven.

**[Checkpoint 6](r10-checkpoint-6-operations.md) is complete.**
The protected R10 Preview switch from `3d962d4` to `596324d` and back
passed. Staging protection, homepage, backend identity and service
health passed. Production and develop mappings were unchanged.
The [www HTTPS fix](r10-checkpoint-6-operations.md#www-domain-and-https--verified)
passed certificate and browser checks. Vercel redirects the hostname
permanently to `https://myrealhub.ca` with the path and query intact.
[Administrator MFA](r10-checkpoint-6-operations.md#administrator-mfa)
passed CI, the staging sign-in and role removal tests, and fixture cleanup.
Migration 62 is verified on staging and Production. The owner confirmed
recovery access without the usual phone and authorized revocation of the
old administrator session. Production serves `4310c1d` and both health
checks passed. Production administrator enrollment and a fresh sign-in
both passed with verified MFA sessions. The owner confirmed regular
customer access without a code prompt. The Production configuration
review passed within the documented scope. No earlier Production build
supports the administrator MFA flow. Vercel eligibility is unverified.
The owner confirmed primary incident responsibility. The administrator
password change is still open. The December 15 entries below are historical.

### December 15 environment separation

**Checkpoint 2 is complete; R10 remains in progress.** The clean entry checkout at
`C:/Users/jabou/Desktop/MyRealHub` and remote R10 branch both match the owner's
committed/synced `7f1be4cb3976e24d28ee4f31912aa546e5f6cada`. Separate Ready
deployments are verified: Production `dpl_GgvBMpqvXrxyPSZ1Wm2L2Hdc5Vyb` serves
`myrealhub.ca` with healthy production Auth; Preview
`dpl_Gb2iwGp3oWZbxdYDZdox2TJfhRzo` has protected access, staging-only inspected
browser bindings and a disabled worker. Preview health initially returned 502
because staging Auth returned **526 / Invalid SSL certificate**. Continuation
checks now return 200 directly and through Preview; the dashboard is Healthy.
No configuration change or restart was made; the earlier cause is unconfirmed.

The observed R10 branch alias points to Production and must not become a
staging callback. The owner rebuilt develop as Ready Preview
`dpl_UXtXp5PpXKJJ9vgvAoeogfCAvJeJ`, source `redeploy`, exact SHA
`3f9e4741f560eaaa7a85f356862cfe107ab93c1e`. Its unique URL is
`my-real-7r3kivdh9-myrealhub2026-1861.vercel.app`; direct lookup confirms the
persistent develop alias now points here rather than old
`dpl_EbAmnnQMrA57HtFuH8T7LrnpyQXy` at the same SHA. Anonymous access to both
new origins redirects to Vercel SSO; authenticated health returns 200 with the
staging backend, login returns 200 and the worker returns 503 / `worker_disabled`.
All eleven inspected login scripts contain staging public bindings with no
production host or server credential detected. Production's alias and healthy
production backend remain unchanged.

Signed-in dashboard readback confirms matching develop/local callbacks and
existing signup/email safeguards. The develop baseline is now approved for
controlled staging use. Its R9 source does not include R10's new configuration
guard, already verified on `7f1be4c`; that reaches develop through the later
owner Git handoff. Older unique Preview URLs remain protected and operationally
quarantined, not retroactively isolated; no deployment was deleted. R9
Production is retained for the later compatibility drill. See the
[checkpoint 2 evidence](r10-checkpoint-2-environments.md) and
[staging runbook](r10-staging-runbook.md).

This laptop's local environment and CLI initially still selected production.
They now select staging with private credential handling and a reconstructed
staging workdir. Current staging checks pass all 60 migrations, disabled/fenced
controls and zero queued requests/fixtures. No hosted schema, application
environment or production configuration changed by the assistant; the owner
performed the develop Preview redeployment. No business write, assistant
deployment, commit or push occurred. Protected probes used temporary connector
share access without retaining its link/token. Application source is unchanged;
earlier feature suites were not repeated. The three updated readiness/runbook
documents await owner commit/sync on the existing R10 branch, separately from
verified application/database acceptance. The already completed `7f1be4c`
handoff does not need repeating. Earlier deferred R2/prelaunch items remain
unperformed; staging email/geocoding and production cleanup remain disabled.

Checkpoint-three input is now [CI run 48879107231](https://github.com/My-Real-Hub/MyRealHub/actions/runs/48879107231)
at this exact SHA: both lockfile installs passed, both jobs failed and downstream
checks were skipped. Missing `PageProps` is confirmed; database startup logs
still need authenticated access. Local Node/npm are `24.16.0`/`11.13.0`, with
project Supabase `2.101.0`; installed Next `16.2.6` differs from locked `16.4.6`.
Docker/WSL are absent. Restore dependencies with `npm ci` and prepare local
database tooling when needed for checkpoint 3. No tools were installed or CI
fixes made; CI still selects Node 22.

### December 11 inventory and checkpoint-two history

The following retains the original evidence and handoff state; the current
outcome above supersedes its pending Git/deployment wording.

The R10 branch was verified clean before checkpoint 1:
`MYR-57-R10-Production-Operations-Monitoring-Backups-and-Recovery`, based on
`3f9e474`. [Checkpoint 1 operations inventory](r10-checkpoint-1-operations-inventory.md)
is complete as a read-only audit and gap plan. The owner designated
`myrealhub2026@gmail.com` for critical alerts and selected targets of at most
24 hours of lost data and recovery within four hours. These are untested targets.

Preview shares the Production Supabase connection/key records, including the
server service-role key; local development also points at that backend. Only
one hosted backend was visible to the connected account. The database dispatch
function targets the production worker URL, so staging needs explicit outbound
isolation as well as separate application variables.

The actual latest GitHub CI run fails in both jobs: application type checking
cannot find generated `PageProps`, and disposable Supabase startup/replay fails
before SQL assertions. Both lockfile installs succeeded; downstream skipped
checks remain unverified. The main domain/Auth health check passes, while
`www.myrealhub.ca` fails HTTPS hostname validation and is absent from the
expected Vercel project's domain lookup. Operational alert receipt, managed
backup availability, full restoration and compatible rollback proof remain
open. One active application administrator has no verified Auth MFA factor;
platform owner access/recovery needs its own review.

No application/configuration, hosted data, migration, deployment, email or
cleanup behavior changed. Existing R1–R9 evidence is reused. **R10 remains in
progress**; next is checkpoint 2, staging/production separation, on this same
verified branch. Only checkpoint 1 documentation awaits the owner's Git handoff.

[Checkpoint 2 environment separation](r10-checkpoint-2-environments.md) now has
verified backend/local implementation on the same branch. After the owner
confirmed Free and deferred upgrades, a separate Free staging project was
created and all 60 migrations replayed without seed. Its Auth/callbacks are
configured, delivery/Cron/cleanup are off, its dispatcher is fenced and no
production credentials/data were copied. Preview/Development now use staging
bindings; Production values stay on their original Production-only records.
The local environment, repository CLI link and setup default also select staging.

Thirteen new automated scenarios, focused lint/types, the production build,
actual local runtime/worker and browser-secret checks pass. A temporary staging
customer logged in and uploaded/downloaded a file; production rejected its key
and session with HTTP 401. Both fixtures were removed and staging is empty.
Production aggregate counts, delivery/cleanup controls and live alias remain
unchanged. The existing Preview alias requires Vercel authentication, but its
old deployment retains its old backend snapshot. The owner's fresh Preview
deployment, exact branch callback/binding checks and legacy-Preview handoff
remain. No production app deployment or business-record mutation occurred.
**Checkpoint 2 and R10 remain open pending that handoff.**

## R11 status update — December 21, 2026

**R11 application/deployment work is complete for the revised testing scope.**
[Completion and evidence](r11-completion-verification.md) records the five
completed checkpoints, CI-approved live source `83e5455`, the owner-verified
Edge map fix and the manual Windows keyboard/Narrator passes. The owner chose
to stop browser-by-browser checks: Firefox, Safari, real-device and VoiceOver
coverage remains unverified, not passed. The owner committed/synced final notes
`596ca51` and merged PR #47 at `ed4a028`, completing the Git handoff. The clean
owner-selected R12 branch was verified before its review. No note-only deployment
was needed. The earlier dated records below remain historical evidence.

**[Checkpoint 1](r11-checkpoint-1-directory-baseline.md) complete. R11 remains
in progress.** The isolated 10,000-provider baseline reproduced incomplete
results and oversized requests. Both [checkpoint 1 CI jobs](https://github.com/My-Real-Hub/MyRealHub/actions/runs/50562074558)
passed at `7d21cec`.

**[Checkpoint 2](r11-checkpoint-2-directory-pagination.md) complete.** The
directory filters before paging, returns 20 cards per page and sorts ties by
listing ID. Across 12 synthetic searches, 1,289 nonempty database pages matched
independent expectations. CI, migration 63 on staging and Production, and the
owner's Production application release are verified. Concurrent performance
acceptance, SEO, manual accessibility and real browser/device testing remain
open within R11.

**December 20 CI correction:** implementation `c9f139e` is committed/synced.
Its application job passed; the database job replayed all 63 migrations but
failed four new directory assertions because relationship setup moved two
active fixture listings to pending approval. The test now constructs drafts
and publishes its intended 22 listings after setup, preserving the remaining
draft and all ten assertions. On the original laptop's fresh, unlinked
Supabase/Postgres `17.11.0.006` stack, the original four failures reproduced,
the corrected ten assertions passed, and all 31 SQL files / 1,621 tests passed.
No application, trigger, policy or hosted migration changed. The owner then
committed/synced the correction as `33ad09b`. Both jobs in
[run 50694610139](https://github.com/My-Real-Hub/MyRealHub/actions/runs/50694610139)
passed after a database-only retry for image-registry throttling/runner port
failure. The retry includes SQL assertions and the synthetic recovery/MFA
drill; application checks passed without a retry. The exact Ready Preview
returned healthy staging responses. A fresh guarded staging check and dry run
confirmed history 62 and only migration 63 pending, with isolation safeguards
intact. The owner then explicitly approved MyRealHub-Staging only. Migration
63 is now applied there; all versions match source, the function body/grants
and valid index are verified, and anonymous RPC reads and invalid-page
rejection pass. The exact R11 Preview renders the empty directory and
out-of-range recovery while preserving the keyword filter. The full staging
guard passes; no hosted fixtures were loaded and no Production action was
performed. Separate Production migration approval and owner promotion remain;
checkpoint 2 is open and checkpoint 3 has not started.

**December 20 Production preparation:** owner-synced `74044b5` passed both
[CI jobs](https://github.com/My-Real-Hub/MyRealHub/actions/runs/50696945090)
on attempt 1. Its exact Ready Preview renders the expected empty directory
and identifies staging. The [rollout plan](r11-checkpoint-2-production-rollout.md)
records read-only Production history 62, only migration 63 pending, 13 inactive
listings, no observed conflicting locks or recent listing writes, and a
pending-only dry run. The existing Production app and both health routes remain
healthy. No Production migration/configuration or app release was performed.
Separate Production migration approval, database verification and the owner's
Production build/promotion remain before checkpoint 2 can close.

**December 20 Production migration:** after the owner's explicit Production-only
approval, the synced plan `6d01908` matched GitHub and passed both
[CI jobs](https://github.com/My-Real-Hub/MyRealHub/actions/runs/50698157264).
Fresh guards and a dry run again identified only migration 63 on Production.
One CLI push applied it successfully. All 63 versions, the exact function and
grants, ready/valid index and anonymous page/invalid-page API checks passed.
Existing record counts, dispatch/schedules, cleanup flags and administrator MFA
are preserved; health checks pass and the live app remains `4310c1d`. See the
[execution record](r11-checkpoint-2-production-rollout.md#production-execution--verified-december-20).
The owner's R11 Production app release and live directory verification remain.
Checkpoint 2 and R11 are still open; checkpoint 3 has not started.

**December 20 Production release — checkpoint 2 complete:** the owner released
tested `6d01908`; the apex and domain resolution identify Ready Production
`dpl_77aEYqWPuxKnUDfsmfLQuTfsxPae`. The newer synced `4200a23` contains only
verification-note changes. Live homepage/services, Production Supabase binding,
empty directory, unavailable-page recovery, preserved keyword/profession/language
filters and anonymous administrator login guards pass. Thirteen sampled client
scripts/page HTML show no staging reference or server-secret/service-role key
pattern. See the [live record](r11-checkpoint-2-production-rollout.md#production-application-verification--checkpoint-2-complete).
Existing nonempty SQL/CI evidence is reused; test listings were not reactivated.
R11 remains in progress; checkpoint 3 has not started. Per the owner's clarified
workflow, these verification notes wait for the next necessary implementation
commit and do not require an extra commit or deployment.

**December 20 [checkpoint 3](r11-checkpoint-3-directory-load.md) complete:** a
fresh unlinked local Supabase stack replayed all 63 migrations, preserved real
grants/RLS and verified the 1,000-row API limit. With 10,000 synthetic providers
(9,500 active), 25 concurrent anonymous visitors completed 3,750 measured searches
across 15 cases after warm-up. All case p95 values were below one second
(315.8–511.4 ms), with zero server/transport errors, timeouts, limited responses
or incorrect result content. Real location quota rules remained enabled and
their phases used separate windows. Cleanup, queues and isolated-resource
removal passed. Existing full-CI and complete-traversal evidence was reused.
These local figures exclude WAN, Vercel cold starts and hosted Free-plan
contention. Runtime source/migrations are unchanged; new test files and notes
wait for the next required commit. R11 remains open for SEO, manual accessibility
and actual browser/device acceptance.

**December 21 [checkpoint 4](r11-checkpoint-4-seo.md) locally verified:** public
metadata now includes fixed Production canonical URLs and social previews;
valid directory pages canonicalize separately, while filters/error states stay
noindex. Private/auth pages and nonproduction HTTP responses are noindex;
robots/sitemap follow the environment and preserve R9's draft-policy exclusions.
The anonymous cursor sitemap reached all 9,500 active fixture providers beyond
the API cap. Metadata/page sharing passed real render and database checks,
including exactly one location charge per request. Clean lint/type/build checks,
446 final unit tests and 14 focused Playwright checks passed. Existing role,
integrity and full load evidence was reused. No hosted migration or app release
occurred. The batched implementation now needs commit/sync for CI and the owner's
Production build/live SEO verification. Checkpoint 4 and R11 remain open.

**December 21 checkpoint 4 CI follow-up:** synced `c15c56c` matches the reviewed
source. [CI run 50735303335](https://github.com/My-Real-Hub/MyRealHub/actions/runs/50735303335)
passed the database/recovery job, application checks and audit, but the component
stage failed on the isolated navigation fixture's missing SEO dependencies;
E2E was skipped. Copying the two new real helper modules fixes the fixture.
Its failing case and clean full follow-up now pass: 88 enabled component checks,
the build and 78 enabled E2E checks, with existing opt-in skips recorded.
The exact Ready Preview has healthy Staging binding and the expected crawler
exclusions. A corrected commit/new CI run and the owner's Production release
remain; no application logic, assertion, timeout or hosted setting was weakened.

**December 21 corrected CI passed:** owner-synced `5972c55` matches the reviewed
three-file navigation-fixture correction. Both jobs in
[run 50737144215](https://github.com/My-Real-Hub/MyRealHub/actions/runs/50737144215)
passed on attempt 1, including components and the default E2E stage, SQL tests,
synthetic recovery/MFA and cleanup. Exact Ready Preview
`dpl_6LLzZzwsMHp6QmH69xFTfNh8zKA5` has a healthy Staging binding, noindex
headers, robots blocking all crawling and an empty sitemap. No runtime/migration
change, hosted write or Production promotion was made. The owner can release
that source with Production variables; live SEO verification remains before
checkpoint 4 closes. Verification notes do not require an extra commit.

**December 21 [checkpoint 4](r11-checkpoint-4-seo.md#production-release--verified-december-21)
complete:** the owner released exact CI-approved `5972c55` through a Production
rebuild. Live domain and deployment records agree on Ready Production
`dpl_2ugPCFekdsJjEV1XoXU74pGNUx7i`. Twenty-two anonymous crawler HTTPS checks
passed: healthy Production backend, canonical metadata/social cards, public
robots/sitemap, working branded 1200×630 PNG, protected-route login redirects,
private noindex controls and preserved draft-policy exclusions. The sitemap
contains exactly homepage, directory and support at the current zero-active
provider state; no examples were reactivated. Prior isolated provider/sitemap,
role, integrity and load evidence is reused. No migration, hosted configuration
change or additional deployment is needed. Verification notes wait for the next
required commit. R11 remains open for checkpoint 5's manual accessibility and
actual browser/device acceptance.

**December 21 [checkpoint 5](r11-checkpoint-5-accessibility-browser.md) started:**
the correct R11 branch is verified and the checkpoint 4 notes are preserved.
Existing Chromium/mobile-emulation, automated accessibility, location, inbox,
role and release evidence is reused. Remaining work is manual keyboard/focus,
zoom, screen-reader and actual Firefox/Safari/device acceptance. The owner has
an iPhone or iPad for Safari checks. The owner has passed the first desktop
Chrome keyboard check: the skip link worked, focus stayed visible and the keyword
remained after searching. The owner also passed the directory's 200% zoom check:
everything stayed readable and keyword/Search providers remained reachable with
Tab. The owner also passed login keyboard controls and validation, including
required-field errors, password visibility and error recovery. The owner also
confirmed that Windows Narrator read login controls and errors clearly, followed
by directory headings, filters and the result count with mouse-free navigation.
That Edge check exposed a map policy block after clicking Search; the local fix
and new required source handoff are recorded below. Other manual results remain
pending.

**December 21 checkpoint 5 map fix locally verified:** the initial login
document's no-referrer policy persists through Next client navigation and left
Leaflet tile requests without a site identifier. A new isolated regression
reproduced the empty header before the fix. Per-tile `strict-origin` now sends
only the actual site origin; auth/callback policies remain intact. The new case
passed on Chromium and installed Edge, and the existing address-retention case
passed. Clean lint/types, all 446 unit tests, optimized build and six targeted
desktop/mobile browser checks passed without real accounts, tile/geocoder
traffic or cloud credentials. The owner committed/synced the five reviewed
files and batched checkpoint 4/5 notes as `83e5455`
(`R11: Fix map tiles after login navigation`). Both jobs and all steps in
[CI run 50891325872](https://github.com/My-Real-Hub/MyRealHub/actions/runs/50891325872)
passed on attempt 1, including the new default Chromium regression, full E2E
stage, SQL, recovery/MFA and cleanup. The exact Ready Preview has a healthy
Staging binding, noindex headers, blocked crawling and empty sitemap. The owner
released `83e5455` using Production variables. The live apex and deployment
records agree on Ready `dpl_EFtJs8P6bxnGDJrn4UFCoXBWUyHc`; six anonymous route
checks and twelve advertised client chunks passed. The actual served map code
contains the new origin-only tile policy, Production Supabase is healthy,
login/callback privacy headers remain intact and public crawler controls are
correct. The owner completed the real Edge login-to-Search recheck and confirmed
the map appears without the policy warning, closing this map compatibility
issue. The owner also passed Narrator address selection, matched-service-area
announcements and Tab navigation to the next control. Existing-account Settings
and Messages keyboard navigation also passed by owner report: visible focus,
no controls hidden behind the header and no keyboard trap. The owner then
chose to stop additional browser-by-browser testing. Proposed Firefox, Safari,
real-device and VoiceOver procedures were not run and are recorded as
unverified. This revises the R11 coverage scope; it does not claim universal
compatibility. Checkpoint 5 and R11 application work are complete for that scope.
No additional runtime change, migration, hosted configuration change or
deployment is needed. Final verification/completion notes were committed and
merged in PR #47; the R11-to-R12 branch handoff is complete.

## R12 status update — December 22, 2026

**[R12 application and Production work complete](r12-completion-verification.md).**
All four checkpoints and the agreed live map/referrer/address checks passed on
CI-approved deployed `c46bee8`. The final Git handoff now includes a navigation
test-fixture CI correction and the normal merge. No Production application
change or redeployment is required. The checkpoint records below retain their earlier stage evidence;
separately postponed launch items and unverified additional-browser coverage
are not inferred complete from this result.

**[Checkpoint 1 provider/failure review](r12-checkpoint-1-map-review.md) complete.**
The clean `MYR-59-R12-Map-Service-Verification-and-Reliability` branch contains
the R11 merge. The owner selected up to 100 visits/day for a small beta, with
the earlier 25-concurrent-visitor target retained for planning. Vercel metadata
shows no map URL/attribution override; the served script uses canonical OSM
tiles, origin-only referrers and existing OSM/Geoapify credits. No credential
values were decrypted or disclosed. R11 live tile/header/Edge evidence is reused.

The recommendation is to retain the current best-effort tile provider for this
beta and add the usable address-search fallback. The review found missing
failed/stalled-tile handling and useful outage recovery. Capacity planning does
not establish provider guarantees or authorize external load tests. Checkpoint 1
changed documentation only; it made no runtime/hosting/provider change, paid
setup, real tile/geocoder call, commit or deployment.

**[Checkpoint 2 availability/fallback](r12-checkpoint-2-map-fallback.md) complete
locally.** Visible tile outcomes and a 12-second loading deadline now distinguish
loading, healthy, partial and unavailable maps. Failure leaves address/filter
search usable, retains credits and offers deliberate retry while preserving the
selected location and form values. Failed layers do not automatically restart.
Map and address-search statuses remain independent.

A clean lockfile install, lint, types, all 446 unit tests, production build,
9 focused component cases and 6 built-app browser cases passed with synthetic
dependencies and no real tile/geocoder requests. Checkpoint 3 expands the fault
matrix; checkpoint 4 covers CI and the owner-deployed release. No migration,
provider/hosting change, commit or deployment was needed in checkpoint 2.
R12 remains open. Batch implementation and review notes for the next necessary
CI/deployment handoff; a documentation-only commit is not required now.

**[Checkpoint 3 failure/recovery tests](r12-checkpoint-3-map-failure-tests.md)
complete locally.** Nine additional real-Next/Leaflet scenarios cover connection
resets, invalid images, rejected/late renderer chunks, later-view outages,
partial stalls, duplicate retry activation, obsolete events/unmount cleanup and
independent or simultaneous geocoder failure. Testing reproduced and corrected
retry unexpectedly recentering an unchanged pin after the user moved the map;
retry now retains the last view and Recenter remains explicit.

All 18 focused component cases, 446 unit tests, lint, types and production build
passed. All 8 final built-app location/privacy cases passed, including failed-map
keyboard/address behavior, serious/critical automated WCAG and overflow checks
on desktop/mobile Chromium emulation. Both final outage screenshots were
inspected. Actual form navigation is tested with synthetic quota admission;
the production-build style test does not bypass its intentionally unavailable
trusted hosted quota identity. No real tile/geocoder traffic or hosted change
occurred. R12 remains open for checkpoint 4 deployment verification and the
necessary owner Git/CI/release handoff; prepare the deployment checks before
requesting that batched commit.

**[Checkpoint 4 deployment verification](r12-checkpoint-4-deployment-verification.md)
complete.** `npm run check:map`
now verifies the served public headers, actual origin-only Leaflet request
configuration, credits and controlled outage/retry while preserving form edits.
All tile images are simulated, geocoding is blocked and no form is submitted.
The single-desktop probe passed against a clean lockfile-installed production
build, with lint/types/build passing and no live tile/geocoder requests. The
existing CI job discovers it automatically; its redundant mobile variant is
intentionally skipped because checkpoint 3 already covers that layout.

The owner committed/synced the complete batch as `c46bee8` with
`R12: Add map recovery and verification`. The remote branch and all 12 normalized
reviewed file contents match. Both jobs and every reported step in
[CI run 50957504219](https://github.com/My-Real-Hub/MyRealHub/actions/runs/50957504219)
passed on workflow attempt 1. The same-source Vercel Preview is Ready in the
intended team/project; source binding was inspected without changing hosting or
environment values. Per-test skip/retry counts were not retrieved and opt-in
live/credential cases are not counted as executed.

The owner subsequently deployed approved `c46bee8` to Production. Ready release
`dpl_3ubt3EkEuAzSKrhjJxcT7Uw9D1Rh` has the expected full SHA/team/project and
verified `myrealhub.ca` binding; authenticated metadata confirmed that binding
before and after the public probe. The exact committed deployment probe passed
against `https://myrealhub.ca`: served headers, origin-only tile requests,
credits, controlled outage, address focus and explicit recovery with retained
edits all passed. The outage screenshot was inspected. The anonymous disposable
probe made zero real tile/geocoder requests or form submissions and used no
credentials or personal browser profile.

The owner confirmed normal real map imagery without warning artwork and visible
OpenStreetMap/Geoapify credits. The owner also reported tile status 200 and
`Referer: https://myrealhub.ca/`; the screenshot shows a normal disk-cache
response with `strict-origin` and cache bypass unchecked. The owner then
confirmed the matched service area and pin appeared from a real address
suggestion, and the address and region stayed after Search providers. All
agreed manual checks passed; they are distinct from synthetic image results.
Checkpoint 4 and R12 application/Production work are complete. The owner committed
the three final notes as `e7e676b`. Its
[CI run 51003362808](https://github.com/My-Real-Hub/MyRealHub/actions/runs/51003362808)
passed the application build/check/audit and database job but failed the component
suite; browser tests were skipped. The owner-provided log showed the navigation
fixture lost its same-document marker. The test now waits for explicit hydration
and deliberately delays its client chunk while retaining every navigation/privacy
assertion. Clean local lint/types and the full component suite passed: 101 passed,
2 existing visual cases skipped, 0 failed. Runtime code is unchanged.

Commit/sync the test correction and notes for the next required CI run, using
`R12: Stabilize map navigation test`. No Production redeployment or repeated live
map acceptance is needed. GitHub still showed remote `develop` at the R11 merge
`ed4a028` and no R12 PR, so the reported merge is not yet verified. Finish that
handoff after green CI, then review postponed launch items using existing
evidence and the agreed manual-browser scope. Verify the intended branch before
any new implementation.

## Decision and current position

**Keep the application in one repository.** It already has a backend: Next.js server actions/HTTP handlers and Supabase Postgres, Auth, and Storage. That is appropriate for this directory. A separate API repository would add deployments, authentication boundaries, and coordination without fixing the current problems. A background email worker can later live in this repository; consider a separate service when another client, workload isolation, or measured scaling needs justify it.

**The app has substantial MVP functionality, but it is not ready for an unrestricted public launch.** Search, provider listings, saved providers, customer/provider/admin dashboards, approval, conversations, ratings/moderation, settings, service regions, and feedback are implemented. The remaining work is mostly reliability, authorization, account lifecycle, and operational readiness. This is a hardening project, with several unfinished workflows, rather than a rewrite.

This audit reviewed the current working tree, including pre-existing uncommitted authentication and map changes. Those changes were preserved. It did not deploy the application, change hosted users/passwords/roles, apply hosted migrations, or send real emails. Source review and passing tests are not a certification of the live deployment.

## Work completed during this audit

| Area | Change and practical result |
| --- | --- |
| Build/dependencies | Updated Next.js to 16.4.3 and Nodemailer to 10.1.4; refreshed compatible dependency fixes. Vendored the existing Geist fonts with their OFL license and used `next/font/local`, removing Google Fonts availability from the build. |
| Authentication | Preserved intended destinations through login; rejected destinations outside the account's capabilities; tested real callback orchestration and proxy behavior with synthetic sessions; required a verified user/session before entering a dashboard. Existing recovery/signup fixes were retained. |
| Credentials before hydration | Browser tests revealed that a client-only form could submit natively before JavaScript was ready, putting credentials in a GET URL. Auth forms now use POST and disable submission until hydration. No-JavaScript and SSR regressions cover this. |
| Database authorization | Added forward migration `20261028120000_fail_closed_rpc_role_checks.sql`. Five admin RPCs previously let an authenticated identity without an app profile pass a nullable-role check; two rating RPCs had the same nullable-role pattern. The migration fails closed and explicitly revokes anonymous execution. **It still requires database execution and deployment.** |
| Database deployment safety | Removed `--include-seed` from the remote push script, setup script, and recommended setup commands. Fixed-password demo users, including an admin, remain in local seed fixtures only. This does not remove fixture accounts that may already exist remotely. |
| Provider/rating/settings inputs | Bounded provider slugs, strict discrete rating parsing, stronger owned-upload paths, safe return destinations, confirmed-email handling, strict pagination, and runtime conversation payload validation. |
| Saved providers | Save/remove operations now expose database errors and pending state. Tests cover ownership, roles, inactive listings, database failures, revalidation, and redirects. |
| Location API | Enforced the real 2 KiB streamed body limit rather than trusting `Content-Length`; rejected invalid inputs before database/geocoder calls; parallelized independent lookups. Hardened malformed GeoJSON/coordinate parsing, all province/territory matches, accent normalization, whole-word matching and distance ties. Added explicit dependency timeouts to health probes. |
| Recovery/accessibility | Added page/global error recovery and a useful 404 page, a keyboard skip link, and valid accessible roles for provider loading and map controls. |
| Browser headers | Disabled the framework identification header; added framing, MIME sniffing, referrer, permission, and baseline CSP protections. Auth routes and legacy callback query landings use `no-referrer`; public pages retain an origin referrer required by the map provider. The CSP deliberately still needs a script/style/connect policy review with the deployed app. |
| Repeatability | Added `npm test`, Playwright desktop/mobile suites, accessibility checks, credential-gated role scenarios, a rollback-only database authorization suite, and CI configuration for app checks and disposable Supabase tests. |

## Login: what is established and what remains

The repository's October 11/15 investigation records a missing application profile, a previously rejected password, an older live deployment, and an incomplete recovery-link journey. Those are historical evidence, not a fresh inspection of today's live accounts. The app now handles missing profiles, callback errors, repeat signup responses, and lost recovery destinations more deliberately.

This audit verifies login validation/error states in the browser using intercepted Auth responses, and verifies successful callback/proxy decisions with synthetic sessions. **A real successful customer/provider/admin login, email verification, final password reset, and new-password login have not been demonstrated in this run.** No dedicated account credentials or administrative hosted settings were supplied. The optional role browser suite reports explicit skips rather than treating those checks as passed.

The first deployment task is therefore: deploy the reviewed code to staging, verify the Supabase callback allowlist and hosted recovery template, use dedicated confirmed test accounts, and complete signup → email → login → refresh → logout → login and recovery → password change → old-password rejection → new-password success. Verify the actual mailbox and database state, not just an API acceptance response. Keep passwords in local environment/CI secrets, never in this report or committed fixtures for a public environment.

## Remaining backlog and acceptance criteria

Estimates are engineering effort for one developer familiar with this codebase. They are planning ranges, not guarantees; vendor setup, sender-domain verification, and findings from staging can change the dates. Some tasks overlap.

| ID / priority | Work | Acceptance criterion | Estimate |
| --- | --- | --- | --- |
| R1 / public blocker | Replay migrations, execute the new SQL authorization tests, apply reviewed authorization repair to staging, inspect hosted migration history and fixture accounts. | Missing-profile/anonymous/non-admin RPC access is denied; authorized admin access works; no known-password fixture admin exists in public production. | 1–2 days |
| R2 / demo blocker | Finish real login, signup, recovery, confirmation resend, session persistence, and role testing on the staging deployment. | All three dedicated roles pass the browser suite; mailbox confirmation/reset journey works; account owners can recover access. | 1–3 days plus hosted access |
| R3 / demo blocker for provider onboarding | Repair the existing customer's “Join as Provider” path. It currently points to signup, which redirects a signed-in customer back to the customer dashboard. | A supported, authenticated conversion/onboarding path exists, or the unsupported CTA is removed for existing customers with a clear support path. No client can grant itself admin. | 1–2 days |
| R4 / data integrity | Make listing plus language/specialty/service-region changes transactional; resolve shared account/listing ownership and approval behavior. | Failed writes roll back; concurrent edits have defined results; changing unrelated account settings does not overwrite a newer listing bio/name/avatar; approved content follows one moderation rule. | 3–5 days |
| R5 / email workflow blocker | Configure server-only delivery credentials, SMTP/sender domain and deployed base URL; complete verified email-change synchronization; restrict delivery acknowledgements to a trusted server. | Real test inbox receives correct links; private notification addresses stay private; conversation participants cannot claim SMTP success; a confirmed email change reaches the profile/listing correctly. | 2–4 days plus vendor setup |
| R6 / reliable inquiries | Add inquiry idempotency and durable email delivery/retry (outbox or controlled worker). | A retry/disconnect does not create duplicate inquiries; failed delivery is recoverable without resubmitting the inquiry; send failures are observable. | 2–4 days |
| R7 / public blocker | Add durable rate limits/quotas for inquiries, messages, feedback/uploads, geocoding, and email amplification, including direct Supabase writes/RPCs. | Limits hold across two application processes and direct API calls; legitimate retry/error behavior is clear. Hosted Auth abuse protection is separately verified. | 2–4 days |
| R8 / product reliability | Preserve public provider URLs on rename; paginate/search all inbox history; add deliberate incoming-message refresh. | An old shared URL still resolves; conversations older than 100 requests remain reachable; a second browser's reply appears without losing local state. | 2–4 days |
| R9 / public readiness | Publish product privacy/terms/support information; define deletion/export, retention, moderation, screenshot/upload cleanup, and provider verification claims. | Public links work; a documented support process can fulfill account/data requests; example providers are clearly marked or removed. Arrange appropriate review of the published policies. | 2–4 days plus review |
| R10 / operations | Staging/production separation, CI execution, monitoring, redacted logs, backups/restore, rollback runbook, domain/HTTPS and email configuration. | Clean deployment from the lockfile; restore/rollback drill recorded; alerts reach an owner; production URLs/keys are checked; administrator access protection is verified. | 2–4 days |
| R11 / discovery and scale | Directory query pagination/index review, realistic load checks, page metadata/canonicals/social previews, robots/sitemap and agreed keyboard/screen-reader/browser coverage. | Representative dataset meets agreed response-time targets; public/private indexing controls are correct; recorded Windows Chrome/Edge and Narrator checks pass. Additional Firefox/Safari/real-device/VoiceOver coverage is unverified after the owner's December 21 scope decision. | 2–4 days |
| R12 / demo map gate | Verify production tile service access, capacity/terms and error fallback independently of address geocoding. | Visible map tiles load on the deployed domain; referrer policy and attribution satisfy the provider; a provider failure leaves a clear usable address-search alternative. | 0.5–1 day plus provider setup if required |

The business/security reports linked below contain exact code evidence, existing controls, and expanded acceptance checks. These tasks should become tracked issues with an owner; a green unit test run alone does not close them.

## Schedule to the beginning of 2027

| Window | Outcome | Gate |
| --- | --- | --- |
| October 29–November 6 | Staging, reviewed security migration, fixture-account cleanup, real account access, and reliable demo accounts. | R1 and R2 pass. Resolve or hide the broken existing-customer provider CTA. |
| November 9–20 | Complete onboarding and transactional settings/listing behavior; prove customer → provider → admin approval → inquiry → reply → rating → moderation with two unrelated accounts. | R3/R4 and role/RLS workflow checks pass. Configure email if included in the demo. |
| November 23–27 | Small invitation-only demo with synthetic/consented data and a fixed, rehearsed scenario. | No known data-isolation/authorization failure. Every feature shown has passed its acceptance path, including the deployed map (R12). Unfinished email features are disabled or explicitly outside the demo. |
| November 30–December 11 | Email reliability, abuse controls, privacy/support, complete history/URL behavior, monitoring and restore/rollback. | R5–R10 pass for public workflows. |
| December 14–18 | Limited beta, device/browser/accessibility checks, realistic load tests, operational rehearsal, final fixes. | R11 and all release gates below pass. A public release can happen here if evidence is complete. |
| December 21–January 3 | Buffer for beta findings, vendor dependencies, and holiday availability. | No date-driven waiver of unresolved authorization/data-loss failures. |
| January 4, 2027 | Target public release decision. | Release gate evidence is complete; otherwise continue the private beta with a specific remaining issue list. |

A private demo can happen earlier than November 23 if the relevant gates pass. The calendar reserves time to learn from actual users; it is not a reason to delay a demonstrably ready demo. Allow roughly 4–6 focused engineering weeks plus review/beta time, subject to staging findings and feature choices.

## Repeatable verification

```bash
npm ci
npm run check
npm audit --audit-level=high
npx --no-install playwright install chromium
npm run test:components
npm run test:e2e
```

For the isolated CI environment, set the [checkpoint 3 test variables](r10-checkpoint-3-ci.md)
in a clean checkout before building. The default browser command starts a
production server from that build on port 3100. CI also starts a read-only
directory fixture on port 3101. The tests refuse to reuse existing servers
because stale builds can serve mismatched HTML and JavaScript. Use
`E2E_BASE_URL` for a separate staging or local deployment. Run one browser
suite at a time so reports and server ownership remain clear.

For optional read-only integration checks, set `E2E_CHECK_BACKEND=1` and point `E2E_BASE_URL` at the intended environment. Those checks require actual provider/service-region data and the configured geocoder. Routine browser tests stub OpenStreetMap image tiles to avoid repeated traffic to community-funded servers; they do not prove live map availability. Set `E2E_CHECK_TILES=1` for one explicit desktop viewport check of the default OpenStreetMap provider. Alternative tile providers need an equivalent check. OpenStreetMap requires a valid web referrer and cache-respecting use; see its [tile usage policy](https://operations.osmfoundation.org/policies/tiles/).

For real role scenarios set `E2E_USER_EMAIL/PASSWORD`, `E2E_PROVIDER_EMAIL/PASSWORD`, and `E2E_ADMIN_EMAIL/PASSWORD` using dedicated confirmed staging accounts. Role tests perform login, read-only navigation and logout; they do not provision accounts or verify mailbox delivery. Traces/video are disabled for credential-bearing role checks.

With Docker and Supabase CLI available, replay migrations and run SQL tests against a **disposable local** instance:

```bash
npx --no-install supabase start
npx --no-install supabase db reset --local --no-seed
npm run test:db
```

Never reset or load the demo seed into production. `npm run db:push` now applies migrations only; review `npm run db:dry-run` before a controlled deployment.

## Public release gate

- All automated application checks pass on the exact release revision; SQL tests execute successfully after a clean migration replay.
- Real customer/provider/admin sessions and email verification/recovery pass on the deployed staging site; role and two-account data isolation are proven against actual RLS/storage policies.
- Provider save failures cannot partially overwrite data; inquiries/retries do not duplicate; real email failure/recovery is verified for enabled email features.
- Public write paths have durable abuse controls; fixture accounts/data are absent or intentionally isolated; private notification addresses/screenshots/messages remain inaccessible to unrelated users.
- Privacy/support/data lifecycle, tested backups/restore, monitoring, rollback, and an incident owner are in place.
- Browser/device/accessibility results match the agreed coverage, with unverified platforms explicitly recorded in [R11 completion](r11-completion-verification.md); representative-load targets pass. Accepted limitations remain explicit in the product/demo rather than being counted as test passes.

## Supporting evidence

- [Authentication investigation and verification](authentication-test-report.md)
- [Authentication deployment/settings guide](authentication.md)
- [Database/security findings and SQL gates](security-database-audit.md)
- [Business workflows, test coverage and remaining acceptance matrix](workflows-audit.md)

Local test execution results are recorded in the final verification appendix below. Browser automation is Chromium desktop plus Chromium mobile emulation; it does not establish Safari/WebKit, Firefox, real-device, email-provider or production-load behavior.

## Final verification — October 28, 2026

| Check | Result | Boundary |
| --- | --- | --- |
| `npm run check` | Passed: ESLint, TypeScript, 145 tests, optimized Next.js 16.4.3 build. | Current local working tree; no deployment. |
| Auth tests | 36 passed. | Validation, callback orchestration, proxy with synthetic sessions, server-rendered form safety. |
| Business workflow tests | 57 passed. | Real validators and saved-provider orchestration with simulated database outcomes. |
| Location tests | 30 passed. | GeoJSON, coordinate bounds, all 13 provinces/territories, locality normalization/matching and distance ties. |
| Bounded HTTP body tests | 8 passed. | Missing/false headers, exact limits, UTF-8 split chunks, cancellation and invalid JSON. |
| Database source invariants | 14 passed. | Source/grant/role invariants; these do not execute Postgres/RLS. |
| Final production browser run | **69 passed, 7 skipped, 0 failed**, 76 cases across desktop/mobile Chromium. | Real local production server; backend and explicit live tile checks enabled. |
| Skip breakdown | Six real-role login/persistence/logout cases require dedicated credentials; one mobile live-tile case is intentionally redundant with the desktop live check. | Skips are unverified or intentionally omitted checks, not passes. |
| Read-only backend checks | Passed: Supabase Auth health, directory results → provider detail, Canadian geocoding/region resolution. | Configured Supabase public key and provider data. No hosted writes or email. |
| Map network/visual check | Passed: default OpenStreetMap tile response 200 with referrer; Toronto viewport visually renders correctly. | One desktop viewport. Routine browser tests use stubbed tile images. The public/auth referrer distinction has a regression check. |
| Accessibility/layout checks | Passed serious/critical automated WCAG checks and overflow checks for seven public page variants on both viewports. Desktop landing/directory and live map screenshots were inspected. | Not a manual screen-reader review or complete accessibility conformance audit. |
| Dependency audit | `npm audit --json`: 0 known vulnerabilities across the installed dependency tree. | Advisory state at review time; not proof of absence of vulnerabilities. |
| Database execution suite | **32 SQL assertions written, not executed locally.** | Docker/PostgreSQL runtime unavailable here. Migration syntax/replay, real grants and RLS remain release gates. |
| CI | Application and disposable-Supabase jobs configured. | Not pushed or executed on GitHub during this audit. |
| Production deployment, real mailbox/reset and role workflows | **Not performed/verified.** | Requires the staging/deployment settings and dedicated real accounts described above. |

The final browser command used `E2E_BASE_URL=http://127.0.0.1:3210`, `E2E_CHECK_BACKEND=1` and `E2E_CHECK_TILES=1` against a freshly started production server. Generated browser reports/screenshots remain in ignored `playwright-report/` and `test-results/`; `npx playwright show-report` opens the report. The temporary audit server was stopped after verification.

The local map initially showed access-blocked tiles during the header-hardening pass. Visual inspection caught the problem despite passing layout checks. The final fix scopes `no-referrer` to auth/callback paths and preserves the public origin referrer. Both the live network/visual check and auth-header assertions passed afterward. This is why the release plan requires functional third-party checks as well as layout tests.
