# R11 checkpoint 1 — Directory performance baseline

**Assessment complete, December 19, 2026 (Toronto).** Search correctness
failed in the isolated model. The current directory can omit providers and
their languages even when the final matched set fits in one API response.
The application, hosted projects and migrations are unchanged.

The clean starting checkout and remote branch
`MYR-58-R11-Performance-Search-Engine-Optimization-Accessibility-and-Browser-Compatibility`
matched `develop` at `a678ab54d0c2a57b28a54eccd7ac5cc39dabc615`.
Both [entry CI jobs](https://github.com/My-Real-Hub/MyRealHub/actions/runs/50518804371)
passed before this work. The local measurements below cover the new harness.

## What the page returned

The model contains 10,000 providers including 9,500 active listings. Every
request returned HTTP 200. The counts below compare the HTML cards with an
independent, uncapped database query. There was no link to reach the remaining
matches. No duplicate or inactive provider was observed within a response.

| Anonymous search | Eligible | Shown | Missing providers | Cards missing language tags | Median ms | HTML KiB | Backend requests |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Browse all | 9,500 | 1,000 | 8,500 | 406 | 225 | 5,625 | 10 |
| Lawyers | 847 | 847 | 0 | 188 | 196 | 4,846 | 10 |
| Lakeside keyword | 1,355 | 1,000 | 355 | 405 | 256 | 5,674 | 10 |
| Cedargrove keyword | 20 | 20 | 0 | 0 | 31 | 156 | 10 |
| No matches | 0 | 0 | 0 | 0 | 31 | 41 | 6 |
| Punjabi | 120 | 120 | 0 | 0 | 100 | 753 | 11 |
| Toronto | 4,612 | 1,000 | 3,612 | 14 | 211 | 5,666 | 12 |
| English and Commercial | 413 | 48 | 365 | 0 | 23 | 329 | 12 |

One warm-up per case preceded five timed sequential requests, for 40
measured responses. Timing runs from the local HTTP request through reading
the full HTML body. Sizes are uncompressed, rounded to KiB. The median is
descriptive. These measurements exclude client rendering, external network
latency and concurrent visitors. A quick incomplete response fails correctness.

## Why results disappear

1. [Search](../app/search/page.tsx) loads five lookup lists in parallel.
   Language, specialty and region filters then collect matching provider IDs
   in separate requests and intersect them in memory. The fixture models
   [the local 1,000-row API limit](../supabase/config.toml). English matched
   all active providers but the first ID list stopped at 1,000. Intersecting
   that partial list with Commercial removed 365 eligible providers. The
   specific subset can vary when a query has no ordering.
2. The profile query filters active listings and sorts by business name
   only. Repeated names have no unique tie-breaker. No page range is
   requested. The page reports the returned array length as availability.
   A page limit on this query alone would leave the earlier intersections
   incomplete.
3. The page requests languages, specialties, regions and rating summaries
   for all returned IDs. Three reads send ID lists in the request URL.
   Toronto's longest request path and query measured 39,255 bytes. The
   adapter accepts large URLs for observation. No hosted gateway limit was
   assumed or tested. Language rows can exceed the cap even when the
   provider count is below it. The harness compares each card with the
   intended maximum of two language tags. The [signed-in save lookup](../lib/saved-providers.ts)
   also sends a list of IDs and needs regression coverage.
4. The [core indexes](../supabase/migrations/20260528151919_create_core_mvp_tables.sql)
   cover status, category, status with category and reverse language and
   specialty lookups. [Region membership](../supabase/migrations/20260702180000_add_canadian_provider_service_regions.sql)
   and [visible ratings](../supabase/migrations/20260723120000_add_provider_rating_reviews_and_moderation.sql)
   already have indexes. No directory business-name ordering index or
   trigram search index was found in migration history.

In the model, `EXPLAIN ANALYZE` showed a sequential scan and sort for
browse and the four-column substring searches, including the 20-match
case. Lawyers used a bitmap scan on the existing category index. The ID
filters used the profile primary key. All sampled profile queries sorted.
These are plans on a reduced schema. Confirm choices with the actual
migrated schema, permissions and data distribution before adding indexes.

## Reproduce safely

From the repository root with Node 24, npm, Git and free local ports
3190 and 3191, run

```sh
npm --prefix tests/performance run baseline
```

- [The runner](../tests/performance/run.mjs) copies tracked application
  source from the working directory into a fresh temporary directory.
  It excludes local environment files and project links. It runs
  `npm ci` with the application lock and the isolated test lock, then
  `next build` and `next start` on loopback. Test dependencies stay out
  of the application lockfile. The temporary directory is removed on exit.
- [Synthetic SQL](../tests/performance/directory.sql) generates temporary
  tables, duplicate names, skewed categories and regions, multilingual
  listings, specialties, inactive profiles and visible and hidden ratings.
  The distributions are test assumptions. No customer data is copied.
- [The adapter](../tests/performance/fixture.mjs) serves the subset of
  anonymous requests used by these cases. It runs PGlite 0.6.3 in memory
  with representative indexes. The location admission decision is a fixed
  local success. The run does not exercise real quotas, geocoding, Auth,
  row policies, PostgREST or the hosted database. Never run this fixture
  as a migration or point load tools at Production.
- [The measurement script](../tests/performance/measure.mjs) prints counts,
  timings, maximum request size and a profile plan per case. Exit zero
  means the measurement finished. Review `missing` and `incompleteCards`
  separately. This baseline deliberately reports the pre-fix defects.
- Verified locally with Node 24.16.0, npm 11.13.0 and Next.js 16.4.6.
  Both clean installs, production build, TypeScript build step, focused
  ESLint and all eight measurement cases completed. No Docker installation
  was needed.

## Targets and next checks

The agreed starting workload is 10,000 providers, 20 results per page,
25 concurrent visitors, a 95th-percentile search response below one second
and fewer than 1% server errors. No missing or duplicated eligible provider
is acceptable across a complete traversal of an unchanged dataset.

**Checkpoint 2** should move the complete filter intersection ahead of
pagination in the database, use deterministic ordering including a unique
tie-breaker and load details for the current page only. Compare first, middle,
last and empty pages against the independent expected set. Browse should
yield 475 pages and the combined case 21 pages with 13 on the last.
Verify repeated names, inactive listing exclusion, language and specialty
matches, region and province, keyword aliases, ratings, saved state and
stable provider links. Reuse the earlier R4 and R8 link behavior and R7
admission controls. R8 history pagination did not cover directory results.

**Checkpoint 3** should use an isolated migrated Supabase stack with real
row policies and API limits. Exercise the real application with 25 concurrent
visitors after warm-up, measure full HTTP response times for each search
class and report sample counts, p50, p95, timeouts and server errors.
Count timeouts as failures. Report rate limits separately and inspect
content for missing data or application errors even on HTTP 200. The
sequential baseline cannot establish these acceptance results.

SEO, accessibility and compatibility remain separate checkpoints. Reuse
existing R9 draft policy exclusions, automated accessibility checks and
Chromium tests. Manual keyboard, screen-reader, Firefox, Safari and real
mobile acceptance remain open.
