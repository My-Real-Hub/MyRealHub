# R12 checkpoint 3 — Map failure and recovery tests

**Checkpoint 3 complete locally — December 21, 2026 (Toronto).** R12 remains
open; nothing in this checkpoint has been committed, checked in hosted CI or
deployed.

The workspace remains on
`MYR-59-R12-Map-Service-Verification-and-Reliability`. Checkpoints 1–2 work is
preserved and will be included in the next necessary CI/release commit.

## Correction found by testing

Retry previously recreated the map at the remembered view but then centered it
on the unchanged selected pin. For example, selecting the Toronto address,
moving to **Primary area**, encountering an outage and retrying requested zoom
5 and then unexpectedly zoomed to 13.

[LocationPickerMap](../components/providers/location-picker-map.tsx) now remembers
the location selection already centered. Rebuilding the renderer or toggling its
controls does not center that unchanged selection again. A fresh location
selection still centers normally; the explicit **Recenter** button still returns
to the selected pin. The regression uses completed real animations: retry stays
at zoom 5, and only Recenter requests zoom 13. Address, keyword, region, pin and
focus are retained.

## Expanded fault matrix

[The isolated Search/Leaflet tests](../tests/components/location-search-navigation.test.ts)
add nine scenarios to checkpoint 2's existing cases:

| Scenario | Observed result |
| --- | --- |
| Connection reset during tile requests | Clear map fallback; manual region, profession and keyword search submit without geocoding. |
| HTTP 200 containing invalid image data | Browser image failure is handled; manual directory filters remain usable. |
| Rejected lazy renderer chunk | Address selection remains usable; manual retry loads the renderer without reloading or clearing the form. |
| Renderer chunk arriving after the deadline | Only the current attempt initializes; one map remains and focus stays in the address field. |
| Later viewport outage after selecting an address | Form values and typing focus survive; retry retains the moved view and Recenter works separately. |
| Partially loaded map with remaining tiles stalled | Finite partial warning; repeated activation while retrying creates no extra map; obsolete image events/timers cannot replace the recovered state. |
| Client navigation away while tiles are pending | Map/timer/handler cleanup survives late responses; a fresh visit initializes one healthy map in the same document. |
| Map and geocoder both unavailable | Both errors remain understandable; clearing the unresolved address permits a manual region search without an automatic service retry. |
| Geocoder fails with healthy tiles | The pin remains, no false region is selected, and the map remains available. |

All 18 focused component cases passed in both direct and clean-copy runs: 14 real-Next/
Leaflet scenarios and four existing field/error/privacy cases. The renderer and
tile transports are intercepted; only synthetic local database/Auth/quota data
is used. Every unexpected external request or uncaught page error fails the
scenario. Tests preserve ordinary tile URLs and account for browser reuse of a
decoded image or an unfinished request; they do not add cache-busting queries.

## Production-build browser checks

[The location browser suite](../tests/e2e/location.spec.ts) adds an outage case for
desktop Chromium and mobile Chromium emulation, using the actual production
styles. It checks visible provider credits, clear live-status feedback, disabled
unavailable-map controls, keyboard focus into address search, successful address
selection, retained form values and an enabled Search control. It also checks horizontal
overflow and serious/critical automated WCAG findings in the failed-map state.
Screenshots are retained for local visual inspection.

Complete form submission and retained values after Next navigation are covered
by the real-Next fixture with synthetic quota admission. The production-build
fixture deliberately has neither a trusted hosted quota identity nor service
credentials: its server rejects region-filtered searches. An initial extra
post-submission assertion encountered that expected denial. The built-app test
now stays within its layout/accessibility boundary; no application quota or
production authorization rule was weakened to make the test pass.

These checks are local and synthetic. They do not establish live service uptime,
Safari/Firefox/real-device behavior or complete accessibility conformance. An
HTTP 200 image containing provider block artwork is still a decodable image;
tile load events do not prove that it depicts a usable map. Deployment
verification must include a bounded visual check, as recorded in checkpoint 1.

## Verification record

| Check | Final result |
| --- | --- |
| Clean `npm ci` from the existing lockfile | Passed; no cloud credentials or application environment files copied. |
| `npm run check` after the view-preservation correction | Lint, types, all 446 unit tests and the optimized production build passed. |
| Focused component/real-Leaflet suite | All 18 passed, including the actual 12-second later-outage deadline and completed real animations for view preservation. |
| Built-app location/privacy suite | All 8 passed in the corrected browser follow-up across desktop/mobile Chromium emulation. |
| Failed-map accessibility/layout | Both viewports passed serious/critical automated WCAG and horizontal-overflow checks; keyboard address selection and enabled Search were verified. |
| Visual inspection | Both final `map-outage.png` screenshots were inspected: fallback message, recovery buttons, credits and selected address remain readable and usable. |

After correcting the browser test's quota-environment boundary, lint, types,
build and the eight browser cases were rerun successfully in another clean
copy. The already passing unit/component scenarios were not repeated: no
runtime change followed those passes. The initial report retains its two
pre-correction browser failures; the separate follow-up records the final pass.
Private verification workspaces were removed after both runs.

Ignored evidence is in `audit-artifacts/r12/checkpoint3/`: `checks.json` /
`checks.log`, the successful `browser-followup/` reports/screenshots and the
consolidated `verification.json`. No real map/geocoder requests, hosted writes,
emails, migrations, provider-account changes or hosting changes occurred.

Checkpoint 4 remains: prepare the bounded deployment verification, then have
the owner commit/sync the implementation for CI, deploy the verified revision
and complete the deployed map/fallback checks. Batch the current notes/code
with that required handoff; no intermediate commit is needed to begin preparing
checkpoint 4. No earlier R acceptance matrix or optional browser/device checks
are reopened.
