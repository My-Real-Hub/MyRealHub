-- Staging-only overlay. Run through npm run staging:fence, whose target guard
-- rejects production. Do not apply this file to the production database.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

select app_private.set_inquiry_email_dispatch_enabled(false);
select cron.alter_job(jobid, active := false)
from cron.job
where jobname in ('myrealhub-inquiry-email-dispatch', 'myrealhub-abuse-quota-cleanup');
update app_private.privacy_retention_policy
set enabled = false, account_erasure_enabled = false where singleton;

-- A second fence protects against accidental control/key changes. These
-- functions cannot return a production credential or issue an HTTP request.
create or replace function app_private.inquiry_email_signing_key()
returns text language sql stable security invoker set search_path = '' as $$
  select null::text;
$$;
create or replace function app_private.post_inquiry_email_dispatch(target_headers jsonb)
returns bigint language plpgsql security invoker set search_path = '' as $$
begin
  raise exception 'staging_email_delivery_disabled' using errcode = '55000';
end;
$$;
revoke all on function app_private.inquiry_email_signing_key(),
  app_private.post_inquiry_email_dispatch(jsonb) from public, anon, authenticated, service_role;
commit;
