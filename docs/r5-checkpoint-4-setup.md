# R5 checkpoint 4: Resend, SMTP and deployment setup

December 2, 2026 (America/Toronto). Branch verified:
`MYR-52-R5-Email-Delivery-and-Notification-Security`. Earlier R5 work is preserved
and remains uncommitted. **Checkpoint 4 is in progress; R5 is not complete.**

## Current status

- Server configuration is prepared for Resend and validated locally.
- The owner signed into Resend and added `myrealhub.ca` as a sending domain.
- The owner completed GoDaddy DNS setup manually. Resend's supplied configuration
  uses a TXT record at `resend._domainkey` and CNAME records at `rsend` and `send`.
  The final owner-provided Resend screenshot shows **Verified** for all three.
  The earlier missing `send` result was superseded by this successful verification.
- DNS remains with `ns63.domaincontrol.com` and `ns64.domaincontrol.com`. The
  existing website records and `p=quarantine` DMARC policy were preserved during
  the guided additions. The sender setup did not require a new root SPF/MX record
  or enabling inbound mail; use the CNAME records actually supplied by Resend.
- Vercel is installed/connected. Read-only API inspection identified project
  `my-real-hub` in team `myrealhub2026-1861`; its `myrealhub.ca` domain is verified
  and assigned to that project. Environment metadata shows the existing public
  Supabase URL/anon key and a private service-role key entry, scoped to Production
  and Preview. No values were decrypted and no scopes were changed.
- Domain/DNS verification is complete. The owner saved Supabase Auth's Resend
  SMTP settings. Readback confirmed the expected host, port, username, sender
  address/name and a present password; required confirmation and secure email
  change remain enabled. Credential values were not printed or stored.
- The owner saved the application's `SMTP_PASSWORD` in Vercel. Metadata readback
  confirms a Secret scoped to Production only; its value was not decrypted or
  inspected. The seven non-sensitive application settings are also present as
  Production-only Config variables, with values matching the expected Resend
  settings and canonical `https://myrealhub.ca` URLs. Hosted Auth production URLs
  and updated frontend deployment remain pending. No real application email was
  sent by this checkpoint; SMTP authentication and inbox delivery are not yet claimed.
- Read-only deployment inspection identified the live production deployment as
  `dpl_BPXr3cXmtckpKaJgrQZLvqwsDzPV`, built from repository
  `My-Real-Hub/MyRealHub`, ref `1.0.0`, commit
  `2ea4ad57e4d0a469eaac8942ba65763e9e5a7c01`. Vercel uses Node 24.x. The R5
  working tree is still uncommitted on the correct R5 branch at base `da44a38`.
  Its tested source must be saved/pushed before publishing an updated deployment.
  The live build's Git ref alone does not establish the current branch-tracking
  setting, which the connector's project summary does not expose.

The initial Vercel Production metadata inspection found no `SMTP_HOST`,
`SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM`,
`APP_BASE_URL` or `NEXT_PUBLIC_SITE_URL`. The owner has now added the SMTP password
as a Secret and the seven non-sensitive settings as Config, all scoped to
Production. The application key was entered directly in Vercel, not requested in
chat. Presence of the existing Supabase variables does not by itself
verify their values or database authority. Existing Preview/database isolation
remains for the operations/staging review; this step does not broaden any scope.

The initial local production-configuration preflight correctly reported not ready:
website URL, SMTP credentials and the trusted server key are not configured.
Public Supabase configuration is present. This does not inspect the Vercel
environment or establish that a supplied service key has the required authority.
The read-only hosted Auth review before DNS setup also confirmed no custom SMTP credentials, the
existing localhost primary URL, required email confirmation and secure email
change, and signup/email-change templates matching the tested source. No Auth
setting was modified by that review.

## Prepared application behavior

`lib/email/config.ts` is server-only. Outgoing inquiry links use an explicitly
configured website origin. Production/preview runtime settings reject missing
URLs, HTTP, localhost/loopback addresses, embedded credentials, query strings,
fragments and path prefixes. Development may use an explicit local HTTP origin
or the existing localhost default. Invalid server configuration cannot fall back
to a public variable containing another URL. Error messages omit invalid values.

SMTP configuration validates host, port, single sender and TLS settings. Missing
or incomplete remote credentials cannot turn into unauthenticated delivery.
Port 465 uses implicit TLS; other remote connections require STARTTLS. The
transport keeps normal certificate validation, sets TLS 1.2 as its minimum,
bounds connection waits and disables file/URL attachment loading. Unauthenticated
loopback mail capture remains available only outside production/preview.

Existing delivery acceptance checks, generic diagnostics, private recipient
lookup and trusted database acknowledgements remain in place. The local preview
does not acquire real SMTP credentials from example values.

## Setup sequence

1. **Complete:** sign into Resend and add `myrealhub.ca` as a sending domain. Keep
   the agreed sender `MyRealHub <no-reply@myrealhub.ca>`. Use the exact DNS record
   names and complete values supplied by that domain's dashboard.
2. **Complete:** add the supplied DKIM TXT and two sending CNAME records in
   GoDaddy DNS and verify all three in Resend.
   Preserve website routing, existing mail records and the existing DMARC
   policy. Sending-domain verification does not require buying a hosted mailbox
   or enabling Resend inbound mail. Disable click/open tracking for Auth links.
3. Create separate domain-restricted Sending access keys for Supabase Auth and
   application inquiries. The owner completed the Auth key/settings step; the
   application password is now stored as a Production-only Vercel Secret. Enter
   credentials directly into private server/service
   settings; never chat, Git or `NEXT_PUBLIC_*` variables. The owner handles
   account credentials and any agreement acceptance in the service UI.
4. **Settings saved:** configure the two delivery paths separately. Auth fields
   and application configuration now pass readback; credential correctness and
   actual delivery still need end-to-end verification after deployment:

   | Setting | Supabase Auth | Application server |
   | --- | --- | --- |
   | Host | `smtp.resend.com` | `SMTP_HOST=smtp.resend.com` |
   | Port | `465` | `SMTP_PORT=465` |
   | TLS | Implicit TLS | `SMTP_SECURE=true` |
   | User | `resend` | `SMTP_USER=resend` |
   | Password | Dedicated Auth sending key | `SMTP_PASSWORD` with a separate app sending key |
   | Sender | Name `MyRealHub`, email `no-reply@myrealhub.ca` | `SMTP_FROM=MyRealHub <no-reply@myrealhub.ca>` |

   The app also needs its project-specific `SUPABASE_SERVICE_ROLE_KEY` as a server
   secret and `APP_BASE_URL=https://myrealhub.ca`. If retained,
   `NEXT_PUBLIC_SITE_URL` must use the same production origin. Keep the public
   Supabase URL/anon key separate from server credentials. Review Auth/provider
   rate limits when SMTP is configured; do not assume a service quota changed.
5. Deploy the reviewed application to the intended Vercel project, preserving the
   owner's Git handoff. Verify the actual deployed callback through the agreed
   manual-browser workflow before moving hosted Auth's primary Site URL from
   localhost to `https://myrealhub.ca`.
6. Add exact production callback entries, including
   `https://myrealhub.ca/auth/callback` and its required `?next=**` variant, while
   preserving the approved local entries. Add preview/www entries only for
   verified deployments that need them. Apply/read back the repository signup,
   recovery and email-change templates against the deployed callback. Database
   migration history should remain at 41 unless a separately reviewed change is
   needed.

## Verification and handoff

Run `npm run check:email` in the intended server environment. The default command
loads its private environment and prints configuration booleans only; it makes
no SMTP/network request. `npm run check:email -- --verify-smtp` additionally checks
DNS/TCP/TLS/authentication without sending a message. It suppresses raw SMTP
errors and never prints credentials, sender/recipient addresses or invalid URLs.
For production, the check also requires the canonical `https://myrealhub.ca`
website origin. Presence/configuration checks alone do not prove database-role
authority, domain verification, sender acceptance or inbox receipt.

Local verification covers invalid production links; development-only loopback
defaults; authenticated Resend settings; required STARTTLS/certificate validation;
incomplete credentials; malformed ports/hosts/senders; and development-only local
mail capture. A production build is scanned with fake SMTP/service-key canaries
to check that private values do not enter browser JavaScript. The nine new
configuration/transport checks supplement existing email, Auth and action tests.
Results and the safe preflight/DNS baseline are saved under ignored
`audit-artifacts/r5/checkpoint4/`.

| Completed local check | Result |
| --- | --- |
| Full Node unit/action suite | PASS: 219, including nine new configuration/transport checks |
| ESLint / TypeScript / production build | PASS |
| SMTP/service-key canaries in client JavaScript | None found in 28 scanned files |
| Production configuration preflight with current missing credentials | Correctly fails; no SMTP connection or email attempted |
| Hosted Auth SMTP settings readback | PASS: Resend host, port 465, username, sender and credential presence; no secret values recorded |
| Hosted Auth primary URL | Still localhost pending coordinated deployment |
| Application SMTP password metadata | PASS: Vercel Secret, Production only; value not decrypted |
| Application Config variables | PASS: all seven expected values, Production only |
| Live deployment/source inspection | Existing `1.0.0` build identified; R5 source/Git handoff and release still pending |
| Sender-domain verification | PASS: owner-provided Resend screenshot shows all three DNS records verified |

The local preview was restarted with the verified build. No user-owned VS Code
process was stopped. Earlier SQL/security verification is recorded in checkpoints
2–3; this checkpoint did not change database code or rerun those suites.

Checkpoint 4 remains open until the coordinated frontend/URL deployment and SMTP
operation are verified. Real inbox receipt and the full
deployed workflow remain later R5 acceptance work. The owner's deferred R2 fresh
signup/manual-resend retest remains deferred.

Official setup references reviewed December 2:

- [Resend SMTP settings](https://resend.com/docs/send-with-smtp)
- [Resend Supabase SMTP setup](https://resend.com/docs/send-with-supabase-smtp)
- [Resend verified domains](https://resend.com/docs/dashboard/domains/introduction)
- [Resend API key management](https://resend.com/docs/dashboard/api-keys/introduction)
- [Nodemailer SMTP and TLS options](https://nodemailer.com/smtp)
