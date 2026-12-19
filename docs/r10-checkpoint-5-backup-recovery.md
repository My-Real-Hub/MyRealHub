# R10 checkpoint 5 — Backup and isolated recovery

**Synthetic drill passed. Production backup acceptance deferred to final
prelaunch by the owner on December 18, 2026.** The
[launch checklist](final-prelaunch-deferred-items.md#r10-production-backups--required-before-public-launch)
tracks the remaining work. Continue checkpoint 6 independently. The
provider, free or paid plan and settings below are proposals only.

The owner coordinates recovery, controls
offsite access and authorizes any return to service. The operator records
UTC times, the recovered data boundary and verification results. No live
export, account creation, purchase, hosted restore or schedule change took
place during the work below.

## Evidence so far

Checkpoint 6 adds a separate [administrator MFA test](r10-checkpoint-6-operations.md#administrator-mfa)
after the timed restore, using only the disposable restored account.
The earlier restore result does not establish that MFA passed.

- The owner synced checkpoint 4 at `fa8e29a`. Both [previous CI jobs](https://github.com/My-Real-Hub/MyRealHub/actions/runs/50384930459)
  passed before the new drill was added.
- The read-only Production inventory at 20:48 UTC found Postgres 17.6,
  61 migrations through `20261216010000`, 17 public and 22 private application
  tables, two active schedules and a database size of 20,057,235 bytes.
  This size includes database overhead. Actual export size is unknown.
  Public `provider-profile-images` held seven objects (7,382,808 bytes).
  Private `feedback-screenshots` held three (3,707,087 bytes). This was an
  aggregate inventory. It did not test downloading live files.
- **Local synthetic restore passed.** An in-memory PGlite 0.6.3 instance
  (PostgreSQL 19.0) used the table definitions for R6 dispatch control,
  R9 policy, cases and holds, and R10 runtime failures. The operator inserted
  a synthetic held path and a route failure, then encrypted a compressed
  4,491,530-byte data directory and three distinct file buffers with the
  [drill helper](../scripts/lib/recovery-drill.mjs). After closing the source,
  decrypting, applying a newer exclusion, loading a new instance and checking
  the results took **1.103 seconds**. The full capture and restore took
  3.602 seconds. Two buffers matched, one was excluded, the hold and failure
  survived, anonymous access to failures remained denied and dispatch, file
  cleanup and erasure stayed off. This one-off check used a cached local
  engine. It did not exercise Postgres 17, Auth, the Storage service, a
  remote backup or the web app.
- **Local checks passed.** All 429 unit tests passed with no skips.
  Four [drill tests](../tests/recovery-drill.test.ts) cover target restrictions,
  integrity, tampering, temporary key disposal, omissions and conflicting
  dispositions. Focused lint and TypeScript passed. The runner stopped at
  its target check on this laptop as expected. Docker is unavailable here.
- **First Supabase drill failed.** The owner synced `2c8aa05`.
  [GitHub Actions](https://github.com/My-Real-Hub/MyRealHub/actions/runs/50387389538)
  passed the application job and all 1,591 SQL assertions in 29 files.
  The [database job](https://github.com/My-Real-Hub/MyRealHub/actions/runs/50387389538/job/155456004144)
  failed during Storage recovery at 21:04:08 UTC on December 18. The
  58 seconds from step start to failure are **not** a recovery time.
  The fresh stack, archive validation, database replay, isolation and
  restored user, identity, profile and hold assertions passed before
  that phase. The log did not distinguish individual file operations.
  That run did not verify file recovery or exclusion. Access, login and final
  isolation checks were not reached. Stack cleanup succeeded at 21:04:20 UTC.
- **Local follow-up passed.** A loopback Storage SDK test on Node 24.16.0
  closed the source connections during a synchronous restart. The first
  upload hit `ECONNRESET` with zero requests reaching the new service.
  Closing each drill connection explicitly delivered exactly one upload
  in the same experiment. The precise CI cause remains unconfirmed.
  The drill now identifies the failed file operation using fixed labels.
  It retains the original integrity and permission checks and does not
  retry or overwrite a failed upload. All 430 unit tests including the new
  regression, focused lint, type checking and the local target refusal passed.
- **Synthetic Supabase recovery passed at `3d962d4`.** Both jobs in
  [run 50388513409](https://github.com/My-Real-Hub/MyRealHub/actions/runs/50388513409)
  passed on the first attempt with the connection fix. The
  [database job](https://github.com/My-Real-Hub/MyRealHub/actions/runs/50388513409/job/155459885699)
  passed all 1,591 SQL assertions in 29 files. On December 18 the drill
  step ran from 21:14:16 to 21:15:03 UTC. Its internal timer measured
  **43 seconds** from starting source removal through final isolation.
  The fixture age at verification was also 43 seconds. Cleanup passed
  at 21:15:14 UTC.
  - The fresh stack restored the synthetic Auth user, identity, profile
    with avatar reference and privacy hold from four tables.
  - Both retained PNGs matched. The excluded file stayed absent. The
    public image loaded, anonymous access to the private screenshot was
    denied, and the restored owner signed in and read the profile and
    held screenshot. Dispatch, schedules, cleanup and erasure stayed off.
  - The runner used a temporary local archive and disposable key. These
    timings exclude offsite retrieval, independent key recovery and
    restoring a complete Production service.
- **Deferred to prelaunch** — offsite destination and recovery
  credentials, a scheduled complete backup, independent failure and age
  alerts, and a representative recovery using the offsite copy. Neither
  recovery objective is established.

## Repeat the synthetic Supabase drill

The [database job](../.github/workflows/ci.yml) runs the
[drill](../scripts/test-recovery-drill.mjs) after the existing SQL tests on
push and pull request. Inspect the named restore step and the final cleanup
step on the exact commit. A skipped step, an empty log or success on the
earlier commit gives no restore evidence.

1. Require a GitHub-hosted Linux runner, default local Docker, unlinked
   checkout, reviewed migration inventory, empty fixture tables and loopback
   Supabase. Both stacks use the checkpoint 3 Postgres 17 image override
   and seed-free migrations. Check inactive schedules and dispatch, empty
   Vault, HTTP queue and outbox, disabled cleanup and erasure, and bucket
   access settings before loading records and again after recovery.
2. Create one confirmed synthetic account without sending mail. Capture its
   profile with an avatar reference, identity, a private file hold and three
   distinct PNGs downloaded from Storage. Dump only `auth.users`,
   `auth.identities`, `public.profiles` and `app_private.privacy_holds`.
   Use OpenSSL 3 CMS with AES-256-GCM and a per-run RSA-OAEP recipient.
   The disposable private key only serves this test. No workflow artifact
   receives the archive, keys, dump or file bytes.
3. Start the timer before removing the disposable source. Start a fresh
   stack, require a different container ID and verify emptiness. Validate
   the encrypted digest, source, full inventory, lengths and SHA-256 values.
   Check a simulated newer R9 ledger before replay. Restore only the generated
   data in one transaction with triggers suppressed locally to avoid a
   duplicate profile. Check the user, identity, profile and hold explicitly.
4. Re-upload retained objects through Storage. Check the public image bytes,
   denial of anonymous private access, restored Auth password login, profile
   and avatar path, owner download of the held screenshot and absence of
   the excluded file. Check isolation again. The timer ends after these checks.
   The temporary key and archive are removed on normal or error exit. The
   workflow always attempts to stop the disposable stack and discards the VM.
5. Record commit, run URL, UTC time, restore seconds, fixture age, four
   table checks, two files recovered, one excluded, login, access and
   cleanup outcomes. Failures log only the phase. Investigate using fresh
   synthetic fixtures. Never paste raw CLI status, SQL, keys or dumps into CI.

This drill tests selected data and APIs. Its fixture age is measured from
the first file capture. It does not measure the age of a real recovery
point. The runner has ordinary CI network access and must never receive
Production data or credentials.

## Proposed offsite arrangement — deferred to prelaunch

Use a dedicated private Backblaze B2 bucket outside the application and
Supabase accounts. The [first 10 GB of storage](https://www.backblaze.com/cloud-storage/transaction-pricing)
fit the current small inventory in principle. Verify actual archive size,
versions, account usage, transfer charges and [current rates](https://www.backblaze.com/cloud-storage/pricing)
before enabling it. The proposed region is Canada East (Toronto), separate
from Supabase's US East location. [Backblaze fixes the account region at
signup](https://www.backblaze.com/docs/cloud-storage-data-regions). Confirm
the choice before registration and record processor handling in the
[R9 review](r9-processor-retention-review.md). No vendor has been added.

- Require owner MFA, offline recovery codes and a tested route from a
  second device. Encrypt **before upload** to a pinned public recipient.
  Keep the private decryption key in a separate protected owner vault
  with an offline recovery copy. Test recovery without this laptop or
  its Windows user profile. Keep key history through every retained version.
- Use a dedicated scheduled worker with read-only source scope and
  bucket-restricted upload permissions. Separate the read/verification
  and owner recovery credentials. Withhold delete, retention changes,
  governance bypass and account administration from the writer. See
  [key capabilities](https://www.backblaze.com/docs/cloud-storage-application-key-capabilities).
  Use unique opaque names and record exact versions in an independently
  protected catalog. Verify older versions remain recoverable if the latest
  name is hidden or replaced.
- Propose 14 days of versions with seven days of governance protection,
  subject to owner approval, deletion obligations and holds. Test expiry,
  overwrite resistance and recovery on disposable encrypted data before
  enabling [Object Lock](https://www.backblaze.com/docs/cloud-storage-object-lock).
  Expire superseded versions as well as current ones after review.
  Preserve the restricted disposition ledger independently for every
  recoverable version, including any extended holds.

## Production capture procedure after authorization

1. Run every 12 hours on a managed, private worker independent of the
   laptop. Require a verified source project `eywzwkfeghbhwtsnjuti`,
   the expected database version, approved private destination, encryption
   recipient, catalog and available space. Refuse a missing or ambiguous
   target. Use a secret manager and encrypted temporary storage. Keep
   passwords and connection strings out of arguments, logs and Git.
2. Establish a consistent UTC boundary. Coordinate an approved write
   pause including uploads, Auth changes, background writers and in-flight
   signed uploads, or use a tested immutable object-version map tied to
   the database snapshot. Record the earliest covered instant. Compare
   the object inventory before and after capture, including changes to
   existing paths. Reject incomplete or changing sets. End a maintenance
   pause promptly and verify the previous operating state even on failure.
3. Follow the [Supabase logical backup procedure](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore)
   with a compatible pinned client. Inventory roles, schema and data
   separately. Preserve migration history, reviewed DDL, RLS policies,
   grants, extensions, custom Auth and Storage triggers, sequences,
   public and private application rows and required Auth records including
   identities and factor recovery requirements. Check managed-schema
   exclusions explicitly. Protect hashes and identity material as secrets.
   Record application SHA, runtime, project settings, provider templates,
   redirects, bucket rules, schedules and secret-manager references.
   Maintain a rebuild or reset procedure for non-exportable settings.
4. [Supabase database backups](https://supabase.com/docs/guides/platform/backups)
   omit object bytes. Enumerate both buckets recursively with pagination.
   Download each object through authorized Storage access, including held
   and quarantined content. Capture its bucket, path, owner, object ID,
   version, MIME type, length, cache policy and SHA-256 in the encrypted
   manifest. Match counts and bytes against database metadata. Check
   legacy references, staged changes, message snapshots and feedback.
5. Authenticate the manifest, encrypt the complete set and upload unique
   versions. Independently read back and verify every ciphertext against
   the protected catalog. Mark complete only after all parts, counts and
   ledger coverage match. Dispose of temporary data and record only UTC
   times, opaque run reference, versions, totals and result in restricted
   evidence. A failed set must never replace the last known good point.
6. Alert **myrealhub2026@gmail.com** immediately on failure. Propose a
   separate Better Stack heartbeat after verified completion only. Keep
   its URL secret. Monitor the age of the **snapshot boundary** separately
   from job completion. Escalate at 18 hours, retry under supervision,
   and declare a recovery-point breach above 24 hours. A stuck worker must
   also alert independently. Prove missed-run and recovery delivery with
   the owner before relying on it. The checkpoint 4 monitors cover other
   failures.

## Recover a real set in isolation

1. Start the recovery clock at incident declaration. Identify the last
   trustworthy complete version before the fault. Record its boundary and
   potential loss through the interruption. Notify the owner of any gap.
   Preserve the original systems for investigation. Use the independent
   credentials to fetch exact versions, authenticate the catalog, decrypt
   and verify every component. Reject tampering, missing parts or unknown
   schema. Fall back to an older verified version and recalculate loss.
2. Provision a private clean compatible target separate from Production
   and staging. Before loading anything, deny outbound traffic and public
   ingress, disconnect SMTP and workers, disable Cron and HTTP dispatch,
   and withhold Vault and Production secrets. Verify the isolation from
   outside. Keep both R9 cleanup switches off. Do not install the staging
   fence here. Never run an unreviewed dump containing executable functions,
   schedules, HTTP queues, Vault contents or active operating settings.
3. Rebuild reviewed roles, extensions and schema at the snapshot version.
   Restore trusted data transactionally with error-stop and reviewed
   trigger handling. Avoid duplicate managed schema and seed data.
   Reconcile constraints, sequence positions, ownership, Auth links,
   grants, RLS and migration history. Apply reviewed forward migrations
   once. Invalidate old sessions and tokens, rotate credentials and verify
   MFA or require secure re-enrolment. Keep live integrations disconnected.
4. Obtain the latest independent [R9 dispositions](retention-and-cleanup-runbook.md#restore-monitoring-and-review).
   Reapply removals, redactions and quarantine before any public access.
   Preserve active holds under restricted access. Missing evidence or a
   hold conflict blocks release. Reconcile shared history and references.
   Restore permitted bytes through Storage with the correct owner and
   access rules. Map new IDs to references and pending privacy jobs
   before allowing any cleanup. Never edit Storage metadata directly.
5. Compare expected row counts and relationships after dispositions.
   Verify every restored file hash, public and private access, cross-user
   denial, controlled login, administrator restrictions, directory,
   messages and service health on a compatible isolated app. Reconcile
   R6 outbox acknowledgements, retries and pending jobs against independent
   delivery evidence to avoid duplicates. Check no outbound calls occurred.
6. Record pass, failure or skipped for each check. For a drill, stop
   before cutover, destroy isolated copies and temporary credentials, and
   verify disposal. For a real incident, require explicit owner approval
   for cutover, fresh credentials and separate resumption of reviewed
   schedules and delivery. Keep routine cleanup and erasure disabled.
   Verify traffic, access and monitoring before closing the incident.
   An application rollback cannot recover database rows or object bytes.

**Acceptance record.** Capture UTC declaration, snapshot, successful
offsite retrieval, isolation, database and file validation, service-ready
and disposal times. Compare actual loss with **24 hours** and total
recovery through usable service with **four hours**. Include operator
access and provisioning time. Document exclusions and unresolved risks.
Repeat after major schema, provider or key changes and on a proposed
quarterly schedule. Keep professional review and other
[prelaunch deferrals](final-prelaunch-deferred-items.md) open.
