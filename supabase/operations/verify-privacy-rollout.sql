-- R9 catalog-only inventory. A single read-only SELECT supports CLI/SQL-editor use.
-- No account rows, messages, file paths, keys or policy activation are returned.
with wanted_functions(schema,name) as (values
 ('app_private','file_cleanup_candidates'),
 ('app_private','guard_owner_confirmed_test_publication'),
 ('app_private','guard_privacy_auth_deletion'),
 ('app_private','guard_privacy_file_reference'),
 ('app_private','guard_privacy_hold'),
 ('app_private','guard_privacy_storage_write'),
 ('app_private','guard_seed_example_publication'),
 ('app_private','is_seed_example_provider'),
 ('app_private','privacy_case_held'),
 ('app_private','privacy_file_held'),
 ('app_private','privacy_file_referenced'),
 ('app_private','privacy_reference_path'),
 ('app_private','require_privacy_operator'),
 ('public','begin_account_erasure'),
 ('public','check_account_erasure'),
 ('public','claim_file_cleanup'),
 ('public','confirm_image_upload_signing'),
 ('public','finish_account_erasure'),
 ('public','finish_file_cleanup'),
 ('public','preview_file_cleanup'),
 ('public','redact_account_for_erasure'),
 ('public','stage_account_erasure_files'),
 ('public','stage_file_cleanup')
)
select jsonb_build_object(
 'checked_at',clock_timestamp(),
 'history',(select jsonb_agg(jsonb_build_object('version',version,'name',name) order by version)
  from supabase_migrations.schema_migrations),
 'dependencies',jsonb_build_object(
  'account_guard',to_regprocedure('app_private.require_abuse_account()') is not null,
  'quota_guard',to_regprocedure('app_private.ensure_abuse_quota(text,jsonb,uuid,text)') is not null,
  'inbox_thread',to_regprocedure('public.get_my_inbox_thread(text,uuid,timestamptz,uuid)') is not null,
  'sha256',to_regprocedure('pg_catalog.sha256(bytea)') is not null),
 'functions',coalesce((select jsonb_agg(jsonb_build_object(
  'schema',n.nspname,'name',p.proname,'arguments',pg_get_function_identity_arguments(p.oid),
  'owner',pg_get_userbyid(p.proowner),'security_definer',p.prosecdef,
  'config',array(select v from unnest(p.proconfig) v order by v),
  'definition_hash',md5(replace(pg_get_functiondef(p.oid),chr(13)||chr(10),chr(10))),
  'anonymous_execute',has_function_privilege('anon',p.oid,'EXECUTE'),
  'authenticated_execute',has_function_privilege('authenticated',p.oid,'EXECUTE'),
  'service_execute',has_function_privilege('service_role',p.oid,'EXECUTE')
 ) order by n.nspname,p.proname,pg_get_function_identity_arguments(p.oid))
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  join wanted_functions w on w.schema=n.nspname and w.name=p.proname),'[]'::jsonb),
 'tables',coalesce((select jsonb_agg(jsonb_build_object(
  'schema',n.nspname,'name',c.relname,'owner',pg_get_userbyid(c.relowner),
  'rls',c.relrowsecurity,'force_rls',c.relforcerowsecurity,
  'client_table_privileges',has_table_privilege('anon',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
   or has_table_privilege('authenticated',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'),
  'service_table_privileges',has_table_privilege('service_role',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'),
  'columns',(select jsonb_agg(jsonb_build_object('name',a.attname,'type',format_type(a.atttypid,a.atttypmod),
   'not_null',a.attnotnull,'default',pg_get_expr(d.adbin,d.adrelid),'identity',a.attidentity) order by a.attnum)
   from pg_attribute a left join pg_attrdef d on d.adrelid=a.attrelid and d.adnum=a.attnum
   where a.attrelid=c.oid and a.attnum>0 and not a.attisdropped),
  'constraints',coalesce((select jsonb_agg(jsonb_build_object('name',k.conname,'definition',pg_get_constraintdef(k.oid),
   'validated',k.convalidated) order by k.conname) from pg_constraint k where k.conrelid=c.oid),'[]'::jsonb)
 ) order by c.relname) from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='app_private' and c.relname in('privacy_cases','privacy_cleanup_events','privacy_file_jobs','privacy_holds','privacy_retention_policy') and c.relkind='r'),'[]'::jsonb),
 'triggers',coalesce((select jsonb_agg(jsonb_build_object(
  'schema',n.nspname,'table',c.relname,'name',t.tgname,'enabled',t.tgenabled,
  'definition',pg_get_triggerdef(t.oid)
 ) order by n.nspname,c.relname,t.tgname) from pg_trigger t join pg_class c on c.oid=t.tgrelid
  join pg_namespace n on n.oid=c.relnamespace where not t.tgisinternal and t.tgname in('auth_privacy_deletion_guard','auth_privacy_file_reference','feedback_privacy_file_reference','listing_changes_privacy_file_reference','listings_privacy_file_reference','message_privacy_file_reference','objects_privacy_write_guard','privacy_hold_guard','profiles_privacy_file_reference','provider_owner_confirmed_test_publication_guard','provider_seed_example_publication_guard')),'[]'::jsonb),
 'columns',coalesce((select jsonb_agg(jsonb_build_object('schema',n.nspname,'table',c.relname,'name',a.attname,
  'type',format_type(a.atttypid,a.atttypmod),'not_null',a.attnotnull) order by n.nspname,c.relname,a.attname)
  from pg_attribute a join pg_class c on c.oid=a.attrelid join pg_namespace n on n.oid=c.relnamespace
  where a.attnum>0 and not a.attisdropped and ((n.nspname='public' and c.relname='provider_profiles'
   and a.attname in('user_id','privacy_closed_at')) or (n.nspname='app_private' and c.relname='image_upload_reservations'
   and a.attname='last_signed_at'))),'[]'::jsonb),
 'provider_constraints',coalesce((select jsonb_agg(jsonb_build_object('name',k.conname,'definition',pg_get_constraintdef(k.oid),
  'validated',k.convalidated) order by k.conname) from pg_constraint k
  where k.conrelid='public.provider_profiles'::regclass and k.conname in('provider_profiles_user_id_fkey','provider_profiles_closed_owner_check')),'[]'::jsonb),
 'runtime',jsonb_build_object(
  'delivery_enabled',(select enabled from app_private.inquiry_email_dispatch_control),
  'delivery_schedule_active',(select active from cron.job where jobname='myrealhub-inquiry-email-dispatch' and username='postgres'),
  'quota_cleanup_active',(select active from cron.job where jobname='myrealhub-abuse-quota-cleanup' and username='postgres'))
) as metadata;
