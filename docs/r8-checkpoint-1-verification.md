# R8 checkpoint 1: complete inbox query foundation

Date: December 10, 2026 (America/Toronto).
Status: **Checkpoint 1 complete locally and in isolation. R8 remains in progress.**

The workspace was clean on
`MYR-55-R8-Provider-Profile-Links-and-Messaging-Reliability` before implementation.
Its base is `8de1c3d`, the merge of R7 PR #43, including final R7 notes `e8840ea`.
The owner completed R7's commit/sync/merge handoff before R8 began.

## Existing work carried forward

Completion records and the relevant existing interfaces were consulted to avoid
repeating earlier deliverables or their manual acceptance checks.

| Task | Existing work reused by R8 |
| --- | --- |
| R1 | Account ownership, protected database entry points and fail-closed role checks. The new functions receive their own authorization tests. |
| R2 | Existing verified sessions, role capabilities and dashboard authorization. The owner's separate fresh-account confirmation/resend retest remains deferred, not passed. |
| R3 | The agreed customer-to-provider flow and provider accounts' customer capabilities; public listing approval remains an administrator operation. |
| R4 | Listing saves already preserve the stored slug when the business name changes. The transactional save and slug-retention evidence in [checkpoint 2](r4-checkpoint-2-verification.md) is reused; no duplicate URL migration or rename test was added here. |
| R5 | Existing email delivery, private notification preferences and verified-email synchronization. New read projections do not read notification preferences or send email. |
| R6 | Inquiry submission identities, saved inquiries, durable outbox, retries and administrator recovery. No replacement submission or notification workflow. |
| R7 | Message/status idempotency, mutation quotas and error behavior. Read-only refresh will use the new queries, leaving those write paths intact. |
| R9–R12 | These remain future readiness work. This checkpoint does not claim their privacy/operations/scale/map acceptance criteria. |

## Implemented contract

Additive migration `20261210010000_add_paginated_inbox_reads.sql` introduces
two authenticated read RPCs and supporting indexes/private projections.
It does not change existing table grants, RLS policies, write RPCs or inbox UI.

- `get_my_inbox_page`: 25 conversations per page, literal case-insensitive
  search across all authorized inquiries and message bodies, an unread filter,
  and complete filtered/overall/unread conversation totals. Page numbers are
  bounded and clamp to the available history. Search input is bounded to 200
  characters; SQL wildcard characters are treated literally.
- `get_my_inbox_thread`: the newest 50 messages in chronological order, with
  a timestamp/UUID cursor for older pages. Full database timestamp precision
  and deterministic ID ordering prevent skips at equal timestamps.
- Customer history retains one conversation per inquiry. Provider history
  groups all authorized inquiries by customer identity or normalized legacy
  email **before** pagination. The provider's reply target remains the newest
  nonarchived inquiry; an older inquiry ID still resolves its complete group.
  An opaque stable group key does not expose the customer's email.
- Neither endpoint accepts a caller-selected account owner. Actor identity is
  derived from Auth and the existing canonical account guard. Customers cannot
  request a provider inbox; providers retain access to their own customer inbox.
  Anonymous, service-role, administrator, missing-profile, unconfirmed and banned
  actors cannot use these customer/provider endpoints. Unrelated and missing
  thread IDs have the same null/not-found outcome.
- The public security-definer functions have an empty search path and bounded
  statement/lock timeouts. Only `authenticated` receives execution; the private
  helpers are inaccessible to public/anonymous/authenticated/service roles.
  Membership is checked inside the public functions, not delegated to the client.
- Explicit response projections omit notification preferences. Inactive or
  unpublished listing details and links are redacted from customer history;
  historical messages remain available to their authorized participants.

`lib/messages/inbox-query.ts` validates the query/cursor inputs;
`lib/messages/inbox.ts` validates and whitelists the RPC responses;
`app/messages/inbox-actions.ts` enforces the existing mode capabilities.
Malformed responses and transport/database failures return generic errors.
Reads do not mark messages read, create mutation receipts, charge write quotas,
revalidate pages or enqueue email. Selection/read-state changes will be connected
deliberately in the UI checkpoint.

## Verification

| Check | Result and boundary |
| --- | --- |
| Fresh migration replay | All 55 migrations applied to a new seed-free R8 stack; local history names/versions match the repository. Production was not queried or changed by this checkpoint. |
| New SQL suite | **54 assertions passed.** More than 100 inquiries/groups, complete pagination, grouped thread identity, buried-message search, literal wildcard handling, unread totals, microsecond cursors, private listing redaction and new endpoint permissions. Tests roll back. |
| New authenticated API harness | **5 scenarios passed.** Real local Auth/PostgREST calls load 130 inquiries, scoped full-history search, provider grouping and all 61 messages through cursor pages; reads leave read markers, receipts, quotas and email jobs unchanged. |
| New unit/action tests | **9 passed.** Input bounds, role/mode guards, exact RPC arguments, response whitelisting, private-field isolation, missing-thread behavior, malformed data and safe failures. |
| Required application check | ESLint, TypeScript, **363 unit/action tests**, and the optimized Next.js 16.4.6 build passed. No TSX components changed, so earlier browser/component/manual suites were not repeated. |
| Final isolated catalog/cleanup | Both public RPCs and both private helper ACLs/settings match the intended contract. Zero fixture accounts/profiles/listings/inquiries/messages, notification jobs, quota operations and write receipts remain. No Cron jobs are active in this disposable stack. |

The dedicated workdir is `audit-artifacts/r8/checkpoint1/isolated`, project
`myrealhub-r8-inbox-20261210`, API `127.0.0.1:55821`, database
`127.0.0.1:55822`. It has no seed data or real email transport. Existing R6/R7
test stacks were left untouched. Only the new R8 SQL suite was executed here;
completed earlier SQL suites were not duplicated.

Commands used after isolated setup:

```powershell
supabase test db --workdir audit-artifacts/r8/checkpoint1/isolated
npx tsx --test tests/inbox-queries.test.ts
node scripts/test-inbox-reads.mjs audit-artifacts/r8/checkpoint1/isolated
npm run check
```

Sanitized results and source hashes are saved in ignored
`audit-artifacts/r8/checkpoint1/verification.json`, alongside the SQL/API/check
logs and local catalog metadata. Test credentials and local service keys are
kept out of those artifacts and application responses.

## Remaining R8 work

The dashboard still uses its existing query/UI. This checkpoint supplies the
tested foundation; it does **not** yet make full-history navigation available
on the live site. Connect pagination, search and older-message loading next,
then implement deliberate incoming-message refresh that preserves selection,
drafts and scroll position. Complete the new UI/refresh tests and the owner's
manual two-browser checks before the coordinated database/application rollout.

Migration 55 is isolated-only. The last verified production baseline remains
`d5a9ab0` / schema 54 from R7; there was no production migration, deployment,
live email or account change in this checkpoint. No commit/sync was performed.
Do not deploy this foundation as an R8 completion claim.
