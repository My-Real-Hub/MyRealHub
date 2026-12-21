# R11 checkpoint 5 — Manual accessibility and browser/device acceptance

**In progress — December 21, 2026 (Toronto).** Checkpoints 1–4 are complete.
This checkpoint continues on
`MYR-58-R11-Performance-Search-Engine-Optimization-Accessibility-and-Browser-Compatibility`.
The approved live application is `5972c55`; the prior checkpoint's two pending
documentation updates are preserved. The manual checks below found a map
referrer bug after login-page navigation. Its fix and regression are verified
locally and now need the owner's commit/sync, CI and Production release before
the live Edge recheck. No migration or service credential is needed.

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

## Environment and remaining acceptance

The owner will perform the manual browser/account interactions and report each
result. Browser automation/login access is not required. Initial checks use
`https://myrealhub.ca` in a fresh private window with no account or submission.
Windows Chrome and Edge were found in their installed locations. Firefox was
not found in the standard Program Files locations; no claim is made about other
install locations, and no browser was installed. The owner confirmed access to
an **iPhone or iPad with Safari**; exact model, OS and browser versions remain
to be recorded when the device checks begin.

| Check | Scope | Status |
| --- | --- | --- |
| Desktop keyboard: public navigation | Visible skip link and focus, bypass header navigation, keyboard keyword submission and retained search text | Passed: owner confirmed skip link, visible focus and retained keyword |
| Desktop keyboard: controls | Directory controls and escape routes; login field labels/error recovery/password visibility; relevant existing-account forms/inbox without repeating old saves or moderation tests | Login keyboard/validation passed by owner report; other controls remain pending |
| Desktop 200% zoom | Readable directory text and controls, no overlapping/clipped controls or page-level horizontal scrolling, usable keyboard focus | Passed: owner confirmed readable layout and Tab access to keyword/Search providers |
| Windows screen reader | Edge/Narrator: headings/landmarks, field names and roles, password button state, errors/status announcements and usable reading/focus order | Login controls/errors and directory headings/filters/result feedback passed by owner report; location status remains pending |
| Edge map after login navigation | Actual client transition preserves usable map tiles without exposing private paths/queries | Reproduced and fixed in isolated Chromium/installed Edge; commit/CI/release and live recheck pending |
| Firefox desktop | Actual Firefox navigation, directory/form controls and representative existing-account session/inbox behavior; record browser version | Pending |
| Safari on a real iPhone/iPad | Record model/OS; responsive layout, touch controls, address/keyboard interactions, orientation/zoom and representative existing-account navigation | Available device confirmed; test pending |
| Apple screen reader | Safari/VoiceOver names, reading order, activation and error/status feedback on representative public/form controls | Pending |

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

## Map referrer fix — local verification complete, release pending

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
This is local application verification; the blocked Production Edge transition
still needs a recheck after the changed source is released.

**Required handoff:** commit/sync the reviewed map/test changes and batched R11
verification notes, then verify the new exact-source CI run. Suggested message:
`R11: Fix map tiles after login navigation`. The owner then rebuilds/releases
that source with Production variables. Reopen the login page in Edge, click
Search and confirm the real map displays. No hosted migration/configuration
change is needed. Resume the remaining manual checks afterward.

Existing-account keyboard navigation, location suggestion status feedback,
Firefox, actual Safari/device and VoiceOver checks remain open. Checkpoint 5
and R11 are not complete.

The skip-link expectation follows the W3C WAI
[skip-link check](https://www.w3.org/WAI/test-evaluate/easy-checks/skip-link/).
For the Windows screen-reader step, use Microsoft's
[Narrator guide](https://support.microsoft.com/en-us/accessibility/windows/narrator/chapter-1-introducing-narrator).
These are practical acceptance checks, not a complete accessibility conformance
audit. Checkpoint 5 and R11 remain open until the outstanding results and any
necessary corrections are recorded. Routine notes wait for the next required
commit.
