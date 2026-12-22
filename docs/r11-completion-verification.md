# R11 completion and verification

**Application and deployed work complete for the agreed coverage — December 21,
2026 (Toronto).** The owner completed the documentation/Git handoff: notes
`596ca51` were merged through PR #47 at `ed4a028`. The clean owner-selected R12
branch `MYR-59-R12-Map-Service-Verification-and-Reliability` was verified before
its checkpoint 1 review. R11 is complete under the recorded testing scope.

## Completed work and evidence

| Checkpoint | Verified outcome |
| --- | --- |
| [1 — Baseline](r11-checkpoint-1-directory-baseline.md) | The isolated 10,000-provider baseline established the result-cap/filtering problems and agreed capacity targets. |
| [2 — Directory pagination](r11-checkpoint-2-directory-pagination.md) | Complete filtering occurs before deterministic 20-row pagination. Independent nonempty traversal, real permissions/API limits and migration 63 passed. [Staging/Production rollout](r11-checkpoint-2-production-rollout.md) is verified. |
| [3 — Concurrent search](r11-checkpoint-3-directory-load.md) | Real migrated isolated Supabase with 10,000 providers/9,500 active: 3,750 measured requests across 15 cases at 25 concurrent visitors; per-case p95 315.8–511.4 ms, with no errors, timeouts, limited or incorrect responses. These are local controlled measurements, not hosted WAN/cold-start measurements. |
| [4 — SEO](r11-checkpoint-4-seo.md) | Fixed Production canonical/social metadata, active-only uncapped anonymous sitemap, public robots and private/draft/nonproduction noindex controls passed. The real fixture sitemap returned all 9,500 active providers plus three public pages. The owner Production release and live SEO checks passed. |
| [5 — Agreed accessibility/browser coverage](r11-checkpoint-5-accessibility-browser.md) | Owner-reported Windows keyboard/focus, skip link, 200% zoom, login validation/password toggle, Narrator labels/errors/headings/landmarks/directory controls, address selection/matched-area speech and Settings/Messages navigation passed. The discovered login-to-Search map referrer defect was fixed, passed isolated Chromium/installed-Edge regressions, released and confirmed working by the owner in real Edge. |

Existing R1–R10 authorization, integrity, onboarding, provider-link, messaging,
policy and operational evidence was reused. No new public provider fixture was
activated to manufacture hosted evidence, and earlier role/password/email
workflows were not repeated as new R11 tests.

## Source, CI and Production

- Live approved application source:
  `83e54551207946d0a859bf0011eb2241cfe9d983`.
- Both jobs and all workflow steps in
  [CI run 50891325872](https://github.com/My-Real-Hub/MyRealHub/actions/runs/50891325872)
  passed on attempt 1: application checks/build/audit/components/default E2E,
  isolated migration/SQL tests, recovery/MFA and cleanup.
- The map fix's clean local verification passed lint/types, 446 unit tests,
  optimized build, six focused desktop/mobile Chromium checks and three actual
  navigation tests including installed Edge. Optional live/role/visual tests
  and the explicit Edge opt-in were not newly counted as default CI cases.
- Ready Production deployment `dpl_EFtJs8P6bxnGDJrn4UFCoXBWUyHc` serves
  `https://myrealhub.ca` on the exact approved source. Domain/deployment records,
  Production Supabase health, login/callback privacy headers, crawler controls
  and the served browser chunk's origin-only tile policy were verified.
- The owner confirmed the real Edge map appears without the OpenStreetMap
  warning after the instructed login-to-Search transition. The map issue is
  closed; no further code change or deployment is needed for R11.

Detailed sanitized reports remain under ignored `audit-artifacts/r11/`;
checkpoint documents link the associated procedures and evidence.

## Owner's testing-scope decision

After the successful recorded desktop checks, the owner instructed us to stop
checking each additional browser. The following coverage was **not run**:

- Actual desktop Firefox public pages and existing-account session/inbox.
- Actual Safari/iPhone/iPad layout, touch controls and session behavior.
- Apple VoiceOver interaction on Safari.

These entries are unverified, not passes inferred from Chrome/Edge. Mobile
Chromium emulation is retained as its own automated coverage. Windows Narrator
is the manually checked screen-reader platform. No universal compatibility or
full accessibility-conformance claim is made. The owner can request additional
coverage later; it is not a remaining mandatory R11 step under this revised
scope.

## Git handoff and next task

Application/Production work and the Git handoff are complete. The owner
committed/synced `596ca51` (`R11: Record completion and browser coverage`) and
merged it in PR #47 at `ed4a028`. The three completion-note hashes matched the
reviewed files, and runtime source remained unchanged from the verified release.
No note-only deployment was needed.

The owner's actual next branch is
`MYR-59-R12-Map-Service-Verification-and-Reliability`, replacing the earlier
suggested `codex/r12-map-service-reliability`. It was verified clean with the
R11 merge before R12 work, as required by [AGENTS.md](../AGENTS.md).

The existing plan lists **R12 — demo map gate**: review tile-service capacity
and usage terms, and provide a clear usable address-search alternative when
map tiles fail. Reuse R11's deployed referrer/attribution evidence. Do not repeat
the completed referrer fix or restart unrelated earlier R checks. R12 scope
and execution are explained before work begins on the verified R12 branch.
