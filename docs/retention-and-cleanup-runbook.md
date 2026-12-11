# MyRealHub retention and cleanup

Internal operating procedure, updated December 11, 2026. Public contact:
**MyRealHub — myrealhub2026@gmail.com — Ontario, Canada.**

Status: locally implemented and tested, **not activated on production**.
The owner confirmed the 24-hour/90-day/7-day periods and preservation of the
other participant's history on December 11, 2026. Qualified policy review and
the coordinated deployment/activation remain pending. Other manual review
targets below still require final review. These are operating choices, not
asserted statutory retention periods. No real account or file is erased by installing the
migrations, building, deploying, opening a page or running the default plan.

Retention must reflect a defined purpose and relevant access/dispute/legal
requirements; one period does not suit every record. Review necessity and
disposal methods, including copies held by processors, rather than retaining
everything indefinitely. [OPC retention and disposal guidance](https://www.priv.gc.ca/en/privacy-topics/privacy-for-businesses/appropriate-handling-of-personal-information/gd_rd_201406/)

## Retention schedule

The designated MyRealHub operator monitors requests, reviews holds before each
maintenance run, runs a bounded file batch daily once activated, and reviews
the remaining retention queue monthly. These are operating procedures, not
Codex reminders or an automatically installed schedule. Record missed runs
and backlog recovery; eligibility dates are not guaranteed deletion instants.

| Information | Purpose and target for review | Disposal/process |
| --- | --- | --- |
| Active account/profile and listing | Provide the requested account and directory service. Review inactive accounts monthly; investigate accounts unused for 24 months, without deleting solely on a last-login timestamp. | Verified closure through the case procedure below. Listing deactivation alone is not erasure. |
| Unconfirmed registrations | Complete registration; review after 30 days. | Confirm there is no active support/access issue, resolve pending delivery/recovery needs, then approve a specifically scoped administrative cleanup. The normal confirmed-owner erasure route deliberately rejects unconfirmed accounts. No bulk unconfirmed-user deletion is enabled. |
| Inquiries and conversation history | Keep accessible while needed by an active participant. Review purpose after 24 months without activity and after both participants close their accounts. | No blanket age-based inbox truncation. Verified closure removes the departing person's direct identity and authored content, archives the affected conversation and retains the other participant's history. Quoted personal information requires supplemental review. |
| Listing details and staged edits | Publish/review the provider's listing. | Remove on verified closure; retain only a stripped inactive listing shell required to keep the other participant's history reachable. Neither an owner nor public contact details remain on that shell. |
| Ratings/reviews | Provide and moderate feedback about a listing; review removed/obsolete reviews monthly. | Closure removes reviews authored by the departing account and reviews attached to its closed listing. Do not retain content without a remaining moderation/dispute purpose. |
| Feedback text and support correspondence | Resolve support requests, appeals and product issues. Proposed review/disposal target: 12 months after closure. | Monthly manual purpose/hold review; remove or anonymize the selected records and mailbox copies when no longer needed. Keep user-visible replies separate from private notes during review/export. |
| Unused uploads/replaced photos | Allow normal save/retry, then avoid abandoned file accumulation. Eligible after 24 hours. | Implemented reference-aware file queue. Only proven reserved uploads enter routine orphan cleanup. Check current account/listing, staged edits, message snapshots and legacy Auth image references. Unknown legacy files require individual review. |
| Feedback screenshots | Investigate the report. Eligible 90 days after the last update to a resolved/closed report. | Implemented queue detaches the screenshot reference, retains report IDs for hold checks, then removes the origin file through Storage. Open reports and held files remain protected. |
| Temporary export/review copies | Prepare and deliver the verified response. Proposed removal target: 7 days after confirmed delivery. | Record cleanup date in the private case; remove working copies, restricted-transfer copies and temporary decrypted archives manually using the storage/device's approved disposal method. Retain only justified evidence of the response. The website never stores these exports in its public image bucket. |
| Email notification content/prepared MIME | Complete reliable notification delivery and short-term investigation. Review final `sent`/`cancelled` jobs after 30 days. | Manual, specifically scoped purge of final jobs after hold/access review; preserve the original inquiry, delivery result and its submission identity. Never age-purge ready/processing/retry/needs-attention jobs. Verified closure removes related job/attempt/snapshot copies in its redaction transaction. |
| Upload/submission/write receipts | Bind immutable paths and prevent duplicate operations. | Retain while their underlying operation/account can legitimately be replayed. These are not the 48-hour quota ledger. Account removal cascades upload reservations; closure removes the departing actor's receipts. Review any remaining related receipt references separately. |
| Quota operations/events | Enforce shared limits. | Inherit R7: eligible after 48 hours, bounded cleanup every 10 minutes. Do not rerun or replace this existing mechanism. Pseudonymous network hashes are not asserted to be anonymous. |
| Worker nonce / dispatch observations | Prevent replay and diagnose scheduling. | Inherit R6: seven-day nonce pruning on accepted worker requests and 14-day observation pruning in dispatcher health. These are not promises of unconditional maximum retention during inactivity. |
| Completed file jobs and minimal cleanup events | Confirm removal and investigate failures. Proposed review/disposal target: 12 months after completion. | Manual scoped purge after resolving retries/holds. Keep path fences during capability lifetimes and ongoing cases. Do not remove queued/deleting/needs-attention jobs just because they are old. |
| Privacy cases, disposition and deletion ledger | Demonstrate the response and prevent reintroduction during restore. Proposed review target: 2 years after closure. | Retain minimal UUIDs, dates and outcome references, not copies of the erased content. These are pseudonymous personal records. Hold longer only for a documented continuing purpose, dispute, law or a backup that still requires replaying deletion. Record the next review date. |
| Vendor logs, backups, delivery/support copies and browser/CDN caches | Security, recovery and communication according to the actual service configuration. | Record provider-specific retention/expiry and deletion requests in the case. Those account-specific settings are not established by a deployment region. Do not promise immediate removal from caches, backups or recipients' own inboxes. Reapply the deletion ledger before reopening a restored backup. |

Manual review targets require a recorded outcome: remove, anonymize, or retain
for a named purpose with a new review date. They are not permission for an
indefinite unreviewed backlog. Before deleting notification jobs, retain a
minimal disposition record, reconcile the contact's existing delivery result,
and verify no active lease/recovery/hold exists. Purging final email content
does not resubmit the original inquiry or revoke another person's email copy.

## Holds

Place holds before irreversible processing. A hold can cover an account,
feedback report, exact bucket/path or the whole operation. Use an opaque
`evidence_reference` and `review_at`; keep the request/dispute detail in
restricted case storage. Holds do not automatically expire at `review_at`:
the operator must review and release them explicitly.

Trusted SQL editor example, with placeholders replaced privately:

```sql
insert into app_private.privacy_holds(subject_id,evidence_reference,review_at)
values ('REPLACE_WITH_SUBJECT_UUID'::uuid,'opaque-hold-reference',now()+interval '30 days');
```

Record the hold UUID. Release only that reviewed hold by setting its
`released_at`. Do not blanket-clear holds. A claim already performing a Storage
deletion cannot be undone; a conflicting new hold is refused with an in-progress
error. Resolve that operation and explain any already removed material. A hold
is not a way to restore previously erased information. Shared-conversation
holds are assessed before account redaction and again before case file work.

## Operator setup and activation

The contracts are in migrations `20261211010000` and `20261211020000` (schema
58). Apply the reviewed migrations and deploy the updated upload action before
enabling maintenance. Drain older app instances and their outstanding signing
windows first. A mixed deployment must not enable closure using an old action
that does not confirm signed-URL handoff.

The CLI uses the existing private `SUPABASE_SERVICE_ROLE_KEY` and the exact
production `NEXT_PUBLIC_SUPABASE_URL`, loaded into the operator/server process.
The key never belongs in a public-prefixed variable, CLI argument, report or
browser code. Do not paste it into chat. Use a restricted, ignored local env
file or an approved private operator environment; no new secret is required.

Before activation, carry forward the owner's confirmed periods/history choice,
complete appropriate review, check the deployed contract and document the
operator/cadence. Activation requires a trusted SQL editor change to
`app_private.privacy_retention_policy`: set the reviewed flags, `reviewed_at`
and an opaque `review_reference`. `enabled` controls routine file work;
`account_erasure_enabled` independently permits verified closure. Setting
either flag does not start a job. Do not activate merely to clear an error.

## Routine file maintenance

Run a plan first:

```powershell
node --env-file=.env.local scripts/privacy-maintenance.mjs plan --project eywzwkfeghbhwtsnjuti
```

Inspect the private report in ignored `audit-artifacts/r9/maintenance/`. It
shows up to 20 candidates and current jobs, counts of queued/attention work,
and hold/drain reasons. It is a batch preview, not a complete file inventory.
Case and report folders need OS access controls and encrypted operator storage;
being ignored by Git is not encryption.

After reviewing eligible files and confirming activation:

```powershell
node --env-file=.env.local scripts/privacy-maintenance.mjs files --project eywzwkfeghbhwtsnjuti --execute
```

The bounded batch stages at most 20 files. Staging/reference writes serialize
under one database lock. A staged path cannot be attached to a profile,
listing, draft, message, feedback or Auth image reference; Storage also refuses
recreation of a fenced path. Claims use a two-minute lease and at most six
attempts. Two independent workers claim separate jobs. Storage removal uses
the actual Storage API, then the database checks that the origin object is
absent before accepting success. No direct Storage metadata deletion is used.

On transport failure the job remains queued with a safe error code; the batch
stops instead of immediately hammering Storage. A crash after removal can be
reconciled on lease expiry. Inspect `needs_attention` rather than marking it
successful. For a reviewed retry after six attempts, an operator may reset
only the identified job's attempt budget/state after checking its origin,
references, holds and absence of an active lease. Keep its path/object binding
and audit the recovery decision. Never change a job to `done` manually.

Legacy unreserved files and references outside the known buckets/locations
require individual review. Removal is confirmed at the origin; cached copies
and provider backups need their own expiry/deletion handling.

## Verified account closure

Follow the [request runbook](privacy-data-request-runbook.md) first. Finish an
access response where requested; resolve holds and supplemental searches.
Reverify the current confirmed account email and recipient before starting.
Ordinary customer/provider accounts use this tool. An administrator must first
transfer operational responsibility and be reclassified through the authorized
administration process; the tool refuses administrator deletion.

In the private case, record reviewed/not-applicable dispositions for every
`review` category, opaque impact-acknowledgement and approved-execution-plan
references, and `deletion.checkpoint_4_ready: true`. These are operator
attestations, not proof created by the tool. Confirm which quoted/third-party
material is retained or separately redacted and document why. Do not call
stripping direct identifiers a guarantee that all free text is anonymous.

```powershell
node --env-file=.env.local scripts/privacy-maintenance.mjs begin CASE_UUID --project eywzwkfeghbhwtsnjuti --execute
```

This binds the immutable case/subject, checks current confirmed identity,
rejects holds/admins, bans new account activity and inactivates the listing.
It cancels related queued email work; an SMTP call already in progress may
still finish. The canonical account lock also rejects new upload handoffs.
The case records a `not_before` cutoff: the latest reservation/signing time,
plus two hours and a 15-minute margin. **Do not backdate that field in a real
case.** Old bearer upload capabilities may still work before expiry even
though the account is banned. [Supabase signed-upload guidance](https://supabase.com/kb/troubleshooting/storage-uploads-continue-via-signed-urls-after-account-deletion-6be764)

After the recorded cutoff and a fresh hold/scope check:

```powershell
node --env-file=.env.local scripts/privacy-maintenance.mjs erase CASE_UUID --project eywzwkfeghbhwtsnjuti --execute
```

One transaction removes the departing account's listing details, private
preferences/staged edits, feedback, ratings, related notification copies and
authored message content; clears direct sender snapshots; and archives the
affected conversations. It retains the other participant's messages and a
minimal inactive listing shell rather than cascading away their history.
The canonical private Auth/profile email remains consistent until hard Auth
deletion; R5's identity guard is preserved. File work then removes only
unreferenced, unheld account files through Storage. Redacted/closed account
paths refuse late uploads, including previously unused signed capabilities.

Inspect the private result. A remaining shared/unknown object or unfinished job
blocks final closure. Review shared references with the affected people and
record the disposition; do not delete another account's current photo to make
the count zero. Once an approved reference change is made, repeat `erase`:
it rescans files without replaying the content removal. Different retention
dispositions need a separately reviewed plan, not an improvised cascade.

When the recorded state confirms readiness:

```powershell
node --env-file=.env.local scripts/privacy-maintenance.mjs finish CASE_UUID --project eywzwkfeghbhwtsnjuti --execute
```

The CLI checks subject identity and zero remaining objects/jobs, uses the Auth
Admin API for hard deletion, and records completion only after Auth/profile
absence is confirmed. A database trigger independently refuses premature
Auth deletion during a case. A lost acknowledgement is resumable; a network
error or failed command is not proof of completion. Existing JWTs are not
magically revoked; the canonical account guards and removed profile prevent
protected application operations. [Supabase user-data management](https://supabase.com/docs/guides/auth/managing-user-data)

Send the reviewed response and record residual copies/holds, processor requests,
temporary-copy disposal and next review dates. Support mailbox copies, recipient
emails, quoted material, logs, backups and local browser copies are assessed
separately. No command claims to recall an email or erase independent copies.

## Restore, monitoring and review

Check private plans and case states for stuck leases, attention jobs, held
objects and backlogs. An old case is not completed merely because its Auth row
is absent. Reconcile actual database and Storage results.

Restore backups into an isolated environment first. Apply the deletion ledger
and current schema, keep notification sending disabled, reconcile storage
objects and verify removed accounts/content before reopening traffic. Verify
actual vendor log/backup/cache settings during final policy review and retain
the minimal replay ledger for every relevant recovery window.

The isolated drill uses real local Storage bytes and Auth Admin operations,
with synthetic `.invalid` identities, inactive Cron and disabled sending.
Only the synthetic case cutoff is advanced to test the later phases without
waiting hours; still-valid upload tokens are then explicitly tested against
the persistent fences. No production cutoff is shortened and no live account,
file, email or deployment is changed by these tests.
