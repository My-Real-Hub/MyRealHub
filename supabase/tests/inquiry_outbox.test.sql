-- Isolated database only. All jobs, failure triggers and fixtures roll back.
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
 ('99000000-0000-4000-8000-000000000001','outbox-customer@example.invalid',now(),'{}'),
 ('99000000-0000-4000-8000-000000000002','outbox-unrelated@example.invalid',now(),'{}'),
 ('99000000-0000-4000-8000-000000000011','outbox-relay@example.invalid',now(),'{"role":"provider"}'),
 ('99000000-0000-4000-8000-000000000012','outbox-inbox@example.invalid',now(),'{"role":"provider"}'),
 ('99000000-0000-4000-8000-000000000013','outbox-off@example.invalid',now(),'{"role":"provider"}'),
 ('99000000-0000-4000-8000-000000000014','outbox-invalid@example.invalid',now(),'{"role":"provider"}'),
 ('99000000-0000-4000-8000-000000000015','outbox-missing@example.invalid',now(),'{"role":"provider"}'),
 ('99000000-0000-4000-8000-000000000091','outbox-admin@example.invalid',now(),'{}');
update public.profiles set role='admin' where id='99000000-0000-4000-8000-000000000091';
insert into public.provider_profiles(id,user_id,slug,status,display_name,business_name,email,contact_delivery_method,new_message_email_enabled) values
 ('99000000-0000-4000-8100-000000000011','99000000-0000-4000-8000-000000000011','outbox-relay','active','Relay display','Relay business','public-relay@example.invalid','email',false),
 ('99000000-0000-4000-8100-000000000012','99000000-0000-4000-8000-000000000012','outbox-inbox','active','Inbox',null,null,'in_app',true),
 ('99000000-0000-4000-8100-000000000013','99000000-0000-4000-8000-000000000013','outbox-off','active','Off',null,null,'in_app',false),
 ('99000000-0000-4000-8100-000000000014','99000000-0000-4000-8000-000000000014','outbox-invalid','active','Invalid',null,'public-valid@example.invalid','email',false),
 ('99000000-0000-4000-8100-000000000015','99000000-0000-4000-8000-000000000015','outbox-missing','active','Missing',null,'public-fallback-forbidden@example.invalid','email',true);
insert into public.provider_notification_preferences(provider_profile_id,notification_email) values
 ('99000000-0000-4000-8100-000000000011',' PRIVATE-RELAY@EXAMPLE.INVALID '),
 ('99000000-0000-4000-8100-000000000012','private-inbox@example.invalid'),
 ('99000000-0000-4000-8100-000000000013','private-off@example.invalid'),
 ('99000000-0000-4000-8100-000000000014','invalid-destination');

create function pg_temp.identity(id uuid) returns void language plpgsql as $$begin
 perform set_config('request.jwt.claim.sub',id::text,true);
 perform set_config('request.jwt.claim.role','authenticated',true);
 perform set_config('request.jwt.claims',json_build_object('sub',id,'role','authenticated')::text,true);
end;$$;
create function pg_temp.submit(key uuid, provider uuid default '99000000-0000-4000-8100-000000000011', subject text default 'Outbox inquiry', message text default 'Outbox body')
returns jsonb language sql as $$
 select public.create_inquiry_submission(key,provider,'Customer','reply@example.invalid',subject,message,null);
$$;

select ok((select relrowsecurity from pg_class where oid='app_private.inquiry_email_jobs'::regclass),'outbox enables RLS');
select ok((select bool_and(not has_table_privilege(r,'app_private.inquiry_email_jobs',op))
 from unnest(array['anon','authenticated','service_role']) r
 cross join unnest(array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) op),
 'all ordinary and service table operations are denied; future workers need narrow RPCs');
select ok((select bool_and(p.proowner='postgres'::regrole and p.proconfig=array['search_path=""'])
 from pg_proc p where p.oid in ('app_private.enqueue_inquiry_notification()'::regprocedure,
 'app_private.guard_inquiry_email_job_snapshot()'::regprocedure,'app_private.guard_queued_inquiry_email_result()'::regprocedure)),
 'queue trigger helpers have fixed owners and empty search paths');
select ok((select bool_and(not has_function_privilege(r,p.oid,'EXECUTE'))
 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 cross join unnest(array['anon','authenticated','service_role']) r where n.nspname='app_private'),
 'internal helpers are not caller-invocable');

-- Legacy creation remains compatible during expand and is never auto-adopted.
insert into public.contact_requests(id,provider_profile_id,sender_user_id,sender_name,sender_email,message,email_delivery_status) values
 ('99000000-0000-4000-8300-000000000099','99000000-0000-4000-8100-000000000011',
 '99000000-0000-4000-8000-000000000001','Customer','reply@example.invalid','Legacy pending','pending');
select is((select count(*)::integer from app_private.inquiry_email_jobs),0,'legacy pending inquiries create no outbox jobs or historical replay');

set local role authenticated;
select pg_temp.identity('99000000-0000-4000-8000-000000000001');
select set_config('outbox.relay',pg_temp.submit('99000000-0000-4000-8200-000000000001')::text,true);
select set_config('outbox.alert',pg_temp.submit('99000000-0000-4000-8200-000000000002','99000000-0000-4000-8100-000000000012')::text,true);
select set_config('outbox.off',pg_temp.submit('99000000-0000-4000-8200-000000000003','99000000-0000-4000-8100-000000000013')::text,true);
select set_config('outbox.invalid',pg_temp.submit('99000000-0000-4000-8200-000000000004','99000000-0000-4000-8100-000000000014')::text,true);
select set_config('outbox.missing',pg_temp.submit('99000000-0000-4000-8200-000000000005','99000000-0000-4000-8100-000000000015')::text,true);
select is(current_setting('outbox.relay')::jsonb->>'email_delivery_status','pending','queued relay receipt is pending, never falsely sent');
select is(current_setting('outbox.alert')::jsonb->>'email_delivery_status','pending','requested inbox alert receipt is pending');
select is(current_setting('outbox.off')::jsonb->>'email_delivery_status','not_requested','disabled email has no requested notification');
select is(current_setting('outbox.invalid')::jsonb->>'email_delivery_status','failed','invalid recipient failure is reflected in the immediate receipt');
select is((current_setting('outbox.invalid')::jsonb->>'created')::boolean,true,'invalid recipient still saves an inquiry');
select is(current_setting('outbox.missing')::jsonb->>'email_delivery_status','failed','missing private preferences are an observed email failure');
select is((current_setting('outbox.missing')::jsonb->>'created')::boolean,true,'missing configuration does not lose the inquiry');
select is((pg_temp.submit('99000000-0000-4000-8200-000000000001')->>'created')::boolean,false,'replay returns existing inquiry without another job');
select throws_ok($q$select pg_temp.submit('99000000-0000-4000-8200-000000000001','99000000-0000-4000-8100-000000000012')$q$,
 'PT409','inquiry_submission_conflict','changed target cannot enqueue another notification for the same key');
select is((select count(*)::integer from public.contact_request_messages where contact_request_id=(
 current_setting('outbox.relay')::jsonb->>'contact_request_id')::uuid),1,'queue and retry reuse one initial message');
select ok((select email_delivery_error not like '%invalid-destination%' and email_delivery_error not like '%@%'
 and email_delivered_at is null from public.contact_requests where submission_id='99000000-0000-4000-8200-000000000004'),
 'participant-visible failure is generic and has no false acceptance timestamp');
select throws_ok($q$select * from app_private.inquiry_email_jobs$q$,'42501',null,'customer cannot read the private outbox');
select throws_ok($q$insert into app_private.inquiry_email_jobs default values$q$,'42501',null,'customer cannot create a job');
select throws_ok($q$update app_private.inquiry_email_jobs set state='sent'$q$,'42501',null,'customer cannot forge queue state');
select pg_temp.identity('99000000-0000-4000-8000-000000000002');
select throws_ok($q$select * from app_private.inquiry_email_jobs$q$,'42501',null,'unrelated customer cannot read jobs');
select pg_temp.identity('99000000-0000-4000-8000-000000000011');
select throws_ok($q$select * from app_private.inquiry_email_jobs$q$,'42501',null,'provider cannot read raw queue jobs');
select pg_temp.identity('99000000-0000-4000-8000-000000000091');
select throws_ok($q$select * from app_private.inquiry_email_jobs$q$,'42501',null,'application administrator cannot access raw jobs');
reset role;
set local role anon;
select throws_ok($q$select * from app_private.inquiry_email_jobs$q$,'42501',null,'anonymous caller cannot read jobs');
reset role;
set local role service_role;
select throws_ok($q$select * from app_private.inquiry_email_jobs$q$,'42501',null,'generic service access cannot read the queue outside a narrow worker API');
select throws_ok($q$select public.record_contact_request_email_delivery(
 (current_setting('outbox.relay')::jsonb->>'contact_request_id')::uuid,'sent')$q$,
 '42501','queued_inquiry_delivery_worker_required','legacy service acknowledgement cannot bypass queued delivery');
select throws_ok($q$update public.contact_requests set email_delivery_status='sent'
 where id=(current_setting('outbox.relay')::jsonb->>'contact_request_id')::uuid$q$,
 '42501','queued_inquiry_delivery_worker_required','direct service UPDATE cannot bypass queued delivery');
reset role;

select is((select count(*)::integer from app_private.inquiry_email_jobs),4,'one job per requested notification; no job for opt-out or legacy');
select is((select state from app_private.inquiry_email_jobs where contact_request_id=(current_setting('outbox.relay')::jsonb->>'contact_request_id')::uuid),
 'ready','relay job is durable and ready without sending inline');
select is((select notification_kind from app_private.inquiry_email_jobs where contact_request_id=(current_setting('outbox.relay')::jsonb->>'contact_request_id')::uuid),
 'relay','relay job does not depend on optional inbox alerts being enabled');
select is((select notification_kind from app_private.inquiry_email_jobs where contact_request_id=(current_setting('outbox.alert')::jsonb->>'contact_request_id')::uuid),
 'inbox_alert','inbox email is a separate notification kind');
select is((select recipient_email from app_private.inquiry_email_jobs where contact_request_id=(current_setting('outbox.relay')::jsonb->>'contact_request_id')::uuid),
 'private-relay@example.invalid','private destination is snapshotted and normalized');
select is((select count(*)::integer from app_private.inquiry_email_jobs where state='needs_attention' and last_error_code='recipient_unavailable' and recipient_email is null),
 2,'missing/invalid recipients produce observable jobs needing attention without unsafe fallback');
select ok((select bool_and(attempt_count=0 and first_attempt_at is null and last_attempt_at is null
 and delivery_payload is null and lease_token is null and lease_expires_at is null) from app_private.inquiry_email_jobs),
 'queued jobs have no invented attempts, rendered payload, lease or sent timestamp');
select is((select message_snapshot from app_private.inquiry_email_jobs where contact_request_id=(current_setting('outbox.relay')::jsonb->>'contact_request_id')::uuid),
 '{"provider_name":"Relay business","sender_name":"Customer","sender_email":"reply@example.invalid","sender_phone":null,"subject":"Outbox inquiry","message":"Outbox body"}'::jsonb,
 'original approved name and submitted inquiry details are captured for later rendering');
select is((select email_delivery_status::text from public.contact_requests where id=(current_setting('outbox.relay')::jsonb->>'contact_request_id')::uuid),
 'pending','denied acknowledgements leave the queued public state unchanged');

select throws_ok($q$update app_private.inquiry_email_jobs set recipient_email='changed@example.invalid'
 where contact_request_id=(current_setting('outbox.relay')::jsonb->>'contact_request_id')::uuid$q$,
 '42501','inquiry_email_snapshot_immutable','recipient cannot silently change inside a delivery generation');
select throws_ok($q$update app_private.inquiry_email_jobs set message_snapshot='{"message":"changed"}'
 where contact_request_id=(current_setting('outbox.relay')::jsonb->>'contact_request_id')::uuid$q$,
 '42501','inquiry_email_snapshot_immutable','queued original content cannot be overwritten');
select throws_ok($q$update app_private.inquiry_email_jobs set idempotency_key=gen_random_uuid()
 where contact_request_id=(current_setting('outbox.relay')::jsonb->>'contact_request_id')::uuid$q$,
 '42501','inquiry_email_snapshot_immutable','provider deduplication key cannot rotate implicitly');
select lives_ok($q$update app_private.inquiry_email_jobs set delivery_payload='{"text":"Rendered once","date":"fixed","messageId":"fixed"}'
 where contact_request_id=(current_setting('outbox.relay')::jsonb->>'contact_request_id')::uuid$q$,
 'trusted future worker can persist an initial rendered payload');
select throws_ok($q$update app_private.inquiry_email_jobs set delivery_payload='{"text":"Changed"}'
 where contact_request_id=(current_setting('outbox.relay')::jsonb->>'contact_request_id')::uuid$q$,
 '42501','inquiry_email_snapshot_immutable','rendered payload is immutable once prepared');
select throws_ok($q$update app_private.inquiry_email_jobs set last_error_code='SMTP private-relay@example.invalid'
 where contact_request_id=(current_setting('outbox.relay')::jsonb->>'contact_request_id')::uuid$q$,
 '23514',null,'error codes cannot contain raw recipient/SMTP diagnostics');
select throws_ok($q$insert into app_private.inquiry_email_jobs(contact_request_id,generation,notification_kind,provider_user_id,message_snapshot)
 values((current_setting('outbox.relay')::jsonb->>'contact_request_id')::uuid,2,'relay','99000000-0000-4000-8000-000000000011','{}')$q$,
 '23505',null,'another live generation cannot run alongside the original');

-- The original destination stays bound when preferences change; replay does
-- not reroute the old generation or enqueue another send.
update public.provider_notification_preferences set notification_email='replacement-private@example.invalid'
 where provider_profile_id='99000000-0000-4000-8100-000000000011';
set local role authenticated;
select pg_temp.identity('99000000-0000-4000-8000-000000000001');
select is((pg_temp.submit('99000000-0000-4000-8200-000000000001')->>'created')::boolean,false,'replay after preference changes reuses the inquiry');
reset role;
select is((select recipient_email from app_private.inquiry_email_jobs where contact_request_id=(current_setting('outbox.relay')::jsonb->>'contact_request_id')::uuid),
 'private-relay@example.invalid','replay does not reroute an existing job to a new private destination');
select is((select count(*)::integer from app_private.inquiry_email_jobs),4,'preference changes and replays create no additional jobs');

create function pg_temp.fail_queue() returns trigger language plpgsql as $$begin
 if new.message_snapshot->>'subject'='Force queue failure' then
  raise exception 'simulated_queue_persistence_failure' using errcode='P0001';
 end if;
 return new;
end;$$;
create trigger r6_test_fail_queue before insert on app_private.inquiry_email_jobs
 for each row execute function pg_temp.fail_queue();
set local role authenticated;
select pg_temp.identity('99000000-0000-4000-8000-000000000001');
select throws_ok($q$select pg_temp.submit('99000000-0000-4000-8200-000000000088',
 '99000000-0000-4000-8100-000000000011','Force queue failure','Queue failure body')$q$,
 'P0001','simulated_queue_persistence_failure','required outbox persistence failure aborts the entire inquiry transaction');
select is(public.get_inquiry_submission_receipt('99000000-0000-4000-8200-000000000088'),null::jsonb,'queue failure leaves no parent or consumed key');
select is((select count(*)::integer from public.contact_request_messages where body='Queue failure body'),0,'queue failure rolls back the trigger-created first message');
reset role;
select is((select count(*)::integer from app_private.inquiry_email_jobs),4,'queue failure leaves no partial job');
drop trigger r6_test_fail_queue on app_private.inquiry_email_jobs;
set local role authenticated;
select pg_temp.identity('99000000-0000-4000-8000-000000000001');
select is((pg_temp.submit('99000000-0000-4000-8200-000000000088',
 '99000000-0000-4000-8100-000000000011','Force queue failure','Queue failure body')->>'created')::boolean,true,
 'retry after rollback creates with the same submission ID');
reset role;
select is((select count(*)::integer from app_private.inquiry_email_jobs),5,'successful retry creates exactly one required job');
select * from finish();
rollback;
