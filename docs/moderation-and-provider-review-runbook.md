# MyRealHub reporting and moderation

Internal procedure, December 11, 2026. Public contact:
**MyRealHub — myrealhub2026@gmail.com — Ontario, Canada.**

This procedure reuses the existing R1 authorization, R4 listing moderation,
R7 review/feedback tools and R8 conversation history. It introduces no new
customer permissions or independent credential-verification service. Public
Terms/Privacy remain drafts pending appropriate professional review.

## Receive and track a report

Public reports and review requests use `/support#report-content` and the primary
email inbox, including when the reporter cannot log in. Links on a public listing
and its reviews section lead to that route. A mail link prepares a draft; the
person must send it. Existing inbox receipt/reply acceptance is carried forward
from checkpoint 2; no automated email or new report database is introduced here.

Create an opaque case reference and a restricted log in the support workspace.
If using a local case file, keep it under ignored
`audit-artifacts/r9/moderation/<opaque-case-id>/`, with appropriate OS access
controls and encrypted operator storage. Git ignore is not an access control.
Do not store case content in the repository or a public upload bucket.

Record these fields:

| Field | Record |
| --- | --- |
| Reference and receipt | Opaque case ID, original receipt time, operator reference and next review date. |
| Scope | Public listing URL/ID, review reference or the concerned conversation's reference; reported category and concise issue. Do not copy authentication URLs/tokens. |
| Reporter | A private contact/evidence reference and whether ownership/participation has been verified when needed. Do not publicly identify a reporter. |
| Evidence | Minimal relevant content/context, capture date and restricted evidence reference. Avoid unrelated personal details and unnecessary identity documents. |
| State | Received, needs information, under review, temporarily restricted, decision sent, review requested or closed. Record each transition. |
| Decision | Applicable rule, relevant facts, action/scope, reason, acting administrator, action date and user-notice reference. |
| Retention/appeal | Any hold UUID, disclosed/withheld information, appeal/correction reference, completion date and evidence-cleanup review date. |

Acknowledge receipt manually and provide the case reference. Invite follow-up
in the same email thread. A reasonable internal target is triage within two
business days, with urgent privacy/security concerns prioritized when observed;
this is not a 24-hour monitoring or guaranteed takedown promise. Track overdue
work and provide a meaningful update when review is delayed.

## Triage and verify scope

Confirm the content exists and the report identifies the correct listing/review
or conversation. A public content report can be considered without proving an
account exists. Requests to disclose private information, alter an account,
remove a person's own data or act for someone else require the appropriate
ownership/authority checks in the [privacy request procedure](privacy-data-request-runbook.md).

For private conversations, verify the reporter's participation and use only
authorized operator access. A guessed UUID, public name or forwarded link is
not authority to reveal another person's messages. Ask for minimum relevant
context, never passwords, active sessions, sign-in/reset links or full unrelated
inbox exports. Separate a privacy/data request from the moderation decision;
both can share an evidence reference and hold without becoming the same action.

Prioritize exposed personal information, account compromise, impersonation,
fraud and credible threats. Preserve necessary evidence in restricted storage.
Use existing authorized visibility/account controls for containment, and seek
appropriate professional assistance for serious safety or legal issues. Do not
publish allegations or turn a report into an automatic finding of misconduct.

## Review rules and available actions

Treat favourable and negative reviews under the same standards. Consider the
specific content, relevant context, authenticity of the report, the affected
person's response and any correction. Keep a record of the reason for action.
A low score or commercial disagreement alone does not establish a rule breach.

| Content/issue | Existing action and limits |
| --- | --- |
| Incomplete, inaccurate or misleading proposed listing | Return/reject the proposal with a specific reason and request a correction. Use the administrator review page and its current revision; an outdated action should reload through the existing conflict flow. |
| Approved listing with a material concern | Set the listing inactive while appropriate review/correction takes place. Keep the affected person's notice and follow-up in the case log. An ordinary pending edit follows R4's agreed policy: current approved content remains live until a reviewed replacement is published. |
| Rating/review violating the rules | Existing administrator rating controls can hide or mark it removed, excluding it from public text and aggregates, or restore visibility after review. Those controls do not necessarily erase the stored record. Use the separate privacy/retention procedure when erasure is needed. |
| Honest review or supported correction | Retain/restore it or explain the correction process. Record the applicable rule and reasons for the decision. |
| Private-message abuse | Review the authorized conversation evidence and assess an appropriate account/security action. Listing deactivation does not disable an Auth account or recall delivered messages. Auth restrictions need the trusted operator process, with documented reasons and scope. |
| Public image exposing private material | Hiding a listing does not revoke an existing image URL. Preserve any necessary evidence privately, then coordinate reference removal and origin-file cleanup using the reviewed file procedure. Observe access/dispute holds and residual cache handling. |
| Support feedback | Keep administrator internal notes private and use the separate user-reply field for a response. The existing feedback history/status interface is for signed-in feedback; email content reports are tracked in the support case log. |
| Report involving legal rights, a disputed identity, demand for records or possible unlawful content | Verify the requester/authority and obtain appropriate professional advice. Preserve only justified evidence; do not automatically apply a foreign takedown process or disclose participant information. |

Only authorized administrators use listing/rating controls. Do not grant a
reporter provider/admin privileges or use a service key in the browser. The
normal approval controls and transactional/concurrency rules are unchanged.

## Explain the outcome and offer review

Respond through the verified support channel where appropriate. Explain the
content/action concerned, the relevant rule, a concise reason, whether a
restriction is temporary, the correction needed and how to request review.
Share the minimum necessary information; the reporter's private details,
unrelated participants and internal security/evidence material are assessed
separately. Document any reason that limits what can safely be disclosed.

For a review request, link the original case, record the new facts/correction
and assess the decision again. A different authorized reviewer should handle
it where available; otherwise document the conflict/limitation and seek
appropriate assistance without widening data access. Restore content when the
decision warrants it, or explain the continued restriction. Do not invent an
independent appeals body, guaranteed outcome or review service that does not
exist. Quote the case reference in follow-up.

Close only after recording the decision, relevant notice, unresolved issues,
retention/hold disposition and a next review date where necessary. Follow the
[retention schedule](retention-and-cleanup-runbook.md); a moderation removal is
not automatic account or file erasure. Open access requests/disputes may require
evidence retention before disposal.

## Listing approval and public claims

The owner's stated practice is **listing-information review only**. Check
completeness, relevant services/coverage, usable public contact details, image
rights and obvious inconsistency or prohibited content. Approval means the
listing can be published. It does not establish the provider's identity,
licence, qualifications, insurance, professional standing or suitability.

Use “listing approved”, “active listing” or “listing reviewed for publication”.
Do not add a verified/licensed/insured/vetted badge or endorsement without an
actual defined process and evidence. Provider-supplied licence numbers are
labelled as such. Member ratings are not verified purchases or a credential
check. Public listing/search/home notices explain this before hiring, and
the Terms describe the same practice. The administrator controls now refer to
listing approval/publication rather than implying approval of a person's
professional credentials.

Assess the overall impression of copy, metadata, badges and imagery together.
This review consulted the [Competition Bureau's misleading-representations guidance](https://competition-bureau.canada.ca/en/deceptive-marketing-practices/types-deceptive-marketing-practices/false-or-misleading-representations).
The guidance is not a substitute for the final professional policy/claims review.

## Example and test listings before launch

The December 11 read-only hosted inventory identified all **12** source-seeded
provider/owner pairs, including **7 active examples**, within 13 total listings
and 8 active listings. All 12 still had the original owner and a reserved
example-domain Auth email. None of those twelve owners is an administrator.
The owner separately confirmed that the remaining active, owner-created
**Northline Realty Group** is also a test listing and should be hidden. Its
real account must remain usable and its seven inquiries must be preserved.
No private email, password or inquiry body was returned by the inventory.
These counts are a dated observation, not an automatic future count.

Migration `20261211030000` prepares a targeted quarantine:

- Recognize only the twelve explicit provider/owner pairs from `seed.sql`,
  together with their reserved fixture Auth domain. A business name, UUID shape
  or domain by itself never classifies a listing as an example.
- Stop if a matched account is now an administrator; require manual review
  instead of risking an administrator lockout.
- Hide matched listings, turn off new inquiries/alerts, cancel unsent related
  notifications, and archive their existing threads without deleting content.
- Ban only the matched fixture provider logins and prevent those same example
  identities from being republished, including through a direct status change.
- Preserve transferred listings, accounts with a genuine changed identity,
  unrelated same-name listings, other user data and the original histories.

Migration `20261211040000` handles the additional owner-confirmed test listing
by its exact reviewed listing/owner pair. It makes that listing inactive,
turns off inquiries/alerts, archives its existing threads and cancels unsent
notification work without deleting history. It **does not change or ban the
real owner's Auth account or personal profile**. An unexpected ownership change
stops the migration for review. A publication guard prevents accidental
reactivation of the identified test listing. If it is later intended for a real
business, review that change and explicitly lift the restriction through a
reviewed database change; renaming a test listing does not establish that it is
a genuine business.

On the observed data, applying both quarantines will leave no active listings.
The directory must show its honest empty state until genuine listings have
completed the normal review; do not restore examples to make it look populated.

The source's local sample seed now creates inactive listings with inquiries/
alerts off. A fresh reset remains a development fixture import. Existing R1's
prohibition on remote seed import is carried forward; never run `--include-seed`
against production. The fictional homepage fallback was removed, so an empty
or unavailable provider query does not invent businesses or profile links.

Before applying the quarantine to a hosted database, run
`supabase/operations/review-example-providers.sql` read-only in the intended
project, privately review changed ownership/identity and any administrator
exception, and preserve the before-state report. Pause notification dispatch
and let any claimed delivery finish or resolve it before the quarantine; a
database cancellation cannot recall an email already handed to SMTP. Apply
only the two reviewed quarantine migrations during rollout, then repeat the
read-only inventory to confirm no matched example is active, fixture logins are
blocked and the real owner remains unbanned. Preserve saved histories and confirm
customer access and the real owner's existing access. Account bans do not
revoke every previously issued JWT;
resolve outstanding sessions and the configured token-expiry window before
unrestricted launch. Do not treat an old token's existence as a new verified
provider identity.

Do not repurpose a seed profile for a real business as a shortcut. Use a new
confirmed account/listing and the normal review process; review any historical
sample content before an exceptional transfer. Any additional test listing
outside the twelve source pairs needs individual classification. Do not ban
or remove a real person merely because a business name resembles an example.

Checkpoint 5 prepared and verified the quarantine locally. During
[checkpoint 6](r9-checkpoint-6-rollout.md), both quarantines were applied to the
hosted database on December 11: thirteen test listings are inactive, twelve
fixture owners are banned from new login and the real owner's account remains
unbanned. Saved history and prior delivery outcomes are preserved. Existing
email delivery was restored after verification. The R9 application is now
deployed at `58cf954`; thirteen focused public checks confirm the new reporting
routes/copy and honest empty directory on the live site. The owner-run account
photo acceptance subsequently passed and its new signing/profile/Storage match
was confirmed read-only. Final policy review is deferred and both cleanup flags stay off. The owner's confirmed
retention choices were not silently activated by this quarantine.
