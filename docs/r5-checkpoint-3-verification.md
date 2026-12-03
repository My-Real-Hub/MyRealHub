# R5 checkpoint 3: verified account email synchronization

December 1, 2026 (America/Toronto). Work stayed on the verified branch
`MYR-52-R5-Email-Delivery-and-Notification-Security`. Checkpoints 1–2's
uncommitted changes were preserved.

**Result: checkpoint 3 implementation and verification complete.** The database
migration and Auth email-change template are applied to the linked project. The
updated application is built and running locally; its hosted frontend deployment
and real inbox acceptance remain outstanding. **R5 as a whole is not complete.**
No Resend account, sender DNS, SMTP credentials or production URL change was made
in this checkpoint, and no email was sent to a real inbox.

## Identity and contact ownership

Migration `20261202030000_sync_confirmed_account_email.sql` makes the confirmed
Auth user record authoritative. An Auth email update automatically synchronizes
the existing application profile in the same transaction, without requiring a
later Settings save. A pending `email_change`, an unconfirmed Auth record or
editable user metadata cannot supply a verified identity. Anonymous and deleted
Auth identities are excluded; missing profiles are not recreated or assigned
roles. Existing account IDs, roles and other personal fields are preserved.

Client column permission to update `profiles.email` is revoked. A profile trigger
also rejects mismatched or unconfirmed assignments, including trusted writes.
Both new trigger functions use postgres ownership and an empty search path, with
no public, anonymous, authenticated or service-role execution grant. Auth's own
trigger invocation works without exposing a callable synchronization RPC.

The existing R4 contact synchronization and moderation rules remain in force:

| Record | After the required Auth email confirmations |
| --- | --- |
| Auth user | Holds the new canonical verified address |
| Personal application profile | Follows that address automatically; settings version advances |
| Unpublished or inactive provider listing | Contact email follows the confirmed address; status does not activate |
| Active provider listing | Approved public contact and publication remain intact; new contact becomes a private draft |
| Existing proposed listing edits | Other fields and assignments are retained; changed review content becomes a draft requiring owner resubmission |
| Private notification preferences | Remain independently selected; synchronization does not overwrite this destination |

Public name, biography and photo retain their separate ownership. A confirmed
address does not bypass listing review. An administrator must review the new
exact listing revision after the provider submits it; an older review cannot
approve changed content. Email changes also invalidate older personal settings
forms. Repeating the same canonical email does not advance versions again.

An exception in a dependent listing operation rejects the whole Auth/profile
update. The tests verify that no partial email, profile version or draft survives
that failure. Migration backfill repairs only existing confirmed profile identity
mismatches, rather than treating every different public or notification address
as an error. The hosted audit found **zero** such mismatches.

## Confirmation workflow

The real local email-change test reproduced a default-link failure in the
installed Auth client: `updateUser({ email })` creates a PKCE verifier, then saves
the current session through code that removes that verifier. The email could
confirm the address while its subsequent code exchange failed. The fix uses the
existing server token-hash verification endpoint for email-change links, matching
the established signup template approach.

`supabase/templates/email-change.html` is configured in local Supabase and applied
to hosted Auth. It preserves the return destination as data, without following
arbitrary absolute URLs. The callback defaults a completed email change to
Settings, subject to role authorization. The token never appears in the final
destination URL; existing no-store and no-referrer response headers remain.

With secure email change enabled, a successful first confirmation returns no
user/session. The callback reports that the other inbox still needs confirmation
and grants no dashboard access. The final confirmation establishes a real SSR
session. Used or invalid tokens cannot create another session. Failed
email-change links explain how to request a new change from Settings, rather than
offering a signup resend as the remedy.

The Settings action explains that the current address remains in use until the
change is confirmed. If Auth accepts a change immediately under its configured
rules, the action requires a fresh Settings form instead of reusing its earlier
profile version. The hosted secure two-inbox requirement remains enabled.

## Verification

| Check | Result |
| --- | --- |
| Seed-free isolated migration replay | PASS: 41 migrations |
| Full SQL suites | PASS: 746 assertions across 13 suites; 50 new synchronization assertions plus one strengthened existing assertion |
| Original 32 security assertions | PASS; source unchanged |
| Full Node unit/action suite | PASS: 210, including six new Settings/callback checks; no failures or skips |
| Real local Auth and captured email checks | PASS: 26 |
| Prior delivery-security API regression | PASS: 12 |
| ESLint / TypeScript / production build | PASS |
| Hosted migration preview and final history | Exactly the reviewed migration; 41 migrations, final preview up to date |
| Hosted trigger/function bodies, ownership, settings and grants | Match isolated tested controls |
| Hosted rollback-only smoke | PASS: 12; committed data preserved afterward |
| Auth email-change template readback | Matches tested source; no unrelated setting changes |

The 26 real Auth checks cover customers and providers, with both old-address-first
and new-address-first confirmation orders. They verify pending identity/version
retention, first-confirmation feedback without a session, final SSR login and
single synchronization, token replay rejection, a real stale-form HTTP conflict,
old login address rejection, new login address success, and provider publication
and private-notification preservation. Tokens/passwords stayed in memory. The
generated accounts, associated data and captured local messages were removed.

The disposable stack used API port 55521 and database port 55522, project
`myrealhub-r5-email-sync-20261201`. It was stopped after verification, preserving
its disposable volume. No owner account or browser session was used. The owner's
deferred R2 fresh-signup/manual-resend retest remains deferred.

Hosted before/after hashes confirm existing Auth accounts, profiles, listings,
proposed edits, private notification preferences, inquiries and messages did not
change during deployment. Existing policies, table grants, unrelated column
grants, functions and triggers were preserved. The expected identity column
grant changed and the two reviewed functions/triggers were installed. The hosted
smoke changed an existing provider's Auth email only inside a transaction that
rolled back; subsequent hashes confirmed all data was restored. No Auth account
was created, and no real mail was sent.

Auth configuration readback confirmed the email-change template/subject and
their corresponding custom-content flags were the only changes. Signup/recovery
templates, secure email change, redirect allowlist, primary URL and SMTP settings
were preserved. Sanitized evidence is in ignored
`audit-artifacts/r5/checkpoint3/`.

## Deployment and remaining work

The owned preview at `http://localhost:3000` was restarted with the verified build.
The user's VS Code development process was preserved. These files remain
uncommitted on the R5 branch; no commit, push or frontend deployment is claimed.

The current R4 account-settings RPC remains compatible with the new database
guard. Older deployed code that directly assigns `profiles.email` must be
upgraded. Deploy the updated application for the new first-confirmation feedback
and Settings return behavior. The hosted frontend's email workflow still needs
verification after deployment.

Next is checkpoint 4: create/configure Resend, verify sender DNS, set Supabase Auth
SMTP and application server credentials, deploy the updated app and set the
primary website/callback URLs to the verified deployment. The primary URL remains
`http://localhost:3000` until that coordinated change, as previously requested.
Subsequent R5 checkpoints must verify real inbox delivery and complete the
deployed email/security acceptance checks before R5 can be announced complete.

Reproduce with seed disabled and current config, migrations, tests and templates
copied into the dedicated disposable workdir:

```
supabase test db --local --workdir <r5-email-sync-disposable-workdir>
node scripts/test-verified-email-sync.mjs <r5-email-sync-disposable-workdir>
node scripts/test-email-delivery-security.mjs <r5-email-sync-disposable-workdir>
npm run check
```
