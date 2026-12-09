# R6 checkpoint 1: inquiry submission and email retry design

December 3, 2026 (America/Toronto). Branch verified clean at start:
`MYR-53-R6-Reliable-Customer-Inquiries-and-Email-Delivery-Retries`.
Base commit `e3669d8` merges R5, including its completion notes.

**Checkpoint 1 review/design is complete. R6 implementation and acceptance remain
open.** This checkpoint wrote this contract and ignored read-only audit evidence.
It did not change runtime code, apply a migration, enable extensions, schedule a
job, create credentials, modify accounts or send email.

## Confirmed baseline

| Item | Observed state |
| --- | --- |
| Inquiry creation | The Server Action directly inserts an inquiry, then waits for inline SMTP delivery. No submission identifier or durable outbox exists. |
| First conversation message | An existing database AFTER INSERT trigger creates it in the inquiry transaction. Reuse this trigger; do not insert a second initial message. |
| Delivery authority | R5 restricts acknowledgements to the trusted service role, protects direct client status writes and keeps notification destinations private. Preserve these boundaries. |
| Supabase | Linked production project verified; PostgreSQL 17.6; 41 migrations, latest `20261202030000`. |
| Scheduler availability | `pg_cron` 1.6.4 and `pg_net` 0.20.4 are available but not installed. No cron catalog or HTTP dispatcher exists yet. |
| Signing support | Vault 0.3.1 and pgcrypto 1.3 are installed; `extensions.hmac` is available. Anonymous and authenticated roles cannot SELECT the Vault secret view. Secret values were not read. |
| Data API schemas | Only `public` and `graphql_public` are exposed. `net`, `vault` and the proposed `app_private` schema are not exposed. |
| Hosting | The linked Vercel project is Next.js on Node 24.x. The connector does not expose its billing plan; do not assume paid scheduling features. |
| Existing verification | R5 recorded 746 SQL assertions, 219 unit/action tests and 22 offline component checks. No application tests were rerun for this documentation-only checkpoint. |

The selected architecture is a regular, durable Postgres outbox plus a protected
Next.js worker, awakened by Supabase Cron. The HTTP scheduler is a wake-up signal;
the outbox is the authoritative job store. No separate paid queue is selected.
Scheduler activation and actual deployment limits will be checked at rollout.

## 1. Submission contract

Each new inquiry intent has a random UUID `submission_id`, scoped to the
authenticated sender. Enforce `UNIQUE(sender_user_id, submission_id)` in Postgres.
The server derives the sender from verified Auth identity and requires an existing
customer/provider profile with permission to consume services. Anonymous,
missing-profile, administrator and self-contact creation remain denied.

Bind the identifier to the provider and normalized name, contact email, phone,
subject and message. Normalize consistently with existing validation; compute the
binding on the server/database. Browser-supplied identity, recipient, channel,
delivery status or outbox fields never establish authority.

| Situation | Required result |
| --- | --- |
| Same sender, ID and submitted content | Return the original saved inquiry receipt. Create no second inquiry, initial message or notification job. |
| Two concurrent copies | The database uniqueness constraint chooses one creation; both callers recover the same receipt. |
| Database commits but the HTTP response is lost | Retry/recovery with the same ID finds the saved inquiry. No customer resubmission is needed for email work. |
| Same ID with different provider or content | Explicit conflict; do not overwrite the inquiry or silently treat it as the old submission. |
| Different account supplies another sender's ID | Its authenticated identity remains authoritative; reveal no other account's receipt or data. |
| Existing inquiry replay after the provider pauses new inquiries | An authorized sender can recover the existing receipt. Availability checks still apply to genuinely new creation. |
| Deliberate new inquiry | An explicit new intent receives a new UUID, even when the customer intentionally uses identical text. |

Persist the opaque pending ID and saved receipt in tab session storage, scoped to
account and provider. Do not persist contact details or message bodies there.
Keep the same ID across transport failures and reloads. Recover a saved receipt
through an authenticated lookup before inviting another attempt. A successful
receipt remains the current intent until the customer chooses to send another
inquiry; do not rotate IDs automatically on a timeout or email failure.

Initialize the stable ID before enabling Send. Unavailable storage must not
silently weaken this contract. Preserve form edits on unsuccessful saves,
including React's automatic form-reset behavior found in R5. Confirmed saved
inquiries show a receipt and link to the conversation; notification delay does not
produce an inquiry-creation error asking the customer to submit again.

## 2. Atomic persistence and private outbox

Introduce one authenticated creation RPC. In one transaction it validates the
caller, checks/reuses the ID, creates the inquiry and its existing trigger-created
initial message, and creates one initial notification job when email is requested.
Failure to persist required outbox work rolls back the new inquiry transaction.
An existing inquiry replay never creates another message or job.

Keep outbox jobs, attempts and worker-dispatch receipts in `app_private`, with RLS,
explicit restricted grants and no Data API schema exposure. Ordinary clients,
including application administrators, cannot directly insert jobs or report SMTP
outcomes. Public RPC entry points use restricted roles and fixed search paths;
worker RPCs also verify their actual trusted caller.

A job records its inquiry, notification kind, delivery generation, private
recipient snapshot, state, attempt count, next attempt, lease token/expiry,
timestamps and sanitized error code. A generation has one job; at most one live
generation may deliver a given notification. Before the first SMTP attempt,
persist its immutable rendered payload, sender/Reply-To, date, Message-ID and
provider idempotency key. Retries reuse these values across restarts or template
deployments. Never put worker authentication secrets in email headers.

Missing/invalid notification configuration must still leave the inquiry saved.
Represent it as a job needing attention with a sanitized reason and no SMTP send.
When email is disabled, create the inquiry with `not_requested` and no email job.

## 3. Worker and scheduler

Use a private dispatcher scheduled once per minute in Supabase. It calls the
canonical production worker only when durable work appears due or a lease has
expired. Idle ticks stay inside the database; a racing claim can produce a safe
no-op invocation. Begin with one job per invocation,
an explicit 60-second handler ceiling and a 120-second lease. Throughput can be
tuned after measurement without changing the claim protocol.

The worker is a Node POST Route Handler, proposed at
`/api/internal/inquiry-email-worker`. The proxy already excludes API routes, so
the handler must enforce its own authentication and must not depend on browser
cookies. It accepts no caller-selected recipient, inquiry payload or job batch.
Use atomic locked claims with a unique lease token/generation. Finish/failure
updates must match that lease; an expired worker cannot overwrite a later worker.
Crashes release work through lease expiry rather than leaving it stuck forever.

Use a dedicated `INQUIRY_EMAIL_WORKER_SECRET` in Vercel Production and its matching
Vault signing secret. Requests carry an HMAC-SHA256 signature covering the method,
fixed path, timestamp, nonce and fixed body. Verify a short expiry (120 seconds),
constant-time signature comparison and single-use nonce before claiming work.
Duplicate dispatch requests acknowledge the replay without sending again.

This signed-request choice is deliberate: pg_net queues HTTP headers and its
platform-owned grants cannot simply be revoked by the project role. Never send a
Supabase service key, SMTP password or reusable shared bearer secret through that
queue. Keep `net` unexposed. Queued signatures are short lived, scoped to this
fixed operation and cannot create a new signed request. No secret is generated or
installed during checkpoint 1.

## 4. Retry and status rules

Allow **six total automatic send attempts**. Start when the worker first claims
the job, then use delays of **1 minute, 5 minutes, 15 minutes, 1 hour and 4 hours**
after successive temporary failures. The scheduler cadence is a target, not an
inbox-delivery guarantee. Network failures, SMTP temporary failures and temporary
provider throttling are retryable; honor a usable provider delay within the safe
window. Permanent rejection or invalid configuration needs attention immediately.

Resend currently supports the SMTP `Resend-Idempotency-Key` header with a 24-hour
retention window. Use one stable key per immutable delivery generation. Our
application rule is conservative: stop automatic sends 23 hours after the first
SMTP attempt, even if an outage prevented earlier retries. Jobs that have never
attempted a send do not consume that window while merely waiting in the outbox.

An SMTP timeout or crash after acceptance can leave the outcome uncertain. Reuse
the same key/payload inside the window. Outside it, hold the job for review; do
not invent a new key and automatically send a possibly delivered message again.
Do not claim unrestricted exactly-once email delivery beyond that window.

| Private job state | Participant-visible email status |
| --- | --- |
| Ready, processing or waiting to retry | `pending` |
| Provider acceptance durably acknowledged | `sent` |
| Permanent failure, exhausted retries or outcome requiring review | `failed`, with a generic explanation that the inquiry remains saved |
| No email requested, or optional alert cancelled while definitely unsent | `not_requested` |

`sent` means provider acceptance, as in R5; real inbox receipt is verified
separately. Record attempt history, next attempt and classified errors without raw
SMTP diagnostics, credentials or participant-visible private recipients. A failed
acknowledgement does not become a false successful send. Job and inquiry result
updates commit together through the lease-checked worker operation.

An authorized administrator may request recovery after fixing a definite failure.
Reuse the existing inquiry. Retain prior attempts and use a new delivery generation
only when the previous outcome is established as unsent or deliberately reviewed.
Already-sent jobs are not an ordinary retry operation. Unknown outcomes must not
be silently converted to known failures. There is no automatic replay of historical
R5 failed/pending records; adoption into the outbox is explicit and controlled.

## 5. Preferences, ownership and observability

- Email relay requests still require email when inbox alerts are off; the alert
  toggle applies to the in-app notification option.
- Turning optional alerts off cancels queued alerts that are definitely unsent.
  Recheck before sending. An in-flight or already accepted email cannot be recalled;
  an uncertain attempt needs review rather than a false unsent status.
- A changed notification destination pauses an old pending payload for attention.
  Do not silently deliver to an invalidated destination or rewrite the payload
  beneath an already-used provider key. Authorized recovery can snapshot a new
  destination under the safe generation rules without recreating the inquiry.
- Login/public email changes do not substitute for a private notification choice.
  Preserve R5's verified identity synchronization and listing moderation.
- Pausing new inquiries or unlisting a provider does not erase accepted inquiries.
  Existing receipt recovery and conversations remain authorized. A missing or
  unauthorized provider owner stops email processing for review.
- Customers/providers can see appropriate inquiry and email-status feedback.
  Administrator views expose queue age, attempts, sanitized failure reasons and
  recovery controls. Worker health includes stale ready jobs and scheduler/HTTP
  failures; a successful cron enqueue alone does not prove that the worker ran.

## 6. Rollout and regression checklist

Use an expand/deploy/contract rollout after isolated tests. Existing Production
code inserts directly and sends inline; revoking INSERT before the replacement
is deployed would break it. Old immutable Vercel deployments can also remain
reachable after promotion.

1. Apply additive schema/RPC changes with the dispatcher disabled. Legacy rows
   keep a null submission identifier; do not backfill/re-send historical email.
2. Deploy the new stable-ID form/action and worker. New enquiries use the atomic
   RPC and outbox; inquiry creation does not wait for SMTP. No worker activation yet.
3. Apply the contract migration: deny direct ordinary-client inquiry INSERT and
   prevent legacy acknowledgement calls from bypassing queued delivery leases.
   Confirm old app deployments cannot create new bypass records.
4. Configure the signing secret privately, enable the scheduler and verify
   controlled owner-account delivery. No plaintext secret enters a migration.
5. Rollback must preserve pending jobs and committed inquiries, pause dispatch
   first and avoid restoring a client that bypasses the final database contract.

| Test group | Required evidence |
| --- | --- |
| Duplicate creation | Sequential/concurrent same-ID requests create one inquiry, one initial message and one initial job. |
| Intent boundaries | Changed content/provider with the same ID conflicts; an explicit new intent succeeds; other accounts cannot recover another sender's receipt. |
| Lost response/reload | Commit-before-disconnect recovers the original receipt with the same ID, including reload/back navigation. |
| Atomicity | Queue persistence failure rolls back creation; disabled email saves without a job; notification failure never requires recreating an inquiry. |
| Authorizations | Anonymous/anonymous-Auth, missing-profile, administrator-send, self-contact and unavailable-provider creation are denied; valid existing receipts remain owner-scoped. |
| Worker concurrency | One claim wins; restart/expired lease recovers; stale completion and repeated dispatch cannot double-process a job. |
| Retry timing | Temporary/permanent errors, six-attempt cap, provider delay, restart and safe-window cutoff behave with a fake clock. |
| Ambiguous delivery | SMTP acceptance plus lost DB acknowledgement reuses the same payload/key; unsafe late retries stop for review. |
| Immutable payload | Date, Message-ID, content and recipient remain stable through retries and deployments. |
| Preferences | Optional-alert cancellation, relay behavior, changed destination, inactive listing and invalidated provider ownership follow the stated rules. |
| Private controls | Queue/attempt/status forgery and unauthorized operator retry are denied; logs and public results contain no secrets or private destination. |
| Signed dispatch | Missing, invalid, expired, replayed or altered requests do no unauthorized work; no reusable credentials appear in queued HTTP requests. |
| Legacy cutover | No historical replay; ordinary INSERT and old acknowledgement bypasses are denied after contract. |
| Client behavior | Hydration/storage readiness, pending edits, failure preservation, saved receipts and explicit new-intent controls survive revalidation. |
| Regression/live | Preserve R1–R5 security, email ownership and moderation requirements; update tests tied to the replaced INSERT entry point without weakening their authorization assertions. Perform owner-operated deployed checks after isolated SQL/API/component/worker tests pass. |

## Checkpoint handoff and sources

Next is checkpoint 2: implement and test the stable submission identifier,
database uniqueness and authorized receipt/creation path in isolation. The full
production cutover waits for the outbox, worker and final tests. R2's deferred
fresh-signup/resend retest remains separate. No R6 completion is claimed here.

Official references reviewed December 3, 2026:

- [Supabase Cron](https://supabase.com/docs/guides/cron)
- [Supabase scheduled HTTP calls and Vault](https://supabase.com/docs/guides/functions/schedule-functions)
- [pg_net queued headers](https://supabase.com/kb/troubleshooting/database-roles-can-read-request-headers-queued-by-pg_net-ad6357)
- [pg_net platform grants](https://supabase.com/kb/troubleshooting/revoking-access-to-pg_net-objects-has-no-effect-0bbc16)
- [Resend SMTP idempotency and its retention window](https://resend.com/docs/dashboard/emails/idempotency-keys)
- [Vercel function duration](https://vercel.com/docs/functions/configuring-functions/duration)
- [Vercel legacy cron limits](https://vercel.com/docs/schedules/cron-jobs/usage-and-pricing)

The installed Next 16.4.6 Server Actions and Route Handler guides were also read.
Sanitized capability evidence is in ignored `audit-artifacts/r6/checkpoint1/`.
