-- Disposable Supabase only. Nothing here commits or dispatches a job.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select no_plan();

select ok((select relrowsecurity from pg_class where oid='app_private.runtime_failures'::regclass),
  'failure counters enforce RLS');
select ok((select bool_and(not has_table_privilege(r,'app_private.runtime_failures',op))
  from unnest(array['anon','authenticated','service_role']) r
  cross join unnest(array['SELECT','INSERT','UPDATE','DELETE']) op),'no raw counter access');
select ok((select count(*)=2 and bool_and(prosecdef and proowner='postgres'::regrole and proconfig=array['search_path=""']
  and not has_function_privilege('anon',oid,'EXECUTE')
  and not has_function_privilege('authenticated',oid,'EXECUTE')
  and has_function_privilege('service_role',oid,'EXECUTE'))
  from pg_proc where oid in ('public.get_operations_health()'::regprocedure,
    'public.record_runtime_failure(text)'::regprocedure)),'only the trusted server can call the operations RPCs');
set local role anon;
select throws_ok('select public.get_operations_health()','42501',null,'anonymous callers cannot see private health');
reset role;
set local role authenticated;
select throws_ok($q$select public.record_runtime_failure('route')$q$,'42501',null,'account cannot create incidents');
reset role;
set local role service_role;
select set_config('request.jwt.claim.role','authenticated',true);
select throws_ok('select public.get_operations_health()','42501',null,'mismatched server claim is rejected');
select set_config('request.jwt.claim.role','service_role',true);
select set_config('request.jwt.claims','{"role":"service_role"}',true);
select throws_ok($q$select public.record_runtime_failure('private input')$q$,'22023','invalid_failure_category',
  'arbitrary text is refused');
select is(public.get_operations_health(),
  '{"runtime_ok":true,"schedules_off":true,"dispatch_ok":false,"queue_ok":true,"quota_ok":false}'::jsonb,
  'idle test stack is correctly isolated and returns only boolean signals');
select public.record_runtime_failure('route');
select public.record_runtime_failure('route');
select public.record_runtime_failure('render');
select ok((public.get_operations_health()->>'runtime_ok')::boolean,'independent categories do not trigger a burst');
select public.record_runtime_failure('route');
select ok(not (public.get_operations_health()->>'runtime_ok')::boolean,'third rapid failure alerts');
reset role;
select is((select count(*) from app_private.runtime_failures),2::bigint,'only one row per category');
select is((select occurrences from app_private.runtime_failures where kind='route'),3::bigint,'all occurrences counted');
update app_private.runtime_failures set latest=now()-interval '20 minutes',previous=now()-interval '21 minutes',
  alert_until=now()-interval '1 minute';
set local role service_role;
select public.record_runtime_failure('route');
select ok((public.get_operations_health()->>'runtime_ok')::boolean,'old failures expire and an isolated error does not reopen');
reset role;

-- The real RPC above reads the installed scheduler. Simulate active jobs and
-- run history only in this session. Supabase protects the extension tables.
create temp table health_jobs as
  select jobid,jobname,username,schedule,true as active from cron.job
  where jobname in ('myrealhub-inquiry-email-dispatch','myrealhub-abuse-quota-cleanup');
create temp table health_runs as
  select jobid,runid,status,end_time from cron.job_run_details with no data;
-- Reuse the installed function body and substitute only its two cron inputs.
-- Never replace the public RPC or copy any scheduled command into the fixture.
do $$
declare definition text := pg_get_functiondef('public.get_operations_health()'::regprocedure);
begin
  definition := replace(definition,'public.get_operations_health()', 'pg_temp.scheduler_health()');
  definition := replace(definition,'cron.job_run_details','pg_temp.health_runs');
  definition := replace(definition,'cron.job','pg_temp.health_jobs');
  if not starts_with(definition,'CREATE OR REPLACE FUNCTION pg_temp.scheduler_health()') then
    raise exception 'Expected a temporary scheduler fixture';
  end if;
  execute definition;
end;
$$;
revoke all on function pg_temp.scheduler_health() from public,anon,authenticated;
grant execute on function pg_temp.scheduler_health() to service_role;
update app_private.inquiry_email_dispatch_control set enabled=true,contract_applied_at=now(),last_tick_at=now(),last_tick_outcome='idle';
insert into pg_temp.health_runs(jobid,runid,status,end_time)
 select jobid,-101,'succeeded',now() from pg_temp.health_jobs where jobname='myrealhub-abuse-quota-cleanup';
set local role service_role;
select is(pg_temp.scheduler_health(),
  '{"runtime_ok":true,"schedules_off":false,"dispatch_ok":true,"queue_ok":true,"quota_ok":true}'::jsonb,
  'fresh idle scheduler needs no recent mail to be healthy');
reset role;
insert into app_private.inquiry_email_dispatch_events(nonce,request_id,enqueued_at)
  values(gen_random_uuid(),-101,now()-interval '3 minutes');
set local role service_role;
select ok(not (pg_temp.scheduler_health()->>'dispatch_ok')::boolean,'an unobserved worker after dispatch alerts');
reset role;
update app_private.inquiry_email_dispatch_events set worker_seen_at=now() where request_id=-101;
set local role service_role;
select ok((pg_temp.scheduler_health()->>'dispatch_ok')::boolean,'worker observation clears the condition');
select ok(not (public.get_operations_health()->>'dispatch_ok')::boolean,
  'the real scheduler remains disabled even with a fresh synthetic worker observation');
reset role;
update app_private.inquiry_email_dispatch_control set last_tick_at=now()-interval '6 minutes';
update pg_temp.health_runs set end_time=now()-interval '31 minutes' where runid=-101;
set local role service_role;
select ok(not (pg_temp.scheduler_health()->>'dispatch_ok')::boolean,'stale dispatcher alerts');
select ok(not (pg_temp.scheduler_health()->>'quota_ok')::boolean,'stale quota maintenance alerts');
reset role;

-- A real synthetic R6 outbox entry, never claimed or sent.
insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data) values
 ('61400000-0000-4000-8000-000000000001','health-user@example.invalid',now(),'{}'),
 ('61400000-0000-4000-8000-000000000002','health-owner@example.invalid',now(),'{"role":"provider"}');
insert into public.provider_profiles(id,user_id,slug,status,display_name,contact_delivery_method,new_message_email_enabled)
 values('61400000-0000-4000-8100-000000000001','61400000-0000-4000-8000-000000000002','health-fixture','active','Health fixture','email',false);
insert into public.provider_notification_preferences(provider_profile_id,notification_email) values
 ('61400000-0000-4000-8100-000000000001','health-destination@example.invalid');
insert into public.contact_requests(provider_profile_id,sender_user_id,sender_name,sender_email,subject,message,
 submission_id,submission_fingerprint,delivery_method,email_delivery_status)
 values('61400000-0000-4000-8100-000000000001','61400000-0000-4000-8000-000000000001','Health fixture',
 'health-user@example.invalid','Test subject','Test content',gen_random_uuid(),repeat('0',64),'email','pending');
update app_private.inquiry_email_jobs set next_attempt_at=now()-interval '6 minutes'
 where provider_user_id='61400000-0000-4000-8000-000000000002';
set local role service_role;
select ok(not (public.get_operations_health()->>'queue_ok')::boolean,'overdue notification alerts');
reset role;
update app_private.inquiry_email_jobs set next_attempt_at=now()+interval '1 hour',state='retry_wait'
 where provider_user_id='61400000-0000-4000-8000-000000000002';
set local role service_role;
select ok((public.get_operations_health()->>'queue_ok')::boolean,'ordinary future retry is healthy');
reset role;
update app_private.inquiry_email_jobs set state='needs_attention',completed_at=now()
 where provider_user_id='61400000-0000-4000-8000-000000000002';
set local role service_role;
select ok(not (public.get_operations_health()->>'queue_ok')::boolean,'a held notification needs operator attention');
reset role;
select * from finish();
rollback;
