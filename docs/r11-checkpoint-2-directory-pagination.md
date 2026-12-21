# R11 checkpoint 2 — Directory filtering and pagination

**Checkpoint 2 complete, December 20, 2026 (Toronto).** Migration 63 is applied
and verified on both MyRealHub-Staging and Production under separate owner
approvals. The owner released tested `6d01908` to Production; its
[CI run 50698157264](https://github.com/My-Real-Hub/MyRealHub/actions/runs/50698157264)
passed on attempt 1. [Live verification](r11-checkpoint-2-production-rollout.md#production-application-verification--checkpoint-2-complete)
confirmed the actual deployment, Production binding, directory/empty-page
behavior, preserved filters, healthy services and administrator login guards.
Nonempty ordering/pagination retains the existing isolated/full-CI evidence;
test listings remain inactive. R11 remains in progress; the separate
[checkpoint 3 load run](r11-checkpoint-3-directory-load.md) has now passed.
Verification notes can wait for the next required commit.

**Local implementation and isolated checks passed December 19, 2026 (Toronto).**
At that point, full Supabase CI and hosted rollout were still unverified. The entry branch
`MYR-58-R11-Performance-Search-Engine-Optimization-Accessibility-and-Browser-Compatibility`
matched GitHub at `7d21cec`. Both [entry jobs](https://github.com/My-Real-Hub/MyRealHub/actions/runs/50562074558)
passed on that checkpoint 1 commit. They predate migration 63.

## What changed

- [Migration 63](../supabase/migrations/20261220010000_paginate_provider_directory.sql)
  adds one partial index on active business names and IDs and a stable,
  read-only directory function. It runs under the caller's existing grants
  and row policies with an empty search path. Only active listings are
  eligible, even for a signed-in owner who can read a draft directly.
- The database intersects category, language, specialty, area and keyword
  predicates before counting and slicing. Membership checks use `exists`
  so multiple matching regions cannot duplicate a listing. Null regions
  mean unrestricted, while an empty array matches nothing. A province
  uses the active service region IDs already resolved by the page.
- Order is business name ascending, nulls last, then the unique listing ID.
  Each page has at most 20 records. Related IDs are returned in arrays
  for those records only. No unbounded provider ID list travels in a URL.
  The existing rating summary and signed-in saved state reads run in parallel
  on the current page. No new subject records or file references are stored.
  The [R9 schema check](../scripts/lib/data-request.mjs) now pins 63 migration
  versions after review. Use tooling matching the target schema during rollout.
- [The directory](../app/search/page.tsx) retains keyword lookup matching,
  the service alias, location admission before database work, active filters,
  profile slugs and save return paths. Previous and Next links disable
  prefetch so a visible link cannot spend a location search allowance.
  A submitted search starts on page one. Invalid page syntax defaults to
  one. An empty later page offers the filtered first page. A failed lookup
  or search shows an error instead of silently widening results.
- The total reflects one query snapshot. Later pages use new snapshots.
  A listing added, renamed or withdrawn between requests can move page
  boundaries. The no-duplicates check uses an unchanged dataset.

## Isolated evidence

[Checkpoint 1](r11-checkpoint-1-directory-baseline.md) recorded the prior
behavior. The updated [runner](../tests/performance/run.mjs) applies the
actual migration to the reduced, isolated PGlite schema. Its local HTTP
adapter now calls the function directly. The old adapter and test results
are preserved at `7d21cec`.

| Search | Previously accessible | Now reachable | Pages | First HTML before → after (KiB) |
| --- | ---: | ---: | ---: | ---: |
| All active | 1,000 | 9,500 | 475 | 5,625 → 153 |
| Lawyers | 847 | 847 | 43 | 4,846 → 156 |
| Lakeside | 1,000 | 1,355 | 68 | 5,674 → 156 |
| Toronto | 1,000 | 4,612 | 231 | 5,666 → 154 |
| English and Commercial | 48 | 413 | 21 | 329 → 161 |

- Across 12 search cases, all 1,289 nonempty SQL pages matched the exact
  ordered slices of independent uncapped queries. The first page beyond
  each result set was empty. The cases also cover a 20-match keyword,
  no matches, language, Ontario, service alias, category keyword and
  specialty keyword. Cases overlap and must not be added as distinct users.
- The server-rendered first, middle and last pages checked the total,
  exact provider links, navigation and expected language tag counts.
  No sampled cards lost language tags. Anonymous browse made seven backend
  calls instead of ten. The longest observed backend request path including
  its query was 105 bytes, down from 39,255. Payloads are uncompressed.
- Chromium at 390 and 1366 pixels verified forward and backward navigation,
  filter preservation, no horizontal overflow, the 13-card final combined
  page, resubmission and recovery from an out-of-range page. These are
  viewport tests. Real mobile devices, Safari and Firefox remain open.
- The fixture runs `EXPLAIN ANALYZE` on the migration's inner query with
  the same parameters. The planner selected the partial index for language
  and region cases and the existing category index for Lawyers. Index
  selection varies by predicate. Exact totals still require counting
  matches. Deep offsets and broad substring searches need the checkpoint 3
  load test before making a latency or capacity claim.
- The initial full run hit a local socket reset. The test servers now
  keep idle connections open for two minutes during long SQL traversals.
  The rerun completed. Production connection settings are unchanged.

Run from the repository root with Node 24, npm and local Playwright Chromium.

```sh
npm --prefix tests/performance run baseline -- --browser
```

The runner uses clean lockfile installs, a production-mode build and loopback
ports 3190 and 3191. It requires no hosted accounts. Omit `--browser` to
run the database and rendered HTML checks alone.

### Additional checks

- TypeScript, lint and 436 unit tests passed. The initial R9 schema check
  refused the changed history until its review was recorded. The new
  [page tests](../tests/directory-pagination.test.ts) use substitutes for
  the signed-in customer, save and rating transports. They also verify
  invalid page handling, private error suppression and failed lookups.
- Five location component tests passed. The focused Chromium directory
  and location suite passed 14 checks. Six opt-in hosted or live tile
  cases were skipped.
- All 10 [SQL assertions](../supabase/tests/provider_directory.test.sql)
  passed in a separate in-memory pgTAP run with reduced tables, selected
  row policies and synthetic Auth helpers. CI must still replay the full
  migration chain on the pinned Supabase stack.

## Full-schema fixture correction — December 20

The [implementation CI run](https://github.com/My-Real-Hub/MyRealHub/actions/runs/50692140836)
matches `c9f139e`. Application checks, audit, components and E2E passed.
The database job installed/replayed all 63 migrations, then failed directory
assertions 3–6; the subsequent synthetic recovery/MFA drill was skipped.
This is a fixture failure, distinct from the earlier R10 infrastructure issues.

On the original laptop, a new unlinked disposable Supabase stack replayed all
63 migrations without seed on the same Postgres image `17.11.0.006`. The
original fixture reproduced exactly the four CI failures. Inspecting fixture
state confirmed 20 active listings, listings 121/122 pending approval, and
listing 123 still a draft. Existing relationship revision triggers had
invalidated the two active approvals during language/specialty assignment.

The fixture now constructs all 23 listings as drafts, adds the relationships,
then publishes only the intended 22 listings with an approval timestamp under
the trusted setup role. Listing 123 stays a draft. This follows the existing
RLS fixture precedent. The ten directory assertions and expected results are
unchanged. No trigger, policy, migration or application behavior changed.

| Local full-schema check | Result |
| --- | --- |
| Original directory fixture | Reproduced failures 3, 4, 5 and 6: total 20 instead of 22, missing second page/combined result, zero specialty matches. |
| Corrected directory fixture | All 10 assertions passed. |
| Complete SQL regression | All 31 files / 1,621 tests passed. |
| Final disposable state | 63 migration entries; zero Auth users, profiles, listings, inquiries, messages, Storage objects, active schedules and queued HTTP requests. |

Only the test data construction and verification documentation changed.
Application code was already green on this exact implementation and was not
retested for the fixture-only correction. The local SQL suite does not replace
the new GitHub CI run. Its synthetic recovery/MFA drill is deliberately limited
to GitHub-hosted Linux and was not bypassed or repeated manually here.

Sanitized local evidence is under ignored `audit-artifacts/r11/checkpoint2/`.
The dedicated project is `myrealhub-r11-directory-ci-20261220`, separate from
older local stacks and both hosted projects. Existing laptop credentials and
hosted project links were not copied into it.

## Corrective commit CI and Preview — December 20

The clean checkout and synced R11 branch matched
`33ad09b3114665b0bdc3421fb667c1eec0c1d6a2` (`FIX`). Its application job passed
lint, generated types, TypeScript, unit/build checks, audit, components and E2E.

The first database attempt failed before SQL tests: registry image pulls
reported `Rate exceeded`, followed by a runner port-54322 binding failure.
The failed database job alone was retried on the same commit, without debug
logging or a source change. Attempt 2 passed startup, all migration replay,
SQL tests, the synthetic recovery/administrator-MFA drill and cleanup. The
application success was retained. This records both attempts rather than
presenting the transient startup failure as a fixture regression or a skip
as a pass.

Preview `dpl_8bSqS97hq2TgRfCcf5kYpBswTzBJ` is Ready on that exact SHA and R11
branch at `https://my-real-13arg5uw1-myrealhub2026-1861.vercel.app`.
Authenticated `/api/health` returned 200 / `ok: true`; `/api/supabase/health`
returned 200 / `ok: true` and staging project `ylughhlwfipftnqrwrim`.
These are health/binding checks, not directory acceptance before its function
is installed. The approved persistent callback origin was not changed.

The original laptop's staging migration cache was refreshed from 60 to all 63
tracked files after verifying the staging link and nonsecret pooler identity.
Guarded read-only checks match the first 62 source versions exactly. The new
function/index are absent, listings are zero, all schedules/dispatch/cleanup
are off, the dispatcher is fenced and no HTTP requests are queued. A dry run
lists only `20261220010000_paginate_provider_directory.sql`. No migration,
application deployment, Auth configuration or Production setting changed.

The short suggested commit-message preference is now recorded in `AGENTS.md`.
The owner retains commit/sync control. Verification notes can be committed as
`R11: Record CI verification`; they do not need a manual application redeploy.

## Staging migration 63 — applied and verified December 20

The owner explicitly approved only MyRealHub-Staging. The operator verified
project `ylughhlwfipftnqrwrim`, the dedicated workdir link and pooler identity,
the passing `33ad09b` CI revision, and all 63 cached/source migration files
against that commit. Fresh read-only history matched the first 62 versions;
the new function/index were absent and the dry run listed only
`20261220010000_paginate_provider_directory.sql`.

Only that migration was pushed. History now matches all 63 source versions.
The installed function body matches the reviewed source, is stable/security
invoker, uses an empty search path and forces custom plans. Anonymous and
authenticated execution are granted; PUBLIC and service-role execution are
not. The partial active-listing index is ready/valid with the expected business
name and unique ID keys. No existing trigger, row policy, Auth setting or
mail configuration was changed.

| Staging verification | Observed result |
| --- | --- |
| Public PostgREST RPC | Anonymous page 1 and page 2 returned HTTP 200 / empty arrays, matching the empty staging dataset. Page 0 returned HTTP 400 / `invalid_directory_page` (`22023`). |
| Full staging guard | `npm run check:staging` passed with all 63 versions. Dispatch, both cleanup flags and all schedules remain off; the signing key/HTTP dispatcher remain fenced, with no worker secret or queued HTTP request. |
| Exact Ready Preview | `dpl_8bSqS97hq2TgRfCcf5kYpBswTzBJ` still matches R11 commit `33ad09b` and the observed R11 branch alias. |
| `/search` | HTTP 200, `0 providers available` and the expected empty-directory message; no lookup/results error. |
| `/search?page=2` | HTTP 200 with the expected unavailable-page state and a return-to-first-page link. |
| Filtered unavailable page | The keyword remained in the first-page recovery link, which correctly omits the default page-one parameter. No load error. |

No synthetic hosted fixtures were loaded. These checks establish empty-dataset
integration on the actual staging deployment; nonempty ordering/filter and
pagination correctness retains the isolated/full-CI evidence above. No new
concurrency, real-device or browser-compatibility acceptance is claimed.

Source/dry-run/application logs, definition digests, RPC results and sanitized
Preview checks are under ignored `audit-artifacts/r11/checkpoint2/`. No
Production command, application deployment, promotion, seed or email send was
performed. Notes can be committed as `R11: Verify staging directory migration`.

## Hosted handoff — complete

The read-only staging check matched all 62 existing versions in order.
Only `20261220010000` was pending. Neither the new index nor the function
was present. The required read grants were present. Staging had zero
listings, active schedules and queued HTTP requests. Dispatch, cleanup and
account erasure were disabled. No migration was applied and no hosting
settings changed.

1. The corrective commit/sync, both CI jobs and Preview checks are complete.
   The latest owner-synced `6d01908` has passing CI and a Ready Preview; only
   documentation differs from application-tested `74044b5`.
2. Owner-approved staging migration 63, its exact installed definition/index,
   public reads, Preview directory and [staging safeguards](r10-staging-runbook.md)
   are verified. The large synthetic dataset remains isolated.
3. The owner separately approved Production only. Its one pending migration
   was applied after fresh target/history/source/activity guards and a dry run.
   [Production verification](r11-checkpoint-2-production-rollout.md#production-execution--verified-december-20)
   passed all 63 versions, installed function/grants/index, anonymous RPC reads,
   unchanged record counts, operations, administrator protection and health.
4. The owner released R11 `6d01908` using Production environment variables.
   The apex resolves to Ready Production `dpl_77aEYqWPuxKnUDfsmfLQuTfsxPae`.
   [Live verification](r11-checkpoint-2-production-rollout.md#production-application-verification--checkpoint-2-complete)
   passed directory states, keyword/profession/language preservation, both
   health routes, Production client binding and administrator login guards.
   The newer owner-synced `4200a23` differs only in verification documentation;
   application and SQL definitions match the tested/deployed source.
5. Checkpoint 2 is complete. Controlled concurrency/response-time acceptance,
   SEO, manual accessibility and real browser/device checks remain within R11.
   No extra commit or deployment is required for these completion notes.
