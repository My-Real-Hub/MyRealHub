# R3: existing-customer provider onboarding

Current acceptance criteria, confirmed by the owner on November 26, 2026
(America/Toronto). These replace the earlier requirement for approval before
provider tools are granted. The implemented tools-first workflow is retained.

## Goal

Let an existing customer add provider tools to the same account, preserving
customer activity. Administrator approval controls publication of the business
listing.

## Requirements and acceptance criteria

- Join as Provider opens an authenticated `/become-provider` route rather than
  returning the customer to their dashboard.
- An explicit submission adds provider tools to the existing, verified account.
  Account identity, credentials, saved providers and conversations remain intact.
- Only the guarded, self-scoped server operation can perform customer-to-provider
  conversion. Callers cannot supply another account ID or request administrator
  privileges. Anonymous, invalid-profile and unverified accounts are denied.
- Repeated submissions are idempotent: they create neither a duplicate account
  nor a duplicate listing. Conversion itself does not create or publish a listing.
- The provider dashboard and customer tools are available after conversion.
- The provider completes their business listing and submits it for review. The
  listing's status is visible on the provider dashboard and in Settings.
- Administrators review initial listings before publication. Providers cannot
  publish their own listings or bypass moderation.
- Under the R4 moderation policy, an approved listing stays public while proposed
  edits await administrator review. Providers can deactivate their own listing.

There is no separate provider-application record or pending account role in this
model. Pending approval and Pending edit refer to listing review, not access to
the provider tools.

## Verification

The original conversion and owner-operated website checks are recorded in
`r3-checkpoint-2-verification.md` through `r3-checkpoint-4-verification.md`.
`supabase/tests/provider_conversion.test.sql` covers guarded conversion, retries,
retained customer data and publication boundaries. R4's listing suites cover the
subsequent submission and administrator-review workflow.
