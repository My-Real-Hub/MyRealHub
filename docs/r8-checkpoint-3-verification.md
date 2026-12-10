# R8 checkpoint 3: incoming messages and preserved local state

Date: December 10, 2026 (America/Toronto).
Status: **Checkpoint 3 complete locally and in isolation. R8 remains in progress pending rollout and live acceptance.**

Branch remains `MYR-55-R8-Provider-Profile-Links-and-Messaging-Reliability`,
based on `8de1c3d`. The earlier uncommitted R8 checkpoints were preserved.
No commit/sync, production migration, deployment, real account or email change
was performed. R1–R7 work, including R4's stable slugs, remains inherited.

## Refresh behavior

- Visible, online inboxes check about every 15 seconds. Focus, returning to a
  visible tab and reconnecting request a fresh check. Refresh messages provides
  an explicit retry without navigating or reloading the page.
- Hidden/offline tabs cancel active reads and pause automatic checks. Requests
  do not overlap; writes, selection, page navigation and older-history loading
  invalidate a competing refresh before it can replace the user's newer state.
- Failures retain the current messages, filters, selection and drafts. The next
  automatic attempts back off to 30, 60 and then 120 seconds. A request has a
  20-second client timeout. An expired session stops automatic retries until a
  manual or focus/reconnect trigger. Errors do not move focus out of a draft.
- Message IDs merge incoming history without duplicates. A reader at the bottom
  follows new replies. A reader above the bottom keeps the same message and
  offset; a new-message button offers an explicit jump to the latest reply.
  The list's reading anchor is preserved as well.
- Reply text, caret position, per-thread provider notes and frozen draft targets
  survive incoming updates. If another browser archives the conversation, its
  unsent reply/note remains visible for copying, with sending disabled.
- Background reads do not mark messages read. Mark as read uses checkpoint 2's
  scoped, quota-controlled snapshot marker when explicitly selected. Polling
  neither consumes mutation allowances nor enqueues email.

The new private POST handler is `/api/messages/inbox/refresh`. It reuses the
existing authenticated page/thread RPCs through the normal caller session.
It bounds the actual JSON body to 2 KiB, rejects cross-origin/browser cross-site
requests, checks the current profile's mode capability, and returns generic
errors with `Cache-Control: private, no-store` and `Vary: Cookie`.
The client supplies no owner ID, service key or notification acknowledgement.

This read transport avoids Next.js's sequential Server Action dispatcher, so a
background check can be cancelled independently of reply/status actions. The
installed Next.js 16.4.6 route/action documentation was consulted. Existing
R7 write actions and R5/R6 delivery operations were not replaced.

## Joining missed message pages

One refresh returns at most three 50-message pages. A full-precision timestamp
and UUID anchor identifies the already known history. If a tab has missed more
than that window, bounded requests continue from an older cursor while keeping
the current message view intact. The client buffers the pages until they join
the known history, then merges them together. Later replies are picked up by
the next normal check; they do not change the frozen head of an in-progress
catch-up operation.

Continuation requests are paced at 250 ms and yield to the normal interval
after ten chunks. Cancellation, errors and reconnects preserve safe progress;
navigation or a write invalidates a stale operation. Older-history pagination
progress is retained after the gap is joined. Cursor comparisons preserve
microseconds and use deterministic UUID ordering, independent of browser locale.

The existing DTO validation was moved, without relaxing its checks, to the
shared pure `inbox-contract.ts`. Both server loaders and the refresh client
whitelist the same data. Response validation bounds page counts and rejects
duplicate, out-of-order, mismatched-thread and inconsistent gap/cursor responses.

## Verification

| Check | Result and boundary |
| --- | --- |
| Required application check | ESLint, TypeScript, **389 unit/action tests**, and the optimized Next.js 16.4.6 build passed; the new API route appears in the build output. |
| New unit coverage | **14 new cases**: bounded anchors/continuations, resumable gaps, response privacy/validation, route session/mode/body/origin/cache behavior, private same-origin transport, timing, backoff, cancellation and overlap prevention. |
| Related rendered UI | **28 passed**, including nine new refresh cases and the 19 affected inbox/write/layout checks from checkpoint 2. Tests use actual components, synthetic data, controlled time and blocked network. |
| Two-session local integration | **Five scenarios passed** using the actual components, refresh route, read/write actions, local Auth/PostgREST and isolated SQL. Independent browser contexts verified replies in both directions, drafts/notes/caret/reading anchors, explicit Show latest, offline/reconnect and a 171-reply gap with no missing/duplicate messages. |
| Read-only integration invariants | Read-marker fingerprints remain unchanged by background refresh after each send/bulk fixture. No email job is created. No browser errors remain. Local fixture accounts and related data are removed afterward. |
| Layout review | Current desktop/mobile captures use the actual production CSS. Mobile refresh/search/page controls fit without horizontal overflow. The refreshed customer capture shows retained draft/history and the new-message control. |
| Existing SQL evidence | Checkpoint 2's **79 passing R8 SQL assertions** are carried forward. There is no SQL or schema change in checkpoint 3, so that suite and earlier R1–R7 manual/SQL/stress checks were not duplicated. |

The two-session harness explicitly substitutes the framework session/cache and
Server Action transport with local fixture infrastructure. The actual refresh
HTTP handler and authenticated database RPCs execute against the dedicated R8
database. This is not a claim that Next.js/Vercel production cookies, deployment
protection or a real recipient mailbox were tested here; those boundaries remain
for the coordinated rollout and the owner's live browser checks.

The integrated browser run caught a native browser timer-binding error that
the pure scheduler tests did not reproduce. It was corrected before the final
passing runs; the two-session scenarios and captured browser-error check now
cover that path.

Commands:

```powershell
npm run check
$env:R8_INBOX_CAPTURE='1'
npx tsx --test tests/components/inbox-history.test.ts tests/components/inbox-refresh.test.ts tests/components/conversation-quotas.test.ts
Remove-Item Env:R8_INBOX_CAPTURE
node scripts/test-inbox-refresh.mjs audit-artifacts/r8/checkpoint1/isolated
```

The harness refuses targets outside the known R8 local project/API port and
requires an empty fixture baseline. SMTP credentials are never read or sent.
The existing R6/R7 isolated stacks are untouched. Logs, source hashes, sanitized
results, current layout captures and final catalog/cleanup metadata are under
ignored `audit-artifacts/r8/checkpoint3/`; see `verification.json`.

## Remaining R8 work

Prepare the coordinated database/application rollout, verify hosted migration
history and deploy the committed R8 source in the correct environment. Then
complete the owner's real customer/provider browser checks, including a reply
in each direction while the recipient keeps a draft open, before marking R8
complete and finishing its Git handoff.

No new migration was added here. Migrations 55–56 remain isolated-only; the
last verified production baseline remains R7 `d5a9ab0` / schema 54. Production
was not rechecked by this checkpoint. The separately deferred R2 fresh-account
confirmation/resend test remains a launch item and is not counted as passed.
