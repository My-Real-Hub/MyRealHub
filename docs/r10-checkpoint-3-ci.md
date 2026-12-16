# R10 checkpoint 3 — CI and reproducible deployments

In progress, December 16, 2026 (America/Toronto). The local and remote branch
`MYR-57-R10-Production-Operations-Monitoring-Backups-and-Recovery` both started
at `7f1be4cb3976e24d28ee4f31912aa546e5f6cada`. The three uncommitted
[checkpoint 2](r10-checkpoint-2-environments.md) evidence documents were
preserved. The owner controls commit, sync and deployment.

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

### Acceptance still required

1. Owner commits and syncs this change on the R10 branch. Record the exact
   new commit and its GitHub run. Confirm both jobs and all required steps
   pass, including migration replay and all 28 SQL test files. Keep optional
   browser skips separate from passing counts.
2. Inspect the Git-triggered protected Preview at that same commit. Verify the
   install log shows `npm ci`, confirm the Node major and check that Next
   built successfully. If a clean build cannot be established, the owner can redeploy the
   same source to Preview without cache. Verify the actual deployment ID,
   alias, protection, staging backend and disabled worker before closing.
   Keep production on its existing release. The earlier develop redeploy
   skipped the build cache but used the R9 source and predates this change.

R10 remains in progress. Monitoring and alert delivery belong to checkpoint 4.
Prior [deferred acceptance](final-prelaunch-deferred-items.md) and the R2
fresh-account manual retest remain open.
