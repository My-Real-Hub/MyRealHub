# R10 checkpoint 4 — Monitoring, safe logs and owner alerts

**Checkpoint 4 complete, December 18, 2026 (America/Toronto). R10 remains
in progress.** Production and the verified protected Preview run
`596324d` against their respective databases at migration 61. Both live
monitors are active. The owner confirmed both drill emails.

Work began December 16 on the clean R10
branch at `a7cdef29b44572d6867b95bb354d8225c9e96f6d`, matching GitHub.
The owner selected Better Stack Free and retained `myrealhub2026@gmail.com`
as the alert recipient. The custom mailbox decision is deferred.

## Operating plan

Use independent, unauthenticated HTTPS checks against Production. The app
and its SMTP connection must not be needed to deliver an outage alert.
Use Better Stack's [keyword monitors](https://betterstack.com/docs/uptime/keyword-monitor/)
with email notifications to the owner, including recovery. Use the
[free three-minute interval](https://betterstack.com/uptime) and target
confirmation of a failure within two checks. Confirm actual settings and
record measured delivery times before treating this as established.

| Monitor | Expected response | Enable when |
| --- | --- | --- |
| MyRealHub homepage | `https://myrealhub.ca/` returns 200 and contains `Real estate services directory`. | Existing Production. Update the phrase with any homepage copy change. |
| MyRealHub services | `https://myrealhub.ca/api/health` returns 200 with `"ok":true`. A failed check returns 503 with `"ok":false`. | Only after migration 61 and checkpoint 4 code are verified in Production. |

No secret headers, cookies, customer data, account pages, Preview bypass
links, public status page, exported logs or SMTP integrations are needed.
Use only the two fixed URLs above. The monitor may store the public responses
and incident metadata. Review monitor retention and owner account access in
the [processor review](r9-processor-retention-review.md) before launch.
Vercel returned zero configured drains and the observability configuration
lookup reported the feature unavailable. No native alert capability or
account-specific retention window was assumed. [Runtime log history](https://vercel.com/docs/logs/runtime)
depends on the plan. Inspect it promptly during an incident.

## What a failure means

The [health route](../app/api/health/route.ts) shares one in-flight result
per warm instance for up to 20 seconds and disables response caching. It
uses the bound backend, never a URL, session, token or flag from the caller.
The [service checks](../lib/operations/health.ts) run in parallel with six
second deadlines. No mail or geocoding request is generated. An unexpected
payload, timeout, failed request or missing configuration fails closed.
Only a boolean is public. The separate `/api/supabase/health` retains the
public Supabase origin on success for deployment checks.

| Internal category | Decision and operator action |
| --- | --- |
| `auth`, `database` | Check Supabase Auth, project availability, service bindings and monitor RPC permissions. Use the [environment runbook](r10-staging-runbook.md). |
| `storage` | Check Storage bucket metadata. Profile images must be public and feedback screenshots private. This is not a test of stored bytes or a restoration. |
| `runtime` | Three failures of the same category within five minutes hold the signal for 15 minutes from the qualifying event. Check the deployment and fixed categories in Vercel. |
| `mail_config`, `dispatch` | Production requires configured SMTP and worker signing, an enabled dispatcher, an active one-minute job, the recorded R6 contract and a successful tick in the last five minutes. Inspect the most recent dispatch aged 2–15 minutes for errors or a missing worker observation. An idle queue does not require a recent send. |
| `queue` | Check the [R6 delivery page](r6-completion-verification.md) for jobs needing attention, overdue by more than five minutes, expired leases or quota-delayed jobs older than 15 minutes. Review the provider outcome before any retry. Never resubmit an inquiry or automatically resume delivery. |
| `quota` | Check the R7 maintenance schedule and capacity. Expect a successful run within 30 minutes among the four latest runs. Do not change allowances automatically. |
| `staging` | The protected Preview expects disabled dispatch and no active schedules. Never start staging delivery to clear an alert. |

Operational thresholds are initial engineering choices. A deliberate Production
pause also signals degraded delivery. Announce planned maintenance to the
operator and check actual recovery afterwards. A 200 does not prove SMTP
acceptance, inbox arrival, adequate remaining provider quotas or backup age.
Checkpoint 5 must establish backup evidence and a freshness alarm using the
24-hour target once a real backup source exists.

## Handling errors safely

[Next instrumentation](../instrumentation.ts) ignores the exception, headers
and request. The [reporter](../lib/operations/events.ts) accepts only fixed
categories. This covers server render, route, action and proxy exceptions,
plus handled administrator growth, feedback and location failures. R6's
existing dispatch and job state provide worker signals. If reporting fails,
a generic log remains and the original error is not replaced. The public
health handler never reports its own failed probes as new runtime errors.

[Migration 61](../supabase/migrations/20261216010000_add_operations_health.sql)
adds at most eight private rows, one per category. Each contains a count,
two recent timestamps and an alert expiry. These system-wide aggregates
persist across restarts without a per-request log, user ID or free-text
field. Service-only functions verify the role and claim. The monitor never
calls the administrator projection, retrieves a Vault secret, dispatches
work or changes the schedule. The R9 data-request manifest now accepts
the exact 61-version history. Subject disclosure scope did not change.
Use the matching schema-60 release for R9 operations on a database still
at version 60. Cleanup and erasure remain disabled.

Application code no longer logs raw administrator SDK failures. Unknown
Auth errors use fixed fallback text. Development request logging, action
argument logging and browser forwarding are off. Application tests do not
establish what Next, SDKs or hosting providers independently retain. Review
hosted logs with synthetic markers only. Never save raw log lines, tokens,
callback URLs or customer identifiers in evidence.

## Deployment and acceptance

1. Confirm both GitHub jobs pass on the new commit, including replay of
   all 61 migrations and the [monitor SQL tests](../supabase/tests/operations_health.test.sql).
2. Verify the staging project reference, history and one pending migration.
   Apply only migration 61 to staging. Run `npm run check:staging` and verify
   the matching protected Preview. Check Auth, service health, disabled mail
   and anonymous access protection. A 503 before migration 61 is expected.
3. After staging passes, use the explicitly targeted Production workdir to
   review the same additive migration. Verify existing dispatch and privacy
   settings before and after. The owner controls the Production app rollout.
   Confirm the actual SHA, aliases and both public checks before enabling
   the new service monitor. Keep the previous compatible app for rollback.
4. Prove independent notification safely with a temporary, clearly labeled
   drill monitor. Match an intentionally absent phrase on the healthy
   homepage. Observe an incident and confirm a real email at the owner inbox.
   Restore the correct phrase and confirm automatic recovery and owner receipt.
   Retire only the drill monitor. Never interrupt the live site, pause mail,
   weaken Preview protection or introduce a public fault switch.
5. Record UTC timestamps, deployed identities, redacted result codes and
   owner-reported receipt separately. Check the real monitors remain active.
   An incident record alone does not prove that email arrived.

During an actual incident the MyRealHub operator acknowledges the alert,
checks the public results and recent deployment, inspects the relevant
internal category and records the scope and response. Escalate persistent
service faults through the affected provider's support channel under owner
control. Verify successful checks and the recovery notice before closing.

## Evidence so far

- The live homepage returned 200 with the expected keyword at checkpoint
  entry. This was a direct read, not a configured monitor.
- On December 16, 2026, Better Stack confirmed the existing homepage
  monitor was updated to check for `Real estate services directory`.
  It reported Up with a three-minute interval. Email was the only selected
  channel for the primary responder. The schedule includes all active team
  members. The owner was the only active member, with one responder invite
  pending. Review routing before another responder joins.
- On December 16 at approximately 18:41 UTC Better Stack confirmed sending
  one test alert to the signed-in owner and excluding colleagues. The owner
  confirmed receipt at the designated inbox. Delivery time was not measured.
  The test exercised email delivery only. The December 18 drill below
  separately tested incident detection and recovery notifications.
- Lint, type generation, TypeScript, Next.js 16.4.6 build and 425 unit tests
  passed, including seven [monitor tests](../tests/operations.test.ts).
  A temporary local production-mode server reached staging Auth. Without a
  Vercel monitoring binding the service route returned only a 503 boolean
  with no-store. A synthetic marker was absent from captured output.
- Component checks initially exposed timing races in inbox catch-up and
  inquiry remount tests under parallel load. The suite passed with two
  workers. After controlling the continuation response and waiting for
  receipt recovery in the fixtures, normal concurrency passed 87 tests
  with two optional visual captures skipped. No inbox or inquiry feature
  behavior changed.
- All 21 new SQL assertions passed in isolated in-memory PostgreSQL with
  pgTAP, R6 outbox definitions and simplified Auth and scheduler fixtures.
  A separate staging subtransaction exercised migration 61, permissions,
  the initial state and the error threshold. Forced rollback was verified
  independently. The staging project retained 60 migrations, zero active
  schedules and neither the new table nor read function.

### First hosted checks, December 16

The owner synced `54ed8744f0cdc812b43033080c98e162ab4f8ced` on the R10
branch. [GitHub run 49879284515](https://github.com/My-Real-Hub/MyRealHub/actions/runs/49879284515)
failed overall.

- The [application job](https://github.com/My-Real-Hub/MyRealHub/actions/runs/49879284515/job/153710201191)
  passed the lockfile install, checks, build and audit with zero reported
  vulnerabilities. It passed 425 unit, 87 component and 72 browser tests.
  Two component and 12 browser checks were skipped.
- The [database job](https://github.com/My-Real-Hub/MyRealHub/actions/runs/49879284515/job/153710201739)
  replayed all 61 migrations without demo data. The new SQL file passed
  13 assertions before line 53 failed with permission denied on `cron.job`.
  The fixture tried to update the protected scheduler. Cleanup succeeded.
- The [Git Preview](https://vercel.com/myrealhub2026-1861/my-real-hub/5bJ2cq5W88MWiFAGZna77ETw8qmR)
  reached Ready for that SHA. The R10 alias pointed to this deployment.
  Anonymous health requests to the alias and
  `my-real-6mh6mjkt1-myrealhub2026-1861.vercel.app` redirected to Vercel
  authentication (302). Authorized Auth health returned 200 on staging.
  The new health route returned 503 before migration 61. The matching
  runtime log reported the fixed category `database`. The subsequent
  hosted review used a separate event with synthetic input.

The revised SQL test runs the installed RPC against the inactive scheduler,
then uses a temporary copy with session-local job and history inputs for
active and stale scenarios. An extra assertion checks that the real
scheduler stays disabled. No migration or hosted permissions changed.
Isolated PostgreSQL with simplified Auth and read-only scheduler fixtures
reproduced the original permission error and passed all 22 revised
assertions. Rollback removed the temporary function and no jobs were active.

### Verified staging rollout, December 16

The clean R10 checkout and GitHub branch matched
`596324d1ae6a5843ac2fab069c95cb8418e5e297`. Both jobs in
[run 49880969579](https://github.com/My-Real-Hub/MyRealHub/actions/runs/49880969579)
passed.

| Check | Result |
| --- | --- |
| [Application](https://github.com/My-Real-Hub/MyRealHub/actions/runs/49880969579/job/153716155933) | Lockfile install, application checks and Next.js 16.4.6 build passed. Audit reported zero vulnerabilities. 425 unit, 87 component and 72 browser tests passed. Two component and 12 browser checks stayed skipped. |
| [Database](https://github.com/My-Real-Hub/MyRealHub/actions/runs/49880969579/job/153716155292) | All 61 migrations replayed without demo data. All 29 SQL files passed, including the revised operations test. The runner reported 1,591 tests and successful cleanup. |
| [Git Preview](https://vercel.com/myrealhub2026-1861/my-real-hub/2ghQNgR4D4NszsyiQUAQkmN7G9qK) | Ready at the same SHA. Anonymous health checks on the R10 alias and unique deployment redirected to Vercel sign-in (302). |

The staging operator link, organization and project matched
`ylughhlwfipftnqrwrim`. The first 60 versions matched source. The locked
CLI dry run listed only `20261216010000_add_operations_health.sql`.
Only this migration was applied to staging. At 19:17:45 UTC
`npm run check:staging` confirmed all 61 versions, both delivery fences,
no worker secret, disabled dispatch, cleanup and erasure, zero active
schedules and no pending HTTP requests. All six fixture counts stayed zero.

On the unique protected Preview, Auth returned 200 for staging and
`/api/health` returned 200 with only `{"ok":true}`, no-store and noindex.
The unsigned worker returned 503 with `worker_disabled`. The same response
was observed with synthetic input. No matching runtime log was available
for this request, so hosted redaction of those inputs remains unverified.

### Production preflight, December 16

The separately linked Production workdir was verified against
`eywzwkfeghbhwtsnjuti`. Read-only inspection confirmed the first 60
migration versions, no conflicts with the new table or function names,
two active schedules, enabled dispatch, a recent healthy tick, recent
quota maintenance and no queue alarm. Cleanup and erasure stayed off.
Production remained Ready at `7f1be4c` and Auth returned 200 for the
production backend. This preflight was read-only.

### Production database rollout and verification

With owner approval, the dedicated Production operator workdir applied
only `20261216010000_add_operations_health.sql` on December 16, 2026 at
19:23 UTC. Both dry runs listed only that file. Its SHA-256 matched the
staging copy from `596324d`. The 60-version history matched before the
change and all 61 versions matched immediately afterwards. The two
active schedules, healthy dispatch and quota checks, clear queue and
disabled cleanup and erasure were unchanged.

On December 18 at 20:20 UTC, a read-only Production check reconfirmed
the 61 versions and those controls. Row-level security was enabled on the
empty counter table. Anonymous, authenticated and service roles had no
direct read or write access. Both functions allowed the service role and
denied anonymous and authenticated callers. A read-only service-role
call returned healthy runtime, dispatch, queue and quota signals and
`schedules_off=false` as expected in Production. No failure was injected.

The public application remained on `7f1be4c`. The homepage contained
the monitored phrase and Auth returned 200 for Production. The old
application returned 404 at `/api/health` before promotion.

### Production application rollout, December 18

The owner promoted the verified R10 revision. At 20:24 UTC the
[Production deployment](https://vercel.com/myrealhub2026-1861/my-real-hub/3HjXNdrcYZhUiF5YwhfehRhWaZcZ)
was Ready at `596324d1ae6a5843ac2fab069c95cb8418e5e297`. Vercel restored
its build cache, ran `npm ci`, reported zero vulnerabilities and compiled
Next.js 16.4.6 successfully. The R10 branch alias also moved to Production.
Use the unique protected Preview URL for staging checks.

- The public homepage returned 200 with the monitored phrase. Auth health
  returned 200 and identified the Production Supabase project.
- `https://myrealhub.ca/api/health` returned 200 with exactly `{"ok":true}`,
  no-store and noindex. It is ready for independent monitoring.
- Read-only database checks reconfirmed all 61 versions, server-only
  function permissions, protected counters, two active schedules and
  healthy runtime, dispatch, queue and quota signals. Cleanup and erasure
  remain off. No live failure was induced.

### Independent service monitoring, December 18

At 20:29 UTC Better Stack showed both the existing homepage monitor and
the new service monitor as Up, each checking every three minutes. The
saved service rule checks `https://myrealhub.ca/api/health` with GET and
alerts when the response lacks `"ok":true`. The confirmation period was
set to immediate start and the recovery period to three minutes. Actual
notification timing is still unmeasured.

Email was the only selected channel for the primary responder. The owner
was the only active member. A responder invitation was still pending.
Recheck recipients before the drill and after any membership change.
The homepage configuration was unchanged. No test alert or failure was
triggered during service monitor setup.

### Controlled incident and recovery drill, December 18

The owner was the only active member on the primary schedule when the
drill started. A separate email-only monitor named
`TEST ONLY - MyRealHub R10 recovery drill` checked the public homepage
for a deliberately absent phrase. No deployment, live monitor settings
or customer data changed.

| Time (UTC) | Evidence |
| --- | --- |
| 20:32 | Better Stack created temporary monitor `5444228` with immediate incident confirmation, three-minute checks and a three-minute recovery period. |
| 20:33 | Better Stack recorded incident `1070456388` for the missing keyword and reported sending the owner an email. |
| 20:33:46 | Independent HTTPS checks returned 200 for the homepage, Production Auth and service health. The homepage contained the correct phrase and lacked the drill phrase. Service health returned only `{"ok":true}`. |
| 20:34 | Restored `Real estate services directory` on the drill monitor only. Better Stack recorded recovery in North America, Australia and Europe and began its three-minute wait. |
| 20:38 | The incident timeline showed automatic resolution without manual acknowledgement or resolution. The dashboard showed all three monitors Up. The incident lasted about five minutes including the recovery wait. |
| 20:38:46 | The homepage and both public health checks returned 200 again. |
| 20:39 | Paused the temporary monitor to preserve the incident record. Verified the two live monitors remained Up at three-minute intervals. |

The [incident timeline](https://incidents.betterstack.com/team/t655425/incidents/1070456388)
establishes detection, the initial email send and automatic recovery.
It did not show a distinct recovery email send. **The owner confirmed
receipt of both the incident and recovery emails** at the designated
inbox. The five-minute incident duration includes the recovery wait.
Exact inbox delivery times were not measured.

### Hosted log review, December 18

Rechecked the unique protected Preview and its staging Auth binding before
testing. The branch alias served Production. The geocoding credential was
scoped to Production and the staging failure counters were empty.

At about 20:42 UTC, one synthetic autocomplete POST to the protected
Preview's `/api/location/resolve` exercised the handled error path for
unavailable location search. The request included distinct test values
in a cookie, header and body fields for the query, email, password and
token. No real customer values were used.

- The client received a generic 503 without the markers. A targeted
  Vercel runtime search found one matching location event. Its application
  message used only the fixed failure label and category. Neither a scan
  of the available Preview entries nor a search for the shared marker
  prefix found the test values. Only a sanitized summary was retained.
- Staging recorded one `location` failure and zero active alerts. This
  aggregate remains in staging. A single failure is below the threshold.
  Service health returned 200 and all 61 migration versions matched.
  Dispatch, active schedules, cleanup and erasure remained off. No HTTP
  requests were queued and all six fixture counts were zero.
- A source review of application console calls found fixed messages and
  bounded categories. The earlier automated tests also exercised synthetic
  exceptions, request metadata and reporting failures.

This verifies the observed application path and available log sample.
The disabled worker had no matching log entry. The Production log lookup
returned no entries in the sampled 30 minutes. Neither empty result proves
redaction. Provider retention and fields outside the returned logs remain
part of the prelaunch processor review. No Production fault was introduced.

### Handoff

Application and database verification is complete for this checkpoint.
The owner synced the documentation at `fa8e29a`. Both jobs in the
[CI run](https://github.com/My-Real-Hub/MyRealHub/actions/runs/50384930459)
passed. Checkpoint 5 covers
protected backups, uploaded objects and an isolated timed restoration.
The 24-hour recovery point and four-hour recovery time remain targets.
