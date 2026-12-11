-- Read-only environment checks plus an expected exception from the fenced
-- dispatcher. No Auth signup, SMTP, net.http_post or data mutation occurs.
do $$
begin
  begin
    perform app_private.post_inquiry_email_dispatch('{}'::jsonb);
    raise exception 'staging_dispatch_fence_missing';
  exception when sqlstate '55000' then
    if sqlerrm <> 'staging_email_delivery_disabled' then raise; end if;
  end;
end;
$$;

select jsonb_build_object(
  'migration_versions', (select jsonb_agg(version order by version) from supabase_migrations.schema_migrations),
  'auth_user_count', (select count(*) from auth.users),
  'profile_count', (select count(*) from public.profiles),
  'provider_count', (select count(*) from public.provider_profiles),
  'inquiry_count', (select count(*) from public.contact_requests),
  'message_count', (select count(*) from public.contact_request_messages),
  'storage_object_count', (select count(*) from storage.objects),
  'active_schedules', (select count(*) from cron.job where active),
  'dispatch_enabled', (select enabled from app_private.inquiry_email_dispatch_control where singleton),
  'file_cleanup_enabled', (select enabled from app_private.privacy_retention_policy where singleton),
  'account_erasure_enabled', (select account_erasure_enabled from app_private.privacy_retention_policy where singleton),
  'worker_signing_secret_present', exists(select 1 from vault.secrets where name = 'myrealhub_inquiry_worker_signing_key'),
  'signing_key_fenced', app_private.inquiry_email_signing_key() is null,
  'dispatcher_fenced', position('staging_email_delivery_disabled' in pg_get_functiondef('app_private.post_inquiry_email_dispatch(jsonb)'::regprocedure)) > 0
    and position('net.http_post' in pg_get_functiondef('app_private.post_inquiry_email_dispatch(jsonb)'::regprocedure)) = 0,
  'pending_http_requests', (select count(*) from net.http_request_queue)
) as staging_environment;
