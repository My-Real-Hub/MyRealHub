-- Catalog-only R7 rollout checks. No business/account data is returned or changed.
begin read only;
set local statement_timeout='15s';
select json_build_object(
 'database_checked_at',clock_timestamp(),
 'migration_count',(select count(*) from supabase_migrations.schema_migrations),
 'latest_migration',(select max(version) from supabase_migrations.schema_migrations),
 'feedback_private_select_closed',(select bool_and(not has_column_privilege(r,'public.platform_feedback',c,'SELECT'))
  from unnest(array['anon','authenticated']) r cross join unnest(array['internal_notes','reviewed_by','reviewed_at']) c),
 'feedback_reply_columns_closed',(select bool_and(not has_column_privilege(r,'public.platform_feedback',c,'SELECT')
  and not has_column_privilege(r,'public.platform_feedback',c,'UPDATE'))
  from unnest(array['anon','authenticated']) r cross join unnest(array['user_reply','user_reply_updated_at']) c),
 'feedback_reply_constraints',(select count(*) from pg_constraint where conrelid='public.platform_feedback'::regclass
  and conname in ('platform_feedback_user_reply_length','platform_feedback_user_reply_timestamp') and convalidated),
 'feedback_page_url_optional',(select not attnotnull from pg_attribute where attrelid='public.platform_feedback'::regclass and attname='current_page_url'),
 'feedback_page_url_guard',exists(select 1 from pg_trigger where tgrelid='public.platform_feedback'::regclass
  and tgname='platform_feedback_page_url_guard' and tgenabled='O' and not tgisinternal),
 'tables',(select json_agg(json_build_object('name',c.relname,'owner',c.relowner::regrole::text,'rls',c.relrowsecurity,
  'client_or_service_raw_grant',exists(select 1 from unnest(array['anon','authenticated','service_role']) r
   where has_table_privilege(r,c.oid,'SELECT') or has_table_privilege(r,c.oid,'INSERT')
    or has_table_privilege(r,c.oid,'UPDATE') or has_table_privilege(r,c.oid,'DELETE')
    or has_any_column_privilege(r,c.oid,'INSERT') or has_any_column_privilege(r,c.oid,'UPDATE'))) order by c.relname)
  from pg_class c where c.relnamespace='app_private'::regnamespace and c.relname in
  ('abuse_quota_actions','abuse_quota_scopes','abuse_quota_rules','abuse_quota_fences','abuse_quota_operations',
   'abuse_quota_events','abuse_quota_policy_audit','conversation_write_receipts','image_upload_reservations','feedback_submission_receipts')),
 'public_functions',(select json_agg(json_build_object('name',p.proname,'signature',p.oid::regprocedure::text,
  'owner',p.proowner::regrole::text,'security_definer',p.prosecdef,'config',p.proconfig,
  'anonymous_execute',has_function_privilege('anon',p.oid,'EXECUTE'),
  'authenticated_execute',has_function_privilege('authenticated',p.oid,'EXECUTE'),
  'service_execute',has_function_privilege('service_role',p.oid,'EXECUTE')) order by p.proname)
  from pg_proc p where p.pronamespace='public'::regnamespace and p.proname in
  ('create_inquiry_submission','send_contact_request_message','send_contact_request_message_once',
   'update_contact_request_conversation_status','update_contact_request_status_once','mark_contact_request_conversation_read',
   'get_conversation_write_receipt','submit_platform_feedback','submit_platform_feedback_once','get_feedback_submission_receipt',
   'reserve_image_upload','get_my_platform_feedback','get_my_platform_feedback_entry',
   'get_admin_platform_feedback_with_replies','update_platform_feedback_with_reply',
   'admit_location_request','admit_location_search','admit_geocoder_call','start_inquiry_email_attempt')),
 'private_helper_api_grants',(select count(*) from pg_proc p where p.pronamespace='app_private'::regnamespace and p.proname in
  ('require_abuse_account','require_abuse_server','require_abuse_operator','consume_abuse_quota','ensure_abuse_quota',
   'configure_abuse_quota_allowance','prune_abuse_quota_usage','apply_conversation_write','lock_abuse_conversation',
   'send_contact_request_message_base','update_contact_request_conversation_status_base','mark_contact_request_conversation_read_base',
   'submit_platform_feedback_base','require_uploaded_image','validate_provider_listing_content_base',
   'normalize_feedback_page_url','guard_feedback_page_url')
  and exists(select 1 from unnest(array['anon','authenticated','service_role']) r where has_function_privilege(r,p.oid,'EXECUTE'))),
 'protected_raw_writes',(select json_agg(json_build_object('table',t,'role',r,
  'insert',has_table_privilege(r,'public.'||t,'INSERT') or has_any_column_privilege(r,'public.'||t,'INSERT'),
  'update',has_table_privilege(r,'public.'||t,'UPDATE') or has_any_column_privilege(r,'public.'||t,'UPDATE'),
  'delete',has_table_privilege(r,'public.'||t,'DELETE')) order by t,r)
  from unnest(array['contact_requests','contact_request_messages','platform_feedback']) t cross join unnest(array['anon','authenticated']) r),
 'storage_write_policies',(select json_agg(json_build_object('name',policyname,'command',cmd,'roles',roles,
  'permissive',permissive,'using',qual,'check',with_check) order by policyname) from pg_policies
  where schemaname='storage' and tablename='objects' and cmd in ('INSERT','UPDATE','DELETE','ALL')),
 'rules',(select json_agg(json_build_object('action',action,'scope',scope,'metric',metric,'window_seconds',window_seconds,
  'allowance',allowance,'revision',revision) order by action,scope,metric,window_seconds) from app_private.abuse_quota_rules),
 'cleanup',(select json_build_object('jobid',jobid,'schedule',schedule,'active',active,'database',database,'username',username)
  from cron.job where jobname='myrealhub-abuse-quota-cleanup'),
 'dispatch_enabled',(select enabled from app_private.inquiry_email_dispatch_control),
 'dispatch_cron_active',(select active from cron.job where jobname='myrealhub-inquiry-email-dispatch' and username='postgres')
) as metadata;
rollback;

