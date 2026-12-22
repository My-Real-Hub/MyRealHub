# R12 checkpoint 4 — Deployment verification and release

**Checkpoint 4 and R12 application/Production work complete — December 22, 2026
(Toronto).** The owner deployed CI-approved `c46bee8`. Production/domain source
binding and the deployed synthetic map/outage/retry probe passed. The owner
confirmed real imagery/credits, tile status/Referer and successful real address
selection with its service area, pin and retained address/region after Search.
The final Git handoff includes a test-fixture CI correction described in
[R12 completion](r12-completion-verification.md#final-git-handoff); no Production
application change or redeployment is required.

The verified branch is
`MYR-59-R12-Map-Service-Verification-and-Reliability`, based on the R11 merge
`ed4a028`. All 12 committed files match the reviewed contents after line-ending
normalization, and the remote branch points to the same full commit
`c46bee81bfde13928b0d55810e419f745da33fab`.

## Prepared probe

`npm run check:map` runs
[map-deployment.spec.ts](../tests/e2e/map-deployment.spec.ts), using one desktop
Chromium context, one worker and no automatic retry. It can target a built local
app or an explicitly selected deployed origin through `E2E_BASE_URL`.

The probe checks the application actually served by that origin:

- Search returns 200 with the expected public referrer policy.
- Real Leaflet image requests use the canonical HTTPS OSM tile path, no query
  string and the exact site-origin referrer. The tile element declares
  `strict-origin` and OSM/Geoapify credit links remain present.
- Synthetic successful images reach the ready state without calling geocoding.
- A controlled all-tile HTTP 403 produces clear fallback feedback, disabled map
  controls, visible credits and a keyboard-focusable address-search action.
- Manual retry recovers one map while preserving a short address edit and the
  keyword. No search form or geocoder request is submitted.

All foreign resources are intercepted; tile images are simulated and geocoding
is blocked if unexpectedly invoked. This does not verify real provider imagery,
external cache behavior or geographic matching. The JSON attachment explicitly
records zero live tile/geocoder requests and `realImageryVerified: false`.
The test uses no account, personal browser profile, password or service key.

The existing CI browser job discovers the new test automatically. Its redundant
mobile variant is intentionally skipped; checkpoint 3 already covers mobile
outage layout. The dedicated command selects desktop only, so its local result
is one pass with no skipped case.

## Local verification

A disposable copy installed from the existing lockfile passed:

| Check | Result |
| --- | --- |
| `npm ci --prefer-offline --no-audit --no-fund` | Passed. |
| ESLint and TypeScript | Passed. |
| Optimized production build | Passed. |
| `npm run check:map` | One deployment probe passed. |

No credentials or application `.env` files were copied, and no real tile or
geocoder requests were made. The temporary workspace was removed. Evidence is
in ignored `audit-artifacts/r12/checkpoint4/local-probe/`. Reuse checkpoint 3's
446 passing unit tests, 18 component cases and eight built-app location/privacy
cases; no runtime change followed those results. The dependency lockfile,
database schema, keys, hosting configuration and provider account are unchanged.

## Required Git and CI handoff

1. The owner commits/syncs the complete R12 batch on the verified branch.
   Suggested message: **`R12: Add map recovery and verification`**.
2. Verify that the pushed commit contains the reviewed changes, then check the
   CI run for that exact SHA. Both application and database jobs must pass;
   record skipped opt-in/live/credential cases accurately.
3. Verify the Ready Preview/source binding without enabling staging geocoding,
   email or other fenced services. This probe needs none of those capabilities.
4. The owner deploys the approved revision to Production. Verify the deployment
   SHA, Ready state and `https://myrealhub.ca` domain binding before release checks.

No migration or new hosted environment variable is required for R12. Do not
deploy an older revision or count a pre-R12 Production map as the new release.

### Verified commit, CI and Preview

- [Run 50957504219](https://github.com/My-Real-Hub/MyRealHub/actions/runs/50957504219)
  completed successfully on the first workflow attempt for `c46bee8` and the
  verified R12 branch. Both `checks` and `database` jobs and every reported step
  concluded successfully.
- Application steps passed the lockfile install, application check, dependency
  audit, component suite, browser suite and artifact upload. Database steps
  passed the seed-free disposable migration replay, SQL suite and synthetic
  backup-restoration/administrator-MFA drill.
- Results were verified through GitHub's run/job/step metadata. Per-test skip or
  retry counts were not retrieved; opt-in live/credential/browser cases are not
  being represented as executed checks.
- Vercel authenticated metadata identifies Ready Preview
  `dpl_EEYv1XWCswfPKZ9uy1vjxVzsNhNp` at
  `my-real-hfet4u691-myrealhub2026-1861.vercel.app`, in the intended MyRealHub team
  and project, on the same full SHA and branch. This verifies source binding and
  build readiness, not live imagery or the deployed outage probe.
- The CI inspection performed no Production deployment, migration,
  hosting/environment change, release promotion or real map/geocoder call.
  The owner's subsequent approved Production deployment is verified below.

Ignored evidence: `audit-artifacts/r12/checkpoint4/ci-c46bee8/status.json`, its
poll history, `preview-c46bee8.json` and `ci-verification-c46bee8.json`.
These verification-note updates do not require another implementation commit or
CI cycle before releasing the already approved revision. Batch final notes with
the later Git handoff.

### Verified Production release and synthetic probe

The owner deployed `c46bee8` and reported Ready. Authenticated Vercel metadata
then independently verified:

- Ready Production `dpl_3ubt3EkEuAzSKrhjJxcT7Uw9D1Rh`, unique URL
  `my-real-iyl7e8xo3-myrealhub2026-1861.vercel.app`.
- Correct MyRealHub team/project, full SHA
  `c46bee81bfde13928b0d55810e419f745da33fab` and R12 branch.
- Verified `myrealhub.ca` project-domain record with no redirect. Resolving
  that domain through the deployment API returns this same Production release;
  aliases include both `myrealhub.ca` and `www.myrealhub.ca`.
- The apex still resolved to the same Ready Production ID/SHA after testing.

The exact committed test/fixture/config/package snapshot ran in a private
temporary workspace against `https://myrealhub.ca`. Installed browser-library
versions matched the committed lockfile. The dedicated probe passed **one test,
one worker, no retries**:

- Served Search returned 200 with the expected public referrer header.
- Actual browser tile requests used the canonical path, exact origin-only
  referrer and declared `strict-origin` policy. Credits were present.
- Synthetic healthy images loaded. Controlled all-image HTTP 403 produced the
  fallback, disabled unavailable-map controls and retained visible credits.
- Use address search focused the field; explicit retry recovered one map and
  preserved the short address edit and keyword. The outage screenshot was
  visually inspected and showed readable feedback, controls and attribution.

There were **zero real tile/geocoder requests and zero form submissions**.
No account, personal browser profile, environment files or credentials were used
or copied. No hosted configuration or data was changed by the probe, and its
private workspace was removed. Real imagery/geographic matching are deliberately
not inferred from this synthetic result.

Evidence is in ignored `audit-artifacts/r12/checkpoint4/production-c46bee8/`
(`probe.json`, log, HTML report and outage screenshot) and
`production-verification-c46bee8.json`. The owner manual checks below are next;
no new commit, CI cycle, migration or deployment is needed for these notes.

## Deployed verification

After the approved deployment, the public probe may be run from the repository
against the exact Production origin:

```powershell
$taskPreviousMapBaseUrl = $env:E2E_BASE_URL
try {
  $env:E2E_BASE_URL = 'https://myrealhub.ca'
  npm run check:map
} finally {
  $env:E2E_BASE_URL = $taskPreviousMapBaseUrl
}
```

Retain the JSON attachment, screenshot and test result with the verified release
SHA. A failure must be investigated rather than interpreted as a live imagery
test. Protected Previews may require the existing approved deployment-access
workflow; do not embed credentials in the base URL or change Preview protection.

The owner then completes the agreed manual live-browser check, one step at a
time in chat:

1. Open the released Search page normally in the preferred browser. Confirm real
   map imagery appears without block artwork and credits are readable. This is
   one bounded human viewport, not a pan/zoom or capacity test.
2. In the browser Network panel, inspect an ordinary tile request: HTTPS OSM URL,
   successful image response and `Referer: https://myrealhub.ca/`. Preserve normal
   browser caching; do not enable a general cache-bypass workload.
3. Select a suggested public city/address and search for providers. Confirm the
   service area resolves, the selected address remains after Search and the pin
   works. This separately verifies real geocoding against the released app.

**Owner confirmation:** after the Production verification, the owner answered
“yep” to the real-map/credit check. This records normal streets/place-name imagery
without warning artwork and visible OpenStreetMap/Geoapify credits. The owner
then reported tile status **200** and **`Referer: https://myrealhub.ca/`**. The
attached browser screenshot shows the HTTPS OSM tile URL, `200 OK (from disk
cache)`, `strict-origin` referrer policy, readable map imagery/credits and
Disable cache unchecked. The request/referrer configuration check is passed,
with the normal disk-cache result recorded accurately. The owner then confirmed
that selecting a real address produced the service area and pin, and that the
address and region remained after clicking Search providers. All three agreed
manual release checks are passed.

If a manual outage check is preferred to the synthetic hosted probe, temporarily
block `*://tile.openstreetmap.org/*` only in that browser's request-blocking tools
and reload normally. Confirm the fallback and address selection still work;
remove the local blocking rule and select Retry map. Never pause or break the
provider globally to test failure.

The [OSM tile policy](https://operations.osmfoundation.org/policies/tiles/) was
rechecked during preparation. Retain checkpoint 1's small-beta capacity/terms
decision and normal cache behavior. No headless pan/zoom collection, load test,
bulk tile download or paid provider change is part of this release check.

## Completion record

| Gate | Current status |
| --- | --- |
| Provider/terms/capacity review | Checkpoint 1 complete for the agreed small beta. |
| Availability/fallback implementation and fault tests | Checkpoints 2–3 complete locally. |
| Deployment probe preparation/local run | Complete. |
| Reviewed batch committed/synced | Complete: `c46bee8`; remote ref and all 12 reviewed files match. |
| Exact-source CI and Preview | Complete: both jobs/all steps passed in run 50957504219, workflow attempt 1; matching Preview Ready. |
| Exact-source Production release/domain | Complete: Ready `dpl_3ubt3EkEuAzSKrhjJxcT7Uw9D1Rh`, approved SHA and apex binding verified before/after testing. |
| Deployed synthetic map/fallback probe | Complete: one passed against `https://myrealhub.ca`, with zero real tile/geocoder requests or form submissions. |
| Owner's real imagery and visible credits | Passed: owner confirmed after the released Production check. |
| Owner's ordinary tile-request/referrer check | Passed: owner reported 200 and `https://myrealhub.ca/`; screenshot records disk-cache response, `strict-origin`, normal caching. |
| Owner's real address selection/submission | Passed: service area/pin appeared; address and region remained after Search providers. |
| Final-note/test CI and merge | Pending: notes `e7e676b` exposed a navigation-fixture hydration race; local correction passed lint/types and 101 component cases (2 skipped), awaiting commit/CI and verified merge. |

**R12 application and deployed work are complete for the agreed small-beta
scope.** See [R12 completion](r12-completion-verification.md). Final notes were
committed as `e7e676b`; the resulting test-fixture correction and normal merge
handoff remain on the verified R12 branch. They require no additional Production
release. Earlier R acceptance
checks and the additional-browser matrix the owner deferred remain outside this
completion record.
