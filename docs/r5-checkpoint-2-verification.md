# R5 checkpoint 2: trusted email results and notification privacy

December 1, 2026 (America/Toronto). Branch
`MYR-52-R5-Email-Delivery-and-Notification-Security` was verified before changes.
The only earlier uncommitted work was checkpoint 1's review, which was preserved.

**Result: checkpoint 2 implementation and verification complete.** The database
restriction is deployed. The updated application code is verified locally and
still needs deployment with the server credentials during checkpoint 4. R5 as a
whole remains open. No Resend account, DNS or SMTP configuration was applied and
no real email was sent. Checkpoint 1 was review/provider selection only.

## Database delivery authority

Migration `20261202020000_trust_server_email_delivery_results.sql`:

- Revokes acknowledgement execution from anonymous and authenticated clients,
  including application administrators. Only the trusted service role receives
  an execution grant; the function also checks its actual database caller.
- Uses SECURITY INVOKER, so the function does not grant extra table authority.
  A JWT claim or function parameter cannot manufacture service-role access.
- Allows final `sent`/`failed` acknowledgements only for pending email work.
  Matching retries are read-only, contradictory terminal results return `PT409`,
  and unrequested or nonexistent targets fail explicitly.
- Stores a generic failure message. Raw SMTP diagnostics are never copied into
  participant-readable inquiry data. The recorded acceptance time means SMTP
  accepted the recipient, not that the email reached an inbox.
- Adds an invoker trigger that rejects client-supplied completed results, error
  text and acceptance timestamps. It also protects result changes on UPDATE.
- Derives each client-created inquiry's delivery method and initial state from
  the provider's current preferences. Legacy pending/not_requested inputs remain
  compatible but cannot override those preferences. Conversation RLS continues
  to enforce identity, role, ownership and active/accepting providers.

Existing notification-preference read policies are preserved: the provider owner,
authorized administrators and trusted server can read the address; anonymous,
unrelated and missing-profile clients cannot. No table grant or policy was
broadened.

## Application boundary and feedback

The public inquiry action first validates the caller/provider and creates the
inquiry through the user's RLS-bound client. It ignores forged recipient, result,
request ID and sender identity fields, and reads the database-derived delivery
snapshot from INSERT RETURNING. Only a successful, valid pending inquiry reaches
the server-only delivery helper.

`lib/email/inquiry-delivery.ts` resolves the private destination and records the
result through the server service-role client. It is not a public Server Action.
It returns only `sent`, `failed` or `unconfirmed`, never the notification address
or raw transport/query errors. Missing trusted credentials prevent sending or
claiming delivery. If a send succeeds but acknowledgement fails, feedback reports
an unconfirmed email status and preserves the saved inquiry.

The SMTP wrapper checks that the intended single recipient was accepted and no
recipient was rejected. An empty, incorrect or malformed acceptance result cannot
report success. Recipient and Reply-To validation occurs before transport calls.
Logs contain operation messages rather than raw errors, which may include private
addresses or credentials.

In-app conversations remain saved when an optional email notification fails.
Required email relay failures are clearly distinguished from a successful relay;
feedback tells the user that the inquiry was saved and can be checked in the
dashboard. This checkpoint does not implement R6's outbox/retry workflow or claim
exactly-once SMTP delivery.

## Verification

| Check | Result |
| --- | --- |
| Seed-free disposable migration replay | PASS: 40 migrations |
| Full SQL suites | PASS: 695 assertions; 44 new email-security assertions and all previous 651 |
| Original 32 security assertions | PASS; source unchanged |
| Full Node unit/action suite | PASS: 204; 15 new email/action checks; no skips |
| Real local Auth/PostgREST API security checks | PASS: 12, including a concurrent terminal-result race |
| ESLint / TypeScript / production build | PASS |
| SMTP/service-key test canaries in browser chunks | None found; scan completed successfully |
| Hosted migration preview | Exactly the one reviewed migration |
| Hosted final migration history | 40; final preview up to date |
| Hosted function bodies, owners, grants, settings and trigger | Match isolated tested controls |
| Existing account/listing/inquiry/message data, private preferences, policies, table grants and unrelated functions | Unchanged by deployment |
| Hosted rollback-only smoke | PASS: 10 checks; no changes survived rollback |

The 12 real API checks covered derived inquiry state; sender, unrelated user,
provider, administrator, missing-profile and anonymous acknowledgement denial;
private-address visibility; forged direct INSERT/UPDATE; service acknowledgements,
read-only retries and conflicting HTTP 409; generic failure diagnostics; and two
simultaneous contradictory acknowledgements producing one winner.

The dedicated local stack used API port 55521 and database port 55522, project
`myrealhub-r5-email-20261201`. API fixtures used generated passwords only in that
disposable database and were removed afterward. No owner account or browser
session was used, and no email was sent.

The hosted smoke used an existing inquiry inside a rolled-back transaction; it
created no Auth account. Before/after hashes verified preserved committed data.
No existing error field contained its provider's private notification address.
Local sanitized evidence is in ignored `audit-artifacts/r5/checkpoint2/`.

## Deployment and remaining work

The database now denies legacy authenticated acknowledgement calls. Inquiry
creation remains compatible with the prior application's pending/not_requested
inputs. Deploy the updated app with its server service key and SMTP credentials
during checkpoint 4; until then legacy email attempts may leave the database
status pending because those old acknowledgement calls are intentionally denied.

No hosted frontend deployment or real inbox verification is claimed here. Next:
checkpoint 3, synchronize confirmed Auth email changes without prematurely
changing identity, overwriting private notification preferences or bypassing R4
listing moderation. Resend/DNS/SMTP and production URL setup remain checkpoint 4.
The owner's deferred R2 fresh-account retest is still deferred. Git changes remain
uncommitted on the R5 branch.

Reproduce with the dedicated disposable stack, seed disabled and current
migrations/tests/templates copied into its workdir:

```
supabase test db --local --workdir <r5-disposable-workdir>
node scripts/test-email-delivery-security.mjs <r5-disposable-workdir>
npm run check
```
