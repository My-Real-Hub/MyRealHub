# R10 checkpoint 3 — CI and reproducible deployments

Complete, December 16, 2026 (America/Toronto). The local and remote branch
`MYR-57-R10-Production-Operations-Monitoring-Backups-and-Recovery` both started
at `7f1be4cb3976e24d28ee4f31912aa546e5f6cada`. The three uncommitted
[checkpoint 2](r10-checkpoint-2-environments.md) evidence documents were
preserved and synced in `db67973`. The owner controls commit, sync and deployment.

**Checkpoint 3 passed at `283b695`.** Both GitHub jobs passed. The owner
redeployed the same revision to protected Preview without the existing build
cache. The build used `npm ci`, staging Auth was healthy and the email worker
was disabled. See the [final verification](#final-verification) for the run,
test totals, skips and deployment identities.

## Failure diagnosis and changes

The [run at the starting revision](https://github.com/My-Real-Hub/MyRealHub/actions/runs/48879107231)
failed after both lockfile installs passed.

- [Application job](https://github.com/My-Real-Hub/MyRealHub/actions/runs/48879107231/job/150315618913)
  failed at `app/signup/page.tsx:13` because a clean checkout lacked the generated
  `PageProps` type. The installed Next.js 16.4.6 CLI and TypeScript guides
  recommend `next typegen && tsc --noEmit`. The typecheck script now uses it.
- The authenticated [database log](https://github.com/My-Real-Hub/MyRealHub/actions/runs/48879107231/job/150315618231)
  shows migration 60 completed. Loading the legacy demo seed then failed on
  `provider_profiles.slug` with SQLSTATE `23502`. Automatic seeding is now off
  in [Supabase config](../supabase/config.toml) for local startup and reset.
  This follows the earlier isolated replay procedure. The SQL suites create
  their own test data. Leave the incompatible, fixed-password demo seed out of
  hosted projects. No historical migration or hosted configuration changed.
- The later application steps and SQL tests were skipped in that run. Running
  the audit locally found one critical and eight moderate findings. Updated
  the affected lockfile entries for `cross-spawn`, `semver` and the
  `typescript-eslint` chain including `minimatch`, within existing constraints.
  The high-severity audit gate remains in place.
- The isolated search component test omitted the listing review notice added
  in R9. Its fixture now includes that component. The original placeholder
  Supabase host also caused search navigation timeouts in browser tests.
  Playwright now starts a [loopback fixture](../tests/fixtures/directory.mjs)
  for anonymous directory reads with one synthetic service region. The
  location test verifies the region loaded and checks its submission without
  coordinates. Authentication and geocoding stay mocked in routine tests.
  SQL assertions run independently on a disposable Supabase stack.

## Repeat the application checks

Use Node 24.x and a clean copy of the revision without `.env.local`, shell
credentials, `.next`, TypeScript caches or a generated `next-env.d.ts`.
In a fresh PowerShell session for that copy, run

```powershell
$env:CI = "true"
$env:NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:3101"
$env:NEXT_PUBLIC_SUPABASE_ANON_KEY = "audit-public-test-key"
npm ci
npm run check
npm audit --audit-level=high
npx --no-install playwright install chromium
npm run test:components
npm run test:e2e
```

The two public values above are synthetic. Use them only for this test build.
Leave ports 3100 and 3101 free. Do not set `E2E_BASE_URL` for this procedure.
Close the test shell afterwards. For hosted acceptance, use a fresh Preview
build with staging bindings under the [staging runbook](r10-staging-runbook.md).

The [workflow](../.github/workflows/ci.yml) reads Node 24.x from
[`package.json`](../package.json) for both jobs. This matches the existing
Vercel project major. Patch releases can vary. The checkout, setup-node and
artifact actions use verified release commit IDs with Node 24 runtimes.
Both jobs, the workstation setup script and [Vercel](../vercel.json) use
`npm ci`. The project pins Supabase CLI 2.101.0. Use the installed CLI and
Playwright from the lockfile without a global install.

## Local verification on December 16

A fresh copy of the proposed source ran with Node 24.16.0 and npm 11.13.0
on Windows. The build and test inputs matched the working tree. The copy had
no local environment file, generated route types or Next build cache.

| Check | Observed result |
| --- | --- |
| Lockfile install | `npm ci` installed 379 packages. Next.js 16.4.6, Supabase CLI 2.101.0 and Playwright 1.64.1 matched the lockfile. |
| Application | Lint, fresh route generation, TypeScript, 418 unit tests and the production build passed. |
| Dependencies | `npm audit --audit-level=high` reported zero vulnerabilities on the updated lockfile. |
| Components | 87 passed, 2 optional R8 visual captures skipped. The isolated Next search navigation test passed after its missing import was supplied. |
| Desktop and mobile Chromium | 72 passed with no retries, 12 opt-in cases skipped. Both location submissions and both keyword filter navigations passed after four earlier timeouts. |
| Configuration | Workflow YAML and Supabase TOML parsed. Both jobs resolve Node 24.x. Migration replay is enabled and automatic seeding is off. |
| Database | No local Supabase stack. Docker and WSL are absent on this laptop. The runner provides full replay and SQL evidence. A later focused SQL check is recorded below. |

The browser skips cover hosted directory and geocoder calls, live map tiles and
the three real account roles across two viewports. No real accounts, emails,
production credentials or hosted database changes were needed. The mocked
results do not establish live service or user acceptance.

## Database and deployment evidence

The database job starts a fresh local Supabase project on a disposable GitHub
runner, runs `npm run test:db` with `--local` and stops the stack even if
startup or assertions fail. The start command omits the local key summary
from standard output. Inspect the startup result and the actual SQL suite
summary. Cleanup alone cannot establish a pass. For a local reproduction,
use a disposable checkout and Docker with Linux containers. The commands in
the [readiness plan](production-readiness-plan.md#repeatable-verification)
include a local reset, which discards the disposable database contents.

### First synced revision on December 16

The clean checkout and remote R10 branch both identified
`db67973d956938079c43ad35dbf3f92846ee669a`. All 15 files were committed.
The ten tested source, workflow and configuration inputs matched their saved
hashes. [GitHub run 49788545883](https://github.com/My-Real-Hub/MyRealHub/actions/runs/49788545883)
failed overall. Both jobs used Node 24.22.3 and npm 11.19.1 and passed `npm ci`.

- The [application job](https://github.com/My-Real-Hub/MyRealHub/actions/runs/49788545883/job/153389865375)
  passed lint, type generation, TypeScript, 418 unit tests, Next.js 16.4.6 build,
  audit (zero findings), 87 component tests and 72 browser tests. Two optional
  component captures and twelve opt-in browser cases were skipped.
- The [database job](https://github.com/My-Real-Hub/MyRealHub/actions/runs/49788545883/job/153389864964)
  applied the exact 60 migration files in order without loading the demo seed.
  The first connection dropped at `abuse_feedback_uploads.test.sql:42` during
  the anonymous permission check. Subsequent connections reported recovery
  mode. The failed report listed 28 files and only 45 tests. Cleanup succeeded.
- [Vercel Preview](https://vercel.com/myrealhub2026-1861/my-real-hub/HsH7KKy8fTBTSpHULZbdNMnUv1FZ)
  reached Ready at this exact SHA from Git. Project Node setting was 24.x.
  Logs confirmed `npm ci`, zero audit findings, Next.js 16.4.6 and successful
  compilation. Vercel restored the previous build cache. This run proves the
  install command but leaves the cache-free deployment check open.
  The unique origin and R10 alias both required Vercel authentication (302).
  Through authorized Preview access, Auth health returned 200 on staging and
  an unsigned worker request returned 503 with `worker_disabled`.
  Production still served `7f1be4c` with healthy production Auth. The persistent
  develop alias stayed at its verified checkpoint 2 deployment.

### Database follow-up

The job log identifies `supabase/postgres:17.6.1.106`. Its failure matches
[Supabase's permission error defect](https://github.com/supabase/postgres/issues/2112).
The [upstream fix](https://github.com/supabase/supautils/releases/tag/v3.2.2)
shipped in supautils 3.2.2. This is the leading diagnosis. The original job
did not capture a Postgres server backtrace.

The workflow pins the disposable runner to `17.11.0.006`, whose
[release source](https://github.com/supabase/postgres/blob/v17.11.0.006-cli/nix/ext/supautils.nix)
specifies supautils 3.4.4. The public registry has the Linux AMD64 image.
The [locked CLI](https://github.com/supabase/cli/blob/v2.101.0/apps/cli-go/pkg/config/config.go#L658-L662)
reads its local Postgres version from `supabase/.temp/postgres-version`.
The workflow refuses a linked checkout before writing that file. It verifies
the selected tag before startup. In an isolated unlinked copy the CLI default
was `17.6.1.106`. The actual workflow step selected `17.11.0.006` and a
synthetic linked copy was rejected without changing its version marker.
No project link, hosted setting, migration, grant or SQL assertion was changed.

### Image selection and second synced revision on December 16

The clean checkout and the remote R10 branch matched
`5395b19c8634bee0cf3137170c394d1b0d63b5e4`.
[GitHub run 49791316236](https://github.com/My-Real-Hub/MyRealHub/actions/runs/49791316236)
failed overall. Both jobs passed `npm ci` on Node 24.22.3 and npm 11.19.1.

- The [application job](https://github.com/My-Real-Hub/MyRealHub/actions/runs/49791316236/job/153399377729)
  passed lint, type generation, TypeScript, 418 unit tests, the Next.js 16.4.6
  build, audit with zero findings, 87 component tests and 72 browser tests.
  The same 2 optional component and 12 opt-in browser cases were skipped.
- The [database job](https://github.com/My-Real-Hub/MyRealHub/actions/runs/49791316236/job/153399377207)
  confirmed the CLI selected `17.11.0.006`. The log did not identify a separate
  image pull. Startup replayed all 60 migration files in order without the
  demo seed. The earlier permission suite passed. The report counted 1,566
  tests across 28 files, with 27 files passing. After 78 passing assertions,
  `active_listing_edits.test.sql:196` exited with code 3 on a direct Auth
  deletion that violated `provider_profiles_closed_owner_check`. The file
  never reached its final plan. Database cleanup succeeded.
- The [Git Preview](https://vercel.com/myrealhub2026-1861/my-real-hub/kT3WMg2nXWSSqUV58cEf9xPHAB63)
  reached Ready at the same SHA. Vercel restored the previous build cache,
  ran `npm ci`, reported zero audit findings and compiled Next.js 16.4.6.
  The R10 alias resolved to this deployment. Both the alias and unique URL
  redirected anonymous requests to Vercel authentication (302). Authorized
  Preview checks returned 200 for staging Auth and 503 with `worker_disabled`
  for the unsigned worker request. Production Auth returned 200 on the
  production backend. Production and develop aliases remained unchanged.

### Listing test correction

The original R4 assertion expected Auth deletion to remove an active listing.
[R9 account closure](r9-checkpoint-4-verification.md) preserves customer
history through a stripped, inactive listing. The [R9 migration](../supabase/migrations/20261211020000_add_support_assisted_account_erasure.sql)
allows an ownerless listing only after privacy closure and deactivation.
The [revised test](../supabase/tests/active_listing_edits.test.sql) checks
that a direct deletion hits that constraint and preserves both listing and
draft. It then removes only the synthetic listing inside the rollback-only
transaction to verify the private proposal still cascades. The existing R9
closure scenarios remain separate. No migration, permission, application
behavior or hosted setting changed.

An in-memory PGlite 0.6.3 database (PostgreSQL 19.0) with pgTAP used the
relevant migration definitions, a minimal synthetic Auth table and the test's
snapshot helpers. The original deletion reproduced SQLSTATE `23514` on the
named constraint. All three revised assertions passed verbatim. Rollback
left zero Auth users, profiles, listings and proposals. This focused check
does not cover the full Supabase stack or the runner's Postgres 17 image.

## Final verification

On December 16 the clean local checkout and remote R10 branch matched
`283b6953728e0f4b00d4f0865d78a5ab4e24d97a`. The committed listing test
matched the locally checked file. Both jobs in [GitHub run 49793462811](https://github.com/My-Real-Hub/MyRealHub/actions/runs/49793462811)
passed on the first attempt with Node 24.22.3, npm 11.19.1 and `npm ci`.

| Check | Verified result |
| --- | --- |
| [Application](https://github.com/My-Real-Hub/MyRealHub/actions/runs/49793462811/job/153406715849) | Lint, fresh route types, TypeScript, 418 unit tests and the Next.js 16.4.6 production build passed. The audit reported zero vulnerabilities. |
| Components and browser | 87 component and 72 browser tests passed. The 2 optional component captures and 12 opt-in browser checks described above stayed skipped. |
| [Database](https://github.com/My-Real-Hub/MyRealHub/actions/runs/49793462811/job/153406716413) | The CLI selected Postgres `17.11.0.006`. All 60 source migrations replayed in order without the demo seed. All 28 SQL files passed, including the revised listing test. The report counted 1,569 tests and returned `PASS`. Cleanup succeeded. |

The [automatic Git Preview](https://vercel.com/myrealhub2026-1861/my-real-hub/6r6xm6k8pRcMeY99JVcg1WYxbnxE)
restored its build cache. The owner's separate [Preview redeployment](https://vercel.com/myrealhub2026-1861/my-real-hub/HCcf1zWFEMjZ53AFdoNFgHUWaiRx)
reached Ready on the same R10 branch and full SHA. The log explicitly
confirmed that Vercel skipped the existing build cache. It ran `npm ci`,
installed 380 packages, reported zero vulnerabilities, compiled Next.js
16.4.6 and completed deployment. Vercel then saved a fresh cache.

The R10 alias resolved to `dpl_HCcf1zWFEMjZ53AFdoNFgHUWaiRx`. Both that
alias and the unique origin redirected anonymous health requests to Vercel
authentication (302). Authorized requests to the unique origin verified
healthy staging Auth (200) and a disabled unsigned email worker (503,
`worker_disabled`). The Production and develop aliases retained their
previous deployments. Production Auth returned 200 on the production
backend. See the [staging runbook](r10-staging-runbook.md) for the origins.

**Handoff.** The owner synced the completion notes at `a7cdef2`.
[CI for the notes](https://github.com/My-Real-Hub/MyRealHub/actions/runs/49798013687)
also passed. No Production deployment is required for checkpoint 3.
R10 remains in progress. Checkpoint 4 covers monitoring, log redaction and
proof that critical alerts reach the owner.
Prior [deferred acceptance](final-prelaunch-deferred-items.md) and the R2
fresh-account manual retest remain open.
