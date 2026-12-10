# R7 checkpoint 4 verification: feedback and image uploads

Status: **complete locally and in the dedicated isolated database**.
R7 remains in progress. No production migration, deployment, account change,
email, commit, push or branch switch was performed in this checkpoint.

Branch: `MYR-54-R7-Rate-Limiting-and-Abuse-Prevention`. Earlier uncommitted
R7 work is preserved. Migration 50,
`20261208040000_protect_feedback_and_image_uploads.sql`, was tested after
migrations 48–49 in the seed-free `myrealhub-r7-quotas-20261208` stack only.

## Resulting behavior

Feedback uses an authenticated, account-bound operation UUID and a durable
private receipt. Repeating the original request recovers the original report
before admission is checked. Changed content cannot reuse its pending ID.
Legacy `submit_platform_feedback` calls share the same limits; ordinary table
writes remain closed. Failed validation or a failed insert rolls back admission
and the report together. Receipts outlive the 48-hour quota ledger.

The feedback form retains title, description and the existing screenshot on
failure. It preserves the operation ID after uncertain outcomes, checks an
earlier receipt before changed content can be sent, and fails closed if tab
storage cannot safely retain a new ID. Confirmed saves remain acknowledged if
the final storage stamp or server cache refresh fails. Tab storage contains only
IDs, state and digests, without report text, filenames, image bytes or tokens.

All three image forms now request a canonical reservation through the user-bound
RPC before a server-only service client signs its exact bucket and path.
The client cannot set the owner, path, allowance, cost or upsert option. A
reservation binds account, purpose, MIME, declared size and content digest.
Same-intent retries retain its immutable path; a completed object is recovered
even after the signing window expires.

| Limit | Enforced baseline |
| --- | --- |
| Feedback per account | 2 / 10 minutes, 5 / hour, 10 / day |
| Feedback overall | 100 / day |
| All image tickets combined, per account | 5 / 10 minutes, 20 / day |
| Reserved bytes per account | 100 MiB / day |
| Screenshot tickets, additionally | 2 / 10 minutes, 10 / day |
| Reserved bytes overall | 500 MiB / day |
| Each file | Maximum 5 MiB; JPEG, PNG or WebP MIME type |

Each ticket charges the full 5 MiB even if the caller claims one byte or never
uploads. Screenshot purpose automatically adds its extra account scope.
The existing private engine supplies shared rolling windows, audited
configuration and atomic cross-process admission.

Ordinary Storage INSERT, UPDATE and DELETE policies for the two image buckets
were removed and restrictive policies prevent a future permissive policy from
accidentally reopening them. Direct upload, self-issued signed URLs, upsert,
overwrite, copy/move and delete/re-upload do not allocate unbudgeted objects.
Existing reads and public avatar/listing delivery are retained; screenshots
remain private to their owner and authorized administrators.

Application-owned triggers validate newly linked paths, including direct account
RPCs and listing approval. The listing validator also checks staged changes at
submission. New reserved files must exist and match owner, bucket and purpose;
personal photos cannot silently become public listing photos or the reverse.
Existing owned legacy files remain usable. A new listing no longer implicitly
copies the personal account photo; existing listing photos are preserved.

## Verification

| Check | Result |
| --- | --- |
| Complete SQL regression suite | 1,338 assertions / 22 suites passed |
| New feedback/upload SQL suite | 58 assertions passed |
| Complete unit/action suite | 318 passed |
| Complete offline React component suite | 60 passed |
| New real Auth/Storage API harness | 9 scenarios passed |
| Earlier shared-store process harness on schema 50 | 15 scenarios passed |
| Earlier real inquiry/conversation API harness on schema 50 | 8 scenarios passed |
| ESLint, TypeScript, production build | Passed |
| Git whitespace check | Passed |

The Storage harness creates generated confirmed local accounts, sends real
Storage bytes, and uses two independent loopback processes. It proves one
reservation/feedback report across concurrent retries, denied direct upload and
signing, immutable signed paths, denied cross-bucket/path substitution,
copy/move/delete protection, screenshot privacy, image-purpose checks through
real account/listing RPCs, actual size/MIME limits, default burst quotas and fixed
byte charging for abandoned reservations. No SMTP transport is invoked.

SQL additionally tests account/profile/anonymous denial; feedback hourly/daily
limits; upload and screenshot daily limits; global feedback/byte exhaustion;
legacy bypass denial; account-scoped receipts; and replay after usage pruning.
Temporary reduced global limits and aged history exist only inside rollback
transactions. Older security tests now expect raw own-folder Storage writes to
be denied and use confirmed Auth fixtures for permitted feedback operations.

The real forms run only as offline `about:blank` fixtures with all network
blocked. No owner browser session or deployed website was automated.

Evidence is under `audit-artifacts/r7/checkpoint4/` (ignored):
`sql-suite.log`, `application-check.log`, `components.log`, `storage-api.log`,
`foundation-process.log`, `business-api.log`, `isolated-reset.log`,
`final-state.json` and `verification.json`.
The root and isolated migration-50 hashes match.

The final isolated state has schema 50, zero Auth fixtures, feedback reports,
Storage objects, reservations, receipts, quota operations and quota events.
There are nine fixed quota fences. The quota cleanup job remains inactive.

## Rollout and retention requirements

These are recorded for the later R7 rollout, not applied to production here.

- Ship the new forms/server actions and reviewed migrations together in a short
  maintenance window. Old cached forms using raw uploads must reload. The new
  implementation fails closed if its schema or server-only service key is
  unavailable; it has no raw-upload fallback.
- A signed upload URL is a bearer capability valid for two hours. Signing is
  restricted to the original reservation's ten-minute window, upsert is disabled,
  and clients cannot delete its occupied path. Uploaded-object recovery does
  not mint another URL. An expired unused reservation requires an explicit new,
  charged upload on reselection.
- Previously issued signed upload capabilities can remain valid after policies
  change. Allow their two-hour validity plus an operational margin to expire
  before final launch verification. Closing ordinary policies cannot revoke a
  token already issued.
- Reservations and business receipts are not quota-cleanup targets. No automatic
  production file deletion is added. Any future cleanup must use the Storage API,
  retain attachment references, and wait out every possible signed capability
  with a generous safety margin. Do not delete managed Storage metadata in SQL.
- Native Auth abuse settings, location/geocoder limits, email-provider capacity,
  hosted activation and owner deployment checks remain for checkpoints 5–6.

The signed-URL lifetime and upsert behavior follow
[Supabase's signing documentation](https://supabase.com/docs/reference/javascript/storage-from-createsigneduploadurl)
and [upload documentation](https://supabase.com/docs/reference/javascript/storage-from-uploadtosignedurl).
[Storage access rules](https://supabase.com/docs/guides/storage/security/access-control)
and [schema guidance](https://supabase.com/docs/guides/storage/schema/design)
inform the capability boundary and cleanup requirements.

