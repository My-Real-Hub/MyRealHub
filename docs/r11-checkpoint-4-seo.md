# R11 checkpoint 4 — Public metadata and crawler controls

**Checkpoint 4 complete — December 21, 2026 (Toronto).** Application, CI,
Preview and the owner's Production rebuild have been verified. The workspace
remains on the existing R11 branch, preserving the load-test harness and
verification notes. The assistant performed read-only release checks; no hosted
migration or configuration change was needed. R11 remains open for manual
accessibility and actual browser/device acceptance.

**Current CI outcome:** owner-synced correction `5972c55` matches the reviewed
files. Both jobs in [run 50737144215](https://github.com/My-Real-Hub/MyRealHub/actions/runs/50737144215)
passed on attempt 1, including the component and E2E stages, SQL suite and
synthetic recovery/MFA drill. The exact Ready Preview passes Staging binding
and crawler-exclusion checks. The earlier `c15c56c` fixture failure is retained
below; it was fixed without changing application behavior or assertions.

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

## Release handoff — complete

1. The implementation/batched load work and fixture correction are committed
   and synced, most recently as `5972c55`. Both CI jobs passed on that source.
2. Ready Preview `dpl_6LLzZzwsMHp6QmH69xFTfNh8zKA5` matches that exact source.
   It remains bound to Staging, blocked from indexing and advertises no public
   sitemap entries. No extra commit is needed for these verification notes.
3. The owner rebuilt/released the approved revision using **Production**
   environment variables. Ready deployment `dpl_2ugPCFekdsJjEV1XoXU74pGNUx7i`
   serves the live apex domain on exact source `5972c55`; the Staging Preview
   build was not assigned to the live domain.
4. Actual apex/source and Production backend, public metadata, robots/sitemap,
   social PNG, anonymous protected-route redirects, private noindex controls and
   draft-policy exclusions passed. At the current zero-active-provider state,
   the sitemap contains only the three expected public page URLs. No test
   listings were reactivated to manufacture hosted evidence.

Checkpoint 4 is complete. R11 remains in progress for checkpoint 5's manual
accessibility and actual browser/device checks. Routine verification notes wait
for the next required commit; no additional commit or deployment is needed now.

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

## Corrected CI and Preview — passed December 21

The clean branch, local HEAD and GitHub all matched
`5972c559ead220ae966796d42dd3ee8b03cd8786`. Its three-file correction matches
the reviewed normalized digests. Application and migration files are unchanged
from `c15c56c`; the fixture now includes the two actual SEO dependencies.

[Run 50737144215](https://github.com/My-Real-Hub/MyRealHub/actions/runs/50737144215),
attempt 1, completed successfully:

- Application job: clean install, lint/type/unit/build checks, high-severity
  dependency audit, component tests, full default E2E stage and artifact upload
  all passed. The E2E stage executed instead of being skipped after the old
  component failure. Existing opt-in role/live/visual cases remain outside the
  default gate; no new manual account exercise is claimed.
- Database job: pinned local Postgres startup, all migration replay, SQL tests,
  synthetic recovery/administrator-MFA drill and disposable cleanup all passed.

Exact Ready Preview `dpl_6LLzZzwsMHp6QmH69xFTfNh8zKA5` is at
`https://my-real-d1pk8wfgv-myrealhub2026-1861.vercel.app`. Authorized connector
checks returned 200 and noindex headers for all sampled routes. Supabase health
reported `ok: true` and Staging `ylughhlwfipftnqrwrim`. Robots disallows all
crawling without a sitemap advertisement; the sitemap contains zero URLs.
Prior runtime-identical metadata/canonical/social checks are reused.

Sanitized exact-source CI and Preview evidence is under ignored
`audit-artifacts/r11/checkpoint4/`. The owner subsequently released `5972c55`
with Production variables; the live verification below completes that handoff.
No additional source commit, migration or environment credential was needed.
These verification notes can wait for the next required commit.

## Production release — verified December 21

Vercel's live domain record and deployment lookup agreed on Ready Production
deployment `dpl_2ugPCFekdsJjEV1XoXU74pGNUx7i`, unique host
`my-real-f4voe56mu-myrealhub2026-1861.vercel.app`, in the existing MyRealHub
project. Its source is exactly
`5972c559ead220ae966796d42dd3ee8b03cd8786` on the R11 branch. The owner performed
the Production rebuild/release. Local application/migration files remain
unchanged; only verification notes are pending.

Twenty-two unauthenticated public HTTPS checks passed with a crawler user agent
and automatic redirect following disabled:

- Supabase health returned 200 and `ok: true` with Production
  `eywzwkfeghbhwtsnjuti`, and an API noindex header.
- Homepage, support and the available unfiltered first directory page have
  index/follow metadata, distinct branded titles, descriptions, canonical
  Production URLs and social cards. The empty directory loads without an
  application error. Filtered and out-of-range directory views remain noindex.
- Production robots allows public HTML, disallows API/Auth paths and advertises
  the correct sitemap. The sitemap contains exactly homepage, directory and
  support, with no test provider, private route or draft policy.
- Login, signup, forgot-password and feedback have noindex/nofollow metadata
  and HTTP directives without public canonicals/social URLs. Anonymous admin,
  customer/provider dashboard, settings and provider-application access returns
  307 to login with noindex headers. Reset-password correctly redirects a visitor
  without a recovery context to forgot-password and retains noindex controls.
- Privacy and Terms remain publicly accessible but noindex pending the deferred
  R9 professional review. A missing provider returns 404 with a noindex directive
  and no public canonical.
- The social image returns an actual 1200×630 PNG, 40,205 bytes. Its brand, URL
  and text were visually checked; it contains no personal or private details.

The public crawler checks establish the actual unauthenticated responses; the
Vercel connector additionally confirmed the domain/deployment identity, backend
and response metadata. Prior isolated active-provider, uncapped sitemap, shared
read, role and integrity evidence is reused. With no active Production provider
listings, no live active-listing claim is made and no fixture was inserted.

Ignored evidence includes `production-release-5972c55.json`,
`production-live-seo.json`, the read-only verification runner and the social PNG
under `audit-artifacts/r11/checkpoint4/`. The initial runner's two incorrect
expectations (noindex on the valid first directory page, and 200 for a
reset-password visit without recovery) were corrected against the existing
implementation; the original report is retained. No application assertion or
behavior was changed. No hosted migration, account/configuration change, email
send or geocoding request was performed during this verification.

**Checkpoint 4 is complete; R11 is not complete.** Checkpoint 5 covers the
remaining manual keyboard/screen-reader and actual Firefox, Safari and mobile
checks, reusing the earlier automated Chromium/accessibility evidence.
