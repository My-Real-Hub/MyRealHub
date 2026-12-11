# MyRealHub policy review brief

Prepared December 11, 2026 for an Ontario/Canadian privacy and online-services
legal reviewer. Public contact: **MyRealHub — myrealhub2026@gmail.com — Ontario,
Canada**. The policies remain drafts; professional review is not yet recorded.

## Service and operating facts

MyRealHub is a directory for customers and real estate service providers, with
accounts, public listings, inquiries, conversations, reviews and support
feedback. The MyRealHub business name is not yet registered. The owner wants
only the brand and primary support email on the public website, with no personal
operator name, personal email or city. The actual responsible operator and any
business structure must be disclosed privately to the reviewer. Do not assume
an unregistered brand is a separate legal person.

Accounts are intended for adults at the age of majority where they live.
Provider approval reviews listing information for publication, with no
independent identity, licence, qualifications or insurance checks. Ratings are
not verified purchases or professional endorsements. Customers make their own
arrangements with providers. Assess these statements against the actual launch
business model and any planned fees before finalizing the Terms.

## Material to review

| Material | Review copy or authoritative source |
| --- | --- |
| Privacy Policy | `app/privacy/page.tsx`; readable local snapshot `audit-artifacts/r9/checkpoint6/review-copy/privacy.txt` |
| Terms of Service | `app/terms/page.tsx`; snapshot `audit-artifacts/r9/checkpoint6/review-copy/terms.txt` |
| Public support and reporting | `app/support/page.tsx`; snapshot `audit-artifacts/r9/checkpoint6/review-copy/support.txt` |
| Data map and processing locations | [Checkpoint 1 inventory](r9-checkpoint-1-data-inventory.md) |
| Access, export and deletion | [Privacy request procedure](privacy-data-request-runbook.md) |
| Retention and file handling | [Retention procedure](retention-and-cleanup-runbook.md) |
| Listing claims, moderation and examples | [Moderation procedure](moderation-and-provider-review-runbook.md) |
| Technical verification and its limits | [Checkpoint 4](r9-checkpoint-4-verification.md) and [checkpoint 5](r9-checkpoint-5-verification.md) |

The readable snapshots contain public policy text only. They are local review
copies, not proof of publication or a live policy effective date. Give the
reviewer the minimum relevant material; no repository credentials, production
exports, customer messages, authentication URLs or private screenshots are
needed for an initial policy engagement. Share private operating facts through
the agreed confidential channel.

## Questions requiring professional assessment

1. Identify the responsible contracting party and privacy official while the
   business name is unregistered. Determine whether a role title and suitable
   business contact details can meet applicable requirements while respecting
   the owner's public-name preference, and what additional disclosures are
   needed. No home address or personal name should be published automatically.
2. Confirm the applicable federal/provincial privacy and consumer rules for the
   intended users and service areas, including any additional geography,
   language or sector obligations. Ontario operation alone does not settle the
   scope of every user's rights.
3. Assess meaningful consent, notices at collection, adult eligibility,
   publication of review names/photos and the acceptance/change-notice process
   for the Terms. The current account flow has no newly added policy checkbox,
   age-verification service or historical acceptance ledger.
4. Review public versus private data, public account/listing image URLs,
   original image metadata, precise location, recipient email copies, support
   correspondence and necessary technical/security identifiers.
5. Review processing by Supabase, Vercel, Resend, Geoapify, map tile services and
   Gmail, including cross-border transparency, contracts/subprocessors,
   safeguards, deletion assistance and actual log/backup lifetimes. Use the
   [processor retention worksheet](r9-processor-retention-review.md).
6. Assess the proposed retention periods and support-assisted access/deletion
   procedure, response requirements, identity verification, exceptions, holds,
   shared conversations, quoted information, processor copies and restore
   handling. Operator consent to a period is not a legal retention rule.
7. Review listing-information-only approval, provider-supplied licence numbers,
   ratings, non-endorsement wording and moderation/reporting/appeal procedures.
   Check the overall public impression, including home/search/profile copy.
8. Assess content permissions, user responsibilities, service availability,
   liability/consumer-rights wording, dispute/governing-law clauses and any
   required complaint remedies. Preserve rights that cannot be waived.
9. Identify any remaining incident-response, staff training or governance work
   needed before launch. Do not describe source tests as a legal-compliance
   certification or represent unimplemented procedures as an operating service.

The [OPC accountability guidance](https://www.priv.gc.ca/en/privacy-topics/privacy-laws-in-canada/the-personal-information-protection-and-electronic-documents-act-pipeda/p_principle/principles/p_accountability/)
describes designated responsibility, documented practices and oversight of
third-party processing. These are review topics, not a finding that the draft
already satisfies every applicable obligation.

## Engagement and review record

Ask a lawyer with relevant Ontario/Canadian privacy and online-business
experience for scope, a fee quote, timing and the materials needed. The
[Law Society Referral Service](https://lsrs.lso.ca/lsrs/redefineLocale.action?currentLang=en)
can help Ontario residents seek a representative. Its initial consultation is
up to 30 minutes; do not treat that as a free full document review. Agree to
fees privately before retaining anyone. No reviewer has been contacted or hired
by the application or this checkpoint preparation.

Record the review date, qualified reviewer's private reference, exact reviewed
file versions/digests, findings, required wording/behavior changes, resolved
items and any outstanding launch restrictions. Store confidential advice outside
Git. After changes, return materially changed wording to the reviewer as needed;
an earlier review does not automatically cover a later revision.

Only publish the final policy revision and remove draft/noindex after the
agreed review and operating conditions are met. Follow the
[checkpoint 6 release sequence](r9-checkpoint-6-rollout.md). Professional review,
publication and rollout remain separate acceptance items.
