# R12 checkpoint 1 — Map provider and failure-path review

**Checkpoint 1 complete — December 21, 2026 (Toronto). R12 remains in progress.**
This review changed documentation only. Runtime, hosting configuration,
migrations, provider accounts and subscriptions are unchanged. No real tile or
geocoder API requests were made.

## Baseline and target

- Verified clean owner-selected branch before review:
  `MYR-59-R12-Map-Service-Verification-and-Reliability` at
  `ed4a0286ee8ef8bca76ec2f7f08554e8570b6e4e`.
- R11 final notes `596ca51` are merged in PR #47. Runtime remains unchanged from
  CI-approved deployed `83e5455`.
- The owner selected **up to 100 visits/day — small beta**. Use the existing
  **25-concurrent-visitor** target as a planning peak, not as measured external
  map-service capacity.
- Reuse [R11 evidence](r11-completion-verification.md): real Edge map display,
  the referrer fix, origin-only request/privacy regression, visible credits,
  CI and Production release. Do not repeat earlier R acceptance or reopen the
  additional-browser matrix the owner chose to skip.

## Current configuration

| Item | Observed finding |
| --- | --- |
| Renderer | Leaflet 1.9.4 in [LocationPickerMap](../components/providers/location-picker-map.tsx); native browser image requests. |
| Tiles | `https://tile.openstreetmap.org/{z}/{x}/{y}.png`. No Production `NEXT_PUBLIC_MAP_TILE_URL` or `NEXT_PUBLIC_MAP_ATTRIBUTION` override exists. |
| Addresses | Geoapify through the [server geocoder](../lib/location/geocoder.ts). Its private key is separate from map-image requests. |
| Referrer/security headers | Tiles retain R11's `strict-origin`. Auth pages/callbacks retain `no-referrer`; normal directory documents retain `strict-origin-when-cross-origin`. |
| Attribution | Linked OpenStreetMap contributor credit and Geoapify credit are present. The existing startup-error overlay retains both links. |
| Caching | Browser HTTP caching, with no tile proxy, service worker, cache-busting query, forced no-cache header, offline download or seeding job found. Geocoder `no-store` applies to a different service. |
| Footprint | Installed Leaflet defaults use 256px tiles and a two-row/column retention buffer; desktop pan and animated zoom can request new visible tiles. Retina tile multiplication is not enabled. |
| Future configuration | Tile URL and attribution overrides are available, but a provider switch would require reviewing both together and any key/usage conditions. |

Vercel inspection requested metadata with decryption disabled. Only relevant
variable presence, target and type were retained; no credential value was
printed, pulled or saved. A single existing public MyRealHub map script returned
200 and contains the canonical OSM template, origin-only tile option and both
credit links. This checks effective client configuration, not live tile imagery;
the owner's R11 real-map check is reused.

## Provider requirements and decision

The [OSM tile policy](https://operations.osmfoundation.org/policies/tiles/)
requires its canonical HTTPS endpoint, accurate browser identification/referrer,
visible attribution and normal HTTP caching. Bulk/offline collection and cache
bypassing are prohibited. Availability is best-effort, with no SLA or allocated
request quota. The broader [terms](https://osmfoundation.org/wiki/Terms_of_Use)
and [attribution guidance](https://osmfoundation.org/wiki/Licence/Attribution_Guidelines)
were also consulted. Credits must stay readable, including around failure UI.
The observed configuration aligns with the technical requirements reviewed.

**Recommendation: retain the existing OSM tile provider for the selected small
beta, add the planned usable fallback and preserve normal interactive usage.**
No provider switch or paid setup is needed for this checkpoint. This does not
promise map uptime or reserved throughput. Reassess the provider if traffic,
usage patterns or contractual availability needs change.

### Capacity planning, not an external load test

For conservative planning, assume every visit uses the map. Geoapify's
[calculator guidance](https://www.geoapify.com/pricing-details/) uses roughly
50 tiles per interactive session and 14 per map view. These are generic figures,
not measurements of MyRealHub or OSM capacity limits.

| Scenario | Estimated uncached tile requests/day |
| --- | ---: |
| Selected beta: 100 map-using visits/day | 5,000 |
| Future comparison: 1,000/day | 50,000 |
| Future comparison: 10,000/day | 500,000 |

Twenty-five initial views at 14 tiles each would be about 350 requests across
those views, not 350 requests/second. Cache hits, viewport sizes, pin selection,
zoom and repeat visits change actual usage. No modeled workload was sent to
the shared service, and directory load evidence does not prove tile capacity.

Geoapify is a researched alternative, not the selected tile provider. Its
[published Free plan](https://www.geoapify.com/pricing/) permits commercial
production use within 3,000 credits/day and its rate/attribution conditions.
At 0.25 credits/tile, this beta model would use 1,250 credits plus geocoding.
It is not an automatic capacity upgrade: shared credits, peak rates, suitable
browser-key restrictions and complete setup need assessment before a switch.
Do not put the existing private server key in a public map URL. No key,
account change or purchase was made or requested.

## Concrete failure-handling gaps

1. The current `try/catch` handles renderer/import/initialization exceptions.
   No tile-success/error handlers, retained availability state or bounded tile
   startup/stall deadline exists.
2. `isMapReady` is set after initialization, before any image succeeds. Failed,
   blocked or stalled requests can leave an apparently ready but unusable map.
3. Leaflet's grid `load` event alone is insufficient: installed
   `GridLayer._tileReady` can finish a batch after errors. Track individual
   successful loads separately. See the [tile events](https://leafletjs.com/reference-1.9.4.html#gridlayer-tileerror).
4. The generic startup overlay offers neither a useful address-search action
   nor deliberate retry. New feedback must be accessible without stealing
   focus or hiding credits.
5. Address selection is independent in source: `applyLocation` updates the
   parent's address, coordinates and region; Search is disabled only while
   geocoding resolves. This is the fallback foundation, but forced tile-outage
   integration has not yet been verified.
6. The existing opt-in live smoke checks one successful image response and a
   loaded tile. It does not cover outages, partial failures or semantic map
   correctness when a provider returns block artwork with HTTP 200. Default CI
   already mocks tiles; retain that isolation.

## Checkpoint 2 implementation boundary

- Separate renderer readiness from tile availability. Detect successes, errors,
  partial availability and finite startup/stall deadlines; remove event handlers
  and timers on retry/unmount.
- Display a useful accessible failure message and address-search action. Keep
  credits visible and preserve address, region, coordinates and other edits.
- Keep autocomplete, manual region/profession filters and provider search usable
  during tile failure. Map and geocoder failure remain independent states.
- Provide deliberate retry using ordinary URLs/caching, without an automatic
  request loop or cache busting. Consider deferring unnecessary tile updates
  until pan/zoom finishes while preserving normal interaction.

Checkpoint 3 will verify these behaviors with an isolated real renderer and
synthetic tiles: successful load; HTTP/network rejection; stall; all-error
completion; partial failure; recovery; and independent geocoder failure. Assert
usable address/filter submission, preserved fields, credits, privacy and focus.
These new failure tests have not been run or counted as passed yet.

Checkpoint 4 will add bounded deployment verification for configuration,
referrer/attribution, rendering and controlled failure. Routine CI stays mocked;
real-provider checks use a limited viewport, without scripted area downloads or
tile-service load testing, independently of geocoding.

**Checkpoint 1 is complete.** Checkpoint 2 begins after the owner's next/proceed
instruction. No commit or deployment is needed for this documentation-only
review. Batch these notes with the next required code commit. R12 remains open.
