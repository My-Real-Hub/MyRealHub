# R9 checkpoint 5 moderation and example listings

Date: December 11, 2026 (America/Toronto).

**Implementation and local verification complete. R9 remains in progress.**
The reporting procedure, public claims and test-listing quarantines are ready
for review. Neither quarantine has been applied to the hosted database. All
R9 work remains uncommitted on
`MYR-56-R9-Privacy-Terms-Support-and-Data-Lifecycle`; earlier checkpoint changes
are preserved. No commit, sync, deployment, production write or email send was
performed.

## Reporting and review behavior

The [moderation runbook](moderation-and-provider-review-runbook.md) defines
email intake, a restricted case log, triage, authority checks for private
messages, evidence/hold handling, temporary visibility restrictions, decisions,
notices, corrections, review requests and closure. It uses the existing R1/R4/R7
administrator controls and the support inbox whose receipt/reply test the owner
already completed. Those earlier features and real-mail tests were not rebuilt
or repeated.

Public provider pages now link **Report this listing** and **Report a review**
to Support's content-report section. Support explains the email process,
follow-up case reference and review requests. The link prepares a fixed-recipient
email draft; it does not send one. Terms explain consideration of context and
corrections rather than treating a report as proof.

Home, search and provider pages share an explicit notice: approval reviews
listing information for publication and does not independently verify identity,
licence, qualifications or insurance. A licence number is labelled **provider
supplied**; member ratings/reviews are not represented as verified purchases.
Administrator labels now refer to listing approval. Unsupported “trusted” copy
and the fictional homepage-provider fallback were removed. An empty provider
query shows an honest empty state. Public contact remains MyRealHub,
`myrealhub2026@gmail.com`, Ontario, Canada; no operator name or secondary email
was added.

Privacy and Terms are still draft/noindex. The common policy date is December
11 to reflect these changes. This checkpoint does not establish professional
policy review or publish the final policies.

## Dated hosted inventory and owner decision

Read-only queries confirmed hosted schema **56**, thirteen listings and eight
active listings. All twelve source-seeded provider/owner pairs still match
their original owners and reserved example-domain Auth emails; seven are
active, none of those owners is an administrator, and none is banned. The
inventory returns only listing identifiers/public business details, role/domain
booleans and aggregate inquiry counts, not private emails/passwords or messages.

The remaining active listing is a separate owner-created **Northline Realty
Group**. The owner explicitly chose **Hide it as a test listing**, preserving
the real account and conversation history. Its reviewed ID/owner pair and seven
existing inquiries were confirmed read-only; no unsent notification jobs were
present at that observation. It is not treated as a genuine business merely
because it was user-created.

| Prepared change | Scope and safeguards |
| --- | --- |
| Migration `20261211030000` | Quarantine only twelve exact source provider/owner pairs whose current Auth domain remains reserved for examples. Hide listings, stop inquiries/alerts, archive threads, cancel unsent jobs and ban those fixture owners. Abort on an administrator match. Private publication guards block accidental activation. |
| Migration `20261211040000` | Hide the one owner-confirmed test listing using its exact reviewed pair. Preserve the real Auth account/profile unchanged and keep history accessible to both participants. Abort on an unexpected owner change; prevent accidental republication. |
| Local `seed.sql` provider section | Create examples inactive with inquiries/alerts off. No seed import was executed. The R1 prohibition on remote seed imports remains. |
| Read-only inventory | `supabase/operations/review-example-providers.sql` supports before/after review of source lineage and the owner-confirmed test listing without returning private email addresses. |

Names, UUID patterns or email domains alone never select a listing. Transferred,
changed-identity and unrelated same-name controls remain unaffected. The
quarantine is unpublication, not account/content erasure; it does not remove
already-public image bytes or recall email copies. Existing retention/holds
govern those records. The reviewed schema manifest is now **60**; these two
migrations add private functions/guards but no new personal-data tables.

## Verification of the new boundaries

Story: a visitor sees an accurate review disclosure, follows a listing/review
report to the correct public support channel, and can understand how to request
another review; quarantined examples disappear from public data while readable
participant history and the real owner's login remain intact.

| Check | Result and boundary |
| --- | --- |
| `node scripts/test-moderation-readiness.mjs` | **12 passed** on isolated schema 59: six database/Auth/seed scenarios and six desktop/mobile page-flow scenarios. The helper warning about normalized static JSX keys was fixed; the second run passed without it. |
| `node scripts/test-confirmed-test-listing.mjs` | **3 passed**, applying migration 60 only to the isolated database: exact scope/account preservation; login, participant history and job cancellation; publication/ownership-change protection and private grants. |
| `npx tsx --test tests/data-request.test.ts` | **7 passed** against the updated reviewed schema-60 manifest. Existing privacy query scope was reviewed; no new data class was introduced. |
| Native Next public-page browser checks | **4 passed**: desktop/mobile Terms and Support on the optimized local production server, updated date/contact/links, page errors, overflow and serious/critical automated accessibility checks. |
| Targeted lint, TypeScript, optimized Next build | Passed. New test/helper scripts also pass targeted lint. |
| Visual inspection | Desktop and mobile screenshots of the actual provider component show readable review/licence labels and report links without clipped content. |

The isolated story harness bundles the **actual page source** and uses actual
anonymous reads against the disposable Supabase database. It explicitly
substitutes Next transport/session handling and unchanged client forms/map
controls. Its twelve results do not claim a native Next inbox/login browser
test. Separately, the four Terms/Support checks use the native optimized Next
server. Browser contexts block non-GET and unrelated/external requests; no
support email was sent and no live business/quota write was exercised.

The reused seed-disabled stack is `myrealhub-r8-inbox-20261210`, API localhost
55821/database 55822. Each harness checks the exact project/ports, empty fixture
tables, inactive Cron, disabled email sending and both cleanup flags off.
Synthetic identities use reserved example or `.invalid` addresses and random
passwords. All owned fixture accounts, records and quota entries were removed
after each run. Final local schema is 60 with no remaining fixtures. No old
migration replay or R1–R8 suite was repeated. Ignored evidence and screenshots
are under `audit-artifacts/r9/checkpoint5/`.

## Remaining R9 work

Checkpoint 6 must coordinate the Git/deployment handoff, apply reviewed pending
migrations and verify the hosted result. Pause notification dispatch and resolve
in-flight work before quarantine; cancellation cannot recall a claimed SMTP
send. Verify fixture access is blocked and the real account remains usable,
preserve history, and resume appropriate operations afterwards. On the observed
data, both quarantines leave **no active providers** until genuine listings are
approved. Do not repopulate the directory with examples.

The proposed checkpoint 4 history/retention choices still need owner confirmation;
neither “next checkpoint” nor the test-listing decision confirms those unrelated
choices. Cleanup stays disabled. Vendor retention settings, appropriate
professional review, any resulting policy changes and final policy publication
remain open. The separate R2 fresh-signup confirmation/resend retest is still
deferred. **R9 is not complete.**

Subsequent [checkpoint 6 preparation](r9-checkpoint-6-rollout.md) records the
owner's December 11 confirmation of the history choice and three cleanup
periods. The owner confirmed professional review has not yet occurred and
requested a review package. Those later choices do not represent live activation.
