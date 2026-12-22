# R11 checkpoint 5 — Manual accessibility and browser/device acceptance

**Checkpoint 5 complete for the agreed coverage — December 21, 2026 (Toronto).**
Checkpoints 1–4 are complete. The owner chose to stop further browser-by-browser
checks after the successful Windows Chrome/Edge keyboard, Narrator and deployed
map checks. Firefox, Safari, real-device and Apple VoiceOver coverage is
unverified, not passed. The testing-scope decision closes this checkpoint;
it does not establish universal browser compatibility. See
[R11 completion and Git handoff](r11-completion-verification.md).
The workspace remains on
`MYR-58-R11-Performance-Search-Engine-Optimization-Accessibility-and-Browser-Compatibility`.
The approved live application is `83e5455`; the prior checkpoint's pending
documentation updates are preserved. The manual checks below found a map
referrer bug after login-page navigation. Its fix and regression are verified
locally, committed/synced as `83e5455`, and passed both CI jobs and exact-source
Preview safeguards. The owner's Production rebuild and served map fix are now
verified, and the owner confirmed the real Edge map appears without the policy
warning. The map compatibility issue is closed. No additional runtime change,
migration or deployment is needed for R11. The final documentation/Git handoff
remains.

## Evidence reused

- [CI run 50737144215](https://github.com/My-Real-Hub/MyRealHub/actions/runs/50737144215)
  passed both jobs on exact source `5972c55`. The default E2E suite already covers
  desktop Chromium and mobile Chromium emulation, serious/critical automated
  Axe WCAG checks, horizontal overflow, public/auth pages and directory behavior.
  The existing location case covers keyboard selection of mocked suggestions.
- R9 public-information accessibility/layout results, R7 location behavior and
  R8 inbox state/draft preservation remain valid for their recorded environments.
  R11's load, metadata, sitemap and live release checks are complete. They will
  not be repeated just to start this checkpoint.
- The enabled default suites passed; existing opt-in live/role and visual cases
  were not silently enabled or counted as executed. Chromium phone emulation
  does not establish actual Safari/device behavior, and Axe alone does not
  establish manual keyboard or screen-reader usability.

## Environment and final coverage

The owner performed the manual browser/account interactions and reported each
recorded result. Browser automation/login access was not required. Initial checks used
`https://myrealhub.ca` in a fresh private window with no account or submission.
Windows Chrome and Edge were found in their installed locations. Firefox was
not found in the standard Program Files/per-user locations or executable PATH;
this does not exclude portable, Store or other custom installations. No browser
was installed by the assistant. The owner confirmed access to
an **iPhone or iPad with Safari**, but chose not to continue the additional
browser/device checks. No Apple model, OS/browser version or actual-device
acceptance was recorded.

| Check | Scope | Status |
| --- | --- | --- |
| Desktop keyboard: public navigation | Visible skip link and focus, bypass header navigation, keyboard keyword submission and retained search text | Passed: owner confirmed skip link, visible focus and retained keyword |
| Desktop keyboard: controls | Directory controls and escape routes; login field labels/error recovery/password visibility; relevant existing-account forms/inbox without repeating old saves or moderation tests | Passed for recorded scope: login/directory controls and existing-account Settings/Messages, with visible focus and no header obstruction or keyboard trap |
| Desktop 200% zoom | Readable directory text and controls, no overlapping/clipped controls or page-level horizontal scrolling, usable keyboard focus | Passed: owner confirmed readable layout and Tab access to keyword/Search providers |
| Windows screen reader | Edge/Narrator: headings/landmarks, field names and roles, password button state, errors/status announcements and usable reading/focus order | Passed for recorded scope: login controls/errors, directory headings/filters/results, address selection and spoken matched service area |
| Edge map after login navigation | Actual client transition preserves usable map tiles without exposing private paths/queries | Passed: isolated Chromium/Edge, CI/Preview, Production release and owner's real Edge map recheck on `83e5455` |
| Firefox desktop | Actual Firefox navigation, directory/form controls and representative existing-account session/inbox behavior | Not run: additional browser checks stopped at owner request; unverified |
| Safari on a real iPhone/iPad | Actual responsive layout, touch controls, address/keyboard interactions, orientation/zoom and existing-account navigation | Not run: available device was not tested under revised scope; unverified |
| Apple screen reader | Safari/VoiceOver names, reading order, activation and error/status feedback | Not run: only Windows Narrator received manual screen-reader checks; unverified |

Report the specific page, control and observed behavior for failures. Preserve
existing drafts and data. If a new runtime fix is needed, verify the installed
Next.js guidance, add a focused regression where useful, run appropriate checks
and request a commit/release only when necessary to test the changed source.
Production test listings remain hidden; do not create public fixtures just for
this checkpoint. Old email reset/resend, database authorization, administrator
MFA enrollment, provider moderation and inquiry-retry exercises stay covered by
their existing records.

## First manual check — desktop Chrome keyboard

1. Open a new Chrome Incognito window and visit `https://myrealhub.ca`.
2. After the page loads, press Tab. Confirm **Skip to main content** becomes
   visible and the focused control can be identified.
3. Press Enter to activate the skip link, then Tab. Confirm navigation proceeds
   into the main page content instead of through the header links.
4. Continue with Tab/Shift+Tab, enter `home inspector` in the keyword box, reach
   Search and press Enter. Confirm controls remain reachable in both directions
   and focus is visible.
5. On the directory, confirm the keyword remains in its field. No matching
   provider is expected while launch test listings are hidden.

**Result: passed, owner reported.** The owner confirmed that the skip link
worked, focus stayed visible and the keyword remained after searching. This
records the desktop Chrome public-navigation check on the current live release.

## Second manual check — desktop Chrome at 200% zoom

1. Keep the live directory open in the same Chrome window. Use Chrome's
   three-dot menu and Zoom controls to set browser zoom to **200%**.
2. Scroll through the page. Confirm text, labels and buttons stay readable,
   nothing overlaps or is clipped, and the page itself does not require sideways
   scrolling. Panning inside the map is separate from page-level scrolling.
3. Use Tab/Shift+Tab to reach the keyword field and Search providers button.
   Confirm focus remains visible and those controls are reachable, including
   when the sticky header is visible.
4. Restore browser zoom to 100% with Ctrl+0 after checking.

**Result: passed, owner reported.** Everything stayed readable at 200%, and
the owner could reach the keyword field and Search providers button with Tab.
This follows the W3C WAI
[zoom check](https://www.w3.org/WAI/test-evaluate/easy-checks/zoom/).

## Third manual check — login keyboard controls and validation

Use the current live `/login` page in Chrome Incognito at 100% zoom. This checks
keyboard interaction and visible error recovery; no account login or email
request is needed.

1. Leave both fields empty. Use Tab to reach Log in and press Enter. Confirm
   **Email is required.** and **Password is required.** appear by their fields.
2. Use Tab/Shift+Tab to reach the fields, enter `invalid` as the email and
   `KeyboardTest123!` as a dummy password.
3. Tab to the password eye button and press Space to reveal the dummy text;
   press Space again to hide it. Confirm focus remains visible and the text
   remains in the field.
4. Tab to Log in and press Enter. Confirm the email error changes to
   **Enter a valid email address.** and the password-required error clears.
   The deliberately invalid email keeps this within client-side validation.

**Result: passed, owner reported.** The owner confirmed that the instructed
keyboard-only login check worked as intended: required-field errors, dummy
password visibility control, updated invalid-email validation, cleared
password-required error and visible focus. Other directory and existing-account
keyboard controls remain pending.

## Fourth manual check — Windows Narrator login controls and errors

1. Open Edge InPrivate and visit `https://myrealhub.ca/login`. Keep both fields
   blank throughout this check.
2. Press Windows+Ctrl+Enter to start Narrator. If Narrator Home opens, use
   Alt+Tab to return to Edge.
3. Tab through the page into the form. Confirm the Email and Password fields
   and Show password and Log in buttons have understandable spoken names and
   roles. Use the skip link to bypass the header if desired.
4. At the eye button, press Space and listen for its change to Hide password;
   press Space again to restore Show password.
5. Tab to Log in and press Enter. Listen for validation feedback. Tab/Shift+Tab
   back to each field and check that its associated required-field error is
   available in the spoken feedback.
6. Press Windows+Ctrl+Enter again to stop Narrator when finished. Report any
   silent/unnamed control or error, and where reading/focus becomes confusing.

**Result: passed, owner reported.** Narrator read the login controls and error
messages clearly during the instructed procedure. This records the first
Windows screen-reader slice. Directory headings/landmarks, controls, result
feedback and remaining browser/device acceptance are still pending.

## Fifth manual check — Narrator directory structure and controls

1. In Edge InPrivate, visit `https://myrealhub.ca/search` and start Narrator with
   Windows+Ctrl+Enter. If Narrator Home opens, return to Edge with Alt+Tab.
2. With focus on the page outside an input, use Ctrl+Home and H/Shift+H to
   navigate headings. Confirm the page, filter and result headings are
   understandable. Return to the top and use D to move through landmarks;
   confirm the main content and filter area can be found.
3. Tab through Keyword, Profession and Search providers. Confirm names and
   control roles are spoken clearly. In Profession, use Alt+Down to open the
   native list, arrow keys to choose an option and Enter to close it. Confirm
   keyboard navigation can leave the control.
4. Enter `home inspector` in Keyword, Tab to Search providers and press Enter.
   Use heading navigation to find and hear the result count/empty-state heading.
   Counts may remain zero while test listings are hidden. This check records
   discoverability of result feedback, not an automatic announcement of an
   unchanged count.
5. Stop Narrator with Windows+Ctrl+Enter. Report any unnamed control, confusing
   reading order or place where navigation needed the mouse.

H/D navigation requires Scan mode. Caps Lock+Space toggles it; listen for
**Scan mode on** before using those letter shortcuts. Scan mode turns off in
edit fields to allow typing. The commands follow Microsoft's
[Scan mode guide](https://support.microsoft.com/en-us/accessibility/windows/narrator/chapter-3-using-scan-mode).

**Result: passed, owner reported.** Narrator read the headings, filter controls
and result count clearly; the owner could navigate without the mouse. The owner
also reported an OpenStreetMap usage-policy block image in Edge after clicking
Search, while the map appeared in Chrome. This opens the map compatibility
issue below; it does not invalidate the reported spoken-control result.

## Map referrer fix — deployed and owner verified

The initial login page has `Referrer-Policy: no-referrer`. A Next client
transition to Search preserves that document, even though a fresh directory
document uses `strict-origin-when-cross-origin`. Leaflet previously inherited
the retained no-referrer policy. The isolated regression reproduced the user's
navigation path and observed **empty tile Referer headers** before the fix.
This is a navigation/session-dependent problem, rather than an Edge-only
implementation difference. OpenStreetMap's
[tile policy](https://operations.osmfoundation.org/policies/tiles/) requires an
accurate site referrer and forbids suppressing it for tile requests.

`LocationPickerMap` now sets Leaflet's per-tile `referrerPolicy: "strict-origin"`.
The browser identifies the actual site origin without sending page paths,
search terms or callback query values. Login/callback HTTP policies remain
unchanged. There is no proxy, fabricated identifier, cache bypass, new vendor,
quota change or service key. The displayed attribution stays in place.

The existing real-Next navigation fixture now adds a synthetic private login
document with the matching auth policy and the real navigation-link component.
It proves that Search used a client transition, checks the actual intercepted
Leaflet requests contain only the local origin, and checks an ordinary image
still receives no referrer under the original document policy. Its login/query
values, data and images are synthetic. All external requests are intercepted;
no real account, OpenStreetMap tile or geocoder call is made.

Verification completed:

- The new regression failed before the fix on its empty-referrer assertion.
  It passed afterward on default Chromium and the installed Windows Edge
  **159.0.4402.72** in an isolated headless context. The existing address/pin
  navigation/retention regression also passed: **three focused tests, no skips**.
  Edge is an explicit local opt-in with `MYREALHUB_TEST_EDGE=1`; normal CI runs
  the Chromium regression without requiring Edge to be installed.
- Focused lint passed for the map and navigation test.
- A clean private copy, with no application environment files/cloud credentials,
  passed dependency installation, full lint, type generation/TypeScript,
  **446 unit tests** and the optimized build.
- **Six targeted desktop/mobile Chromium E2E checks** passed for address
  keyboard selection, recoverable geocoder errors and browser security headers.
  The private verification workspace was removed. Unchanged SQL, load and
  broader workflow evidence is reused.

Ignored evidence is under `audit-artifacts/r11/checkpoint5/`, including
`map-referrer-red.json`, `map-referrer-green.json`, `map-checks.json` and its log.
The isolated application results are complemented by the Production release
verification below. The owner subsequently confirmed the actual map appears
in Edge without the policy warning after the instructed transition.

**Map fix handoff complete:** the owner committed/synced the reviewed map/test changes
and batched R11 notes as `83e5455`, with message
`R11: Fix map tiles after login navigation`. Exact-source CI and Preview passed
as recorded below, and the owner released the Production rebuild. The owner
completed the fresh Edge login-to-Search recheck and confirmed the real map
displays without the policy warning. No hosted migration/configuration change,
additional source commit or further deployment is needed for this fix. The
remaining manual checks resume below.

## Map fix CI and Preview — passed December 21

Local HEAD, tracking branch and GitHub's R11 branch matched
`83e54551207946d0a859bf0011eb2241cfe9d983` with a clean workspace at verification.
All five committed map/test/note files matched the reviewed normalized digests.

[CI run 50891325872](https://github.com/My-Real-Hub/MyRealHub/actions/runs/50891325872)
passed on attempt 1. Both jobs and every workflow step completed successfully:

- Application checks: clean install, lint/types/unit/build checks, dependency
  audit, component suite including the new Chromium referrer regression, full
  default E2E stage and artifact upload.
- Database checks: isolated pinned Postgres startup/migration replay, SQL suite,
  synthetic backup restoration/administrator MFA drill and disposable cleanup.

The explicit installed-Edge regression remains the earlier local evidence;
the default hosted CI browser gate uses Chromium. Existing optional live/role
and visual cases are not reported as newly executed.

Ready Preview `dpl_wVstaBbEuRgb9rx5ERg47iV7casM`, unique host
`my-real-oowchtnqw-myrealhub2026-1861.vercel.app`, matches exact source `83e5455`
and the correct R11 branch. Health returned 200, `ok: true`, Staging
`ylughhlwfipftnqrwrim` and a noindex header. Robots returned 200, blocks all
crawling and advertises no sitemap. The sitemap returned 200 with zero URLs.
All three checked Preview routes retain noindex HTTP directives.

Sanitized reports are `ci-83e5455.json` and
`preview-83e5455-safeguards.json` under ignored
`audit-artifacts/r11/checkpoint5/`. The CI verification performed no Production
promotion, migration or hosted configuration change. The subsequent owner
Production release is verified below. These verification-only notes wait for
the next required implementation commit.

## Map fix Production release — verified December 21

The apex-domain record, exact deployment lookup and Production deployment list
agree on Ready `dpl_EFtJs8P6bxnGDJrn4UFCoXBWUyHc`, unique host
`my-real-peu6oujx5-myrealhub2026-1861.vercel.app`, in the existing MyRealHub
project. Its Production source is the CI-approved
`83e54551207946d0a859bf0011eb2241cfe9d983` on the R11 branch. The owner performed
the rebuild/release; the assistant performed read-only verification.

Six anonymous public HTTPS route checks and the twelve public JavaScript chunks
advertised by the actual live directory passed:

- Search loads normally with its existing document referrer policy and no
  blanket Preview noindex header. Its served map chunk contains the actual
  Leaflet tile configuration `referrerPolicy: "strict-origin"` beside the map
  layer options, proving the changed browser code is live.
- Login retains `no-referrer` and noindex. An error callback still returns 307
  to login with `no-referrer`; the map fix did not weaken those HTTP policies.
- Supabase health returns 200 and `ok: true` for Production
  `eywzwkfeghbhwtsnjuti`, with API indexing exclusion.
- Production robots allows public crawling and the sitemap retains exactly
  homepage, directory and support. Unchanged detailed checkpoint 4 SEO evidence
  is reused rather than running its full acceptance again.

The public verification fetched only MyRealHub routes/static scripts. It made
no OpenStreetMap/geocoder request, used no account and did not observe the
owner's browser. The owner subsequently reported: **the map now appears in
Edge without the warning**. This completes the real login-to-Search map
display recheck. The prior isolated Chromium/Edge regression and its
referrer/privacy probes remain the automated behavior evidence.

Ignored reports: `production-map-83e5455-release.json`,
`production-map-83e5455-http.json` and the read-only runner under
`audit-artifacts/r11/checkpoint5/`. Only the readiness plan and this record have
pending documentation updates. No extra commit/deployment is needed to
continue; routine notes wait for the next required implementation commit.

## Sixth manual check — Narrator address suggestions and location feedback

1. Open the live Search providers page in Edge and enable Narrator with
   Windows+Ctrl+Enter.
2. Tab to **Address or postal code** and enter `Toronto, Ontario`. Pause for
   suggestions. Use Down/Up arrows and confirm the highlighted suggestion is
   spoken. This is one normal public-city lookup, not a private address.
3. Press Escape to dismiss suggestions. Tab away, then Shift+Tab back to the
   address field to reopen them. Use Down and Enter to select a suggestion.
4. Confirm the selected address remains in the field, its map pin appears and
   Narrator announces **Matched to [service area]**. Confirm Tab can leave the
   field and continue to the next control.
5. Stop Narrator with Windows+Ctrl+Enter. Report any silent suggestion/status,
   failure to dismiss/reopen/select or keyboard trap.

If the arrow keys read the page instead of moving through the suggestions,
use Caps Lock+Space to turn Scan mode off while interacting with the field.
The earlier Microsoft Scan mode reference explains this toggle.

**Result: passed, owner reported.** The owner could select an address suggestion,
Narrator announced the matched service area and Tab moved to the next control.
This records the real combobox/status interaction in the stated scope. The
existing automated mock-geocoder and provider-search tests are reused rather
than repeated as new backend acceptance.

## Seventh manual check — existing-account Settings and Messages keyboard access

Use the existing customer account that already has a conversation. Leave
Narrator off for this visual keyboard-focus check and sign in normally; the
previously completed login/password/role tests are not being repeated.

1. After login, use Tab and Enter to open Settings. Use Tab/Shift+Tab through
   the settings section links, Display name, Email, Biography and Save account
   details. Confirm focus remains visible, the focused control scrolls into
   view and backward navigation remains usable. Leave the saved values unchanged.
2. Use keyboard navigation to return to the dashboard and open Messages.
   Tab to an existing conversation and press Enter to select it.
3. Confirm the conversation opens. Reach Reply and Send message using Tab,
   then Shift+Tab back. Preserve any existing draft and leave the message unsent.
4. Report any control that required the mouse, lost focus, was hidden by a
   sticky header or trapped keyboard navigation.

**Result: passed, owner reported.** The owner navigated Settings and Messages
using the keyboard. Focus stayed visible, controls were not hidden behind the
header and navigation did not get stuck. This records existing-account keyboard
usability, without repeating the earlier data-save/message-send tests.

## Unexecuted Firefox procedure — retained for reference

The owner subsequently instructed us to stop checking each additional browser.
The following proposed procedure was not executed and is not a remaining
required R11 step under the revised testing scope.

Use actual Firefox on the computer. If it is not already available, the owner
can install it from the
[official download](https://www.mozilla.org/en-US/firefox/new/). Installation
was not performed by the assistant. The public check needs no new account,
service credential or deployment.

1. In Firefox, open a Private Window with Ctrl+Shift+P and visit
   `https://myrealhub.ca/login`.
2. Click the site's Search link and confirm the map displays without the
   OpenStreetMap policy warning. This covers the formerly failing navigation
   path in a different browser engine.
3. Select an address suggestion for `Toronto, Ontario` and enter
   `home inspector` in Keyword. Confirm the pin and service area appear.
4. Select Search providers. Confirm the address and keyword remain, and the
   page controls/layout remain usable. Zero providers is expected while
   launch test listings remain hidden.
5. Report the outcome and Firefox version from Menu > Help > About Firefox.

Mozilla's [Private Browsing guide](https://support.mozilla.org/en-US/kb/private-browsing-use-firefox-without-history)
and [version guide](https://support.mozilla.org/en-US/kb/find-what-version-firefox-you-are-using)
describe the browser controls.

**Result: not run, owner scope decision.** Neither Firefox public-page nor
existing-account session/inbox acceptance was recorded.

**Checkpoint 5 is complete under the revised coverage. R11 application work is
complete; the documentation/Git handoff remains.** Additional browser/device
and VoiceOver coverage stays explicitly unverified and can be revisited if
the owner requests it or a reported issue makes it relevant.

The skip-link expectation follows the W3C WAI
[skip-link check](https://www.w3.org/WAI/test-evaluate/easy-checks/skip-link/).
For the Windows screen-reader step, use Microsoft's
[Narrator guide](https://support.microsoft.com/en-us/accessibility/windows/narrator/chapter-1-introducing-narrator).
These are practical acceptance checks, not a complete accessibility conformance
audit. The final R11 notes must be committed/synced on the R11 branch before
its normal merge/branch handoff. No documentation-only redeployment is needed.
