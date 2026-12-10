-- R8 catalog-only rollout verification. No account or message data is returned.
begin read only;
set local statement_timeout='15s';
select jsonb_build_object(
 'checked_at',clock_timestamp(),
 'server_version',current_setting('server_version'),
 'history',(select jsonb_agg(jsonb_build_object('version',version,'name',name) order by version)
  from supabase_migrations.schema_migrations),
 'dependencies',jsonb_build_object(
  'account_guard',to_regprocedure('app_private.require_abuse_account()') is not null,
  'conversation_guard',to_regprocedure('app_private.lock_abuse_conversation(uuid,boolean)') is not null,
  'quota_guard',to_regprocedure('app_private.ensure_abuse_quota(text,jsonb,uuid,text)') is not null,
  'sha256',to_regprocedure('pg_catalog.sha256(bytea)') is not null),
 'functions',coalesce((select jsonb_agg(jsonb_build_object(
  'schema',n.nspname,'name',p.proname,'arguments',pg_get_function_identity_arguments(p.oid),
  'owner',pg_get_userbyid(p.proowner),'security_definer',p.prosecdef,
  'config',array(select setting from unnest(p.proconfig) setting
   where setting like 'search_path=%' or setting like 'lock_timeout=%' or setting like 'statement_timeout=%' order by setting),
  'unexpected_config_count',(select count(*) from unnest(p.proconfig) setting
   where setting not like 'search_path=%' and setting not like 'lock_timeout=%' and setting not like 'statement_timeout=%'),
  'definition_hash',md5(replace(pg_get_functiondef(p.oid),chr(13)||chr(10),chr(10))),
  'anonymous_execute',has_function_privilege('anon',p.oid,'EXECUTE'),
  'authenticated_execute',has_function_privilege('authenticated',p.oid,'EXECUTE'),
  'service_execute',has_function_privilege('service_role',p.oid,'EXECUTE')) order by n.nspname,p.proname)
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where (n.nspname='public' and p.proname in('get_my_inbox_page','get_my_inbox_thread','mark_my_inbox_thread_read'))
   or (n.nspname='app_private' and p.proname in('inbox_request_rows','inbox_thread_summaries'))),'[]'::jsonb),
 'indexes',coalesce((select jsonb_agg(jsonb_build_object('schema',n.nspname,'table',t.relname,'name',c.relname,
  'definition',pg_get_indexdef(c.oid),'valid',i.indisvalid,'ready',i.indisready) order by c.relname)
  from pg_class c join pg_namespace n on n.oid=c.relnamespace join pg_index i on i.indexrelid=c.oid
  join pg_class t on t.oid=i.indrelid
  where n.nspname='public' and c.relname in('contact_requests_consumer_inbox_idx',
   'contact_requests_provider_inbox_idx','contact_request_messages_inbox_order_idx')),'[]'::jsonb),
 'table_estimates',(select jsonb_agg(jsonb_build_object('table',relname,'estimated_rows',n_live_tup) order by relname)
  from pg_stat_user_tables where schemaname='public' and relname in('contact_requests','contact_request_messages')),
 'runtime',jsonb_build_object(
  'delivery_enabled',(select enabled from app_private.inquiry_email_dispatch_control),
  'delivery_schedule_active',(select active from cron.job where jobname='myrealhub-inquiry-email-dispatch' and username='postgres'),
  'quota_cleanup_active',(select active from cron.job where jobname='myrealhub-abuse-quota-cleanup' and username='postgres'))
) as metadata;
rollback;
