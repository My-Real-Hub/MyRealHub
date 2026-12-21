# R11 checkpoint 2 — Production directory rollout

**Checkpoint 2 complete, December 20, 2026 (Toronto).** The owner separately
approved migration 63 for Production, then released tested R11 source
`6d01908`. Database and live application verification passed. All six rollout
steps below are complete; they remain documented for review. R11 is still in
progress; [checkpoint 3 load results](r11-checkpoint-3-directory-load.md) are
recorded separately.

## Release and environment evidence

| Item | Verified state |
| --- | --- |
| Branch | `MYR-58-R11-Performance-Search-Engine-Optimization-Accessibility-and-Browser-Compatibility` |
| Synced candidate | `6d0190848afb048a9cf0df773b20a619ea69eeac` (`R11: Prepare Production directory rollout`); local and GitHub agree. Only three documentation files differ from passing `74044b5`. |
| Candidate CI | [Run 50698157264](https://github.com/My-Real-Hub/MyRealHub/actions/runs/50698157264), attempt 1: both jobs passed. The prior application-identical `74044b5` [run](https://github.com/My-Real-Hub/MyRealHub/actions/runs/50696945090) also passed application checks, component/browser tests, SQL tests and the synthetic recovery/administrator-MFA drill. |
| Candidate Preview | Ready `dpl_C24Rggfcce3a9cybYkxqV7JPm98t`, source `6d01908` (metadata verified). Directory integration retains the application-identical `74044b5` Preview evidence: `/search` returned 200 with the expected zero-result state and no load error; database health returned 200 / `ok: true` and staging `ylughhlwfipftnqrwrim`. |
| Staging | MyRealHub-Staging, `ylughhlwfipftnqrwrim`: migration 63 applied and verified under the earlier staging-only approval. [Staging evidence](r11-checkpoint-2-directory-pagination.md#staging-migration-63--applied-and-verified-december-20). |
| Production database | MyRealHub, `eywzwkfeghbhwtsnjuti`: all 63 source versions now match; migration `20261220010000` is applied and verified. |
| Current Production app | `myrealhub.ca` resolves to Ready Production `dpl_77aEYqWPuxKnUDfsmfLQuTfsxPae`, source `6d0190848afb048a9cf0df773b20a619ea69eeac`. Both health routes return 200 / `ok: true`; Auth identifies Production. |

The changes from `33ad09b` to `74044b5` are documentation and `AGENTS.md` only.
Application, migration and fixture corrections retain the staging-tested
definitions. Administrator/login/auth application files also match the live
MFA-capable release. Nonempty directory correctness retains the isolated and
full-CI evidence; the hosted databases have no active listings.

## Database preflight and impact

At `2026-12-20T23:53:54Z`, read-only Production checks found 13 listings, all
inactive; the provider table including indexes occupied 229,376 bytes. There
were no listing updates in the preceding 15 minutes, conflicting/waiting
provider-table locks, or client transactions older than 30 seconds. This is a
snapshot, not a reserved maintenance window.

The dedicated Production operator's project link and pooler identity both
identified `eywzwkfeghbhwtsnjuti`. Its migration cache matches the 63 tracked
files. A standard CLI dry run listed only
`20261220010000_paginate_provider_directory.sql`; neither its index nor its
function exists on Production yet.

[Migration 63](../supabase/migrations/20261220010000_paginate_provider_directory.sql)
adds a partial active-listing index and a read-only, stable, security-invoker
function, `public.search_provider_directory`. Existing grants and row policies
still govern its reads. Only `anon` and `authenticated` receive execute access;
PUBLIC and service-role access are revoked for this new function. It changes
no existing columns, records, policies, triggers or administrator-MFA controls.

The index uses normal `CREATE INDEX`, which can block listing writes during
its build. Recheck activity immediately before applying; if new long-lived
transactions, conflicting locks or sustained listing writes appear, stop and
choose a quiet window. Do not promise a duration from the empty-active-listing
snapshot. A CLI timeout probe did not honor child `PGOPTIONS` overrides
(`lock_timeout=0`, `statement_timeout=2min` observed). Those overrides are not
an established safeguard; no persistent timeout settings were changed.

Review identity for the unchanged migration:

- File SHA-256: `bfd856ccbc6eb66a7f881e38b7ec07ccc2dd69350bea705817c8fae1f22ef770`.
- Normalized function-body SHA-256 verified on staging:
  `2c2036e2c7eed79503e91936073a0c880f8a8b6fae9b7b9e6d60e6e6c9587293`.

No Production backup/export was created. Representative Production backup and
restore work remains on the agreed [prelaunch list](final-prelaunch-deferred-items.md).
The synthetic CI recovery drill does not replace it. This plan neither buys a
service nor closes that deferred work.

## Rollout sequence

Database steps 1–4 and the owner release/live verification in steps 5–6 are
complete. This sequence records the order used for the rollout.

1. **Repeat the guards immediately before applying.** Confirm the approved
   branch/source, unchanged migration digest, Production operator identity and
   exact 62-version prefix. Run the pending-only dry run again and repeat the
   lock/activity check. If the source, target, history or pending set differs,
   stop and review. Keep the current Production app live.
2. **Apply only migration 63.** Use the pinned installed Supabase CLI and the
   dedicated Production workdir with the verified cache. Do not include seeds,
   load test fixtures, copy staging configuration, repair history manually or
   reset the database. Capture a sanitized result. If the connection fails or
   the outcome is uncertain, inspect history and object definitions before
   deciding whether any retry is needed.
3. **Verify the database before releasing the app.** Confirm all 63 versions
   in order, installed function source and configuration, execute grants, and
   the index's expected definition/ready/valid state. Anonymous RPC pages 1
   and 2 should return HTTP 200 / empty arrays while all listings remain
   inactive; page 0 should return HTTP 400 / `invalid_directory_page` (`22023`).
   Do not reactivate test listings to manufacture results.
4. **Verify existing operations remain intact.** Compare aggregate counts and
   status with preflight. Preserve email dispatch enabled and the two active
   schedules (`myrealhub-abuse-quota-cleanup`,
   `myrealhub-inquiry-email-dispatch`), routine file cleanup/account erasure
   disabled, the administrator-MFA function and the verified administrator
   factor. Recheck the current live app's health routes. Do not re-enroll MFA
   or rerun previously completed account/email workflows.
5. **Hand the application release to the owner.** Only after database
   verification, use the tested candidate's **Production** build/rebuild and
   Production environment variables in Vercel. The owner may promote Preview
   `dpl_C24Rggfcce3a9cybYkxqV7JPm98t` using Vercel's Promote to Production
   workflow, which rebuilds with Production variables. Do not assign the live
   domain directly to the existing staging-backed Preview. If a newer commit
   is selected, verify its diff and CI before the release. Keep secrets private
   and preserve the existing environment separation. See
   [Vercel's promotion procedure](https://vercel.com/docs/deployments/promoting-a-deployment).
6. **Verify the actual live result.** Confirm the apex domain's deployment
   ID, Ready Production state and approved source. Check HTTPS, homepage,
   `/api/health` and `/api/supabase/health`; the latter must identify
   `eywzwkfeghbhwtsnjuti`. Check `/search`, an unavailable later page and a
   keyword-preserving return-to-first-page link. Confirm no directory load
   error and that anonymous administrator routes still require login. Check
   sampled public assets for the Production binding and absence of staging or
   server-secret patterns, without printing keys. Record results and any
   owner-visible regression before closing checkpoint 2.

## Failure and rollback decisions

- If migration verification fails, keep `4310c1d` live and investigate. The
  current app does not need the new function; migration 63 is additive.
- If the application release fails, retain schema 63. Do not automatically
  drop the function/index, reverse history or weaken administrator MFA.
- Preserve `dpl_CqzCVDkPVPbmoAM2SoEjcexmeQT1` / `4310c1d` as the existing
  MFA-compatible fallback candidate. Its application does not depend on the
  new directory function. Actual Vercel rollback eligibility and the retained
  build's Production bindings must still be checked at the time of action;
  a successful future rollback is not claimed by this preparation.
- If that deployment cannot be selected, prepare a tested forward fix from
  an MFA-compatible revision. Earlier pre-MFA builds `596324d` and `3d962d4`
  remain unsuitable. Reuse the [R10 operations procedure](r10-checkpoint-6-operations.md).

## Original preparation record

Preparation made no Production schema/data/configuration or application-release
change. The only hosted database commands were catalog/read checks and a
migration dry run. No seed, email, backup export or Production promotion ran.
The ignored `audit-artifacts/r11/checkpoint2/` folder contains the sanitized
preflight, pending-only dry run, health, candidate Preview and exact CI evidence.

The owner then explicitly approved migration 63 to Production only. The
execution and remaining handoff are recorded below.

## Production execution — verified December 20

After a fresh remote fetch, the clean R11 workspace and GitHub matched
`6d01908`. All 63 source/cache migration files matched passing `74044b5`, the
reviewed digest was unchanged, and the dedicated operator identified Production
in both its project link and pooler identity. Fresh history matched the first
62 versions; the repeated dry run listed only migration 63. No conflicting
locks, old client transactions or recent listing writes were observed.

One standard CLI push applied only `20261220010000`; it exited successfully.
Verification completed at `2026-12-21T00:08:02Z` (December 20 in Toronto).

| Verification | Result |
| --- | --- |
| History | All 63 versions exactly match source, including migration 63 once. |
| Function | Body matches the reviewed source/digest; stable, security invoker, empty search path and forced custom plans. Anonymous/authenticated execute is granted; PUBLIC/service-role execute is absent. |
| Index | Expected active-listing partial index on business name and ID; ready and valid. |
| Anonymous API | Pages 1 and 2 returned HTTP 200 / empty arrays. Page 0 returned HTTP 400 / `invalid_directory_page` (`22023`). No user session or server key was used. |
| Existing data | Before/after counts match: 19 Auth users, 19 profiles, 13 inactive listings, 26 inquiries, 32 messages and 10 Storage objects. Listing status/latest update are unchanged. |
| Operations | Dispatch and both schedules remain enabled; routine file cleanup/account erasure remain disabled. Administrator-MFA function and the single verified administrator factor are preserved. |
| Live app | Both health routes returned 200 / `ok: true`, with the Production binding verified. Anonymous administrator dashboard/verification routes still redirect to login (307). The live alias remains on `dpl_CqzCVDkPVPbmoAM2SoEjcexmeQT1` / `4310c1d`. |

No staging migration, fixture load, test-listing activation, email send, backup
export, Auth/settings change or application release was performed. Sanitized
approval preflight, dry run, the single push log, installed definitions,
anonymous RPC/health results and CI/alias evidence are under the ignored
`audit-artifacts/r11/checkpoint2/` folder.

The owner subsequently released the tested R11 application. The completed live
verification is recorded below.

## Production application verification — checkpoint 2 complete

The owner committed/synced the database verification notes as `4200a23` and
released tested `6d01908`. Their differences are confined to three documentation
files; application and migration definitions match. No additional implementation
CI run or redeployment was needed to publish those notes. The deployed source's
successful CI and the existing isolated/nonempty test evidence were reused.

Fresh apex-alias and domain-resolution metadata both identify Ready Production
`dpl_77aEYqWPuxKnUDfsmfLQuTfsxPae` at `6d01908` on the R11 branch. Its unique
URL is `https://my-real-d3pd8moks-myrealhub2026-1861.vercel.app`. The checks below
used the public `https://myrealhub.ca` origin, with trusted HTTPS and no user
session, and completed at `2026-12-21T00:27:52Z` (December 20 in Toronto).

| Live check | Observed result |
| --- | --- |
| Homepage and services | Homepage and both health routes returned 200. Both health responses report `ok: true`; the Supabase route identifies Production `eywzwkfeghbhwtsnjuti`. |
| Directory | `/search` returned 200 and `0 providers available`; `/search?page=2` returned 200 and `Page unavailable`, with a valid first-page recovery link. No directory load error. |
| Filter recovery | A keyword containing spaces and `&`, a valid profession and a valid language stayed selected. The unavailable-page link retained all three values and returned to the filtered first page with those selections intact. |
| Administrator guards | Anonymous `/admin/dashboard` and `/admin/verify` requests redirected to the same site's login page (307). Existing MFA enrollment evidence is retained; no factor or account changes were made. |
| Public client binding | Thirteen distinct linked JavaScript files plus sampled page HTML contained the Production binding. No staging reference, Supabase server-secret key pattern or service-role JWT was detected in that sample. No key or raw bundle was saved in the report. |

These are deployed empty-dataset integration and configuration checks. All 13
test listings remain inactive. Nonempty filtering/order/pagination correctness
retains the existing isolated/full-CI results. No production load, real-device
or screen-reader acceptance is claimed, and no hosted fixtures were created.

Sanitized deployment/alias metadata and HTTP results are in ignored
`audit-artifacts/r11/checkpoint2/production-directory-live-verification.json`
and the release metadata alongside it. This verification made no database,
Auth, hosting configuration or application changes. The assistant did not
perform another release.

**Checkpoint 2 is complete; R11 remains in progress.** The owner clarified that
commit messages are wanted only when a commit is necessary to continue.
Routine verification notes are batched with the next required implementation
commit. No commit or redeployment is required for this completion record.
