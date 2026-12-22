# R12 checkpoint 4 — Deployment verification and release

**Preparation complete locally — December 21, 2026 (Toronto).** The batched R12
implementation is ready for the owner's commit/sync. CI, the new Production
deployment and deployed checks remain pending. Checkpoint 4 and R12 are not yet
complete.

The verified branch is
`MYR-59-R12-Map-Service-Verification-and-Reliability`, based on the R11 merge
`ed4a028`. Preserve all checkpoint 1–3 changes and include these deployment checks
and notes in the same required implementation commit.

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
| Reviewed batch committed/synced | Pending owner action. |
| Exact-source CI and Preview | Pending. |
| Exact-source Production release/domain | Pending. |
| Deployed synthetic map/fallback probe | Pending. |
| Owner's real imagery/referrer/address checks | Pending. |

Announce R12 complete only after these deployed application checks pass, and
separately identify any remaining merge/final-note Git handoff. Do not reopen
earlier R acceptance checks or the additional-browser matrix the owner deferred.
