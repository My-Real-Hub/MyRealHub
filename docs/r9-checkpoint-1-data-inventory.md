# R9 checkpoint 1 data and privacy inventory

Date: December 10, 2026 (America/Toronto).

Status: **Checkpoint 1 complete.** The data review and initial owner decisions
are recorded. R9 policy pages, request procedures, retention/cleanup changes,
moderation guidance, sample-listing disposition and professional review remain
for the following checkpoints.

This is the checkpoint 1 baseline inventory. Subsequent
[checkpoint 4 work](r9-checkpoint-4-verification.md) adds locally tested
retention/closure contracts; its live rollout and reviewed policy choices
remain pending. [Checkpoint 5](r9-checkpoint-5-verification.md) subsequently
records accurate public review claims and the locally tested quarantine of
hosted examples and the owner's confirmed test listing; live rollout is pending.

The verified branch is
`MYR-56-R9-Privacy-Terms-Support-and-Data-Lifecycle`, starting clean at `8844abc`
(R8 merge PR #44). This checkpoint reviews source and read-only service metadata;
it changes documentation only. No customer records were exported, edited or
deleted, no files were removed, and no email or deployment was triggered.

## Confirmed operator and contact details

| Item | Owner decision |
| --- | --- |
| Public product name | MyRealHub. The name is not registered yet; do not describe it as an incorporated or registered entity. |
| Public support and privacy contact | MyRealHub. The owner requests brand-only public wording, with no personal names. Final operator-identification requirements remain for professional review. |
| Operating location | Ontario, Canada. The owner requested that the city be omitted. |
| Primary public support/privacy inbox | `myrealhub2026@gmail.com`. |
| Website | `https://myrealhub.ca`. |
| Actual provider review | Review of listing information only. No independent identity, licence or insurance checks. Approval must not imply those checks. |

The owner's latest checkpoint 2 instruction limits public contact information
to MyRealHub and the primary inbox above. Personal names and the secondary
address are omitted. The website link and receipt of a test support message
still need verification in checkpoint 2. The support inbox is part of the
support-data inventory below.

## Completed work carried forward

| Earlier task | Existing work reused by R9 |
| --- | --- |
| R1 | Role checks, private-data permissions, administrator boundaries and removal/disablement of the known-password test administrator. |
| R2 and R3 | Account/profile creation, confirmed authentication and the agreed customer-to-provider onboarding model. The separately deferred fresh-account confirmation/resend check remains an R2 launch item. |
| R4 | Separate account/listing fields, private staged changes, administrator moderation, owner deactivation and transactional/conflict behavior. |
| R5 | Private notification destinations, verified-email synchronization, server-only sending and trusted delivery acknowledgements. |
| R6 | Saved inquiries, durable notification jobs/retries and administrative delivery controls. |
| R7 | Shared quotas, controlled uploads, private feedback screenshots, reporter history/status/replies and separate internal notes. |
| R8 | Stable listing URLs, complete authorized inbox history/search, reliable incoming refresh and preserved drafts. R8 is complete and merged in PR #44. |

The existing verification records establish these controls. Their suites and
owner-operated acceptance checks were not repeated for this inventory.

## Personal data and its copies

| Data | Storage and purpose | Visibility and lifecycle implications |
| --- | --- | --- |
| Account identity and authentication | Supabase Auth; `public.profiles` holds account ID, name, confirmed email, role, optional phone/bio/avatar and timestamps. | Account settings are restricted. Supabase handles authentication credentials/session material. Deletion/export must distinguish account records from copies in other features; passwords and live authentication secrets do not belong in a user export. |
| Public provider listing | `provider_profiles`, language/specialty assignments and service regions contain business/display names, bio, public contact details, website, location/coverage, experience, provider-supplied licence number and photo. | Active listing information is publicly available. Listing approval is a content review, not an independent credential verification. Deactivation hides the listing but does not delete its data or storage objects. |
| Listing proposals and notification settings | `provider_listing_changes` stores proposed listing fields, associations, state and rejection reason. `provider_notification_preferences` stores the private notification email and preferences. | These are distinct from the approved public listing. An export/deletion inventory must include both; private notification email must not be presented as public listing information. |
| Saved providers | `saved_providers` links an account to its shortlist. | Account-private associations; they cascade when the owning profile or referenced provider is deleted. |
| Inquiries and conversations | `contact_requests` and `contact_request_messages` contain the original subject/message, sender name/email/phone, replies, status/read timestamps, and name/email/avatar snapshots. | Participants access their authorized history. Removing an account link does not erase the historical contact snapshots. Provider deletion has a different cascading effect, described below. |
| Notification copies | `app_private.inquiry_email_jobs` stores recipient email, the original message/contact snapshot, and a prepared SMTP envelope/body/headers after preparation. Attempts/recoveries store status and operational identifiers. | The job is private server-managed work. Sent/failed status does not remove the saved snapshot or prepared email. Deletion and retention must cover these copies as well as the visible conversation. |
| Ratings and reviews | `provider_ratings` contains the reviewer/provider IDs, rating, optional review, moderation state and timestamps. | Public visible reviews can display the account's full name, despite the account table being private. Moderator-only views also expose reviewer email. Hiding/removing a review through moderation is not necessarily physical deletion of its database row. |
| Feedback and screenshots | `platform_feedback` contains reporter name/email snapshots, title/body, optional user-entered MyRealHub URL, screenshot path, status, administrator internal notes and a separate user-visible reply. | The reporter can view their own report/reply/screenshot. Internal notes remain separate. Account removal can leave reporter snapshots and screenshot paths. Data-request handling must assess third-party and administrative material rather than exporting the entire moderator record indiscriminately. |
| Images and uploaded files | Account avatars and listing images share the public `provider-profile-images` bucket. Feedback files use private `feedback-screenshots`. Upload reservations bind account, purpose, immutable path, content hash, MIME type and size. | Public image URLs can be accessed by anyone holding the URL; an account photo must not be described as access-controlled merely because account settings are private. Screenshot read links expire, but that expiry does not remove the file. Current uploads send the original image bytes; no metadata-stripping step is implemented. |
| Address and device location | Address text or map coordinates are POSTed to the location endpoint and passed server-side to Geoapify. An explicit Use my current location action requests browser permission and can obtain precise coordinates. | No application address-history table was found. Selected address/coordinates are held in component state; directory region/keyword filters can appear in the page URL. External geocoding, browser location services and hosting logs have separate processing/retention boundaries. Precise location is not automatically inserted into a provider inquiry. |
| Abuse prevention and retry identities | Private quota tables contain account/provider/pair subjects, HMAC network identities, action/cost/timestamp data, operation IDs and fingerprints. Durable conversation/feedback/upload receipts also link to accounts and business records. | These identifiers are security data, not a claim of complete anonymity. The short-lived quota ledger is separate from the durable receipts and file reservations. |
| Browser state | Supabase session cookies and tab-scoped submission/retry identifiers. Draft message/note content is held in component memory. | The app's tab storage stores opaque IDs/state/digests, not uploaded bytes or message text. Browser/session lifetime and service log retention must be described accurately; message refresh retaining a draft does not establish permanent draft storage. |
| Support correspondence | The MyRealHub Gmail inbox will receive support and privacy requests, identities supplied for verification, and responses. | Access, retention, secure export delivery and deletion of support records need procedures outside the application database as well. Do not collect passwords or unnecessary identity documents in routine support. |

No payment-processing, advertising or marketing-analytics SDK was found in the
reviewed app. This does not establish every hosting dashboard option or a future
business model. Fonts are hosted locally. Cookies, network/security processing,
public map requests and transactional email still need disclosure.

## Connected services and processing locations

| Recipient/service | Data flow established in the app | Location or review boundary |
| --- | --- | --- |
| Supabase | Account authentication, database records, uploaded objects and associated service requests. | Read-only project metadata for `eywzwkfeghbhwtsnjuti` reports primary region `us-east-1`. The policy must not promise Canada-only processing. This project-region fact does not establish every backup, log, support or subprocessor location/lifetime. |
| Vercel | Website hosting, server actions, location and email-worker requests, request headers and URLs. | Current Production deployment metadata reports `iad1`. Project metadata returned no complete log-retention or analytics settings; those must be checked before making corresponding public promises. |
| Resend | Supabase authentication emails and application SMTP notifications. Both initial inquiry relay and initial in-app alert templates include the inquiry text and sender contact details. | Receipt in a provider's own mailbox creates another copy. Turning off optional alerts does not remove existing email copies. Account-specific email retention/tracking/subprocessor terms remain for the policy/review pack. |
| Geoapify | Server-to-server address autocomplete and reverse geocoding with search text or coordinates. The code does not add the user's profile/email or raw visitor IP to that request. | Service terms/processing details need inclusion in the review. Photon-named compatibility helpers delegate to Geoapify; they do not establish another live Photon provider. |
| Map tile service | The browser requests map tiles directly; requests reveal network/browser information and the viewed map area. | Source default is `tile.openstreetmap.org`; environment overrides exist. Exact deployed tile-provider configuration and capacity/terms remain R12 work. Preserve the existing attribution/referrer behavior. |
| Google/Gmail and recipient mail services | Support messages in the MyRealHub inbox and mail received by providers/customers. | These copies are outside MyRealHub's database. Vendor settings and independent recipients affect retention and deletion; application deletion cannot be presented as recalling already-delivered messages. |

## Existing retention and cleanup

| Record class | Existing rule | Consequence for R9 |
| --- | --- | --- |
| Abuse quota operations/events | Entries older than 48 hours are eligible for a bounded prune; the inherited job runs every ten minutes with a default maximum of 1,000 operation rows per batch. Associated events cascade. | Preserve this completed R7 work. Eligibility and a working schedule are not an unconditional maximum lifetime during failures/backlogs. |
| Worker dispatch nonce history | Entries older than seven days are pruned when a worker request is accepted. | Request-driven cleanup is not guaranteed to run during inactivity. |
| Email dispatch observation events | Entries older than 14 days are pruned by the dispatcher health function. | Keep this distinct from actual messages, rendered email payloads and attempt/recovery records. |
| Accounts, listings, conversations, feedback and reviews | No general automatic expiry schedule is implemented for these business records. | Set purpose-based retention, request/hold exceptions and an executable procedure in checkpoints 3–4. |
| Notification jobs, prepared emails and related receipts | Durable records preserve reliable retries/history. No general age-based content purge was found. | Define safe final-state retention without destroying active delivery work or duplicate-prevention guarantees. |
| Uploads and reservations | Files are immutable and reference-checked at save time. Replacing a photo, abandoning a form or deleting a database row does not implement Storage object cleanup. | Add reference-aware cleanup under checkpoint 4. Durable reservations/receipts are not part of the 48-hour quota prune. |
| Provider/service logs, backups and support inboxes | Complete account-specific lifetimes were not established by the source review or region metadata. | Verify the actual settings and document backup/log/mailbox handling; avoid a promise of instant erasure from every system. |

## Account deletion and export boundaries

Deleting an Auth account cascades to its application profile. Saved providers,
ratings authored by that profile and an owned provider listing have cascading
foreign keys. Inquiries sent by a deleted customer instead retain their sender
name/email/phone and message content, with `sender_user_id` set to NULL. Message
author links and feedback reporter/reviewer links also use SET NULL, retaining
snapshots or content. Deleting a provider listing cascades to its inquiries,
messages and associated notification jobs. These are materially different
operations; deleting a login is not a complete erasure procedure.

Supabase also documents that owned Storage objects can block deletion of an
Auth user, and existing access tokens do not become invalid merely because
that user was deleted. The execution order must include closing access,
draining signed upload capabilities and handling object ownership before
final erasure; these are requirements for the tested procedure, not an
instruction to delete any current account. See
[Supabase user management](https://supabase.com/docs/guides/auth/managing-user-data)
and its [signed-upload account-deletion guidance](https://supabase.com/kb/troubleshooting/storage-uploads-continue-via-signed-urls-after-account-deletion-6be764).

No account deletion/export request workflow or execution runbook was found.
Checkpoint 3 must establish identity verification, account scope, snapshot and
third-party-data handling, outstanding delivery work, safe execution order and
a minimal completion record. Export/deletion must include both public and
private listing versions, conversation/email copies, feedback, reviews,
security identifiers and relevant uploaded files. It must also account for
copies controlled by recipients or service providers. The exact handling of
shared conversation history and access to administrative material requires the
approved policy and professional review.

## File cleanup boundaries

Use the Storage API for actual objects, not SQL deletion of Storage metadata.
A candidate must be unused across account avatar paths/URLs, public listing
paths/URLs, staged listing fields, message avatar snapshots, feedback screenshot
references and relevant legacy Auth/avatar references. Legacy paths and public
URLs need consideration alongside new reserved paths.

The existing upload capability can remain valid for two hours after signing,
and signing is allowed during the original ten-minute reservation window. A
future cleanup must wait beyond the latest possible capability expiry with an
operational margin, then protect against a concurrent attachment/save. An
expired screenshot viewing link or an unreferenced-looking row alone is not
sufficient evidence that an object can be deleted. Checkpoint 4 will define and
test the grace period, reference checks, batching, error recovery and holds
before any production cleanup.

## Public policy and moderation gaps

Privacy, Terms and public support/contact pages or footer links are not present.
The existing Feedback route requires login to submit, so it cannot be the only
route for locked-out users or privacy requests. Checkpoint 2 will add public
contact information using the confirmed inboxes and explain supported request
channels. Age eligibility, the actual contracting party, policy acknowledgement,
and any future paid service/marketing model need explicit treatment before
final Terms are approved.

Existing administrative actions can review listings, moderate ratings and
manage feedback, including private notes and public replies. A product-level
procedure still needs reporting categories, escalation, reasons/notices,
appeal/correction handling and criteria for removing content. Existing Bug and
Suggestion feedback categories do not by themselves define a dedicated
provider-content reporting process.

The owner confirmed listing-information review only. Displayed licence numbers
are provider-supplied. Review the use of approved/trusted descriptions and add
clear wording about the actual review scope; do not introduce an independent
verification badge without an implemented verification process.

The local seed defines 12 example provider listings, seven initially active.
This is source fixture evidence, not a current count or classification of
Production listings. Checkpoint 5 must identify hosted examples separately from
real providers and owner testing records, then remove or label the intended
records. R1's completed test-administrator cleanup is a separate inherited item.
Do not reseed or delete accounts solely because an ID/name resembles a fixture.

The optional feedback URL currently preserves query strings and fragments after
MyRealHub-origin validation. A later support/privacy change should address
diagnostic URLs containing confirmation/recovery tokens and guide users away
from submitting passwords, credentials or unnecessary third-party information.

## Remaining decisions by checkpoint

2. **Policy pages and support:** finalize the operator/contracting-party wording,
   audience/age and product scope, accessible disclosures and contact links;
   verify receipt at the nominated inbox. No new purchased mailbox is needed
   merely to display the existing contact address.
3. **Data requests:** choose the support-assisted request procedure, identity
   checks, approved handling of shared history/administrative material, timing
   and secure delivery. Define how each request is tracked and completed.
4. **Retention and uploads:** approve a purpose-based schedule, account closure
   behavior, backup/mailbox exceptions, file grace periods and applicable holds;
   implement and test the missing cleanup without repeating R7's quota engine.
5. **Moderation and examples:** define the reporting/escalation procedure,
   accurate provider-review copy and hosted example-listing disposition.
6. **Professional review and release:** provide the actual practices, operator
   facts, drafted policies and procedures to an appropriate reviewer; resolve
   feedback and record review/date/version. Check deployed pages and support/
   data/cleanup workflows. R9 cannot be marked complete merely because policy
   text has been generated or automated checks pass.

## Sources and verification

Application evidence includes the core schema; later conversations, ratings,
feedback, staged listings, private notification settings and confirmed-email
migrations; R6 outbox/worker/operations migrations; and R7 quota/upload/history/
reply migrations. Current usage was traced in `app/uploads/actions.ts`,
`lib/uploads/client.ts`, `lib/feedback/history.ts`, `lib/feedback.ts`,
`lib/email/provider-inquiries.ts`, `lib/abuse/network.ts`,
`lib/location/geocoder.ts`, the provider location/map components and the footer.
Representative source hashes and sanitized region metadata are under ignored
`audit-artifacts/r9/checkpoint1/`. No secrets or customer records are in this
inventory. This documentation-only checkpoint does not require repeating the
application build, SQL suite or manual R1–R8 tests.

The policy should explain actual collection, use, disclosure, choices and
contact routes rather than promise practices the app does not implement.
[OPC guidance on online privacy policies](https://www.priv.gc.ca/en/privacy-topics/privacy-for-businesses/appropriate-handling-of-personal-information/collecting-personal-information-and-consent/02_05_d_56_tips2/)
supports that approach. Retention must be tied to the information's purpose and
applicable requirements; there is no universal period suitable for every
record. See [OPC retention and disposal guidance](https://www.priv.gc.ca/en/privacy-topics/privacy-for-businesses/appropriate-handling-of-personal-information/gd_rd_201406/).

Professional review should address Ontario operations, users/providers in other
Canadian provinces and cross-border processing. The federal/provincial scope
must be assessed for the actual activities, as explained by the
[OPC's federal and provincial law guidance](https://www.priv.gc.ca/en/privacy-topics/privacy-laws-in-canada/the-personal-information-protection-and-electronic-documents-act-pipeda/r_o_p/prov-pipeda/).
The policy/review must include the established U.S. processing location and
service-provider safeguards, following the
[OPC outsourcing guidance](https://www.priv.gc.ca/en/privacy-topics/employers-and-employees/outsourcing/02_05_d_57_os_01/).
