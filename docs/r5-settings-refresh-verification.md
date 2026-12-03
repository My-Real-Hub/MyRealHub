# R5 settings save refresh verification

December 3, 2026 (America/Toronto). Branch:
`MYR-52-R5-Email-Delivery-and-Notification-Security`.

The owner verified that disabling inbox email alerts saved the inquiry without
sending an email. A read-only hosted check confirmed the new inquiry uses
`in_app`, has a saved conversation message and `not_requested` email status, and
has no SMTP acceptance timestamp or delivery error.

During that test, the inquiry-preferences switch returned to its original visible
position after saving, although refreshing the page showed the saved value.
An offline test of the real React component reproduced this: the submitted
payload correctly omitted the disabled alert, but the resolved form Action reset
the native checkbox to its initial default.

The inquiry-preferences form now cancels that native reset through a DOM event
listener with cleanup. React performs this reset during its commit, when its
synthetic event handlers are disabled. The form keeps its switches, delivery
method and notification email visible after a save, and preserves attempted
values on an error. A successful action also refreshes the current route to fetch
the updated server data. The refresh preserves other settings drafts and the
existing account/listing revision protections.

## Verification

- The original alerts-off regression failed before the fix and passes afterward.
- Seven new offline component checks cover both toggle directions, repeated
  saves, server refreshes arriving before/after the action response, saved
  delivery mode and email, failed saves, and preserving unrelated unsaved edits.
- All 22 component checks pass, including the existing account and provider
  listing forms. The fixtures use `about:blank` with fake actions and route
  refreshes, block all network access, and assert that no requests occurred.
- `npm run check` passes: ESLint, TypeScript, 219 unit/action tests and a production
  build. `git diff --check` also passes.
- The React checklist review confirmed event-listener cleanup, explicit refresh
  on successful saves, preserved client drafts, and no new client data access.

No migration, hosted preference mutation, real email send or application-browser
automation was needed for this fix. The owner's manual tests and read-only
delivery metadata are recorded under ignored `audit-artifacts/r5/checkpoint4/`.

## Deployment handoff

The live deployment remains commit `f023c7c`; this form fix and the previously
requested junk/spam-folder reminder need the owner's commit/sync and a Production
deployment. Then manually verify that the alert switch stays in its saved
position immediately after each save, in both directions, and after a full reload.
R5 is still in progress; verified email-change acceptance and the remaining
handoff are pending. Further junk-folder investigation is skipped at the owner's
request. The deferred R2 fresh-signup/resend retest stays deferred.
