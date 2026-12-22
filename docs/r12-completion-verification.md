# R12 completion and verification

**Application and Production work complete — December 22, 2026 (Toronto).** All
four agreed checkpoints passed. The approved R12 application is live at
`https://myrealhub.ca` on `c46bee8`. Final documentation and the normal branch
merge remain the owner's Git handoff; no further R12 implementation, migration,
configuration change or Production release is required.

## Completed checkpoints

| Checkpoint | Verified outcome |
| --- | --- |
| [1 — Provider/failure review](r12-checkpoint-1-map-review.md) | Canonical OSM URL, identification/referrer, visible credits, ordinary HTTP caching and best-effort capacity assessed for the owner-selected small beta. Existing R11 evidence reused. |
| [2 — Map fallback](r12-checkpoint-2-map-fallback.md) | Visible tile outcomes distinguish healthy, partial and unavailable maps; a finite loading deadline, usable address fallback and deliberate retry preserve current edits. Failed layers stop automatically requesting tiles. |
| [3 — Failure/recovery tests](r12-checkpoint-3-map-failure-tests.md) | Network/HTTP/image/renderer failures, stalls, late responses, duplicate retries, unmount cleanup and separate/simultaneous geocoder failure passed. Retry unexpectedly recentering an unchanged pin was reproduced and fixed. |
| [4 — CI, Production and live checks](r12-checkpoint-4-deployment-verification.md) | Exact-source CI/Preview, Production/domain binding, deployed synthetic outage/recovery and all three owner live checks passed. |

## Source and automated evidence

- Verified owner-selected branch:
  `MYR-59-R12-Map-Service-Verification-and-Reliability`.
- Approved commit: `c46bee81bfde13928b0d55810e419f745da33fab`.
  All 12 implementation/test/note files matched the reviewed normalized contents;
  the remote branch matched the same commit.
- Clean local verification passed lockfile installation, lint, types, optimized
  build, 446 unit tests, 18 focused component cases and eight built-app
  location/privacy cases. The new single-desktop deployment probe also passed.
- [CI run 50957504219](https://github.com/My-Real-Hub/MyRealHub/actions/runs/50957504219)
  passed both required jobs and all reported steps on workflow attempt 1:
  application check/audit/components/browser suite and disposable database
  replay/SQL/recovery/MFA/cleanup. Per-test skip/retry counts were not retrieved;
  opt-in live or credential-gated cases are not counted as executed checks.
- Matching Preview `dpl_EEYv1XWCswfPKZ9uy1vjxVzsNhNp` was Ready.
- The owner deployed Ready Production
  `dpl_3ubt3EkEuAzSKrhjJxcT7Uw9D1Rh`, unique URL
  `my-real-iyl7e8xo3-myrealhub2026-1861.vercel.app`. Authenticated metadata
  verified the correct team/project, full SHA and apex-domain binding before and
  after the public probe; aliases include `myrealhub.ca` and `www.myrealhub.ca`.
- The exact committed `npm run check:map` probe passed against Production with
  one worker and no retry. Served headers, actual origin-only Leaflet request
  configuration, credits, simulated outage, address focus and explicit retry
  with retained edits passed. Its outage screenshot was inspected.

The deployed probe used a disposable anonymous context and simulated every tile
image. It made zero real tile/geocoder requests or form submissions and used no
personal browser profile, credentials or copied application environment files.
Its synthetic result is distinct from the owner observations below.

## Owner's live release checks

1. Real streets/place-name imagery appeared without provider block artwork,
   with visible OpenStreetMap and Geoapify credits.
2. The owner reported tile status **200** and
   **`Referer: https://myrealhub.ca/`**. The screenshot shows the HTTPS tile URL,
   `200 OK (from disk cache)`, `strict-origin` policy and Disable cache unchecked.
   This records normal cache reuse rather than a new uncached image download.
3. The owner confirmed a real address suggestion produced the matched service
   area and pin. After Search providers, the selected address and region stayed.

These observations close the agreed live imagery/referrer/geocoding checks.
No further browser or account acceptance cycle is required for R12.

## Scope and operational boundaries

The selected launch target is **up to 100 visits/day — small beta**. The earlier
25-concurrent-visitor target is planning context, not measured tile-service
capacity or a provider allocation. Retain the existing OSM service with its
required credits, identification and normal browser caching. Reassess the
provider when traffic or availability needs change; no paid switch was made.

The default automated coverage remains Chromium desktop and mobile emulation,
plus the recorded R11 Windows Chrome/Edge and Narrator evidence. Additional
Firefox/Safari/real-device/VoiceOver checks remain unverified under the owner's
scope decision. R12 does not claim universal compatibility, guaranteed external
map uptime or completion of separately postponed launch items from earlier Rs.

Sanitized detailed evidence remains in ignored `audit-artifacts/r12/`, including
the final CI/Preview/Production records, probe reports and owner confirmation.
All temporary verification workspaces were removed.

## Final Git handoff

The approved application remains `c46bee8`. The owner committed/synced the three
final documentation files as `e7e676b` (`R12: Record completion and live
verification`). Its [CI run 51003362808](https://github.com/My-Real-Hub/MyRealHub/actions/runs/51003362808)
passed the application build/check/audit and the entire database job, but the
component suite failed; the later browser suite was skipped.

The owner supplied the failing log: the navigation regression expected the
`same-document` marker but received `undefined`. The old fixture could click a
visible SSR link before client hydration and therefore take a native document
navigation. Visibility/load completion is not a hydration signal; see
[Playwright's hydration guidance](https://playwright.dev/docs/navigations#hydration).
The unchanged full component suite passed locally, consistent with a timing race.

The corrected test fixture now deliberately holds the login client chunk, proves
the SSR link is visible before hydration, releases the chunk, and waits for an
explicit effect-driven readiness signal before clicking. The real NavigationLink,
same-document assertion, origin-only tile referrers and private-resource referrer
assertions are retained. No application runtime file changed.

The delayed-load case passed. A clean lockfile-installed copy also passed lint,
types and the complete component suite: **101 passed, 2 existing visual cases
skipped, 0 failed** (103 cases total). No real tile/geocoder requests, credentials
or application environment files were involved. Private verification workspaces
were removed; evidence is in ignored `audit-artifacts/r12/final-ci-e7e676b/`.

The test correction and verification notes require the owner's commit/sync on
the same R12 branch so the exact updated test can run in CI. Suggested message:
**`R12: Stabilize map navigation test`**. No Production redeployment or repeated
manual map acceptance is needed for this test-only correction.

GitHub inspection found no R12 pull request or merged R12 commit: remote
`develop` still pointed to `ed4a028`, and the most recent merged PR was R11 #47.
The owner's reported merge is therefore not yet verified in this repository.
After the corrected CI passes, finish the normal PR/merge handoff. Do not start
unrelated implementation on R12. Review previously postponed launch items after
that handoff, reusing their evidence and verifying the intended branch before
new implementation.
