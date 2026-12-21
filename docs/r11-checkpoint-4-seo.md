# R11 checkpoint 4 — Public metadata and crawler controls

**Local implementation verified December 21, 2026 (Toronto).** Checkpoints 1–3
are complete. The workspace remains on the existing R11 branch, preserving the
pending load-test harness and verification notes. Checkpoint 4 remains open for
GitHub CI, the owner's Production build and live verification. No hosted
migration, configuration or release was performed for this checkpoint.

**Current CI outcome:** owner-synced `c15c56c` matches all reviewed files.
[Run 50735303335](https://github.com/My-Real-Hub/MyRealHub/actions/runs/50735303335)
passed the database job, application checks/build, 446 unit tests and audit.
The component stage failed because the isolated navigation fixture omitted the
new SEO helper dependencies; CI's E2E stage was skipped. That fixture is now
corrected locally, with full component/browser follow-up passing. A corrected
commit and new CI run are required before the Production handoff.

## Indexing policy

- Production homepage, support and active public provider pages are indexable.
  A valid unfiltered directory page has its own canonical URL, including its
  page number. Filtered, malformed, failed, limited and unavailable search views
  are noindex/follow. Unknown parameters are excluded from canonical URLs.
- Metadata reads only the active public listing fields already used on provider
  pages. UUID access canonicalizes to the current public slug. Missing/inactive
  profiles retain the existing unavailable-page behavior and noindex metadata.
- Account, administrator, onboarding, authentication and feedback pages have
  noindex/nofollow metadata and HTTP directives. Existing authorization remains
  responsible for access. R9's draft Privacy Policy/Terms exclusions stay intact.
- Nonproduction pages emit noindex HTTP directives; robots disallows all crawling
  and the sitemap is empty. Public canonical/social links use the fixed
  `https://myrealhub.ca` origin, independently of request hosts or preview URLs.
- Production robots allows HTML crawling so noindex instructions can be read;
  Auth callbacks and API paths are disallowed. It advertises `/sitemap.xml`.

The canonical and crawl policy follows [Google's pagination guidance](https://developers.google.com/search/docs/specialty/ecommerce/pagination-and-incremental-page-loading)
and [robots/noindex behavior](https://developers.google.com/search/docs/crawling-indexing/robots-meta-tag).
Indexing remains a search engine decision.

## Implementation boundaries

[Shared metadata](../lib/seo.ts) supplies distinct titles, descriptions, canonical
URLs, Open Graph and Twitter cards. The local 1200×630 branded PNG uses Next's
installed `ImageResponse`; no external font or image request is needed. Metadata
contains no operator names or private notification addresses.

React request-scoped cache shares public provider and directory data between
metadata and the corresponding page. Those two consumers share one location
admission, account context, results, ratings and saved-state lookup. There is
no shared cross-user page-data cache.

The [sitemap collector](../lib/seo/sitemap.ts) uses a fresh anonymous client,
selects only `id,slug` with active status, and pages by ID in batches of 1,000.
It includes homepage, directory, support and eligible provider URLs, excluding
private routes and draft policies. It refreshes hourly, does not fabricate
modification dates, and fails on a later-batch error instead of publishing a
partial result. A single file rejects more than 50,000 total URLs; partitioning
is needed before 49,998 active providers rather than silently dropping entries.
Direct inactive/missing profile access remains protected regardless of an older
sitemap entry or search engine cache.

## Verification and release

| Local verification | Result |
| --- | --- |
| Clean checkout checks | Lint, type generation/TypeScript, all then-current 445 unit tests and the production-mode build passed in a private copy with no owner environment files or cloud credentials. |
| Final unit suite | 446 passed after adding the explicit Production HTTP-header regression; focused lint/TypeScript passed for that final test change. |
| Focused Playwright | 14 passed across desktop/mobile Chromium projects. Crawler HTML, social PNG, privacy/Terms/support and request-sharing checks passed. These do not claim Safari or real-device acceptance. |
| Social PNG | Served as PNG, actual dimensions 1200×630 and below 5 MiB. Canonical, Open Graph and Twitter URLs use the Production origin. |
| Shared reads | Real Next rendering made one provider read and one directory RPC per matching fixture request, shared by metadata and page. |
| Real sitemap | The actual collector through anonymous PostgREST returned 9,503 URLs: three public pages and all 9,500 active providers. Exact ordering/content matched an uncapped anonymous SQL query, with no inactive listing or private field. |
| Directory regression | 375 measured smoke requests across 15 cases, plus 75 warm-ups and 15 preflights, all returned the correct content. The database recorded exactly 62 location admissions, confirming no double charge from metadata. |
| Cleanup | Private verification copies were removed. The disposable database/app were stopped and its volumes removed; no hosted fixtures, emails or geocoder calls occurred. |

The real-database regression reused the checkpoint 3 runner with
`npm --prefix tests/performance run load -- --smoke --seo`. Its smoke result is
deliberately not a new 25-visitor capacity acceptance. Checkpoint 3's full load
evidence is retained; the additional run checks the new metadata sharing and
anonymous sitemap integration. The renderer still issues one directory RPC
and one admission, rather than doubling those operations.

The initial clean runner omitted Windows `ProgramFiles`, which the unchanged
R10 archive unit test uses to find Git's bundled OpenSSL. Restoring that
nonsecret platform path fixed the runner; no archive code or test assertion
was weakened or skipped. Application and database credentials were not copied.

Sanitized evidence is under ignored `audit-artifacts/r11/checkpoint4/` and
`audit-artifacts/r11/checkpoint3/myrealhub-r11-load-1797829183401-7160/`.
No new database migration or vendor credential is required.

## Required handoff

1. The owner committed/synced the implementation and batched load work as
   `c15c56c`. Commit/sync the corrected navigation fixture and its CI notes so
   GitHub can verify the fix. Suggested message:
   `R11: Fix navigation test dependencies`.
2. Verify both GitHub CI jobs and the exact Ready Preview. Preview must remain
   blocked from indexing and advertise no public sitemap entries.
3. The owner builds/promotes the approved revision using **Production**
   environment variables. The environment's crawler directives are built into
   the release, so do not assign the live domain to the existing Preview build.
4. Verify the actual apex deployment/source and Production backend, homepage,
   support and directory metadata, robots and sitemap URLs, social PNG, private
   noindex/authorization and preserved draft-policy exclusions. At the current
   zero-active-provider state, the sitemap should contain only the three public
   page URLs; do not reactivate test listings to manufacture hosted evidence.

Only after that release check can checkpoint 4 close. R11 remains in progress.

## CI follow-up — December 21

The clean R11 workspace and remote matched
`c15c56c301b7eb517e3cd5fe876881f9eb48f790`, and all 38 prepared source/note files
matched their reviewed normalized digests. The database job passed migration
replay, SQL tests, the synthetic recovery/MFA drill and cleanup. Application
lint/types/unit/build and high-severity dependency audit passed. Component
results were 87 passes, one failure and two optional visual-capture skips;
the browser stage was not executed and is not reported as a CI pass.

The failing real-Next location navigation fixture copied `app/search/page.tsx`
without its new `lib/seo.ts` and `lib/public-information.ts` dependencies.
Webpack rendered a missing-module overlay, so the unchanged map-control
assertion timed out. The fixture now copies those two real helpers. No map,
application, metadata, security, timeout or assertion behavior was changed.

The original failing case now passes. A clean private follow-up then passed
all 88 enabled component checks, its production-mode build and all 78 enabled
E2E checks. Two optional visual captures and 12 existing opt-in live/role cases
remain skipped; prior manual role/device work is not repeated or claimed as
automated evidence. The temporary verification copy was removed.

Ready Preview `dpl_C8eHKi77ZeuvL9TivSWrGZrH6jiV` is on exact source `c15c56c`.
Protected connector reads returned 200, a healthy Staging binding, noindex
headers, robots blocking all crawlers without advertising a sitemap, zero
sitemap URLs and the Production support canonical. This verifies that source's
Preview safeguards, not a Production release or the uncommitted fixture fix.

The correction must be committed/synced to obtain new CI results. Suggested
message: `R11: Fix navigation test dependencies`. The original CI failure is
retained in the record. No retry of unchanged failing source, hosted migration,
settings change, test-data load or Production promotion was performed.
