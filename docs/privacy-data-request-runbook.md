# MyRealHub privacy request procedure

Internal operator procedure. Version 1, December 10, 2026. Public contact:
**MyRealHub — myrealhub2026@gmail.com — Ontario, Canada.**

Checkpoint 3 supplies intake, identity verification and a read-only database
review. Checkpoint 4 adds the separately controlled
[retention and erasure procedure](retention-and-cleanup-runbook.md), tested
locally with synthetic accounts and actual local Storage files. Live cleanup
remains disabled pending reviewed policy choices and deployment. Policies
remain drafts pending checkpoint 6 professional review. No data request is
fulfilled merely by creating a case or running the read-only review query.

## 1. Receive and log the request

Monitor the primary inbox for access/export, correction, deletion and privacy
questions. Assist people who cannot use the app. Do not require an active paid
account or a successful login to make a request. Do not disclose whether an
account exists to an unverified sender.

Create one private case per request:

```powershell
node scripts/prepare-data-request.mjs init both
```

Use `access`, `deletion` or `both` as appropriate. The helper creates an opaque
UUID directory and `case.json` under ignored
`audit-artifacts/r9/data-requests/`. It never connects to Supabase. Record the
**original** receipt time, request scope, an opaque operator/evidence reference,
applicable response date and status in the case log. Replace the generated
receipt time if the email arrived earlier. Preserve the original request in
restricted support storage and reference it; do not copy its contents into Git.

Restrict the operator computer/account and case folder to authorized staff.
An ignored directory is not encryption or a Windows access-control policy.
Use approved encrypted storage for real review results and released copies;
keep them outside the repository, synced public folders and deployment inputs.
Never store passwords, API keys, authentication links, raw identity documents
or challenge secrets in the case log. A reference identifies evidence in
restricted storage, not a public URL.

For access requests subject to PIPEDA, plan for a substantive response within
30 calendar days of receipt, subject to lawful exceptions/extensions. Track
the receipt date while resolving identity or scope; do not assume the clock
automatically stops. Have qualified advice assess extensions and other
applicable rules. The helper's 30-day UTC planning target is not a legal
determination or a deletion deadline. Record any lawful extension, its reason
and notice date separately. [OPC access guidance](https://www.priv.gc.ca/en/privacy-topics/accessing-personal-information/obligations-for-organizations/02_05_d_54_ati_02/)

Suggested acknowledgement, sent manually from the primary inbox:

> We received your MyRealHub privacy request, reference [case ID]. We will
> confirm ownership and clarify the information or action requested. Please
> do not send passwords, sign-in/reset links or unnecessary identity documents.

## 2. Verify identity and destination

1. In the intended Supabase project, locate the account independently and
   record its Auth UUID in `subject_id`. A profile may be missing; investigate
   that case rather than assigning a different person's account. Do not join
   unrelated records solely because an email/name matches.
2. Use a fresh proof of control of the existing account, or a one-time
   challenge sent **to the current confirmed Auth email already on record**.
   A From header, claimed email, screenshot, public listing or knowledge of
   personal details alone is insufficient. Do not ask for the password or an
   Auth/reset/confirmation link. Keep a challenge short-lived and single-use;
   store only its evidence reference here. For a representative, separately
   verify their identity and authority. Escalate loss of access/account-takeover
   disputes; do not send personal information to the address merely requested.
3. Confirm the intended recipient through that verified channel. Record
   `verification.verified_at` as ISO UTC with milliseconds, `method` as
   `account-session`, `account-email-challenge` or `authorized-representative`,
   an opaque `evidence_reference`, and `recipient_confirmed: true`.
4. Recheck identity, current Auth email and destination before release or
   irreversible action, and whenever they change. A verified public listing
   contact or private notification address is not automatically the account's
   authorized export recipient. For unconfirmed/no-email/deleted accounts,
   use a separately reviewed recovery/access procedure; the bulk review query
   deliberately refuses the normal email-based review path.

Verification is a human operator decision. Editing JSON is an attestation,
not identity proof. No customer-callable endpoint accepts a subject or digest
as authority to export or delete another account.

## 3. Review the database scope without changing it

Check that the workspace is on the R9 branch and linked to project
`eywzwkfeghbhwtsnjuti` before using real data. The generated SQL also requires
the reviewed 58-version migration history, including the checkpoint 4 contracts;
a later schema needs a scope review. Hosted schema 56 must first receive the
reviewed migrations before this updated query will run there.
The query cannot itself prove which hosted project a SQL editor is displaying.

After recording the subject UUID, generate a count/impact plan:

```powershell
node scripts/prepare-data-request.mjs prepare CASE_UUID plan
```

Replace `CASE_UUID` with the opaque case identifier. Open the generated SQL
file in the intended project's trusted SQL editor, or use the authenticated
Supabase CLI privately. Do not paste results into chat/CI logs or run them in
a shared screen recording. SQL execution requires the trusted database
operator role; application administrators, authenticated clients, anonymous
clients and service-role API callers do not receive a new function/grant.

The plan returns counts, deletion impacts, manual-review categories and the
current confirmed account email's SHA-256 digest. It omits record bodies,
names and raw email addresses. Keep even this output restricted. Only after
identity/destination verification, copy that digest to
`verification.confirmed_email_sha256`. The digest binds the review to the
current Auth address; it does not replace the ownership check.

```powershell
node scripts/prepare-data-request.mjs prepare CASE_UUID review
```

The helper validates the case and prepares a new SQL file without overwriting
earlier output. The query runs one repeatable-read, read-only transaction and
rolls back. If the subject is absent, confirmed email differs, schema changed
or operator role is wrong, it fails without returning the record packet.

Review mode explicitly selects account/profile information; owned listings,
private notification preferences, pending edits and service associations;
saved providers; related inquiries/messages, ratings and feedback; safe email
job/attempt metadata; upload reservations and candidate file metadata;
durable receipt references and summarized account quota activity. It never
returns password hashes, Auth confirmation/recovery tokens, sessions/refresh
tokens, email worker lease tokens, operational fingerprints, SMTP bindings,
prepared raw MIME or API credentials.

Defaults are at most 5,000 selected records and 25 MiB of serialized record
data. If either bound is exceeded, `limit_exceeded` is true and
`review_records` is null, with complete scope counts retained. Do not call
that a completed or empty export. Prepare a separately reviewed bounded/batched
retrieval with stable cursors and reconcile every count; do not raise limits
or use a truncated dashboard display as the finished response.

## 4. Complete and review an access/export response

The SQL result is **operator review material**, never a send-ready attachment.
Shared conversations and feedback can include other people's details, private
recipient addresses, internal notes, URLs containing sensitive query strings,
and comments about someone else. Review each item and make a release/redaction
decision. An internal label does not itself exempt personal information from
access. Provide the releasable remainder when material can be severed and
record the basis for withholding anything. [OPC access guidance](https://www.priv.gc.ca/en/privacy-topics/accessing-personal-information/obligations-for-organizations/02_05_d_54_ati_02/)

Complete the case's `review` dispositions for these additional sources:

| Source | Operator action |
| --- | --- |
| Legacy/unlinked records and old verified emails | Investigate proven prior identities/addresses and null-link conversation or feedback snapshots. Search only within an approved scope; address reuse alone does not establish ownership. |
| Auth metadata and security records | Assess remaining metadata keys, relevant Auth/audit/service logs, quota pair/network records and administrative actions. Extract appropriate personal information without credentials or other users' security identifiers. |
| Email copies | Review immutable prepared SMTP payload content, attempt/dispatch/recovery records and applicable Resend records. Extract needed content safely; never release raw transport configuration or bearer values. The main query flags prepared copies but excludes them. |
| Files | Inspect relevant image bytes and metadata, not only database filenames. Reconcile paths/URLs in profile, listing, staged edits, messages, feedback and legacy Auth metadata, including legacy non-UUID paths. Candidate ownership is not deletion approval. |
| Support and processors | Search the restricted support mailbox and relevant hosting/geocoding/email/database records using the approved case scope. Determine which third-party-controlled records can be obtained. |
| Retained material | Assess backups, complaints, disputes, evidence preservation and legal holds. Record reasons, access limits and a next review date rather than silently excluding them. |

Provide an understandable JSON/CSV or readable document with field explanations,
information about uses/disclosures and relevant original files where appropriate.
Keep a manifest of released items and counts, redactions/reasons, supplemental
search results and any unavailable material. Consider accessible formats when
needed. Have an authorized second reviewer check any substantial redaction,
disputed identity, privileged material or shared provider/customer history.

Deliver to the reverified destination using an agreed private method. Ordinary
email may be suitable for an acknowledgement or a limited low-sensitivity
response; use an approved restricted transfer or encrypted archive with its
key provided separately for a sensitive/full export. Do not upload exports to
the public photo bucket, reuse an authentication link, or email an unreviewed
SQL dump. Record the delivery/receipt reference and temporary-copy cleanup
date. No export-delivery service is introduced in this checkpoint.

## 5. Plan and carry out deletion through the reviewed procedure

Record whether the person wants listing deactivation, account closure, specific
content removal or broader erasure; these are different actions. Offer access
first for a combined request and preserve information needed to complete an
access/complaint process. Determine lawful holds and explain the scope and any
retention limits before irreversible action.

The read-only plan deliberately reports `execution_ready: false`. Do not use
the Auth dashboard's delete button or a generic `delete from profiles` as a
complete erasure procedure:

- Customer account deletion leaves inquiry/message and feedback snapshots.
- Deleting a provider listing directly cascades through **all associated
  inquiries/messages/jobs**, including other customers' history. The checkpoint
  4 closure contract instead retains a stripped inactive listing shell and
  the other participant's history. Obtain scope confirmation and an approved
  disposition for affected shared records.
- Administrator requests need review of moderation authorship, audit evidence
  and administrator continuity; do not remove the sole operational administrator.
- Outbox snapshots/prepared messages can contain personal information after
  account links change. Some are immutable; do not improvise an UPDATE that
  bypasses their integrity guards. Resolve sending/in-flight work first.
- A public image can have several live or historical references. Replacing
  a photo, expiring a screenshot read link or deactivating a listing is not
  file deletion.

The approved execution plan must identify the exact target/objects
and retention exceptions; stop new writes/uploads and relevant email work;
handle access sessions and signed-token drain; remove/anonymize approved
records and references transactionally where applicable; remove actual files
through the Storage API; then complete Auth closure and reconcile outcomes.
Revoking sessions or banning/deleting an Auth user does not by itself revoke
every outstanding access or signed-upload token. Current upload signing can
continue until `sign_until`, with a signed upload valid for 2 hours afterwards;
allow the latest possible expiry plus an explicit safety margin and check for
late uploads. Record the observed cutoff, expiry and verification times.

See [Supabase user-data management](https://supabase.com/docs/guides/auth/managing-user-data)
and [signed uploads after account deletion](https://supabase.com/kb/troubleshooting/storage-uploads-continue-via-signed-urls-after-account-deletion-6be764).
Owned files may block Auth deletion. Do not directly delete Storage metadata:
that can leave file bytes behind. Do not promise recall of email recipients'
copies, immediate backup removal, or erasure from independent third parties.

Follow the linked retention runbook for the actual `begin`, `erase` and `finish`
commands and their private state reports. Until reviewed live rollout is
complete, log and verify real requests, assess scope, preserve evidence and
respond about remaining steps. Escalate any applicable deadline; do not mark
deletion complete while execution or residual obligations are unresolved.

## 6. Close the case and record residual obligations

Reconcile actual database/file/Auth outcomes with the approved scope. Record
completion or partial completion, retained categories/reasons/review dates,
processor requests, response time and secure delivery reference. Confirm that
public links/files and account access behave according to that disposition.
For restored backups, reapply approved deletions before reopening service.

Send a clear manual response from MyRealHub explaining what was provided or
removed, what remains and why, expected follow-up, and how to question the
decision. Applicable access refusals need reasons and complaint information;
use the [OPC complaint route](https://www.priv.gc.ca/en/report-a-concern/) when
appropriate and professional advice for exceptions.

Remove temporary copies on their recorded cleanup date; keep only the
case/evidence needed under the checkpoint 4 retention policy and any hold.
Do not close the case until delivery and temporary-copy disposition are
recorded. A later request may require a new identity/destination check.

## Validation and launch gates

`npx tsx --test tests/data-request.test.ts` validates case creation, ownership
attestations, safe input handling, schema guards and non-overwriting writes.
`node scripts/test-data-request-review.mjs` executes only the new R9 query
contracts against the guarded disposable local reviewed-schema stack, with synthetic
fixtures and sending disabled. It never targets the linked project.

Checkpoint 4's separate maintenance harness covers erasure, actual file removal
and retry behavior. Before final launch, confirm the proposed retention choices,
incorporate the reviewed process in public policy wording, deploy the matching
contracts/action, and complete qualified professional review in checkpoint 6.
Prior R1–R8 controls are inherited and are not repeated here.
