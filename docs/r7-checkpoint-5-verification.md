# R7 checkpoint 5: location limits and Auth abuse verification

Status: **verified locally/in isolation; hosted configuration reviewed**.
R7 remains in progress. Production migration, deployment and live verification
belong to checkpoint 6.

Branch: `MYR-54-R7-Rate-Limiting-and-Abuse-Prevention`.
Earlier uncommitted R7 work is preserved. New migration 51,
`20261209010000_limit_location_and_geocoder_requests.sql`, is applied only to
the dedicated seed-free R7 database.

## Location behavior

The location API admits each validated request through the shared database
before matching service regions or contacting the geocoder. Network subjects
come only from Vercel's trusted `x-vercel-forwarded-for` header when the process
is actually running on Vercel. Other forwarding headers and JSON identity,
operation-ID, allowance or cost fields cannot move the charge. Missing or
ambiguous production identity fails closed.

IP addresses are canonicalized, IPv4-mapped IPv6 matches its IPv4 equivalent,
and IPv6 privacy-address rotation shares a /64 budget. A server HMAC hides the
raw identity in quota storage. An optional dedicated `ABUSE_NETWORK_HASH_KEY`
can be supplied; otherwise server-only service credentials provide the
domain-separated HMAC key. Local development ignores forwarding headers and
uses one shared development subject. Unsupported production hosting requires a
reviewed trusted boundary; it does not trust arbitrary client headers.

| Scope | Rolling limits |
| --- | --- |
| Location API, network | 60 / minute, 1,000 / hour |
| Location API, verified account, additionally | 60 / minute, 1,000 / day |
| Location API, application | 300 / minute, 10,000 / day |
| Location-filtered directory requests, network | 60 / minute, 1,000 / hour |
| Location-filtered directory requests, application | 300 / minute, 10,000 / day |
| External geocoder calls, application | 4 / second, 20 / minute, 1,000 / day |

Optional account identity comes from the verified session. The service-only
RPC rechecks canonical Auth/profile status. Anonymous requests still consume
network and global capacity. Browser roles cannot execute any of the three
trusted admission RPCs or modify their private state.

Location-filtered directory requests stop before session/directory reads when
limited and show a safe retry link preserving filters. Ordinary public browsing
remains available. The HTTP location API returns 429 with `Retry-After` and a
safe message, or 503 when admission/service configuration is unavailable.
Upstream permits are fresh server operations; a replayed permit is never used
to authorize another external request.

Addresses and coordinates are not quota subjects, operation fingerprints,
cached database data or persisted results. The client submits only the matched
service region in the directory form. The existing exact-location privacy
message is retained.

## Geoapify selection and configuration

The owner selected Geoapify's free production tier and created the project.
Its documented allowance is 3,000 credits/day and up to five requests/second;
the application deliberately uses lower budgets and displays Geoapify and
OpenStreetMap attribution.

The owner added `GEOAPIFY_API_KEY` in Vercel as a **Production Secret**.
Read-only metadata confirms the key, secret type and target. Its value was
neither read nor printed. No new deployment was triggered.

The server uses the fixed Geoapify origin, Canadian autocomplete filtering and
the reverse endpoint. Each actual upstream attempt is admitted separately.
There is no public Photon demo fallback. Old internal Photon transport exports
delegate to this same budgeted transport. Requests have an eight-second
timeout, no caching or redirects, and bounded JSON responses (256 KiB).
Keys and upstream URLs are not returned to clients. Provider throttling is
translated into bounded retry guidance without exposing diagnostics.

Real Geoapify delivery using the new deployment remains a checkpoint-6 live
check. Isolated integration uses a loopback upstream with the real adapter,
HTTP route, Auth and PostgREST quota calls.

## Hosted Auth review and native verification

Read-only Management API review on December 9, 2026 confirmed:

| Setting | Reviewed hosted value |
| --- | --- |
| Primary URL | `https://myrealhub.ca` |
| Email confirmations | Required |
| Secure email change | Both inbox confirmations required |
| Anonymous sign-in | Disabled |
| Custom SMTP | Configured, Resend host |
| Repeat-email cooldown | 60 seconds |
| Auth project email cap | 30 / hour |
| Native token rate setting | 150 / 5 minutes |
| Native verification rate setting | 30 / 5 minutes |
| Native OTP/signup/recovery rate setting | 30 / 5 minutes |
| Refresh token rotation | Enabled; reuse interval 10 seconds |
| Manual identity linking | Disabled |
| CAPTCHA | Disabled |

CAPTCHA was reviewed as disabled; this checkpoint does not claim a deployed
challenge flow or enable an incompatible dashboard toggle. Direct Auth
protection relies on the reviewed native limits and per-user cooldown.

The tracked local config now reflects the reviewed 60-second cooldown and
30/hour email baseline. This does not modify the hosted project.

The local CLI overrides email delivery limits in default mail-catcher mode and
leaves the native IP-rate header unset. Those defaults are not evidence that
the hosted limiter works. The test uses explicit local-only SMTP to Mailpit
and a separate disposable Auth container with a controlled trusted-edge header.
It runs the actual pinned Auth engine (`v2.189.0`), then removes that container.
The primary R7 stack remains available; no other Docker stack was changed.

Eight real native Auth scenarios pass: required confirmation; suppressed
immediate resend; eligible resend and valid new link; recovery cooldown and
successful password reset (old password rejected); secure email-change
confirmation and suppression of repeated mail; session refresh and disabled
anonymous signup; direct password and token-verification IP throttling; and
direct recovery abuse throttling. Varying caller-supplied `Sb-Forwarded-For`
does not bypass the controlled native edge.

All emails stay in the local mail catcher. Legitimate retry eligibility is
tested by aging only fixture Auth timestamps, without waiting out or weakening
the real cooldown. The native stress tests make no production requests and
send no real-inbox messages.

Signup/login/resend/recovery browser calls reach native Auth directly.
Server-side account email changes use the existing legacy-key client, so native
IP limits for that operation see server egress. No unsupported end-user IP
forwarding was added; current Supabase forwarding requires a supported secret
key and explicit enablement. Project email limits and account cooldowns still
apply. Settings errors now retain safe wait guidance and explain that the
other account details were saved.

## Resend capacity decision

The owner confirmed the free transactional plan (also shown in the supplied
Billing screenshot): 3,000 emails/month, with a provider cap of 100/day.
Resend counts the daily allowance by UTC calendar day.

The current working Auth cap remains 30/hour. Inquiry SMTP attempts retain
20/hour and 50/day, plus their provider-level rules. These are separate caps,
**not a guaranteed reservation of half the Resend account for either path**.
Auth and inquiry mail share the provider's daily/monthly capacity. No paid plan,
billing change or new Auth delivery hook was introduced.

The R6 durable outbox retains inquiries if provider delivery fails; retries or
administrator recovery do not require submitting the inquiry again. Auth
delivery errors give safe retry guidance. Check real provider usage during the
rollout; exceeding the shared free allowance can still delay email. Native
project/cooldown settings were preserved to avoid reintroducing the earlier
two-emails/hour signup bottleneck.

## Verification

| Check | Result |
| --- | --- |
| Complete SQL suite after fresh reset | 1,368 assertions / 23 suites passed |
| New location SQL suite | 30 assertions passed |
| Complete unit/action suite | 330 passed |
| Complete offline React component suite | 64 passed |
| New real HTTP/Auth/database location scenarios | 8 passed |
| New isolated native Auth scenarios | 8 passed |
| Earlier shared-store/business/Storage scenarios on schema 51 | 32 passed |
| ESLint, TypeScript, production build, whitespace | Passed |

Location tests prove independent-process admission, restart durability, header/
body spoof resistance, no direct browser RPC permits, shared anonymous/account
upstream capacity, zero upstream calls on denial/outage, safe connection-failure
retries and absence of exact locations/raw IPs in quota state. Provider HTTP 429,
oversized/invalid responses, missing keys and malformed/replayed permits are
tested separately.

Offline form tests preserve typed addresses, allow later explicit retries,
retain a failed map pin, submit only coarse service region values, and verify
attribution/privacy text. All browser networking is blocked on `about:blank`;
no owner browser session or deployed app HTML was automated.

Evidence: `audit-artifacts/r7/checkpoint5/` (ignored), including the hosted Auth
allowlist snapshot, environment metadata, fresh reset, SQL/application/component
logs, all five process/API logs, final state and verification summary.
The final fixture state has schema 51, no Auth accounts, mail, Storage objects,
business receipts/reservations or usage events, and no temporary Auth container.
Quota cleanup remains inactive until the later rollout.

## Checkpoint 6 handoff

All four pending R7 migrations (48–51) remain unapplied to the hosted database by
this work. The owner-added Geoapify secret becomes usable by the new code after
deployment. Commit/sync and deployment remain the owner's Git handoff.

Checkpoint 6 must review migration history, activate the reviewed database
changes/maintenance, coordinate the new forms and Storage restrictions, allow
old signed upload capabilities to expire, deploy the R7 commit, and complete
real location/Auth/inquiry checks. Verify Vercel trusted headers and the real
Geoapify response on that release. Do not mark R7 complete before those checks.

References:
[Geoapify plan](https://www.geoapify.com/pricing/),
[autocomplete](https://apidocs.geoapify.com/docs/geocoding/address-autocomplete/),
[reverse](https://apidocs.geoapify.com/docs/geocoding/reverse-geocoding/),
[Vercel headers](https://vercel.com/docs/headers/request-headers),
[Supabase Auth limits](https://supabase.com/docs/guides/auth/rate-limits),
[Auth IP forwarding](https://supabase.com/docs/guides/auth/rate-limits/ip-forwarding),
[pinned Auth limiter](https://github.com/supabase/auth/blob/v2.189.0/internal/api/middleware.go),
[Resend limits](https://resend.com/docs/knowledge-base/account-quotas-and-limits).

