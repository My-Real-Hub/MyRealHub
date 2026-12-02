# R2–R4 cleanup verification

November 26, 2026 (America/Toronto). Branch `r2-r4-cleanup` was verified clean
before implementation. R5 has not started. Changes have not been committed by
this work.

## Current status and owner decisions

| Task | Status |
| --- | --- |
| R1 | Original security assertions still pass; existing function definitions/grants and RLS policies were unchanged by deployment. |
| R2 | Configuration reviewed and callbacks corrected. Unconfirmed-login denial, resend delivery and normal customer login passed manually. A resent-link callback defect was reproduced and fixed; the fresh-account manual retest is deferred by the owner until after cleanup. |
| R3 | Complete under the owner-confirmed current requirements: provider tools immediately, listing publication after administrator approval. |
| R4 | Complete. Automated/deployment checks and owner-operated personal-profile conflict, retained-input, reload and fresh-save checks passed, extending the previously completed listing work. |

The owner chose to keep `http://localhost:3000` as the hosted primary Site URL
until deployment and continue manual browser acceptance. The optional
credential-based `tests/e2e/roles.spec.ts` suite was not run or counted as passing.
Earlier owner-confirmed role login, dashboard, refresh and logout checks remain
the browser evidence. See [current R3 requirements](r3-provider-onboarding-requirements.md).

## R2 configuration and Auth verification

Read-only Management API review confirmed that signup and email/password Auth
are enabled, email confirmation is required and anonymous sign-in is disabled.
Custom SMTP is not configured; the built-in rate limit is two emails per hour.
Auth SMTP remains R5 work.

The primary URL was `http://localhost:3000` and the additional allowlist was empty.
Only the following callback entries were added to hosted configuration:

```
http://localhost:3000/auth/callback
http://localhost:3000/auth/callback?next=**
http://127.0.0.1:3001/auth/callback
http://127.0.0.1:3001/auth/callback?next=**
```

The query patterns retain fixed callback routes/origins while accepting the
app's safe return paths. Readback confirmed these entries, the unchanged Site
URL and no changes to other authentication settings. Local `supabase/config.toml`
now requires confirmation and contains the same callbacks instead of the former
HTTPS loopback entry. Local configuration does not automatically update hosted
settings.

At the November 26 review, both hosted confirmation and recovery templates used
`{{ .ConfirmationURL }}`. On December 1 the confirmation template was replaced
with the tested token-hash template described below. The recovery template was
preserved for its existing same-browser PKCE workflow; cross-browser token-hash
password recovery is not claimed. The production Site URL/callback must be
configured when a deployed application exists.

`scripts/test-local-auth.mjs` uses real disposable local Auth and Mailpit, with
no owner credentials or browser access. It never follows redirects into app
pages and removes its temporary account afterward. Nine checks passed: signup
without an unconfirmed session; denied login before confirmation; a second email
after resend; successful verification/login with the resent link; rejection of
the consumed link; correct profile creation and exact text revision; actual HTTP
409 on a stale personal save; preservation of profile/Auth display name; and a
second save using the returned revision. These do not prove hosted inbox delivery.

## R4 personal-profile integrity

Migration `20261126150000_protect_account_settings_from_stale_saves.sql` adds
`profiles.settings_revision`, independent of listing versions and role changes.
A trigger also invalidates open forms after trusted/legacy personal-field writes.

`save_account_profile` derives the caller from verified Auth identity, requires
an existing customer/provider profile, locks Auth then the profile and compares
the loaded revision. It accepts no target account ID, email or role. It validates
fields/image ownership and saves personal data and Auth display-name metadata
in one transaction. Stale saves return final `PT409` conflicts. Rejected or
failed operations preserve data and version. Anonymous/unconfirmed/banned
identities, missing profiles and administrator self-service calls are denied;
version-column writes and direct trigger execution remain protected.

The form pins its loaded version, adopts only its own successful save's version,
preserves typed values and focuses/scrolls conflict warnings. Validation errors
retain the version. Conflicts or uncertain saves require reload. An email-change
request occurs only after the profile save succeeds. If it fails, feedback states
that personal details were saved and retains their version for correction.
Eventual confirmed-email synchronization and email delivery remain R5 scope;
no distributed transaction with SMTP is claimed.

## Verification

| Check | Result |
| --- | --- |
| Seed-free disposable migration replay | PASS: 39 migrations |
| SQL suites | PASS: 651 assertions, including the unchanged original 32 security assertions and 34 new account checks |
| Node unit/action tests | PASS: 189; no skips after the December 1 callback fix |
| Real React component fixtures, all network blocked | PASS: 15, including six account-form scenarios |
| Isolated real Auth/API checks | PASS: nine; temporary account/profile removed |
| Real confirmation emails through the actual SSR callback resolver | PASS: eight, covering initial/resent customer/provider links, session cookies and consumed-link denial |
| Independent database-session races | PASS: stale second writer rejected after commit; waiting current writer succeeds after rollback |
| ESLint, TypeScript, production build | PASS |
| Hosted deployment | Exactly one reviewed migration applied; 39 migrations current |
| Existing hosted function definitions/grants, policies and committed account/listing data | Unchanged before/after migration |
| Hosted transaction smoke test | PASS: eight checks; rollback left no data changes |

The hosted smoke covered a successful save, stale denial, preserved current
profile, administrator/missing-identity denial, anonymous function restriction,
protected version column and internal-trigger restrictions. Local logs and
sanitized summaries are in the ignored `audit-artifacts/r2-r4-cleanup/` directory.

## Owner acceptance — December 1, 2026

**Login before confirmation: PASS (owner-operated browser check).** The owner
reported that login was blocked with: “Confirm your email before logging in. Use
Resend confirmation email below if you need another link.” This closes the
previously deferred unconfirmed-login acceptance check.

**Confirmation resend delivery: PASS (owner-operated mailbox check).** After
being asked to request resend once and report whether a second email arrived,
the owner reported: “resend sent a new one.” Delivery of the resent confirmation
email is accepted. That delivery report alone did not verify the link or
dashboard journey; the subsequent callback failure and fix are recorded below.

### Resent-link callback defect and fix

The owner subsequently opened the resent link in the same browser at
`localhost:3000` and saw the failed-verification notice. Another resend reported
success without a new email. A read-only account check showed that Auth had
already confirmed the account and its application profile existed. The owner
then confirmed that normal password login opened the customer dashboard.
**Normal confirmed-account login: PASS. Original resent-link automatic session
journey: FAIL before the fix.**

The installed Auth SDK's `resend()` does not send a PKCE challenge. The original
signup link creates a server-readable authorization code; the standard resent
link instead delivers session data in the browser fragment. A server callback
cannot read that fragment. An isolated reproduction using real Auth, the real
SSR client and the actual callback resolver reproduced both the working initial
link and failing resent link despite successful account confirmation.

`supabase/templates/confirmation.html` now links directly to `/auth/confirm`
with a one-time `token_hash` and `type=signup`. The existing route verifies the
token and sets server-session cookies. The template preserves the original
callback as encoded data; only its validated relative return path is used, with
role restrictions still enforced. Initial confirmation and resend share this
path and no longer require the signup browser's PKCE verifier.

The template and confirmation subject were applied to hosted Supabase and
readback matched the tested source. Supabase also updates its corresponding
Boolean custom-content flags. Other Auth configuration, the primary Site URL,
recovery template and email limit were unchanged. Already delivered emails do
not change. A confirmed account does not need another confirmation email; the
resend response remains intentionally generic.

`scripts/test-confirmation-callback.mjs` now covers initial and resent links for
both customer/provider roles, actual SSR cookies and dashboard destinations,
preserved return paths, verification without the original cookie jar and
consumed-token rejection. Eight checks passed. The nine isolated Auth/API checks
also passed with the new template, as did 189 unit/action tests, lint, TypeScript
and the production build. Temporary accounts, profiles and captured emails were
removed. No owner browser automation or hosted test-account creation was used.

**Owner deferral:** the owner requested saving the fresh-account email retest
for after cleanup because no unused email address is currently available. Keep
it deferred, not passed. Existing confirmed accounts must not be deleted or
reset to unconfirmed to manufacture a test without a separate owner instruction.

### Personal Account Settings conflict check

**Stale-save rejection/warning: PASS (owner-operated browser check).** After
being instructed to save personal Biography in tab A and then submit the stale
form in tab B, the owner reported “I get the warning” and attached a screenshot
showing: “Your account details changed after you opened this form. Copy any edits
you want to keep, then reload and review the latest details before saving again.”
The screenshot verifies the conflict warning. Asked to confirm that tab B still
contained `Tab B check` before refreshing and then showed `Tab A check` after
reload, the owner replied “yes it does.” **Unsaved-text retention and preservation
of tab A's saved value: PASS (owner confirmation).**

Asked to change Biography in the reloaded tab B to `Tab B check`, save account
details without a conflict and reload to verify persistence, the owner replied
“Yep works as intended.” **Fresh save after reload and persistence: PASS (owner
confirmation).** R4's personal-profile scope extension and all R4 application
acceptance checks are complete. No additional code change was needed for this
acceptance result.

## Remaining owner acceptance, one checkpoint at a time

1. **Deferred until after cleanup at the owner's request:** use an unused,
   owner-controlled account to retest initial confirmation and resent
   confirmation with the corrected template, then sign out and check a consumed
   link fails safely. Observe the hosted email allowance; keep links, tokens and
   passwords out of chat/reports.

R2 remains open for the deferred fresh-account email retest. R4 is complete based
on both automated verification and owner-operated application checks. Production
deployment settings, custom SMTP and trusted-server-only delivery acknowledgments
remain explicit R5/release work.

## Git handoff

The completed cleanup application work remains uncommitted on `r2-r4-cleanup`.
Committing and integrating that branch are separate from the verified R4 result.
Preserve these changes during the handoff; before R5 implementation, name and
verify the intended R5 branch. No R5 implementation or branch switch occurred
during this acceptance check.

## Reproducing isolated checks

Use a disposable workdir with project ID `myrealhub-r2-r4-cleanup-20261126`, API
port 55421, database port 55422, Mailpit port 55424, confirmation enabled and seed
disabled. Copy/replay current migrations and tests there, then run:

```
supabase test db --local --workdir <disposable-workdir>
node scripts/test-local-auth.mjs <disposable-workdir>
node scripts/test-confirmation-callback.mjs <disposable-workdir>
node scripts/test-account-settings-race.mjs
npm test
npm run test:components
```

The integration scripts refuse hosted targets. The race script uses only its
exact disposable container; Mailpit captures emails locally.

For the fixed callback suite, copy `supabase/templates/confirmation.html` and
its configuration into the disposable workdir. A higher email allowance may be
used only in that isolated Mailpit environment for the multi-account suite;
the hosted two-email hourly limit was not raised. `--legacy` on the callback
script is diagnostic-only and expects the former default confirmation template.
