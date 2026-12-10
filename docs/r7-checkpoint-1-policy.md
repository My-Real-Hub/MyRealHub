# R7 checkpoint 1: entry points and proposed abuse policy

Status: **checkpoint 1 review complete; policy baseline for implementation**.
Reviewed December 8, 2026 (America/Toronto).
Branch verified: `MYR-54-R7-Rate-Limiting-and-Abuse-Prevention`.
Workspace was clean at entry, based on `8078ca2`, the R6 merge.

This checkpoint reviewed source, hosted database metadata and current provider
documentation. It adds this report and the readiness-plan update. It changes
no application code, migrations, live quotas, Auth configuration, Storage
permissions, email settings or scheduled delivery. The
[checkpoint 2 report](r7-checkpoint-2-verification.md) tracks subsequent
foundation implementation and tests; R7 is not complete.

## Current entry points and enforcement gaps

| Feature | Application path | Database / external entry point | Existing protection and remaining work |
| --- | --- | --- | --- |
| New inquiry / conversation | `app/providers/contact-actions.ts` | `create_inquiry_submission`; initial-message and outbox triggers | Canonical account checks, normalized validation, account-scoped submission UUID and atomic save/outbox. Add quotas after exact replay detection, before new creation. A new inquiry starts the conversation; there is no separate conversation-creation API. |
| Inquiry recovery | `recoverContactRequest` in the same action file | `get_inquiry_submission_receipt` | Keep receipt recovery available after the new-inquiry quota is exhausted. Exact replay returns the existing result without another business charge. HTTP request protection may still apply separately. |
| Conversation message | `app/messages/actions.ts` | `send_contact_request_message(uuid,text)` | Participant and body checks, 2,000-character limit; no durable usage quota or caller submission key. Add message quotas and retry-safe identity for the application send path. Every retained legacy overload must enforce quota or be closed. |
| Alternate message creation | `updateConversationStatus` in the same file | `update_contact_request_conversation_status` | A provider rejection with a note inserts a message. It must share the message budget; changing the status must not provide an unmetered message path. |
| Conversation activity | `openConversation` / status actions | `mark_contact_request_conversation_read` and status RPC | Add bounded activity admission and avoid unnecessary repeated writes. Reading existing messages must not use the new-message budget. |
| Feedback | `app/feedback/actions.ts` | `submit_platform_feedback` | Auth/profile, ownership and text/path checks; no frequency quota. Add atomic quota and a retry identity so uncertain responses do not create another report. |
| Account and listing images | `components/settings/account-settings-form.tsx`; `components/providers/provider-profile-form.tsx` | Browser `storage.upload` into `provider-profile-images` | Owned folder and profile checks; public image bucket, JPEG/PNG/WebP, 5 MiB max per file. Direct Storage writes need the same issuance budget as the form. |
| Feedback screenshot | `components/feedback/feedback-form.tsx` | Browser `storage.upload` into `feedback-screenshots` | Private bucket, owner/admin reads, owned writes, JPEG/PNG/WebP, 5 MiB max. Upload occurs before report submission; abandoned uploads also need a budget. |
| Address / map lookup | `app/api/location/resolve/route.ts`; `lib/location/photon.ts` | Photon autocomplete and reverse endpoints | Public POST, 2 KiB body, validated input, Canada bounds, eight-second upstream timeout; UI debounce is 400 ms. Add shared client and upstream budgets before expensive work. |
| Location-filtered directory | `app/search/page.tsx` | Public listing / service-region reads | Add server request admission for location-filtered searches. Public directory/lookup SELECT authorization remains RLS; this is not a promise to meter every arbitrary public Data API read. |
| Account email and authentication | `components/auth/auth-forms.tsx`; email changes in `app/settings/actions.ts` | Direct Supabase Auth signup, password login, resend, recovery and user-update endpoints | Existing errors mention waiting. Browser-only cooldowns cannot protect direct Auth calls. Verify hosted native limits and bot settings, plus the server-side email-change path. |
| Notification delivery / recovery | R6 worker and administrator email operations | Private outbox, service-only worker RPCs, administrator recovery | One initial job per inquiry, signed one-minute scheduler, bounded retries and reviewed recovery already exist. Add sending budgets that defer jobs without losing inquiries or consuming an SMTP attempt before sending starts. |

Hosted read-only catalog inspection confirmed:

- 47 migrations; latest `20261208010000`.
- Anonymous/authenticated direct table and column INSERT/UPDATE are closed for
  inquiries, conversation messages and feedback; table DELETE is also closed.
- The reviewed public business RPCs are authenticated-only and owned by
  `postgres`. Source review found no shared usage limiter in these paths.
- Both Storage buckets retain their 5 MiB/type restrictions. Their owner/profile
  policies do not implement a frequency or byte quota.
- Dispatch and Cron remain enabled. No inquiry, message or email was created.

Sanitized metadata evidence is under ignored
`audit-artifacts/r7/checkpoint1/catalog-baseline.sql` and `catalog-baseline.json`.

## Proposed starting limits

These are configurable private-beta starting values, **not enabled settings or
measured public-launch capacity**. All applicable rules must pass. Minute,
hour and day below mean rolling 60-second, 3,600-second and 86,400-second windows;
they do not reset at midnight. An account is the verified Auth identity, not an
email address or a browser-provided account ID.

| Operation | Scope | Proposed allowance |
| --- | --- | --- |
| New inquiries | Sending account, across all providers | 3/minute, 10/hour, 30/day |
| Repeated inquiries to one provider | Sending account + provider listing | 2/hour, 5/day; applies even if a new submission UUID is used |
| New inquiries, overall | Application | 100/hour, 500/day |
| New conversation messages, including rejection notes | Sending account, across conversations | 20/minute, 300/hour, 1,000/day |
| Messages to the same conversation | Sending account + canonical provider/customer pair | 10/minute, 100/hour; a new inquiry ID must not create a fresh pair budget |
| New messages, overall | Application | 2,000/hour, 10,000/day |
| Conversation read/status activity | Account; account + canonical pair | 120/minute per account, 30/minute per pair; message-producing changes also use message quotas |
| Conversation activity, overall | Application | 2,000/minute, 50,000/day; checkpoint-2 metadata safety limit |
| New feedback reports | Reporting account | 2/10 minutes, 5/hour, 10/day |
| New feedback, overall | Application | 100/day |
| All new image-upload tickets | Account, combining account photo, listing photo and screenshot | 5/10 minutes, 20/day; reserve 5 MiB per ticket, at most 100 MiB/day |
| Screenshot-upload tickets | Reporting account, within the shared upload allowance | 2/10 minutes, 10/day |
| New upload capacity, overall | Application | 500 MiB/day of reserved capacity |
| Location-filtered directory requests | Trusted client IP | 60/minute, 1,000/hour |
| Location-filtered directory requests, overall | Application | 300/minute, 10,000/day; checkpoint-2 metadata safety limit |
| Location API requests, autocomplete and reverse combined | Trusted client IP; also verified account when present | 60/minute and 1,000/hour per IP; 60/minute and 1,000/day per account |
| Location API requests, overall | Application | 300/minute, 10,000/day |
| Actual upstream geocoder calls | Application, across modes and instances | 4/second, 20/minute, 1,000/day; selected Geoapify free tier, finalized in checkpoint 5 |
| Inquiry-notification SMTP attempts | Application | 20/hour, 50/day, within the existing at-most-one-attempt-per-minute schedule; shares Resend capacity with Auth |
| Inquiry-notification SMTP attempts to a provider | Provider listing, across sending accounts | 10/hour, 25/day |

Initial inquiry messages are part of the inquiry transaction and are not charged
again as independent replies. New messages from customers and providers use
the same messaging protections. Administrators using ordinary customer/provider
features do not receive a blanket quota exemption.

Upload allowances charge ticket issuance, including abandoned tickets, because
the issued capability can still upload. Retrying an identical ticket request
uses the same reservation and immutable path. Reserving the full 5 MiB prevents
a forged claimed file size from bypassing the byte budget.

Sending allowances apply when the worker is about to start SMTP. Exhaustion
keeps the inquiry and notification saved, makes the next eligible time visible,
and does not spend a delivery attempt. Existing retry identity, attempt ceiling
and safe-window rules still apply; waiting must not reset the safe retry window
or silently generate a new email key. Auth email uses Supabase's separate native
limits and the same external SMTP service: these provisional outbox allowances
do not establish a combined provider-wide spending or delivery guarantee.

## Shared enforcement design for checkpoint 2

Use the existing Supabase Postgres database as the authoritative shared store.
Keep policy, accepted-operation usage and upload reservations in the private
application schema. Avoid adding another service for the first implementation.

- Use database time and atomic admission across all applicable scopes/windows.
  A bounded, indexed rolling usage ledger is suitable for the initial traffic.
  Serialize all applicable scopes consistently so concurrent instances cannot
  both spend the final allowance. Checkpoint 2 uses one fixed row per action,
  with consistent action order required for multi-action business transactions.
  Do not implement a check-then-write race or
  describe fixed calendar buckets as rolling limits.
- Quota and successful business writes commit together. Invalid/unauthorized
  operations do not create an inquiry/message/report or spend that business
  allowance. Rejected business admissions do not extend the wait indefinitely.
  Request-attempt budgets are separate from successful-operation quotas.
- Keep canonical role, confirmed/nonanonymous account and ownership checks.
  Derive user identity inside authenticated RPCs. Do not trust caller-selected
  identities, timestamps, limits, costs or arbitrary policy names.
- Block ordinary access to policy/counter tables and private helpers. Public
  business RPCs call the private limiter; they do not expose counter-reset APIs.
  Trusted server-only metering of public location requests must verify the
  actual server role and accept only bounded, whitelisted operations.
- Use a server-secret HMAC of a normalized trusted client IP for network scopes.
  Do not store raw IPs, submitted text, email addresses, location queries or exact
  coordinates in quota usage. Confirm the deployment's proxy trust model; missing
  identity must never fall through to unlimited access.
- Retain limiter events for 48 hours, longer than the largest proposed window,
  with bounded scheduled cleanup and aggregate observations. Retain upload
  reservations at least through every issued capability's lifetime plus a
  safety margin. Never delete limiter usage to make tests pass.
- Operators can change validated private policy values with an audit record.
  Existing usage continues to count after a rule change. An administrator
  configuration UI is not required for the initial configurable implementation.
- If shared enforcement is unavailable, new protected work returns a temporary
  unavailable result rather than proceeding without a limit. Receipt reads and
  recovery of already committed data do not become new writes.

Raw SQL from database owners and server credentials is a trusted administrative
boundary. They must remain inaccessible to clients. Tests must prove that
ordinary direct REST/RPC requests cannot bypass each applicable business rule.
Provider/hosting network defenses still handle traffic before it reaches the
application/database; these quotas do not constitute a volumetric DDoS guarantee.

## Upload design constraints for checkpoint 4

Implemented and verified locally in the
[checkpoint 4 report](r7-checkpoint-4-verification.md). Hosted rollout remains
pending; the following constraints describe the agreed implementation boundary.

Prefer authenticated, quota-controlled server issuance of signed upload tickets
for server-generated, immutable paths, with upsert disabled. Preserve the current
5 MiB size and image-type restrictions and the private screenshot bucket.
Close ordinary unrestricted Storage INSERT/UPDATE/DELETE paths when the new
client flow is deployed, so clients cannot bypass issuance, overwrite a path,
or delete it and reuse an unexpired signed URL.

Treat signed upload URLs as bearer capabilities, not inherently single-use
tokens. Supabase documents a two-hour validity and policy checks at issuance.
Prove fixed bucket/path binding, overwrite prevention, retry behavior and
delete/re-upload handling in real isolated Storage API tests. Cleanup must use
the Storage API and wait out valid capabilities; changing managed Storage
metadata or adding quota-mutating RLS predicates is not the design.
[Storage access](https://supabase.com/docs/guides/storage/security/access-control),
[upload behavior](https://supabase.com/docs/guides/storage/uploads/faq),
[schema rules](https://supabase.com/docs/guides/storage/schema/design).

Existing owned images/screenshots remain readable under their current policies.
Profile/listing saves must verify a new path belongs to the caller and the
appropriate upload purpose. Record a separate safe approach to old/abandoned
objects before deleting anything; no automatic production cleanup is authorized
by this checkpoint.

## Hosted Auth and upstream decisions still to verify

The [checkpoint 5 report](r7-checkpoint-5-verification.md) now records the
read-only hosted Auth review, isolated native tests, Geoapify selection and
Production Secret metadata. Its upstream cap is 4/second, 20/minute and
1,000/day. The owner confirmed Resend Free (100/day, 3,000/month); Auth and
inquiry caps share that allowance and do not guarantee reserved capacity.
Live release verification remains for checkpoint 6. The following paragraphs
preserve the checkpoint-1 baseline and questions that led to that review.

The local config enables confirmations, disables anonymous sign-ins, sets
`auth.email.max_frequency="1s"`, includes local Auth rate-limit defaults, and
leaves CAPTCHA commented out. The application does not pass CAPTCHA tokens.
These facts do **not** prove the hosted project has the same settings.

In checkpoint 5, inspect hosted Auth Rate Limits and Bot/Abuse settings without
reading or printing SMTP/CAPTCHA secrets. Recommend a 60-second repeat-email
cooldown. Finalize the project-wide Auth email cap against the actual Resend
allowance and capacity reserved for inquiry notifications/retries. Verify native
signup, login/token, confirmation resend, recovery and email-change behavior,
including direct Auth requests. Preserve functioning session refresh and recovery.

If enabling supported CAPTCHA for public launch, deploy the client token flow
and test it with hosted enforcement together; enabling only the dashboard toggle
would break legitimate forms. Native email/IP limits remain necessary for
endpoints not covered by a challenge. Server-side email changes also require a
check of which IP Supabase sees; do not assume browser IP forwarding works with
the existing API-key type.
[Auth rate limits](https://supabase.com/docs/guides/auth/rate-limits),
[CAPTCHA](https://supabase.com/docs/guides/auth/auth-captcha).

Source defaults to `https://photon.komoot.io`. The Vercel metadata review returned
13 visible variable definitions and no `GEOCODER_*` override; no value was
decrypted. Confirm the actual deployed endpoint before release. Photon identifies
that public endpoint as a demo for very occasional searches and offers no
availability guarantee. The provisional upstream quota is our own budget,
not a provider-approved allocation. Select/verify a suitable production endpoint
and its capacity before claiming readiness for regular public traffic.
[Photon policy](https://github.com/komoot/photon#demo-server).

Preserve the UI promise that exact search locations are not saved/shared.
Do not add persistent address/coordinate caching as an implicit part of R7.
Client debounce remains a convenience. Network identity uses only a verified
platform/proxy boundary, as described in
[Vercel request headers](https://vercel.com/docs/headers/request-headers#x-forwarded-for).

## User feedback and verification requirements

Use a structured rate-limit result with a safe action label and retry-after
seconds. HTTP APIs return 429 with `Retry-After`; forms display a message such
as “You have sent several inquiries. Try again in 8 minutes.” Preserve the
draft and submission key, focus the message, and allow retry when eligible.
Do not disclose other accounts' usage or destinations. Shared-store failure
uses an unavailable response, not a fabricated wait or a success acknowledgement.

| Verification | Required result before closing R7 |
| --- | --- |
| Concurrent final allowance | Two independent application processes sharing one isolated DB admit exactly the configured amount. |
| Direct Supabase calls | Raw table writes remain denied; every current/legacy creation RPC enforces the same quota. Caller identity/cost/window spoofing cannot move the charge. |
| Inquiry replay and loss | At the limit, the same UUID/payload still returns the saved receipt; a new UUID is limited. Inquiry/message/job counts remain correct after interruption. |
| Message and feedback retries | Stable operation replay recovers one result without another quota charge. Altered payload under the same key conflicts. Rejection notes share the message budget. |
| Upload bypass matrix | Direct upload, upsert, signed-ticket replay, changed bucket/path, copy/move and delete/re-upload cannot create unbudgeted objects; screenshot privacy remains intact. |
| Location / network identity | Anonymous and authenticated paths share global budgets; spoofed headers/body IDs do not bypass them. Blocked requests make zero upstream calls, including across processes. |
| Wait and outages | Rolling-window boundary, cost units, rule changes, exact retry guidance, quota-store failure, bounded cleanup and draft preservation are exercised. |
| Email deferral | Budget exhaustion preserves the inquiry/job, records a next eligible time, and does not begin SMTP or use an attempt. Later processing and existing R6 idempotency/retry rules still work. |
| Auth | Actual hosted settings are recorded, direct calls are protected, and legitimate signup/resend/recovery/login/session flows work. Bulk abuse tests use isolation, not real inbox flooding. |
| Production | Reviewed migrations/deployment/configuration and owner-operated smoke checks pass; no isolated test limit or test account is left live. |

No new abuse-prevention test is marked passed in checkpoint 1. Baseline checks
are source/catalog review and documentation consistency only. The separate
deferred R2 fresh-signup/resend retest remains recorded as deferred.

Checkpoint 2 was subsequently authorized and its foundation passed in isolation.
Feature integration and hosted changes follow their own later checkpoints.
