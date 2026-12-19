-- Isolated database only. Cron, Vault, HTTP adapter and every fixture roll back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select no_plan();
insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data) values
 ('b1000000-0000-4000-8000-000000000001','ops-customer@example.invalid',now(),'{}'),
 ('b1000000-0000-4000-8000-000000000011','ops-provider@example.invalid',now(),'{"role":"provider"}'),
 ('b1000000-0000-4000-8000-000000000091','ops-admin@example.invalid',now(),'{}'),
 ('b1000000-0000-4000-8000-000000000092','ops-missing@example.invalid',now(),'{}');
update public.profiles set role='admin' where id='b1000000-0000-4000-8000-000000000091';
-- Synthetic verified session for this administrator only. Rolled back with the fixture.
insert into auth.mfa_factors(id,user_id,factor_type,status,created_at,updated_at)
 values('b1000000-0000-4000-8000-000000000091','b1000000-0000-4000-8000-000000000091','totp','verified',now(),now());
insert into auth.sessions(id,user_id,factor_id,aal) values('b1000000-0000-4000-8000-000000000091','b1000000-0000-4000-8000-000000000091','b1000000-0000-4000-8000-000000000091','aal2');
delete from public.profiles where id='b1000000-0000-4000-8000-000000000092';
insert into public.provider_profiles(id,user_id,slug,status,display_name,contact_delivery_method,new_message_email_enabled) values
 ('b1000000-0000-4000-8100-000000000011','b1000000-0000-4000-8000-000000000011','ops-fixture','active','Operations provider','email',false);
insert into public.provider_notification_preferences(provider_profile_id,notification_email) values
 ('b1000000-0000-4000-8100-000000000011','private-ops@example.invalid');

create function pg_temp.actor(id uuid) returns void language plpgsql as $$begin
 perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',id,'session_id',id,'aal',case when id='b1000000-0000-4000-8000-000000000091' then 'aal2' else 'aal1' end)::text,true);
 perform set_config('request.jwt.claim.role','authenticated',true);
 perform set_config('request.jwt.claim.sub',id::text,true);
end;$$;
create function pg_temp.new_job(legacy boolean default false,optional boolean default false) returns uuid
language plpgsql security definer as $$
declare request_id uuid; job_id uuid;
begin
 update public.provider_profiles set contact_delivery_method=case when optional then 'in_app'::public.contact_delivery_method else 'email'::public.contact_delivery_method end,
  new_message_email_enabled=optional where id='b1000000-0000-4000-8100-000000000011';
 update public.provider_notification_preferences set notification_email='private-ops@example.invalid'
  where provider_profile_id='b1000000-0000-4000-8100-000000000011';
 insert into public.contact_requests(provider_profile_id,sender_user_id,sender_name,sender_email,subject,message,
  submission_id,submission_fingerprint,delivery_method,email_delivery_status)
 values('b1000000-0000-4000-8100-000000000011','b1000000-0000-4000-8000-000000000001','Private sender','sender-ops@example.invalid',
  'Private subject','Private submitted body',case when legacy then null else gen_random_uuid() end,
  case when legacy then null else repeat('0',64) end,
  case when optional then 'in_app'::public.contact_delivery_method else 'email'::public.contact_delivery_method end,'pending')
 returning id into request_id;
 select id into job_id from app_private.inquiry_email_jobs where contact_request_id=request_id;
 update app_private.inquiry_email_jobs set state='needs_attention',last_error_code='smtp_permanent_rejection',completed_at=clock_timestamp() where id=job_id;
 update public.contact_requests set email_delivery_status='failed',email_delivery_error='Notification unavailable' where id=request_id;
 perform set_config('o.request',request_id::text,true);
 perform set_config('o.job',coalesce(job_id::text,''),true);
 perform set_config('o.operation',gen_random_uuid()::text,true);
 return request_id;
end;$$;
create function pg_temp.job() returns jsonb language sql security definer as $$
 select to_jsonb(j) from app_private.inquiry_email_jobs j where id=nullif(current_setting('o.job'),'')::uuid;
$$;
create function pg_temp.request() returns jsonb language sql security definer as $$
 select to_jsonb(r) from public.contact_requests r where id=current_setting('o.request')::uuid;
$$;
create function pg_temp.recover(resolution text default 'definite_failure') returns jsonb language sql as $$
 select public.recover_inquiry_email_notification(current_setting('o.request')::uuid,
  nullif(current_setting('o.job'),'')::uuid,(pg_temp.job()->>'revision')::bigint,
  case when pg_temp.job() is null then (pg_temp.request()->>'updated_at')::timestamptz else null end,
  current_setting('o.operation')::uuid,resolution);
$$;
create function pg_temp.summary(filter text default 'all',page integer default 1) returns jsonb language sql as $$
 select public.get_admin_inquiry_email_operations(filter,page);
$$;
create function pg_temp.receipt() returns jsonb language plpgsql as $$declare result jsonb;begin
 result:=pg_temp.recover();perform set_config('o.receipt',result::text,true);return result;
end;$$;

select ok((select not enabled from app_private.inquiry_email_dispatch_control),'dispatch stays disabled until explicit activation');
select ok((select not active and schedule='* * * * *' and command='select app_private.dispatch_inquiry_email_jobs();'
 from cron.job where jobname='myrealhub-inquiry-email-dispatch' and username='postgres'),'one-minute Cron job is installed inactive');
select is((select count(*) from cron.job where jobname='myrealhub-inquiry-email-dispatch'),1::bigint,'scheduler name is unique');
select ok((select bool_and(relrowsecurity) from pg_class where oid in
 ('app_private.inquiry_email_dispatch_control'::regclass,'app_private.inquiry_email_dispatch_events'::regclass,'app_private.inquiry_email_recoveries'::regclass)),'operations tables enforce RLS');
select ok((select bool_and(not has_table_privilege(r,t,op)) from unnest(array['anon','authenticated','service_role']) r
 cross join unnest(array['app_private.inquiry_email_dispatch_control','app_private.inquiry_email_dispatch_events','app_private.inquiry_email_recoveries']) t
 cross join unnest(array['SELECT','INSERT','UPDATE','DELETE']) op),'no raw operations table grants');
select ok((select bool_and(p.proowner='postgres'::regrole and p.proconfig=array['search_path=""']
 and has_function_privilege('authenticated',p.oid,'EXECUTE') and not has_function_privilege('anon',p.oid,'EXECUTE')
 and not has_function_privilege('service_role',p.oid,'EXECUTE') and p.prosecdef)
 from pg_proc p where proname in ('pause_inquiry_email_dispatch','recover_inquiry_email_notification','get_admin_inquiry_email_operations')),'admin RPC owners/search paths/ACLs are constrained');
select ok((select bool_and(not has_function_privilege(r,p.oid,'EXECUTE')) from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 cross join unnest(array['anon','authenticated','service_role']) r where n.nspname='app_private'),'private dispatch helpers are not callable by API roles');
set local role anon;
select throws_ok($q$select pg_temp.summary()$q$,'42501',null,'anonymous cannot read operational metadata');
reset role;
set local role service_role;
select throws_ok($q$select pg_temp.summary()$q$,'42501',null,'service role is not an application administrator');
reset role;
set local role authenticated;
select pg_temp.actor('b1000000-0000-4000-8000-000000000001');
select throws_ok($q$select pg_temp.summary()$q$,'42501','inquiry_email_administrator_required','customer cannot read operations');
select throws_ok($q$select public.pause_inquiry_email_dispatch(1)$q$,'42501','inquiry_email_administrator_required','customer cannot pause delivery');
select throws_ok($q$select public.recover_inquiry_email_notification(gen_random_uuid(),null,null,null,gen_random_uuid(),'definite_failure')$q$,
 '42501','inquiry_email_administrator_required','customer cannot recover notifications');
select pg_temp.actor('b1000000-0000-4000-8000-000000000011');
select throws_ok($q$select pg_temp.summary()$q$,'42501','inquiry_email_administrator_required','provider cannot read unrelated delivery history');
select pg_temp.actor('b1000000-0000-4000-8000-000000000092');
select throws_ok($q$select pg_temp.summary()$q$,'42501','inquiry_email_administrator_required','missing profile cannot read operations');
select pg_temp.actor('b1000000-0000-4000-8000-000000000091');
select lives_ok($q$select pg_temp.summary()$q$,'valid administrator can read queue health');
select throws_ok($q$select pg_temp.summary('invalid')$q$,'22023','invalid_inquiry_email_filter','filters are whitelisted');
select throws_ok($q$select pg_temp.summary('all',0)$q$,'22023','invalid_inquiry_email_filter','page zero rejected');
select throws_ok($q$select pg_temp.summary('all',10001)$q$,'22023','invalid_inquiry_email_filter','pagination is bounded');
reset role;
update auth.users set banned_until=now()+interval '1 day' where id='b1000000-0000-4000-8000-000000000091';
set local role authenticated;
select throws_ok($q$select pg_temp.summary()$q$,'42501','inquiry_email_administrator_required','banned administrator rejected using canonical Auth row');
reset role;
update auth.users set banned_until=null,email_confirmed_at=null where id='b1000000-0000-4000-8000-000000000091';
set local role authenticated;
select throws_ok($q$select pg_temp.summary()$q$,'42501','inquiry_email_administrator_required','unconfirmed administrator rejected');
reset role;
update auth.users set email_confirmed_at=now(),is_anonymous=true where id='b1000000-0000-4000-8000-000000000091';
set local role authenticated;
select throws_ok($q$select pg_temp.summary()$q$,'42501','inquiry_email_administrator_required','anonymous Auth account with admin profile rejected');
reset role;
update auth.users set is_anonymous=false where id='b1000000-0000-4000-8000-000000000091';

select pg_temp.new_job();
select set_config('o.revision',pg_temp.job()->>'revision',true);
select set_config('o.original',pg_temp.job()::text,true);
set local role authenticated;
select is(pg_temp.summary()->'health'->>'needs_attention','1','failed notification is counted');
select is(jsonb_array_length(pg_temp.summary()->'jobs'),1,'administrator sees failed job');
select ok(pg_temp.summary()::text !~ 'private-ops@|sender-ops@|Private sender|Private subject|Private submitted body|raw_base64|recipient_email|lease_token|idempotency_key',
 'admin response omits destination, sender, content, raw payload, leases and provider keys');
select is((pg_temp.receipt()->>'generation')::integer,2,'recovery adds a new generation');
select is(pg_temp.request()->>'email_delivery_status','pending','participant delivery returns to pending');
select is(pg_temp.job()->>'state','cancelled','previous generation is preserved as stopped');
select throws_ok($q$select pg_temp.recover()$q$,'PT409','inquiry_recovery_operation_conflict','same operation with a changed expected revision is rejected');
-- Exact replay must retain its original expected revision, unlike the helper's live read.
select is(public.recover_inquiry_email_notification(current_setting('o.request')::uuid,current_setting('o.job')::uuid,
 current_setting('o.revision')::bigint,null,current_setting('o.operation')::uuid,'definite_failure')->>'already_requested','true','exact administrator retry is idempotent');
select throws_ok($q$select public.recover_inquiry_email_notification(current_setting('o.request')::uuid,current_setting('o.job')::uuid,
 current_setting('o.revision')::bigint,null,gen_random_uuid(),'definite_failure')$q$,'PT409','inquiry_email_job_changed','second stale administrator cannot create another generation');
reset role;
select is((select count(*) from public.contact_requests),1::bigint,'recovery does not duplicate inquiry');
select is((select count(*) from public.contact_request_messages),1::bigint,'recovery does not duplicate initial message');
select is((select count(*) from app_private.inquiry_email_jobs),2::bigint,'one recovery adds one job');
select is((select count(*) from app_private.inquiry_email_recoveries),1::bigint,'one administrator audit record');
select is((select message_snapshot from app_private.inquiry_email_jobs where id=(current_setting('o.receipt')::jsonb->>'job_id')::uuid),
 current_setting('o.original')::jsonb->'message_snapshot','recovery preserves submitted snapshot');
select isnt((select idempotency_key::text from app_private.inquiry_email_jobs where id=(current_setting('o.receipt')::jsonb->>'job_id')::uuid),
 current_setting('o.original')::jsonb->>'idempotency_key','new reviewed generation gets a new provider key');
select is((select count(*) from app_private.inquiry_email_jobs where state in ('ready','processing','retry_wait','needs_attention')),1::bigint,'only one live generation per inquiry');

select pg_temp.new_job();
insert into app_private.inquiry_email_attempts(job_id,attempt_number,lease_token,outcome,finished_at)
 values(current_setting('o.job')::uuid,1,gen_random_uuid(),'unknown',clock_timestamp());
set local role authenticated;
select is((select j->>'needs_confirmation' from jsonb_array_elements(pg_temp.summary()->'jobs') j where j->>'job_id'=current_setting('o.job')),'true','unknown earlier outcome requires review');
select throws_ok($q$select pg_temp.recover()$q$,'22023','inquiry_delivery_review_required','unknown outcome cannot be bypassed with definite failure');
select is(pg_temp.recover('confirmed_not_delivered')->>'generation','2','explicit reviewed non-delivery allows new generation');
reset role;
select ok(not app_private.inquiry_has_unresolved_email_outcome(current_setting('o.request')::uuid),'review resolves only recorded earlier uncertainty');
select pg_temp.new_job();
insert into app_private.inquiry_email_attempts(job_id,attempt_number,lease_token,outcome,finished_at)
 values(current_setting('o.job')::uuid,1,gen_random_uuid(),'accepted',clock_timestamp());
set local role authenticated;
select throws_ok($q$select pg_temp.recover('confirmed_not_delivered')$q$,'22023','inquiry_email_recovery_not_allowed','accepted attempt forbids a new delivery even with confirmation');
select is((select j->>'blocked_reason' from jsonb_array_elements(pg_temp.summary()->'jobs') j where j->>'job_id'=current_setting('o.job')),'already_accepted','accepted attempt hides recovery control');
reset role;
select pg_temp.new_job(false,true);
update public.provider_profiles set new_message_email_enabled=false where id='b1000000-0000-4000-8100-000000000011';
set local role authenticated;
select throws_ok($q$select pg_temp.recover()$q$,'22023','provider_notifications_disabled','recovery respects current optional alert opt-out');
reset role;
select pg_temp.new_job();
update public.provider_notification_preferences set notification_email='bad' where provider_profile_id='b1000000-0000-4000-8100-000000000011';
set local role authenticated;
select throws_ok($q$select pg_temp.recover()$q$,'22023','recipient_unavailable','invalid destination cannot start a generation');
reset role;
select pg_temp.new_job();
update auth.users set banned_until=now()+interval '1 day' where id='b1000000-0000-4000-8000-000000000011';
set local role authenticated;
select throws_ok($q$select pg_temp.recover()$q$,'22023','provider_owner_unavailable','invalid provider owner cannot receive recovered email');
reset role;
update auth.users set banned_until=null where id='b1000000-0000-4000-8000-000000000011';
select pg_temp.new_job();
create function pg_temp.fail_recovery_audit() returns trigger language plpgsql as $$begin raise exception 'fixture_recovery_audit_failed';end;$$;
create trigger fixture_fail_recovery before insert on app_private.inquiry_email_recoveries for each row execute function pg_temp.fail_recovery_audit();
set local role authenticated;
select throws_ok($q$select pg_temp.recover()$q$,'P0001','fixture_recovery_audit_failed','audit failure aborts recovery');
select is(pg_temp.job()->>'state','needs_attention','failed audit rolls back old generation cancellation');
select is(pg_temp.request()->>'email_delivery_status','failed','failed audit preserves participant failure state');
reset role;
select is((select count(*) from app_private.inquiry_email_jobs where contact_request_id=current_setting('o.request')::uuid),1::bigint,'failed audit rolls back inserted replacement job');
drop trigger fixture_fail_recovery on app_private.inquiry_email_recoveries;

-- Rehearse expand -> contract within this rollback, including when the real
-- isolated schema is already contracted. No client sees this temporary grant.
grant insert on public.contact_requests to authenticated;
update app_private.inquiry_email_dispatch_control set contract_applied_at=null;
select pg_temp.new_job(true);
set local role authenticated;
select throws_ok($q$select pg_temp.recover('confirmed_not_delivered')$q$,'22023','legacy_delivery_not_quiescent','legacy recovery blocked before old insertion surface contracted');
reset role;
select ok(not app_private.inquiry_email_contract_ready(),'expand phase retains old insertion surface');
select throws_ok($q$select app_private.set_inquiry_email_dispatch_enabled(true)$q$,'42501','inquiry_email_contract_incomplete','cannot enable before contract');
revoke insert on public.contact_requests from public,anon,authenticated;
-- All ordinary column grants must also be closed, as in the reviewed rollout artifact.
do $$declare c text;begin
 for c in select attname from pg_attribute where attrelid='public.contact_requests'::regclass and attnum>0 and not attisdropped loop
  execute format('revoke insert (%I) on public.contact_requests from public,anon,authenticated',c);
 end loop;end;$$;
select ok(app_private.inquiry_email_contract_ready(),'contract recognizes closed insertion grants and atomic outbox trigger');
select app_private.record_inquiry_email_contract();
set local role authenticated;
select throws_ok($q$select pg_temp.recover('confirmed_not_delivered')$q$,'22023','legacy_delivery_not_quiescent','legacy adoption waits thirty minutes for old sends to settle');
reset role;
update app_private.inquiry_email_dispatch_control set contract_applied_at=clock_timestamp()-interval '31 minutes';
set local role authenticated;
select throws_ok($q$select pg_temp.recover()$q$,'22023','inquiry_delivery_review_required','legacy failed status is still an unproven delivery outcome');
select is(pg_temp.recover('confirmed_not_delivered')->>'generation','1','reviewed legacy inquiry is explicitly adopted once');
reset role;
select is((select count(*) from app_private.inquiry_email_jobs where contact_request_id=current_setting('o.request')::uuid),1::bigint,'adoption creates one job without a new inquiry');
select is(pg_temp.request()->'submission_id','null'::jsonb,'adoption does not invent a customer submission key');
set local role service_role;
select is(public.is_inquiry_notification_queued(current_setting('o.request')::uuid),true,'trusted server can detect adopted job using narrow boolean RPC');
select throws_ok($q$select public.record_contact_request_email_delivery(current_setting('o.request')::uuid,'sent',null)$q$,'42501',null,'old inline acknowledgement cannot overwrite adopted job');
select throws_ok($q$update public.contact_requests set email_delivery_status='sent' where id=current_setting('o.request')::uuid$q$,
 '42501','queued_inquiry_delivery_worker_required','direct service update is also fenced for unkeyed adoption');
reset role;

-- Test dispatch by substituting only its private HTTP adapter inside this rollback.
create temp table dispatch_fixture(headers jsonb);
create or replace function app_private.post_inquiry_email_dispatch(target_headers jsonb)
returns bigint language plpgsql security invoker set search_path='' as $$
begin insert into pg_temp.dispatch_fixture values(target_headers);return -91001;end;$$;
select is(app_private.dispatch_inquiry_email_jobs()->>'status','disabled','paused dispatcher sends no HTTP');
select is((select count(*) from dispatch_fixture),0::bigint,'disabled schedule does not enqueue');
select throws_ok($q$select app_private.set_inquiry_email_dispatch_enabled(true)$q$,'22023','worker_signing_key_missing','signing key is required');
select vault.create_secret(repeat('a',64),'myrealhub_inquiry_worker_signing_key','rollback-only fixture');
select lives_ok($q$select app_private.set_inquiry_email_dispatch_enabled(true)$q$,'owner can configure activation after contract and key');
select ok((select active from cron.job where jobname='myrealhub-inquiry-email-dispatch'),'activation enables Cron in same transaction');
select is(app_private.dispatch_inquiry_email_jobs()->>'status','enqueued','due work schedules one signed dispatch');
select is((select count(*) from dispatch_fixture),1::bigint,'one invocation makes one bounded worker request');
select is((select array_agg(k order by k) from jsonb_object_keys((select headers from dispatch_fixture)) k),
 array['Content-Type','x-myrealhub-worker-nonce','x-myrealhub-worker-signature','x-myrealhub-worker-timestamp'],'queued headers contain no bearer or reusable signing key');
select is((select headers->>'x-myrealhub-worker-signature' from dispatch_fixture),
 (select encode(extensions.hmac('POST'||E'\n'||'/api/internal/inquiry-email-worker'||E'\n'||(headers->>'x-myrealhub-worker-timestamp')||E'\n'||
 (headers->>'x-myrealhub-worker-nonce')||E'\n'||'{}',repeat('a',64),'sha256'),'hex') from dispatch_fixture),'database HMAC matches fixed Node canonical bytes');
select ok((select headers::text not like '%'||repeat('a',64)||'%' from dispatch_fixture),'reusable signing material is absent from queued headers');
select is(app_private.dispatch_inquiry_email_jobs()->>'status','inflight','recent unresolved request prevents repeated dispatch');
insert into net._http_response(id,status_code,content_type,headers,content,timed_out,error_msg,created)
 values(-91001,200,'application/json','{}','{"status":"pretend"}',false,null,clock_timestamp());
select app_private.refresh_inquiry_email_dispatch_health();
select is((select error_code from app_private.inquiry_email_dispatch_events where request_id=-91001),'worker_not_observed','HTTP 200 alone cannot falsely establish worker execution');
insert into app_private.inquiry_worker_dispatches(nonce,signed_at,result)
 select (headers->>'x-myrealhub-worker-nonce')::uuid,clock_timestamp(),'idle' from dispatch_fixture;
select app_private.refresh_inquiry_email_dispatch_health();
select ok((select worker_seen_at is not null and error_code is null from app_private.inquiry_email_dispatch_events where request_id=-91001),'durable nonce corroborates worker observation');
update net._http_response set status_code=503 where id=-91001;
select app_private.refresh_inquiry_email_dispatch_health();
select is((select error_code from app_private.inquiry_email_dispatch_events where request_id=-91001),'dispatch_http_failed','HTTP failure is observable without raw response data');
update net._http_response set timed_out=true,error_msg='PRIVATE TRANSPORT DIAGNOSTICS' where id=-91001;
select app_private.refresh_inquiry_email_dispatch_health();
select is((select error_code from app_private.inquiry_email_dispatch_events where request_id=-91001),'dispatch_transport_failed','transport diagnostics are reduced to safe codes');
select set_config('o.control_revision',(select revision::text from app_private.inquiry_email_dispatch_control),true);
set local role authenticated;
select ok(pg_temp.summary()::text !~ 'PRIVATE TRANSPORT DIAGNOSTICS|aaaaaaaaaaaaaaaa|private-ops@','operational health omits raw errors, Vault key and recipient');
select is(public.pause_inquiry_email_dispatch(current_setting('o.control_revision')::bigint)->>'enabled','false','administrator can safely pause schedule');
select throws_ok($q$select public.pause_inquiry_email_dispatch(current_setting('o.control_revision')::bigint)$q$,'PT409','inquiry_dispatch_changed','pause uses control revision to reject stale form');
reset role;
select ok((select not active from cron.job where jobname='myrealhub-inquiry-email-dispatch'),'administrator pause deactivates Cron');
select is(app_private.dispatch_inquiry_email_jobs()->>'status','disabled','paused schedule does not start more jobs');
select finish();
rollback;
