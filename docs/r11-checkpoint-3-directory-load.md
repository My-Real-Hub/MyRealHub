# R11 checkpoint 3 — Concurrent directory requests

**Checkpoint 3 complete, December 20, 2026 (Toronto).** The final isolated
real-Supabase run passed all 15 cases and 3,750 measured searches at 25 concurrent
visitors. Case p95 values ranged from 315.8 to 511.4 ms, with zero failures,
timeouts, limited responses or incorrect content. Checkpoint 2's implementation
meets the agreed targets in this model. R11 remains in progress.

## Acceptance workload

The [checkpoint 1 targets](r11-checkpoint-1-directory-baseline.md#targets-and-next-checks)
remain unchanged:

- 10,000 synthetic providers, including 9,500 active listings, and 20 cards
  per page. Repeated business names exercise the existing ID tie-breaker.
- 25 concurrent anonymous visitors after warm-up.
- Search p95 below 1,000 ms and fewer than 1% server/transport failures.
- No incorrect or duplicated result cards, missing language tags or silently
  widened filters. HTTP 200 alone does not establish success.

## Reproduce

From the repository root, with Node 24, npm, Docker running and root dependencies
installed (`npm ci` if needed):

```sh
npm --prefix tests/performance run load
```

The [runner](../tests/performance/load.mjs) creates a private temporary source
copy and a uniquely named, unlinked local Supabase project. It replays all 63
tracked migrations on the same pinned Postgres `17.11.0.006` used in CI, with
demo seed disabled. It validates the project, loopback API/database identity
and complete migration list before loading synthetic data. Windows-reserved
or occupied port ranges are skipped; an occupied application port 3290 fails
closed. It never stops an existing project's containers.

[Fixture construction](../tests/performance/load-fixture.sql) uses the actual
tables, foreign keys, triggers, column grants and row policies. It creates
10,000 provider identities, ten rating authors and representative relationship
and rating rows. All email addresses use `example.invalid`, with no usable
passwords. Relationships are built before trusted publication, preserving R4's
approval invalidation rules. Region coordinates satisfy the current schema.
The row distribution mirrors the earlier reduced-schema fixture. Full-schema
specialties also carry their parent profession. The reference for a specialty
keyword includes that parent, matching the application's existing expansion
rule; an explicit specialty filter still requires an assignment.

The app installs from its lockfile and runs `next build` / `next start` against
the real local API. No `.env` file, hosted link or cloud credential is copied.
SMTP/geocoding credentials are absent, delivery is disabled and all local
schedules are paused. The ordinary 1,000-row PostgREST cap is verified before
timing. No adapter replaces directory reads, row policies or rate admissions.

The run removes only its own local containers/volumes and checks the exact
temporary source path before deleting that copy. Sanitized results and cleanup
outcomes stay under ignored `audit-artifacts/r11/checkpoint3/<project>/`.

## Measurement protocol

[The measurement process](../tests/performance/load-measure.mjs) covers the
12 established search classes plus the middle/last browse pages and last
combined-filter page: 15 cases. Each has 25 warm-up requests and 250 timed
requests, giving 3,750 measured responses and 375 warm-ups. Fifteen individual
reference preflights run before the timed phases. Twenty-five
closed-loop visitors issue their next request after the previous response.
There is no think time or fixed requests-per-second promise.

Timing starts immediately before the HTTP request and ends after reading the
full uncompressed HTML body. Content validation follows timing. Every response
is checked against the exact page slice of an independent, uncapped query under
the real anonymous grants/RLS, including card order, totals, page controls and
language counts. This samples the pages under load; checkpoint 2 retains the
complete unchanged-dataset traversal evidence.

The report records sample counts, actual maximum concurrency, p50, nearest-rank
p95, maximum duration, throughput, payload size, HTTP/application errors,
timeouts, network failures, content failures and rate-limit responses. Timed-out
attempts remain in the timing population and failure count. Fast error pages
cannot pass as successful searches. Any wrong content or limited response fails
that case's capacity acceptance; rate limits are reported separately from
server failures.

Location admissions retain their actual 300/minute global and 60/minute/network
rules. Each location phase has 275 requests including warm-up, using 25 reserved
synthetic network identities through the local trusted-edge header stand-in.
The separate preflight adds one request per location class. The second timed
location phase waits at least 61 seconds after the first finishes.
No quota rule or counter is reset to obtain passing results. This separates
independent admissible bursts; it is not a sustained location-throughput claim
or a new verification of Vercel's header trust boundary.

Measurements describe this local machine, Docker allocation, closed-loop
workload and representative distribution. Client drawing, WAN latency, Vercel
cold starts and hosted Free-plan contention are excluded. Hardware/runtime and
the exact source revision accompany the results; these are not Production SLAs.

## Results

The complete run finished at `2026-12-21T04:29:59Z` (December 20 in Toronto).
Every row below contains 250 measured requests after 25 warm-ups. Maximum
observed concurrency was 25 for every case. All 3,750 measured requests passed
their exact content checks; server, transport, timeout, application, content and
rate-limit failure counts were all zero. All 15 preflights and 375 warm-ups
also passed. The largest individual measured duration was 561.0 ms.

| Search | Page | Eligible | p50 ms | p95 ms |
| --- | ---: | ---: | ---: | ---: |
| Browse | 1 | 9,500 | 355.8 | 424.2 |
| Browse middle | 238 | 9,500 | 346.3 | 414.6 |
| Browse last | 475 | 9,500 | 337.9 | 390.1 |
| Profession | 1 | 847 | 306.0 | 388.4 |
| Lakeside keyword | 1 | 1,355 | 404.0 | 476.9 |
| Selective keyword | 1 | 20 | 396.4 | 482.5 |
| No matches | 1 | 0 | 242.9 | 315.8 |
| Punjabi | 1 | 120 | 373.4 | 419.0 |
| Toronto region | 1 | 4,612 | 388.3 | 479.1 |
| Ontario | 1 | 6,732 | 460.4 | 511.4 |
| Profession alias | 1 | 847 | 371.0 | 451.8 |
| Profession keyword | 1 | 847 | 365.3 | 410.0 |
| Specialty keyword and parent profession | 1 | 4,458 | 391.3 | 475.6 |
| English and Commercial | 1 | 413 | 400.9 | 471.3 |
| English and Commercial, last page | 21 | 413 | 367.0 | 439.1 |

This is a range of per-case percentiles, not an overall percentile calculated
from their averages. The 61-second admission-window wait is excluded from
request timing. Short-burst throughput remains in the raw report and must not
be interpreted as a sustained location-search or Production capacity limit.

The machine ran Windows, Node `24.16.0` and Next.js `16.4.6` on an Intel
Core i7-13700KF, with 24 logical CPUs and about 32 GiB host RAM. Docker reported
24 CPUs and about 15.5 GiB memory. Older local fixture stacks were left running;
the machine was not exclusively reserved for the test. The real database
reported Postgres 17.11, six provider-profile row policies and row security on.

Application/migration source matches deployed `6d01908`; the workspace HEAD
was documentation-only `4200a23`. New harness file digests are recorded with
the run, since the owner is batching the pending source/notes commit. Existing
full-CI, permission and complete-traversal results were reused; no runtime
application change, migration or hosted rollout was needed for this checkpoint.

## Corrections and cleanup evidence

An earlier partial run stopped at the specialty-keyword reference check. Its
reference omitted the existing parent-profession expansion. The full-schema
reference now includes it, and all cases are checked before timing begins.
That partial run is retained separately and is not used as completed acceptance.
Initial local setup corrections also handled Windows-reserved ports, required
region coordinates and reference-query output size. Targets and production
behavior were not changed to obtain passing results.

The accepted run is `myrealhub-r11-load-1797827203630-36108`. Its ignored folder
contains `load.json`, per-case progress, `cleanup.json` and `run-context.json`.
The latter records harness digests, runtime-source comparison, Docker resources
and cleanup checks. Delivery/HTTP queues, email jobs, geocoder calls and active
schedules were all zero at completion. The run's containers, volumes and network
are absent, its temporary source copy was removed, and application port 3290
is available again. Other projects were not stopped.

Focused ESLint, Node syntax checks and documentation whitespace checks passed.
Only the new test harness and documentation/instructions changed. These files
can join the next necessary implementation commit; no extra commit or
redeployment is required to continue. SEO, manual accessibility and actual
browser/device checks remain within R11.
