-- Isolated database only. Fixture helpers/failures and every write roll back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select no_plan();
-- These R6 regression cases exercise many valid saves/retries in one transaction.
-- R7 defaults are tested separately; higher isolated-only allowances let the
-- original integrity scenarios finish. All configuration changes roll back.
do $$
declare r record;
begin
 if to_regprocedure('app_private.configure_abuse_quota_allowance(text,text,text,integer,bigint,bigint,text)') is not null then
  for r in select * from app_private.abuse_quota_rules where action in ('inquiry_create','inquiry_email_attempt') loop
   perform app_private.configure_abuse_quota_allowance(r.action,r.scope,r.metric,r.window_seconds,100000,r.revision,'isolated R6 integrity regression');
  end loop;
 end if;
end;
$$;
insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data) values
 ('a1000000-0000-4000-8000-000000000001','worker-customer@example.invalid',now(),'{}'),
 ('a1000000-0000-4000-8000-000000000011','worker-provider@example.invalid',now(),'{"role":"provider"}'),
 ('a1000000-0000-4000-8000-000000000091','worker-admin@example.invalid',now(),'{}');
update public.profiles set role='admin' where id='a1000000-0000-4000-8000-000000000091';
insert into public.provider_profiles(id,user_id,slug,status,display_name,contact_delivery_method,new_message_email_enabled) values
 ('a1000000-0000-4000-8100-000000000011','a1000000-0000-4000-8000-000000000011','worker-fixture','active','Worker provider','email',false);
insert into public.provider_notification_preferences(provider_profile_id,notification_email) values
 ('a1000000-0000-4000-8100-000000000011','private-worker@example.invalid');

-- Each case isolates its candidate without altering production worker code or
-- relying on a test-clock setting/backdoor. All helpers live in pg_temp only.
create function pg_temp.new_job(kind text default 'relay', old_queue boolean default false) returns uuid
language plpgsql security definer as $$
declare request_id uuid; job_id uuid;
begin
 update app_private.inquiry_email_jobs set state='cancelled',lease_token=null,lease_expires_at=null
  where state in ('ready','retry_wait','processing');
 update auth.users set banned_until=null,email_confirmed_at=now() where id='a1000000-0000-4000-8000-000000000011';
 update public.profiles set role='provider' where id='a1000000-0000-4000-8000-000000000011';
 update public.provider_profiles set status='active',contact_delivery_method=case when kind='relay' then 'email'::public.contact_delivery_method else 'in_app'::public.contact_delivery_method end,
  new_message_email_enabled=(kind<>'relay') where id='a1000000-0000-4000-8100-000000000011';
 update public.provider_notification_preferences set notification_email='private-worker@example.invalid' where provider_profile_id='a1000000-0000-4000-8100-000000000011';
 insert into public.contact_requests(provider_profile_id,sender_user_id,sender_name,sender_email,subject,message,
  submission_id,submission_fingerprint,delivery_method,email_delivery_status)
 values('a1000000-0000-4000-8100-000000000011','a1000000-0000-4000-8000-000000000001','Customer','reply@example.invalid','Worker inquiry','Worker body',
  gen_random_uuid(),repeat('0',64),case when kind='relay' then 'email'::public.contact_delivery_method else 'in_app'::public.contact_delivery_method end,'pending')
 returning id into request_id;
 select id into job_id from app_private.inquiry_email_jobs where contact_request_id=request_id;
 if old_queue then
  with old as (delete from app_private.inquiry_email_jobs where id=job_id returning *)
  insert into app_private.inquiry_email_jobs(contact_request_id,notification_kind,provider_user_id,recipient_email,message_snapshot,idempotency_key,created_at)
   select contact_request_id,notification_kind,provider_user_id,recipient_email,message_snapshot,idempotency_key,now()-interval '2 days' from old returning id into job_id;
 end if;
 perform set_config('w.job',job_id::text,true);
 return job_id;
end;$$;
create function pg_temp.job() returns jsonb language sql security definer as $$
 select to_jsonb(j) from app_private.inquiry_email_jobs j where id=current_setting('w.job')::uuid;
$$;
create function pg_temp.attempts() returns jsonb language sql security definer as $$
 select coalesce(jsonb_agg(to_jsonb(a) order by attempt_number),'[]') from app_private.inquiry_email_attempts a where job_id=current_setting('w.job')::uuid;
$$;
create function pg_temp.request() returns jsonb language sql security definer as $$
 select to_jsonb(r) from public.contact_requests r where id=(pg_temp.job()->>'contact_request_id')::uuid;
$$;
create function pg_temp.token() returns uuid language sql as $$select (current_setting('w.claim')::jsonb->'job'->>'lease_token')::uuid;$$;
create function pg_temp.claim() returns jsonb language plpgsql as $$declare result jsonb;begin
 result:=public.claim_inquiry_email_job(gen_random_uuid(),clock_timestamp());
 perform set_config('w.claim',result::text,true);return result;
end;$$;
create function pg_temp.payload() returns jsonb language sql security definer as $$
 select jsonb_build_object('version',1,'recipient','private-worker@example.invalid','from_address','no-reply@myrealhub.ca',
  'message_id','<inquiry-'||(pg_temp.job()->>'idempotency_key')||'@myrealhub.ca>','transport_binding',repeat('1',64),
  'raw_base64',encode(convert_to('SQL fixture MIME, not sent to SMTP','UTF8'),'base64'));
$$;
create function pg_temp.prepare() returns jsonb language sql as $$
 select public.prepare_inquiry_email_job(current_setting('w.job')::uuid,pg_temp.token(),pg_temp.payload());
$$;
create function pg_temp.start() returns jsonb language plpgsql as $$declare result jsonb;begin
 result:=public.start_inquiry_email_attempt(current_setting('w.job')::uuid,pg_temp.token());
 perform set_config('w.attempt',result::text,true);return result;
end;$$;
create function pg_temp.finish(outcome text default 'temporary_failure', code text default 'smtp_temporary_failure', hint integer default null) returns jsonb language sql as $$
 select public.finish_inquiry_email_attempt(current_setting('w.job')::uuid,pg_temp.token(),
  (current_setting('w.attempt')::jsonb->>'attempt_id')::uuid,outcome,code,hint);
$$;
create function pg_temp.due() returns void language sql security definer as $$
 update app_private.inquiry_email_jobs set next_attempt_at=clock_timestamp()-interval '1 second' where id=current_setting('w.job')::uuid;
$$;
create function pg_temp.expire_lease() returns void language sql security definer as $$
 update app_private.inquiry_email_jobs set lease_expires_at=clock_timestamp()-interval '1 second' where id=current_setting('w.job')::uuid;
$$;

select ok((select bool_and(relrowsecurity) from pg_class where oid in ('app_private.inquiry_email_attempts'::regclass,'app_private.inquiry_worker_dispatches'::regclass)),
 'attempt and dispatch history enforce RLS');
select ok((select bool_and(not has_table_privilege(r,t,op))
 from unnest(array['anon','authenticated','service_role']) r
 cross join unnest(array['app_private.inquiry_email_attempts','app_private.inquiry_worker_dispatches']) t
 cross join unnest(array['SELECT','INSERT','UPDATE','DELETE']) op),'raw history has no client/service table grants');
select ok((select bool_and(has_function_privilege('service_role',p.oid,'EXECUTE')
 and not has_function_privilege('authenticated',p.oid,'EXECUTE') and not has_function_privilege('anon',p.oid,'EXECUTE')
 and p.prosecdef and p.proowner='postgres'::regrole and p.proconfig=array['search_path=""'])
 from pg_proc p where proname in ('claim_inquiry_email_job','prepare_inquiry_email_job','start_inquiry_email_attempt','pause_inquiry_email_job','finish_inquiry_email_attempt')),
 'worker RPCs have service-only grants, fixed ownership and empty search paths');

-- Prove actual-role checks independently of ACLs and editable claim settings.
grant execute on function public.claim_inquiry_email_job(uuid,timestamptz) to authenticated;
set local role authenticated;
select set_config('request.jwt.claims','{"role":"service_role","sub":"a1000000-0000-4000-8000-000000000091"}',true);
select set_config('request.jwt.claim.role','service_role',true);
select throws_ok($q$select public.claim_inquiry_email_job(gen_random_uuid(),clock_timestamp())$q$,
 '42501','trusted_inquiry_worker_required','an application administrator with spoofed claims and a widened grant cannot claim work');
reset role;
revoke execute on function public.claim_inquiry_email_job(uuid,timestamptz) from authenticated;
set local role anon;
select throws_ok($q$select public.claim_inquiry_email_job(gen_random_uuid(),clock_timestamp())$q$,'42501',null,'anonymous caller cannot claim work');
reset role;
set local role service_role;
select is(public.claim_inquiry_email_job('a1000000-0000-4000-8200-000000000001',clock_timestamp())->>'status','idle','trusted empty claim does no work');
select is(public.claim_inquiry_email_job('a1000000-0000-4000-8200-000000000001',clock_timestamp())->>'status','replayed','a nonce is durably single-use even for idle work');
select throws_ok($q$select public.claim_inquiry_email_job(gen_random_uuid(),clock_timestamp()-interval '121 seconds')$q$,'22023','invalid_inquiry_worker_dispatch','expired dispatch timestamp is denied');
select throws_ok($q$select public.claim_inquiry_email_job(gen_random_uuid(),clock_timestamp()+interval '11 seconds')$q$,'22023','invalid_inquiry_worker_dispatch','future dispatch timestamp is denied');
select throws_ok($q$select public.claim_inquiry_email_job(null,clock_timestamp())$q$,'22023','invalid_inquiry_worker_dispatch','missing nonce is denied');

select pg_temp.new_job();
select is(pg_temp.claim()->>'status','claimed','trusted worker claims one due job');
select is(pg_temp.job()->>'state','processing','claim persists processing state');
select ok((pg_temp.job()->>'lease_expires_at')::timestamptz between clock_timestamp()+interval '119 seconds' and clock_timestamp()+interval '121 seconds','lease lasts 120 seconds');
select is((pg_temp.job()->>'attempt_count')::integer,0,'claim is not a fabricated SMTP attempt');
select is(public.claim_inquiry_email_job(gen_random_uuid(),clock_timestamp())->>'status','idle','another invocation cannot take an unexpired lease');
select throws_ok($q$select pg_temp.start()$q$,'22023','inquiry_email_payload_required','SMTP cannot start before immutable preparation');
select throws_ok($q$select public.prepare_inquiry_email_job(current_setting('w.job')::uuid,pg_temp.token(),pg_temp.payload()||'{"recipient":"attacker@example.invalid"}')$q$,
 '22023','invalid_inquiry_email_payload','prepare cannot reroute the private recipient');
select is(pg_temp.prepare(),pg_temp.payload(),'valid payload is persisted before send');
select is(pg_temp.prepare(),pg_temp.payload(),'matching preparation replay is safe');
select throws_ok($q$select public.prepare_inquiry_email_job(current_setting('w.job')::uuid,pg_temp.token(),pg_temp.payload()||'{"raw_base64":"Y2hhbmdlZCBkZWxpdmVyeSBjb250ZW50"}')$q$,
 'PT409','inquiry_email_payload_conflict','payload cannot be regenerated under an existing provider key');
select is(pg_temp.start()->>'status','send','start issues a lease-bound send permit');
select is((pg_temp.job()->>'attempt_count')::integer,1,'one actual permit consumes one attempt');
select is(pg_temp.attempts()->0->>'outcome','started','attempt is durable before SMTP could run');
select throws_ok($q$select pg_temp.start()$q$,'PT409','inquiry_email_attempt_already_started','same lease cannot start a second concurrent attempt');
select throws_ok($q$select public.pause_inquiry_email_job(current_setting('w.job')::uuid,pg_temp.token(),'payload_invalid')$q$,
 'PT409','inquiry_email_attempt_requires_result','pause cannot erase an already-started attempt');
select is(pg_temp.finish('accepted',null)->>'state','sent','trusted accepted result completes the job');
select is(pg_temp.request()->>'email_delivery_status','sent','job and participant status commit together');
select ok(pg_temp.request()->>'email_delivered_at' is not null and pg_temp.request()->>'email_delivery_error' is null,'accepted result has a time and no error');
select is(pg_temp.attempts()->0->>'outcome','accepted','accepted attempt history is retained');
select is(pg_temp.finish('accepted',null)->>'status','already_recorded','an exact acknowledgement replay is read-only');
select throws_ok($q$select pg_temp.finish('permanent_failure','smtp_permanent_rejection')$q$,
 'PT409','inquiry_email_result_conflict','a conflicting result cannot overwrite acceptance');
select is(pg_temp.job()->>'state','sent','conflicting result preserves sent');

create function pg_temp.retry_sequence() returns setof text language plpgsql as $$
declare i integer; result jsonb; expected integer; original_payload jsonb; first_time text;
begin
 perform pg_temp.new_job();
 for i in 1..6 loop
  perform pg_temp.claim();
  if i=1 then original_payload:=pg_temp.prepare(); else return next is(pg_temp.job()->'delivery_payload',original_payload,'retry reuses original payload '||i); end if;
  perform pg_temp.start();
  if i=1 then first_time:=pg_temp.job()->>'first_attempt_at'; end if;
  result:=pg_temp.finish();
  return next is((pg_temp.job()->>'attempt_count')::integer,i,'bounded attempt count '||i);
  return next is(pg_temp.job()->>'first_attempt_at',first_time,'safe-window start does not move on retry '||i);
  if i<6 then
   expected:=(array[60,300,900,3600,14400])[i];
   return next is(result->>'state','retry_wait','temporary failure schedules retry '||i);
   return next ok(extract(epoch from ((pg_temp.job()->>'next_attempt_at')::timestamptz-clock_timestamp())) between expected-1 and expected+1,'retry delay is correct '||i);
   return next is(pg_temp.request()->>'email_delivery_status','pending','pending public status through retry '||i);
   perform pg_temp.due();
  else
   return next is(result->>'state','needs_attention','sixth failure stops automatic retries');
   return next is(pg_temp.job()->>'last_error_code','attempt_limit_reached','retry cap is observable');
   return next is(pg_temp.request()->>'email_delivery_status','failed','exhausted delivery has generic public failure');
  end if;
 end loop;
 return next is(jsonb_array_length(pg_temp.attempts()),6,'all six attempts remain in history');
 return next is(public.claim_inquiry_email_job(gen_random_uuid(),clock_timestamp())->>'status','idle','exhausted job cannot claim a seventh attempt');
end;$$;
select * from pg_temp.retry_sequence();

select pg_temp.new_job();
select pg_temp.claim(); select pg_temp.prepare(); select pg_temp.start();
select is(pg_temp.finish('permanent_failure','smtp_permanent_rejection')->>'state','needs_attention','permanent rejection does not automatically retry');
select is(pg_temp.attempts()->0->>'error_code','smtp_permanent_rejection','permanent failure stores a classified error only');
select ok(pg_temp.request()->>'email_delivery_error' not like '%@%','participant failure does not reveal recipient/SMTP diagnostics');

select pg_temp.new_job('inbox_alert');
reset role;
update public.provider_profiles set new_message_email_enabled=false where id='a1000000-0000-4000-8100-000000000011';
set local role service_role;
select is(pg_temp.claim()->>'status','handled','opt-out handles definitely unsent optional alert without SMTP');
select is(pg_temp.job()->>'state','cancelled','unsent alert is cancelled');
select is(pg_temp.request()->>'email_delivery_status','not_requested','cancelled unsent alert is not falsely failed or sent');
select is(jsonb_array_length(pg_temp.attempts()),0,'opt-out before send creates no attempt');

select pg_temp.new_job('inbox_alert');
select pg_temp.claim(); select pg_temp.prepare(); select pg_temp.start(); select pg_temp.finish('unknown','smtp_outcome_unknown'); select pg_temp.due();
select pg_temp.claim(); select pg_temp.start(); select pg_temp.finish(); select pg_temp.due();
reset role;
update public.provider_profiles set new_message_email_enabled=false where id='a1000000-0000-4000-8100-000000000011';
set local role service_role;
select is(pg_temp.claim()->>'status','handled','opt-out after unknown send stops further automatic work');
select is(pg_temp.job()->>'state','needs_attention','uncertain delivery is not declared definitely unsent');
select is(pg_temp.job()->>'last_error_code','notification_disabled_uncertain','uncertain opt-out is observable for review');
select is(pg_temp.attempts()->0->>'outcome','unknown','uncertainty is retained in history');
select is(pg_temp.attempts()->1->>'outcome','temporary_failure','a later explicit rejection does not erase an earlier uncertain send');

select pg_temp.new_job('inbox_alert');
select pg_temp.claim(); select pg_temp.prepare(); select pg_temp.start(); select pg_temp.finish(); select pg_temp.due();
reset role;
update public.provider_profiles set new_message_email_enabled=false where id='a1000000-0000-4000-8100-000000000011';
set local role service_role;
select pg_temp.claim();
select is(pg_temp.job()->>'state','cancelled','explicit negative SMTP response remains definitely unsent and can be cancelled');

select pg_temp.new_job();
reset role;
update public.provider_notification_preferences set notification_email='replacement-private@example.invalid' where provider_profile_id='a1000000-0000-4000-8100-000000000011';
set local role service_role;
select pg_temp.claim();
select is(pg_temp.job()->>'last_error_code','notification_destination_changed','changed destination pauses original generation');
select is(pg_temp.job()->>'recipient_email','private-worker@example.invalid','destination is never silently rewritten');

select pg_temp.new_job();
select pg_temp.claim(); select pg_temp.prepare();
reset role;
update public.provider_notification_preferences set notification_email='replacement-private@example.invalid' where provider_profile_id='a1000000-0000-4000-8100-000000000011';
set local role service_role;
select is(pg_temp.start()->>'status','handled','destination is rechecked immediately before SMTP');
select is((pg_temp.job()->>'attempt_count')::integer,0,'changed destination prevents a send permit');

select pg_temp.new_job();
reset role;
update auth.users set banned_until=now()+interval '1 day' where id='a1000000-0000-4000-8000-000000000011';
set local role service_role;
select pg_temp.claim();
select is(pg_temp.job()->>'last_error_code','provider_owner_unavailable','banned provider owner stops delivery');
select pg_temp.new_job();
reset role;
update public.profiles set role='user' where id='a1000000-0000-4000-8000-000000000011';
set local role service_role;
select pg_temp.claim();
select is(pg_temp.job()->>'last_error_code','provider_owner_unavailable','lost provider permissions stop delivery');
select pg_temp.new_job();
reset role;
update public.provider_profiles set status='inactive',accept_new_inquiries=false where id='a1000000-0000-4000-8100-000000000011';
set local role service_role;
select is(pg_temp.claim()->>'status','claimed','unlisting/pausing new inquiries does not erase accepted delivery work');
select pg_temp.prepare(); select pg_temp.start(); select pg_temp.finish('accepted',null);

select pg_temp.new_job();
select pg_temp.claim(); select pg_temp.prepare(); select pg_temp.start();
select set_config('w.old_token',pg_temp.token()::text,true);
select set_config('w.old_attempt',current_setting('w.attempt'),true);
select pg_temp.expire_lease();
select throws_ok($q$select pg_temp.finish('accepted',null)$q$,'42501','inquiry_email_lease_lost','expired worker cannot commit acceptance before reclaim');
select is(pg_temp.request()->>'email_delivery_status','pending','lost lease is not false acceptance');
select is(pg_temp.claim()->>'status','claimed','expired work can be reclaimed');
select isnt(pg_temp.token()::text,current_setting('w.old_token'),'reclaim issues a different fencing token');
select is(pg_temp.attempts()->0->>'outcome','unknown','expired started attempt is archived as unknown');
select throws_ok($q$select public.finish_inquiry_email_attempt(current_setting('w.job')::uuid,current_setting('w.old_token')::uuid,
 (current_setting('w.old_attempt')::jsonb->>'attempt_id')::uuid,'accepted',null)$q$,
 'PT409','inquiry_email_result_conflict','stale completion cannot overwrite reclaimed work');
select throws_ok($q$select public.start_inquiry_email_attempt(current_setting('w.job')::uuid,current_setting('w.old_token')::uuid)$q$,
 '42501','inquiry_email_lease_lost','stale token cannot start a new send');
select is(pg_temp.start()->>'status','send','new worker uses original prepared payload');
select pg_temp.finish('accepted',null);
select is(jsonb_array_length(pg_temp.attempts()),2,'recovery retains old unknown and new accepted attempts');

select pg_temp.new_job();
select pg_temp.claim(); select pg_temp.prepare(); select pg_temp.start(); select pg_temp.finish('unknown','smtp_outcome_unknown'); select pg_temp.due();
reset role;
update app_private.inquiry_email_jobs set first_attempt_at=clock_timestamp()-interval '23 hours 1 second' where id=current_setting('w.job')::uuid;
set local role service_role;
select pg_temp.claim();
select is(pg_temp.job()->>'last_error_code','idempotency_window_expired','automatic retries stop beyond 23 hours after first SMTP attempt');
select is((pg_temp.job()->>'attempt_count')::integer,1,'window expiry cannot start another send');
select pg_temp.new_job('relay',true);
select is(pg_temp.claim()->>'status','claimed','old never-attempted queue job has not consumed the SMTP window');
select pg_temp.prepare(); select pg_temp.start();
select ok((pg_temp.job()->>'first_attempt_at')::timestamptz>clock_timestamp()-interval '2 seconds','safe window begins at first attempt rather than creation');
select is(pg_temp.finish('temporary_failure','smtp_temporary_failure',82800)->>'state','needs_attention','provider delay outside the safe window stops retries');

select pg_temp.new_job();
select pg_temp.claim();
select is(public.pause_inquiry_email_job(current_setting('w.job')::uuid,pg_temp.token(),'worker_configuration_invalid')->>'state','needs_attention','invalid configuration pauses without a send');
select is((pg_temp.job()->>'attempt_count')::integer,0,'configuration failure invents no SMTP attempt');
select pg_temp.new_job();
select pg_temp.claim(); select pg_temp.prepare(); select pg_temp.start();
select throws_ok($q$select pg_temp.finish('temporary_failure','SMTP private-worker@example.invalid password-canary')$q$,
 '22023','invalid_inquiry_email_result','arbitrary SMTP errors cannot enter history or public fields');
select pg_temp.finish('temporary_failure','smtp_temporary_failure',180);
select ok(extract(epoch from ((pg_temp.job()->>'next_attempt_at')::timestamptz-clock_timestamp())) between 179 and 181,'usable provider delay is honored over the base retry interval');

-- A database acknowledgement failure rolls back attempt/job/public changes.
select pg_temp.new_job();
select pg_temp.claim(); select pg_temp.prepare(); select pg_temp.start();
reset role;
create function pg_temp.fail_worker_ack() returns trigger language plpgsql as $$begin
 if new.id=(pg_temp.job()->>'contact_request_id')::uuid and new.email_delivery_status='sent' then
  raise exception 'simulated_ack_failure' using errcode='P0001';
 end if;return new;
end;$$;
create trigger r6_test_fail_worker_ack before update on public.contact_requests for each row execute function pg_temp.fail_worker_ack();
set local role service_role;
select throws_ok($q$select pg_temp.finish('accepted',null)$q$,'P0001','simulated_ack_failure','failed acknowledgement is not partial success');
select is(pg_temp.job()->>'state','processing','failed acknowledgement leaves the current lease for recovery');
select is(pg_temp.attempts()->0->>'outcome','started','failed acknowledgement does not invent accepted history');
select is(pg_temp.request()->>'email_delivery_status','pending','failed acknowledgement leaves public status pending');
reset role;
drop trigger r6_test_fail_worker_ack on public.contact_requests;
set local role service_role;
select is(pg_temp.finish('accepted',null)->>'state','sent','same leased acknowledgement can complete after a definite rollback');
reset role;
select * from finish();
rollback;
