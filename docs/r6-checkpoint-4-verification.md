# R6 checkpoint 4: leased email worker and retry policy

Verified December 4, 2026 (America/Toronto) on
`MYR-53-R6-Reliable-Customer-Inquiries-and-Email-Delivery-Retries`, base
`e3669d8`. Earlier uncommitted checkpoint work was preserved.

**Checkpoint 4 implementation and isolated verification are complete. R6 remains
in progress.** No production migration, deployment, secret installation or real
email delivery occurred. Changes remain uncommitted.

## Implemented worker

Migration `20261204030000_add_inquiry_email_worker.sql` adds private attempt and
dispatch history, plus service-only claim, prepare, start, pause and finish RPCs.
They use fixed owners/search paths and verify the actual session role through
`current_setting('role')`; a forged claim or accidentally widened authenticated
grant does not establish worker authority. Raw jobs/history remain unavailable
through ordinary/service table grants or the Data API schema.

Each invocation claims at most one due job with a fresh 120-second lease.
Concurrent invocations skip locked work. Preparation is durable before an
attempt starts; start rechecks ownership, private destination, optional-alert
preferences, attempt cap and retry window. Every result requires the matching
job, attempt and lease. Expired workers cannot overwrite newer processing.
Interrupted started attempts become unknown outcomes when reclaimed.

Job, attempt and participant-visible delivery results commit together. A failed
database acknowledgement leaves recoverable processing/pending state rather than
inventing successful delivery. Exact repeated acknowledgements are read-only;
conflicting results are rejected. SMTP acceptance remains distinct from inbox
receipt.

## Immutable email and retry rules

The existing email templates now have reusable builders. Their legacy wrappers
retain their previous behavior. The new worker:

- Compiles the complete RFC 822 MIME message once, including MIME boundaries,
  Date, Message-ID and `Resend-Idempotency-Key`, and persists the raw bytes.
  Retries send those same bytes and single-recipient envelope; they do not
  regenerate a template, link, date or provider key.
- Allows Resend SMTP for remote delivery and a loopback transport for isolated
  development tests. Remote TLS certificate verification is explicit.
- Binds prepared payloads to the configured SMTP identity/credential using a
  private HMAC fingerprint. No SMTP password or worker signing secret is stored
  in the payload or email headers. A credential/signing-key change pauses a
  prepared generation for review rather than risking another provider account's
  idempotency scope. A display-name-only change does not rewrite old MIME.
- Records explicit SMTP temporary rejection, permanent rejection/authentication
  failure and uncertain network outcomes as sanitized classes. Raw transport
  diagnostics, credentials and private addresses are not returned or logged.
- Allows six total attempts. Temporary/unknown failures schedule delays of
  **1 minute, 5 minutes, 15 minutes, 1 hour and 4 hours**. A usable provider delay
  can increase the wait. A delay outside the safe window stops automatic sends.
- Stops automatic sends 23 hours after the first attempt, within Resend's
  documented 24-hour idempotency retention. Waiting in the queue without an
  attempt does not consume that window. This does not promise exactly-once
  delivery beyond the provider's retention window.

An optional alert turned off before any possibly accepted send is cancelled with
`not_requested`. An earlier unknown outcome remains uncertain even after a
later explicit rejection, so opt-out then needs review. Changed destinations and
invalid provider ownership stop for attention without rerouting the old payload.
Unlisting or pausing new inquiries alone does not erase already accepted work.

## Protected endpoint and activation

`POST /api/internal/inquiry-email-worker` checks an HMAC-SHA256 signature over
the fixed method, path, timestamp, nonce and exact two-byte `{}` body. It accepts
no caller-selected inquiry, destination or batch. Signatures expire after 120
seconds with a small future-clock tolerance; nonce consumption is durable and
single-use, including idle calls. Invalid calls reach no privileged work.

The route runs on Node with `maxDuration = 60`. RPC waits are bounded at seven
seconds each, SMTP has a 20-second total deadline with an owned socket destroyed
on timeout, and body reads are bounded. Unknown database responses never trigger
an additional inline send. Responses contain only generic, non-cacheable status.

The endpoint defaults off, requires an explicit server-only
`INQUIRY_EMAIL_WORKER_ENABLED=true` plus a 32-byte hex
`INQUIRY_EMAIL_WORKER_SECRET`, and always stays off in Vercel Preview.
`.env.example` has disabled/blank placeholders. No production/Vault key was
installed. There is no scheduler or production activation in this checkpoint.

## Verification

The dedicated seed-free R6 database was upgraded from 43 to **44 migrations**,
latest `20261204030000`. Project `myrealhub-r6-idempotency-20261203`, loopback
API `55621`, database `55622`; earlier R5 test data were preserved.

| Check | Result |
| --- | --- |
| Full isolated SQL | **990 assertions / 16 suites passed**, including 112 new worker assertions and all 878 earlier assertions. |
| Unit/action suite | **271 passed**, including 26 new worker/signature/SMTP tests. |
| Handler/database/local SMTP | **14 scenarios passed** through the actual compiled POST handler, real local PostgREST/Auth and a loopback SMTP server. |
| Inquiry/outbox API regression | **20 checks passed** again, including concurrent creation and lost HTTP response recovery. |
| Offline component regression | **35 passed** again; fixtures stay on `about:blank` with all network blocked. |
| Static/build | `npm run check` passed: ESLint, TypeScript, unit/action tests and production build. The worker endpoint appears as a dynamic route. |
| Cleanup | Temporary identities, listings, conversations, private preferences, jobs, attempts, dispatch nonces and injected trigger helpers were removed. SQL fixtures rolled back. |

The local SMTP server exercised positive acceptance, actual 450/550 responses
and a socket drop after accepting message bytes. It models the selected provider
idempotency contract: ambiguous retries reused identical MIME/key and caused one
logical delivery. Database acknowledgement request/response losses were injected
around actual RPC calls; lease recovery and already-committed outcomes were
verified separately. Concurrent signed replays and distinct dispatches produced
one send permit. Changed preferences between claim and start prevented SMTP.

SQL checks cover the full six-attempt schedule, safe-window expiry, old
never-attempted work, replay/fencing, sticky uncertainty, owner permissions,
immutable preparation and acknowledgement rollback. Tests move only isolated
fixture timestamps rather than introducing a production test-clock switch.

These are not real-inbox or deployed-framework/browser tests. The handler harness
invokes the real route function with Web Requests; database and SMTP connections
are real local connections. It does not open the application website or send
external email.

Reproduction, with the current migrations/tests in the dedicated workdir:

```powershell
supabase migration up --local --workdir audit-artifacts/r6/checkpoint2/isolated
supabase test db --workdir audit-artifacts/r6/checkpoint2/isolated
node scripts/test-inquiry-worker.mjs audit-artifacts/r6/checkpoint2/isolated
node scripts/test-inquiry-idempotency.mjs audit-artifacts/r6/checkpoint2/isolated --outbox
npm run check
npm run test:components
```

The two integration harnesses must run sequentially against the empty isolated
stack. Both refuse different API/database ports and project identity. Test
passwords/signing keys are random in-memory values; none are launch credentials.
Sanitized logs/manifest are ignored under `audit-artifacts/r6/checkpoint4/`.

Primary references reviewed for implementation:

- [Resend SMTP idempotency and retention](https://resend.com/docs/dashboard/emails/idempotency-keys)
- [Nodemailer stream transport](https://nodemailer.com/transports/stream)
- [Nodemailer raw messages and explicit envelopes](https://nodemailer.com/message/custom-source)
- [Nodemailer SMTP timeouts/TLS](https://nodemailer.com/smtp)
- [PostgreSQL session identity](https://www.postgresql.org/docs/17/functions-info.html)
- [PostgreSQL SET ROLE](https://www.postgresql.org/docs/17/sql-set-role.html)

Installed Next 16.4.6 Route Handler documentation and Nodemailer 10.1.4 source/
types were checked before using their APIs.

## Remaining work

Next is checkpoint 5: signed scheduled dispatch, administrator visibility and
controlled recovery, followed by the deployment/contract and owner-operated
delivery checks. There is no administrator retry UI or automatic scheduler yet.
Historical R5 failures are not automatically adopted/replayed.

Before hosted expansion, resolve the checkpoint-3 rollout gap: authenticated
creation must not become callable before its atomic outbox trigger exists.
Publishing the creation/receipt grants only at the end of the outbox expansion
is a concrete option; verify a fresh isolated migration replay and an orphan-job
check before production. Final ordinary direct-INSERT revocation and rollback/
activation procedures also remain open.

**Do not promote this intermediate checkpoint yet.** Stay on the same R6 branch;
the agent performed no staging, commit, push or branch switch. R6 completion is
not claimed. The separate deferred R2 manual signup/resend check is unchanged.
