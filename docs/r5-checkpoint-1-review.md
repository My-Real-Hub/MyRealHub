# R5 checkpoint 1: email setup and address ownership

Reviewed December 1, 2026 (America/Toronto). Branch
`MYR-52-R5-Email-Delivery-and-Notification-Security`, verified clean at start;
HEAD `da44a38` includes the merged R2–R4 cleanup. R4 application verification is
complete. R2's fresh-account email retest remains deferred at the owner's request.

**Status: checkpoint 1 complete; the owner selected Resend.** This
checkpoint reviewed source, environment-variable presence, public DNS and hosted
Supabase metadata. It did not change application code, DNS, SMTP, Auth settings,
accounts or database records, deploy the app or send email. Review documentation
and sanitized local evidence are the only files written.

## Deployment and external services

The owner confirmed `https://myrealhub.ca` is the current deployed application and
reported no existing email service. DNS lookup found:

| Item | Observation |
| --- | --- |
| Authoritative nameservers | `ns63.domaincontrol.com`, `ns64.domaincontrol.com` — GoDaddy DNS |
| Root A record | `76.76.21.21` |
| `www` CNAME | `cname.vercel-dns-0.com` — Vercel routing |
| Root MX records | No records returned |
| Root SPF TXT record | No record returned |
| DMARC | Policy `p=quarantine` found; reporting addresses were not recorded |
| Sender-domain verification / DKIM | Not established; the selected service must supply its required records |

Nameservers identify the DNS service, not account access or the domain's
registrar. The DNS account owner/access still needs confirmation. Missing root
MX/SPF records do not determine whether a future sending subdomain will work;
verification must use the exact sender domain and records supplied by the email
provider. Preserve the existing DMARC policy while adding verified sending.

The deployed URL is owner-confirmed. The deployed commit and Vercel environment
variables were not inspected. No Vercel CLI/project binding or relevant hosting
connector was found here; deployed verification remains a later checkpoint.
No owner browser session or application HTML was accessed.

## Two email delivery paths

| Path | Current state | Required setup |
| --- | --- | --- |
| Supabase Auth: confirmation, resend, recovery and account-email changes | No custom SMTP host or sender configured; hosted email limit is 2/hour | Configure verified SMTP in Supabase Auth and review its limits/templates |
| Next.js: provider inquiry relay and optional inquiry notifications | Nodemailer transport exists; local SMTP and trusted-server key are absent | Configure server-only credentials in the app deployment and local test environment as needed |

The local presence check found no configured `SMTP_HOST`, `SMTP_PORT`,
`SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM`, `SUPABASE_SERVICE_ROLE_KEY`,
`APP_BASE_URL` or `NEXT_PUBLIC_SITE_URL`. This does not establish which variables
exist in Vercel. Secret values were not printed or stored in the review evidence.

Live Supabase review confirmed:

- Primary Site URL remains `http://localhost:3000`, as requested for prior testing.
- Redirect entries cover local ports 3000/3001 only; production callback entries
  will need adding when the deployed callback is verified.
- Email confirmation and secure email change are enabled. Email changes require
  the configured confirmations before Auth replaces the login address.
- The signup confirmation template matches the tested repository token-hash
  template. Recovery still uses `{{ .ConfirmationURL }}`.
- The app's inquiry-link helper can fall back to localhost when no base URL is
  set. Production configuration must use `https://myrealhub.ca` and fail clearly
  when required configuration is invalid or missing.

Changing local `SMTP_*` values does not configure Supabase Auth. The two systems
must be configured and tested separately even if they use the same service.

## Address ownership and synchronization rules

| Address | Purpose / access | Rule to retain or implement |
| --- | --- | --- |
| `auth.users.email` | Login identity and recovery | Canonical verified address; pending requests must not replace it early |
| `profiles.email` | Private account identity | Mirror the confirmed Auth address through trusted operations |
| `provider_profiles.email` | Public business contact | Keep R4's rule: confirmed account-email changes update an unpublished listing or become private draft edits for an active listing; administrator approval governs publication |
| `provider_notification_preferences.notification_email` | Private provider-selected inquiry destination | Keep explicitly selected addresses independent from login changes; owner/authorized administrator and trusted delivery code only |
| Platform sender (`SMTP_FROM` / Auth sender) | MyRealHub sending identity | Use a verified MyRealHub-domain sender, not a customer's/provider's contact address |

R4's public editor already explains that confirmed account-email changes become
listing edits. Personal name, biography and photo remain separate from business
listing fields. Email synchronization must preserve these rules, other staged
edits and current listing visibility.

The inquiry-preferences form may prefill an email from listing/account data when
a private preference is missing. Prefill is not a saved preference or an explicit
instruction to follow account email. The delivery server currently reads the
private preference itself; it must not silently expose or substitute addresses.

Live metadata shows only a profile-creation trigger on `auth.users`, not an
email-update synchronization trigger. The current account save copies the
confirmed address, so email confirmation can leave application data stale until
another save. `authenticated` also retains direct UPDATE permission on
`profiles.email`. The synchronization checkpoint must close that alternate write
path and test both partially completed and fully verified email changes.

## Delivery acknowledgement and privacy findings

The hosted database has 39 migrations. Live access checks show:

- Anonymous clients cannot execute the delivery acknowledgement RPC.
- Authenticated clients and the trusted service role can execute it. Its current
  body permits conversation senders or provider owners to record a result.
- Authenticated clients can supply `email_delivery_status` on INSERT, while
  direct UPDATE of that column is denied. Check and enforce valid server-controlled
  initial states as well as restricting the RPC; revoking the RPC alone is not
  sufficient verification of the whole write boundary.
- Private notification preferences have RLS enabled and no anonymous read grant.
  Existing SELECT policies restrict ordinary clients to the owning provider;
  authorized administrators also have access.

The next checkpoint should restrict delivery results to trusted server operations
and verify every write path. SMTP acceptance, failed delivery and user feedback
must agree. Real inbox receipt will be verified separately. Review error/logging
paths so credentials and private notification addresses are not returned to
unrelated users or written into public feedback.

## Selected provider and proposed sender

The owner selected **Resend** on December 1, 2026. Its documented SMTP transport fits the
existing Nodemailer implementation and it documents a Supabase Auth SMTP setup.
A free plan is available with a published 100-email daily limit, suitable for
setup/testing; launch capacity needs a separate volume check. No account, paid
plan or API key was created during this review.

Proposed sending identity: `MyRealHub <no-reply@myrealhub.ca>`, subject to owner
domain verification and final configuration. This is a sender identity; no incoming mailbox
was created. Prefer separate sending credentials for Supabase Auth and the app
so each can be rotated independently. Enter credentials through the appropriate
secret settings, not chat or committed source.

GoDaddy's hosted domain mailbox plans are paid products. Purchasing one is not
a prerequisite for Resend sending: the existing domain can remain on GoDaddy DNS
while Resend verifies its sending records. An ordinary inbox for human email is
a separate setup decision; no mailbox purchase was made or requested here.

Official references reviewed:

- [Supabase custom SMTP](https://supabase.com/docs/guides/auth/auth-smtp)
- [Nodemailer SMTP transport](https://nodemailer.com/smtp)
- [Resend SMTP](https://resend.com/docs/send-with-smtp)
- [Resend with Supabase SMTP](https://resend.com/docs/send-with-supabase-smtp)
- [Resend pricing](https://resend.com/pricing)
- [GoDaddy domain email plans](https://www.godaddy.com/en-ca/email/professional-business-email)
- [Resend custom-domain email without a paid mailbox](https://resend.com/guides/email/custom-domain-email-without-mailbox)

## Before configuration

The agreed checkpoint order is: (1) setup review and provider choice, (2) delivery
permissions/privacy, (3) verified email synchronization, (4) actual Resend/domain/
SMTP and deployed URL configuration, (5) workflow tests, and (6) deployed inbox
acceptance. Checkpoint 1 did not include creating the Resend account or applying
DNS/SMTP configuration. The owner conditionally authorized moving to checkpoint 2
after this distinction was checked.

1. Resend is selected. Verify the sender domain and finalize the proposed sending
   identity during configuration; no account or paid subscription exists yet.
2. Confirm access to the GoDaddy DNS account and the Vercel project when those
   setup steps are reached. Do not request passwords or API keys in chat.
3. Complete the delivery-permission and verified-email synchronization work and
   isolated checks before the final deployed/inbox acceptance.

R5 remains open. SMTP/domain setup, deployed callbacks/base URL, trusted-server
delivery controls, verified email synchronization and real inbox acceptance have
not yet been completed by this review.
