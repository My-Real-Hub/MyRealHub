# R10 checkpoint 3 — CI and reproducible deployments

In progress, December 16, 2026 (America/Toronto). The local and remote branch
`MYR-57-R10-Production-Operations-Monitoring-Backups-and-Recovery` both started
at `7f1be4cb3976e24d28ee4f31912aa546e5f6cada`. The three uncommitted
[checkpoint 2](r10-checkpoint-2-environments.md) evidence documents were
preserved and synced in `db67973`. The owner controls commit, sync and deployment.

**Current result.** The application job passed and the protected Preview is
healthy. The database job now replays all 60 migrations, but PostgreSQL lost
the connection during a permission assertion. The follow-up image selection
check passed locally. SQL execution on that image and a clean Preview on the
same new revision still need verification.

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
| Database | No local SQL execution. Docker and WSL are absent on this laptop. The runner can supply the missing replay and SQL evidence after sync. |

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

### Acceptance still required

1. Owner commits and syncs the workflow follow-up on the same R10 branch.
   Confirm both jobs at the new SHA, including the selected and pulled image,
   full migration history, all 28 SQL suites and their assertion results.
2. Verify the protected Preview for that SHA. Check the build log for a
   cache-free `npm ci` deployment and successful Next build. If Vercel restored
   the build cache, use an owner redeploy to Preview without cache after CI
   passes. Recheck the actual alias, protection, staging health and worker.
   No Production deployment is needed.

R10 remains in progress. Monitoring and alert delivery belong to checkpoint 4.
Prior [deferred acceptance](final-prelaunch-deferred-items.md) and the R2
fresh-account manual retest remain open.
