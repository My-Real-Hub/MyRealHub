# MyRealHub processor retention review

Review date: December 11, 2026. Record account evidence privately; never put
API keys, login links, customer records or confidential advice in this file.
Published provider documentation is a starting point. It does not establish
every setting, subprocessor or residual copy for the connected account.

## Current evidence and remaining checks

| Service | Established scope | Evidence to complete before final policy acceptance |
| --- | --- | --- |
| Supabase | Primary database region `us-east-1` was confirmed by read-only project metadata. Application database/Auth/Storage handling is mapped in checkpoint 1. | Confirm the current plan, log retention, actual daily/PITR/manual backup availability and recovery window, Storage backup arrangements and any independent copies. Record the processor contract, deletion assistance and recovery owner. Database backups do not substitute for a file-object backup review. |
| Vercel | Connected project `my-real-hub`; current Production metadata remains the R8 revision. The earlier deployment region is `iad1`. | Confirm the current plan and runtime-log, tracing, build/deployment/artifact and any analytics retention separately. Review any drains/integrations and cache expiry/purge behavior. A runtime-log display window is not the lifetime of every platform copy. |
| Resend | The owner selected the Free transactional plan in R7. Account and inquiry mail use this service. | Confirm the present account plan, email/log retention, backup handling, processor agreement and erasure channel. Do not infer storage location from the sending-domain region. No individual email deletion or retention configuration was changed here. |
| Geoapify | Server-side address/reverse-geocoding adapter; the owner created a project and saved a private Production key during R7. | Confirm current endpoints/plan, API request/error logging, access controls and deletion/support route. Document that address/coordinate queries reach the provider; do not call them anonymous just because the customer's browser does not call it directly. |
| Map tiles | Browser tile requests use OpenStreetMap services. Required attribution remains. | Review the applicable tile/privacy policies and third-party request data. Determine any necessary disclosure/consent without claiming control over an independent service's logs. |
| Gmail/support | The owner verified receipt and reply using `myrealhub2026@gmail.com`. | Confirm mailbox access, MFA/recovery, delegated access/forwarding and device copies, Trash/backup behavior, support-case retention/disposal and any available contract controls for the actual account type. The agent has not read private mailbox contents. |
| Better Stack (R10, December 18) | Both public monitors are active. The owner confirmed the December 16 test email and both December 18 drill emails. The incident resolved automatically. The temporary monitor is paused and its incident history retained. | Confirm account protection, responder access, public response capture, retention and notification history. Exclude credentials, private pages, raw logs and customer content. See the [monitoring runbook](r10-checkpoint-4-monitoring.md). |
| Local review/exports and backups | Private case and audit folders are ignored by Git; this alone is not access control or encryption. | Record approved encrypted storage, who can access it, transfer expiry, disposal after confirmed delivery and backup retention. The case ledger must survive for the justified restore/replay window. Do not retain a general production dump in Git. |

## Published provider information

These are dated summaries, not account-specific attestations:

- [Supabase backups](https://supabase.com/docs/guides/platform/backups) distinguishes
  paid-plan daily backup windows and recommends manual exports for Free projects.
  Check the account's actual backup and file recovery arrangements rather than
  assuming that a Free project has a user-restorable daily backup.
- [Vercel runtime logs](https://vercel.com/docs/logs/runtime) describes
  plan-dependent runtime-log windows, including one hour for Hobby. Build logs,
  tracing, drains, deployment artifacts and analytics require separate checks.
- [Resend's current data-handling guidance](https://resend.com/security/gdpr)
  states that stored customer data is in the United States and describes
  30-day email/log retention on Free, Pro and Scale, with a separate backup
  period. It distinguishes sending region from storage location. Confirm the
  current agreement and account applicability before promising a deletion date.
- [Geoapify's privacy policy](https://www.geoapify.com/privacy-policy/)
  describes request bodies, headers, network addresses and timestamps in API
  logs. It generally limits successful request data to 24 hours for usage
  aggregation. This is not a blanket deadline for errors, account records,
  provider support copies or every subprocessor.

## Record and resolve a finding

For each service, record privately the reviewer/date, account/project,
plan/configuration evidence reference, data categories/locations, contractual
and operational retention windows, deletion/request route, recovery/restore
handling, residual-copy explanation and next review date. Mark each item
confirmed, not applicable with reasons, or open with an owner and next step.
Do not put a password, API key, raw email body or authentication link in evidence.

Resolve material differences in the public policy and operating procedure.
For an unknown residual window, obtain a support/contract answer or have the
professional reviewer assess a clearly stated limitation and required action;
do not replace it with an invented maximum. Recheck after provider, plan,
region, integration or retention changes. No new service, purchase, account
upgrade, mailbox access or provider deletion request is authorized by this
worksheet alone.
