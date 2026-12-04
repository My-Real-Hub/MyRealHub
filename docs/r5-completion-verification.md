# R5 completion and deployed verification

December 3, 2026 (America/Toronto). Branch:
`MYR-52-R5-Email-Delivery-and-Notification-Security`.

**R5 application, database and deployed email verification are complete.** Runtime
commit `fe8217b9d2b1fabb8053cbb430047f38e6915b62` is committed/pushed and Ready in
Production at `https://myrealhub.ca`. The final verification notes still need the
owner's Git handoff. No runtime source changes were made after the passing build
and live acceptance checks.

## Deliverables and evidence

| Deliverable | Verified result |
| --- | --- |
| SMTP and sender domain | Resend domain verified with the supplied GoDaddy DKIM TXT and two CNAME records. Separate domain-restricted sending credentials configure Auth and application SMTP on port 465 with TLS. Real messages arrived through both paths. |
| Server-only credentials | Application SMTP password is a Production-only Vercel Secret. The service-role key remains a server Secret. No new secret uses a client prefix; values were entered privately. Source boundaries and the prior 28-file client canary scan passed. Subsequent changes affected form behavior and copy; server email modules stayed unchanged. |
| Deployed email URLs | Auth Site URL and application URL settings use `https://myrealhub.ca`. Both exact production callback entries are present alongside four approved local entries. The owner followed real recovery and inquiry links to the intended live pages. |
| Private notification addresses | Existing owner/authorized-admin RLS access remains. Anonymous, unrelated and missing-profile access and forged recipients were covered by isolated SQL/API/action checks. Verification queries returned fingerprints/metadata rather than private recipients or message bodies. |
| Verified email synchronization | The first confirmation left canonical identity and application/public/notification emails unchanged. The second changed Auth and the existing profile together, preserved account ID/role and other account fields, advanced the settings version once, and staged the active listing's contact update for moderation. Private notification email stayed independently selected. |
| Trusted delivery acknowledgements | Anonymous and authenticated clients, including application administrators, cannot execute the acknowledgement function. The service-role invoker records results. Live relay and alert inquiries have `sent` plus acceptance timestamps; disabled alerts have `not_requested` without one. |
| Successful and failed-delivery tests | Passing transport/action tests cover the intended recipient's actual acceptance, malformed/rejected results, SMTP exceptions, missing recipients/credentials, generic private diagnostics, failed acknowledgements and accurate saved-inquiry feedback. Failures were simulated in isolated tests; production credentials were not intentionally broken. |

The detailed implementation evidence is in
[checkpoint 2](r5-checkpoint-2-verification.md),
[checkpoint 3](r5-checkpoint-3-verification.md),
[checkpoint 4](r5-checkpoint-4-setup.md) and the
[settings refresh verification](r5-settings-refresh-verification.md).

## Owner-operated deployed workflows

| Workflow | Outcome |
| --- | --- |
| Callback routes with no token | Both routes redirected safely to login with the expected email-link warning. |
| Password reset | Real email received; link opened the production reset form; saving returned to login; old password was rejected and new password worked. |
| Inquiry email relay | Website confirmed the relay; real email arrived; read-only hosted check confirmed the saved conversation and trusted `sent` result; provider email link opened the correct inquiry. |
| In-app inquiry email alert | Real alert arrived from the expected platform sender; saved inquiry used `in_app` with acknowledged `sent`; email link opened the new provider-inbox conversation. |
| Email alerts disabled | Owner reported no email; inquiry remained saved with `not_requested`, no acceptance timestamp and no delivery error. |
| Inquiry preferences save | The original checkbox reset bug was reproduced and fixed. Repeated saves, validation/error behavior, refresh timing and other drafts passed offline checks. Owner confirmed immediate on/off persistence in Production. |
| Verified provider email change | Both original and new inbox confirmations were completed one at a time. The account retained the old email after the first confirmation. After the second, the new alias appeared, its login worked and the old address was rejected using the same password. |

The provider's confirmed login now uses the chosen alias. Its published contact
email remains approved content; the proposed contact update is a private draft
requiring owner submission and administrator approval. The original private
notification destination remains saved. No account was recreated or granted a
new role during the email change.

## Automated and final configuration checks

- Latest isolated SQL verification: 746 assertions across 13 suites, including
  the unchanged original 32 security assertions.
- Real isolated Auth/email checks: 26; delivery-security API checks: 12.
- Latest runtime build: ESLint, TypeScript, 219 unit/action tests and production
  build passed. All 22 offline React component checks passed, including seven
  regressions for inquiry preference saves. Fixtures blocked network access.
- Final hosted readback: 41 migrations, latest `20261202030000`; reviewed email
  synchronization bodies/grants; three enabled guard/sync triggers; direct client
  profile-email UPDATE denied; notification RLS and anonymous SELECT denial intact;
  acknowledgement execution restricted to the trusted invoker.
- Hosted SMTP fields, canonical Site URL, six callback entries and all three Auth
  templates match expected configuration. Confirmation and secure email change
  remain enabled. Configured Auth email-send allowance is 30/hour; provider plan
  quotas are separate.
- Vercel metadata confirms the expected Secret/Config scopes and the live tested
  commit, deployment `dpl_3pxDimsYXRjkcx2iNBJvC4CLnT5F`. Secret values were not
  decrypted through Vercel, logged or committed.

Ignored local evidence is under `audit-artifacts/r5/`, including the staged email
snapshots, final permission/configuration readback and owner test results.

## Explicit deferrals and Git handoff

The owner requested skipping further junk-folder investigation after receiving
the test email. Delivery is verified; inbox placement is not guaranteed or claimed
as fixed. The deployed password-reset notice tells users to check junk/spam.

The separate R2 fresh-account signup/resend/consumed-confirmation manual retest
remains deferred at the owner's request and is not marked passed by R5. Its
isolated tests passed earlier. This remaining R2 item still belongs in release
readiness; R5 completion does not certify every other R task or public launch.

Commit/sync these final documentation changes on the current R5 branch before
handoff. Application code and external setup are already deployed and verified.
R6 implementation must wait until its intended branch is named and verified;
preserve this work during that transition. No R6 work or branch switch occurred.
