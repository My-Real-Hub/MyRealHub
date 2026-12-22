# R12 checkpoint 2 — Map availability and address fallback

**Checkpoint 2 complete locally — December 21, 2026 (Toronto). R12 remains in progress.**
The owner-selected branch is
`MYR-59-R12-Map-Service-Verification-and-Reliability`, based on `ed4a028`.
These changes have not been committed, checked in hosted CI or deployed.

## Resulting behavior

[LocationPickerMap](../components/providers/location-picker-map.tsx) now tracks
visible tile successes, failures and pending requests separately from renderer
initialization. Leaflet finishing a grid batch does not imply that its images
loaded successfully. Tile batches are measured after Leaflet attaches their
DocumentFragment, so one failed image cannot prematurely classify the batch.

- Loading has a 12-second deadline, including stalled initialization or tiles.
  No successful visible tile at the deadline produces the unavailable state;
  some successfully loaded imagery produces a partial-availability warning.
- A fully failed batch immediately displays a useful unavailable message.
  Partial failures retain the usable map with a warning.
- **Use address search** focuses and scrolls to the existing address field.
  Address suggestions, region/profession filters and provider search remain
  independent of tile availability.
- **Retry map** deliberately recreates the map. It preserves the remembered
  view, selected coordinates, address, keyword and region. A duplicate retry
  while loading is ignored. Recovery does not clear the search form.
- A failed tile layer is removed until an explicit retry. Address edits and
  elapsed time do not silently restart its requests. Retry uses the ordinary
  configured tile URL and browser caching, without a cache-busting query.
- Tile updates wait for idle panning and completed zooming. This avoids
  unnecessary intermediate requests while preserving normal interaction.
- Status messages use a polite live region. Unavailable map content is hidden
  and inert, and map controls are disabled. Focus moves to recovery only when
  the failed map held focus; successful recovery restores focus from its
  disappearing controls. It does not deliberately refocus unrelated fields.
- OpenStreetMap and Geoapify credits remain visible, including when the map is
  unavailable. Configured tile attribution remains trusted deployment HTML,
  matching the value supplied to Leaflet.

The existing `strict-origin` tile referrer option remains in place. Exact
locations remain transient browser state; only the selected service region is
submitted through directory filters. No provider account, key, dependency,
hosting variable, database schema or subscription changed.

## Verification

All final checks passed in a disposable copy installed from `package-lock.json`.
No application `.env` file or cloud credential was copied. The fixture used
synthetic local Auth/database/quota responses and intercepted every external
tile/geocoder request; no workload was sent to those services.

| Check | Result and boundary |
| --- | --- |
| `npm ci --prefer-offline --no-audit --no-fund` | Passed using the existing lockfile. |
| `npm run check` | ESLint, route type generation, TypeScript, 446 unit tests and the optimized Next.js build passed. |
| Focused location component tests | All 9 passed: the two real-Next/Leaflet navigation regressions, four existing field/error/privacy cases and three new tile-fault scenarios. |
| Built-app browser regressions | All 6 passed across desktop/mobile Chromium emulation: keyboard address selection, independent geocoder failure and baseline privacy/security headers. |

The three new scenarios in
[location-search-navigation.test.ts](../tests/components/location-search-navigation.test.ts)
exercise the actual Search route, Next Form navigation and real Leaflet:

1. All tiles return synthetic HTTP 403. Credits and address fallback are usable;
   a keyboard-selected address updates its service region. Subsequent coordinate
   changes do not request more failed tiles. A successful manual retry retains
   the pin/address/keyword and submits the correct region and keyword.
2. Tile requests never finish. The finite deadline reveals the fallback,
   recovers keyboard focus from the map and leaves Search enabled. Advancing
   the browser clock another minute produces no automatic retry.
3. One tile fails while others succeed. Usable imagery and map controls remain
   available with a partial warning rather than a false total outage.

Ignored local evidence is in `audit-artifacts/r12/checkpoint2/checks.json` and
`checks.log`; the private verification workspace was removed after completion.
These results establish local behavior with synthetic dependencies, not live
provider availability or compatibility on every browser/device.

## Remaining R12 work

Checkpoint 3 expands the fault matrix, including network rejection, later-view
failures, stale completion/cleanup, simultaneous geocoder failure and accessible
recovery. Checkpoint 4 covers CI and the owner's deployment followed by bounded
deployment verification. Reuse R11's earlier acceptance evidence and retain its
explicitly unverified additional-browser scope.

No commit/sync or deployment is required to continue locally to checkpoint 3.
Batch these changes and checkpoint 1 notes with the next necessary CI/release
commit. The owner continues to perform Git and deployment actions.
