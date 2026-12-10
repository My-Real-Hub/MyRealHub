# R7 checkpoint 6: production rollout and live verification

Status: **original Production release verified; optional feedback URL follow-up
passed isolated verification and awaits commit, migration and rebuild**.
R7 is **not complete**. All four R7 migrations are applied to hosted Supabase,
and `myrealhub.ca` serves the verified R7 commit.

Date: December 9, 2026 (America/Toronto).
Branch verified: `MYR-54-R7-Rate-Limiting-and-Abuse-Prevention`.
All earlier R7 work is preserved in synced commit
`8974947b281d61d4d7042655fad8929c1e1567ad`. Subsequent verification notes and
the requested optional feedback URL change remain uncommitted on this branch.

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

The linked production dry run lists only migration 52 as pending. It has
**not** been applied; the new application has **not** been deployed. Source
hashes and sanitized test evidence are saved under ignored
`audit-artifacts/r7/checkpoint6/feedback-url/`.

Follow-up release order:

1. Owner commits and syncs all changes on the existing R7 branch.
2. Verify remote/source identity and the reviewed migration hash; recheck
   production history 51 and that only migration 52 is pending.
3. Apply migration 52, verify schema 52/catalog and preserve existing active
   inquiry delivery and cleanup. No Auth/configuration push or seed is needed.
4. Owner rebuilds that exact commit for Production. Verify its Ready state and
   live alias, then test fresh feedback with a blank URL, valid MyRealHub URL,
   rejected external URL and unchanged retry. Confirm the administrator's
   Reported page display and outstanding screenshot opening.

The prior signed-upload expiry bound remains satisfied; this migration changes
no Storage capabilities. Retain the earlier role/photo results and finish the
remaining inquiry/reply and location UI checks afterward. R7 stays open.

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
| Administrator can open the feedback screenshot | Pending; screenshot opening has not yet been confirmed. |
| Optional entered MyRealHub URL and administrator Reported page display | Isolated checks passed; pending follow-up deployment and fresh live feedback cases. |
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

The next required action is owner commit/sync of the optional feedback URL
follow-up and retained verification notes on
`MYR-54-R7-Rate-Limiting-and-Abuse-Prevention`. Do not deploy the new application
until migration 52 is applied and verified. Then rebuild the exact synced
commit for Production and continue the manual checks above. The earlier
administrator single-report check passed; screenshot opening is still pending.
No additional permission question is required for the already-authorized work.

