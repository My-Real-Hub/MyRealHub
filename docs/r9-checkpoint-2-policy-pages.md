# R9 checkpoint 2 policy and support pages

Date: December 10, 2026 (America/Toronto).

Status: **Checkpoint 2 complete.** Local page implementation, automated checks,
owner page review and the primary support-inbox receipt/reply test passed.
Professional review and the final published version remain checkpoint 6 work.
R9 remains in progress.

The workspace remains on
`MYR-56-R9-Privacy-Terms-Support-and-Data-Lifecycle`. Checkpoint 1 documentation
is preserved alongside this work. No database migration, production data
change, email send, commit/sync or deployment was performed.

## Public entry points

| Route | Behavior |
| --- | --- |
| `/privacy` | Plain-language account, listing, conversation, review, feedback, upload, location, browser-state and support disclosures; private/public distinctions; service providers/U.S. processing; current retention limitations; contact and data-request routes. |
| `/terms` | MyRealHub branding; accounts for adults at their local age of majority; directory/provider relationship, account/content responsibilities, actual listing-review scope, inquiry/email status, reporting/moderation, closure requests and preserved mandatory legal rights. |
| `/support` | Account/listing help, password-reset and feedback links, privacy/correction/access/export/deletion request drafts, content reports and the primary MyRealHub inbox; no login needed to email the team. |

The shared footer links to all three pages. Each has a date, unique title,
canonical URL, page navigation and a table of contents. Privacy and Terms are
visibly marked **Draft for review** and carry `noindex` until finalization.
Support is a public contact page, not an automatic request-processing form.
The recorded operating location is **Ontario, Canada**, with no city.

`lib/public-information.ts` holds the public contact/date/link constants.
`components/legal/` provides the shared page structure and contact presentation.
These public constants do not import SMTP, service-role or private environment
configuration.

## Email contact behavior

Public contact: MyRealHub, `myrealhub2026@gmail.com`.

The owner's latest instruction supersedes the earlier named-operator and
secondary-contact choices: use **MyRealHub only**, with no personal names or
personal/backup email address in the public contact or policy wording. The
MyRealHub name remains unregistered; the drafts do not claim incorporation or
a separate registered legal entity. Accounts are for adults who have reached
the age of majority where they live; both policy drafts reflect that decision.

Topic links use fixed recipients and percent-encoded subjects/prompts. They
never insert a session, current page query, authentication link or private
account data into a draft. No CC/BCC or automatic forwarding is added. The copy
explains that a link opens an email draft and that the user must send it in
their own email service. If no mail client opens, the addresses remain visible
for copying. The page suggests checking junk/spam for a reply.

The access/export/deletion links are request channels. They do not claim that
clicking a link exports information, deletes an account or logs a received
support request. Identity verification, execution, retention and completion
records are covered by the later [request runbook](privacy-data-request-runbook.md)
and [retention/cleanup procedure](retention-and-cleanup-runbook.md), with live
activation still pending reviewed policy choices and deployment.

## Policy accuracy and review

The drafts use the [checkpoint 1 inventory](r9-checkpoint-1-data-inventory.md).
They describe current behavior rather than promise a new retention deadline,
automatic deletion, private account-image URLs or independently verified
providers. They distinguish a saved inquiry from its email notification and
an inactive listing from a deleted account. Existing R1–R8 behavior is inherited.

The public-contact and age-eligibility decisions are recorded above. There is
no new Terms-acceptance checkbox,
claim of recorded consent, date-of-birth collection or technical age
verification in this checkpoint. Professional review must assess the final
contracting-party identification under the brand-only public preference,
eligibility/acceptance approach, collection
notices, applicable privacy/consumer law, policy-change notice and any required
business-contact information. Subsequent retention, deletion and moderation
changes must update these drafts to match the implemented procedures.

Before final publication, verify the deployed mapping configuration against
the service-provider disclosure; the source uses OpenStreetMap tiles by
default with an environment override. Detailed production tile-service
capacity/terms verification remains R12 work. Provider-specific log, backup,
email tracking and retention settings also remain to be incorporated into the
final review rather than inferred from a region code.

Preparation consulted the
[OPC policy guidance](https://www.priv.gc.ca/en/privacy-topics/privacy-for-businesses/appropriate-handling-of-personal-information/collecting-personal-information-and-consent/02_05_d_56_tips2/),
[meaningful-consent guidance](https://www.priv.gc.ca/en/privacy-topics/privacy-for-businesses/appropriate-handling-of-personal-information/collecting-personal-information-and-consent/consent/gl_omc_201805/),
[outsourcing guidance](https://www.priv.gc.ca/en/privacy-topics/employers-and-employees/outsourcing/02_05_d_57_os_01/)
and [privacy-complaint information](https://www.priv.gc.ca/en/report-a-concern/).
These references and the source inventory do not substitute for R9's required
professional review.

## Local verification

The story under test is: signed-out visitor → footer/policy navigation → public
page → readable information or a correctly addressed email draft. Email-client
sending and receipt are outside the website boundary.

- Targeted ESLint passed for the new pages/shared components, footer, public
  constants and focused browser tests.
- Optimized Next.js 16.4.6 build, including TypeScript, passed with all three
  new routes in the route manifest.
- Cookie-free HTTP GETs returned 200 for all three pages without redirecting
  to login. The MyRealHub inbox was present and the city was omitted. A final
  readback also verifies the removed personal contact information is absent.
- **Eight** focused Chromium desktop/mobile checks passed: public rendering,
  one visible main heading, metadata/date, no horizontal overflow, no browser
  page errors, no serious/critical automated WCAG findings, draft status,
  valid table-of-contents anchors, footer navigation and email URI contents.
- New browser tests use fresh anonymous local contexts. External requests,
  unrelated page prefetches and non-GET requests are aborted before they can
  reach data-backed routes or consume business quotas. Mail links are inspected,
  not opened or sent. No owner browser/account session was automated.
- Desktop and mobile captures were inspected. Browser reports, screenshots,
  build output and the HTTP record are under ignored
  `audit-artifacts/r9/checkpoint2/` (the standard browser report is also ignored).

Earlier authentication, database, mail-worker and role acceptance suites were
not repeated. None of the above establishes legal review, real mailbox receipt
or the final live deployment.

## Owner acceptance

The owner approved the pages and, on December 10, confirmed that the support
test email arrived and the reply came through. This establishes that the
published primary contact can receive mail and respond. The agent did not
send an email or automate a personal mailbox. No particular email-client
launch behavior is inferred from this report.

Professional review, the final effective versions and live verification remain
R9 checkpoint 6 acceptance. The draft banner/noindex and any needed collection
notices/acceptance mechanism must be reviewed as part of that release.
