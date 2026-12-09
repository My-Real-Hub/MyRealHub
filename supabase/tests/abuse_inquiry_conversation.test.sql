-- Isolated only. Default policy is exercised; all fixtures and policy changes roll back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select no_plan();
insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data) values
 ('b6000000-0000-4000-8000-000000000001','quota-customer-a@example.invalid',now(),'{}'),
 ('b6000000-0000-4000-8000-000000000002','quota-customer-b@example.invalid',now(),'{}'),
 ('b6000000-0000-4000-8000-000000000011','quota-provider-a@example.invalid',now(),'{"role":"provider"}'),
 ('b6000000-0000-4000-8000-000000000012','quota-provider-b@example.invalid',now(),'{"role":"provider"}'),
 ('b6000000-0000-4000-8000-000000000099','quota-missing@example.invalid',now(),'{}');
delete from public.profiles where id='b6000000-0000-4000-8000-000000000099';
insert into public.provider_profiles(id,user_id,slug,status,display_name,contact_delivery_method) values
 ('b6000000-0000-4000-8100-000000000011','b6000000-0000-4000-8000-000000000011','quota-provider-a','active','Provider A','email'),
 ('b6000000-0000-4000-8100-000000000012','b6000000-0000-4000-8000-000000000012','quota-provider-b','active','Provider B','email');
insert into public.provider_notification_preferences(provider_profile_id,notification_email) values
 ('b6000000-0000-4000-8100-000000000011','private-provider-a@example.invalid'),
 ('b6000000-0000-4000-8100-000000000012','private-provider-b@example.invalid');
create function pg_temp.actor(id uuid) returns void language plpgsql as $$begin
 perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',id)::text,true);
 perform set_config('request.jwt.claim.role','authenticated',true);perform set_config('request.jwt.claim.sub',id::text,true);
end;$$;
create function pg_temp.inquiry(operation uuid,provider uuid default 'b6000000-0000-4000-8100-000000000011') returns jsonb language sql as $$
 select public.create_inquiry_submission(operation,provider,'Fixture sender','sender@example.invalid','Subject','Initial message');
$$;
create function pg_temp.usage(action text,subject text) returns bigint language sql security definer as $$
 select count(*) from app_private.abuse_quota_events e where e.action=$1 and e.scope='account' and e.subject=$2;
$$;
create function pg_temp.messages(request uuid) returns bigint language sql security definer as $$
 select count(*) from public.contact_request_messages where contact_request_id=$1;
$$;
create function pg_temp.configure(action text,scope text,seconds integer,allowance bigint) returns void language sql as $$
 select app_private.configure_abuse_quota_allowance($1,$2,'count',$3,$4,
  (select revision from app_private.abuse_quota_rules r where r.action=$1 and r.scope=$2 and r.window_seconds=$3 and r.metric='count'),
  'isolated integration quota fixture');
$$;
select ok((select relrowsecurity from pg_class where oid='app_private.conversation_write_receipts'::regclass),'business receipts have RLS');
select ok((select bool_and(not has_table_privilege(r,'app_private.conversation_write_receipts',p))
 from unnest(array['anon','authenticated','service_role']) r cross join unnest(array['SELECT','INSERT','UPDATE','DELETE']) p),'no raw business-receipt grants');
select ok((select bool_and(not has_function_privilege(r,p.oid,'EXECUTE')) from pg_proc p
 cross join unnest(array['anon','authenticated','service_role']) r where p.pronamespace='app_private'::regnamespace
 and p.proname in ('send_contact_request_message_base','update_contact_request_conversation_status_base','mark_contact_request_conversation_read_base',
 'apply_conversation_write','lock_abuse_conversation')),'unmetered bases and generic write helper stay private');
set local role anon;
select throws_ok($q$select public.send_contact_request_message_once(gen_random_uuid(),'attack',gen_random_uuid())$q$,'42501',null,'anonymous cannot call keyed message RPC');
reset role;
set local role service_role;
select throws_ok($q$select public.send_contact_request_message_once(gen_random_uuid(),'attack',gen_random_uuid())$q$,'42501',null,'server role is not a message participant RPC');
reset role;
set local role authenticated;
select pg_temp.actor('b6000000-0000-4000-8000-000000000001');
select set_config('q.first',pg_temp.inquiry('b6000000-0000-4000-8200-000000000001')->>'contact_request_id',true);
select set_config('q.second',pg_temp.inquiry('b6000000-0000-4000-8200-000000000002')->>'contact_request_id',true);
select throws_ok($q$select pg_temp.inquiry('b6000000-0000-4000-8200-000000000003')$q$,'PT429','abuse_quota_exceeded','new UUID cannot bypass provider-pair inquiry quota');
select is(pg_temp.inquiry('b6000000-0000-4000-8200-000000000001')->>'created','false','exact inquiry replay works at exhausted pair quota');
select is(public.get_inquiry_submission_receipt('b6000000-0000-4000-8200-000000000001')->>'contact_request_id',current_setting('q.first'),'receipt recovery does not consume inquiry quota');
select throws_ok($q$select public.create_inquiry_submission('b6000000-0000-4000-8200-000000000001',
 'b6000000-0000-4000-8100-000000000011','Fixture sender','sender@example.invalid','Changed','Initial message')$q$,
 'PT409','inquiry_submission_conflict','changed inquiry payload still conflicts before quota');
select is(pg_temp.usage('inquiry_create','b6000000-0000-4000-8000-000000000001'),2::bigint,'replay and denied inquiry add no charge');
select set_config('q.third',pg_temp.inquiry('b6000000-0000-4000-8200-000000000004','b6000000-0000-4000-8100-000000000012')->>'contact_request_id',true);
select throws_ok($q$select pg_temp.inquiry('b6000000-0000-4000-8200-000000000005','b6000000-0000-4000-8100-000000000012')$q$,
 'PT429','abuse_quota_exceeded','account burst quota holds across providers');
reset role;
select is((select count(*) from public.contact_requests),3::bigint,'inquiry throttling creates no partial records');
select is((select count(*) from public.contact_request_messages),3::bigint,'each admitted inquiry has exactly its initial message');
select is((select count(*) from app_private.inquiry_email_jobs),3::bigint,'each admitted email inquiry has one outbox job');
update app_private.abuse_quota_events set admitted_at=clock_timestamp()-interval '61 seconds'
 where action='inquiry_create' and scope='account' and subject='b6000000-0000-4000-8000-000000000001';
update public.provider_notification_preferences set notification_email='bad' where provider_profile_id='b6000000-0000-4000-8100-000000000012';
set local role authenticated;
select is(pg_temp.inquiry('b6000000-0000-4000-8200-000000000005','b6000000-0000-4000-8100-000000000012')->>'email_delivery_status','failed','post-trigger failure receipt survives quota integration');
select pg_temp.actor('b6000000-0000-4000-8000-000000000002');
select set_config('q.other',pg_temp.inquiry('b6000000-0000-4000-8200-000000000001')->>'contact_request_id',true);
select isnt(current_setting('q.other'),current_setting('q.first'),'inquiry UUIDs remain account scoped');
select throws_ok($q$select public.send_contact_request_message_once(current_setting('q.first')::uuid,'Intrusion',gen_random_uuid())$q$,
 '42501','contact_request_not_found','unrelated account cannot spend message quota against a victim conversation');
select pg_temp.actor('b6000000-0000-4000-8000-000000000099');
select throws_ok($q$select public.send_contact_request_message_once(current_setting('q.first')::uuid,'Missing profile',gen_random_uuid())$q$,
 '42501','abuse_account_required','missing-profile direct RPC is denied before writing');
select pg_temp.actor('b6000000-0000-4000-8000-000000000001');
select set_config('q.message_operation',gen_random_uuid()::text,true);
select set_config('q.message_receipt',public.send_contact_request_message_once(current_setting('q.first')::uuid,'Saved reply',current_setting('q.message_operation')::uuid)::text,true);
select is(public.send_contact_request_message_once(current_setting('q.first')::uuid,'Saved reply',current_setting('q.message_operation')::uuid)->>'replayed','true','same message operation replays once');
select is(pg_temp.messages(current_setting('q.first')::uuid),2::bigint,'retry produces one reply, alongside the initial message');
select ok(current_setting('q.message_receipt') !~ 'Saved reply|private-provider|sender@example','message receipt omits body and private contact information');
select throws_ok($q$select public.send_contact_request_message_once(current_setting('q.first')::uuid,'Changed reply',current_setting('q.message_operation')::uuid)$q$,
 'PT409','conversation_operation_conflict','changed message text conflicts');
select throws_ok($q$select public.send_contact_request_message_once(current_setting('q.second')::uuid,'Saved reply',current_setting('q.message_operation')::uuid)$q$,
 'PT409','conversation_operation_conflict','operation key cannot be rebound to another request');
select lives_ok($q$select * from public.send_contact_request_message(current_setting('q.second')::uuid,'Legacy reply')$q$,'legacy message signature remains metered and compatible');
reset role;
select pg_temp.configure('message_send','pair',60,2);
set local role authenticated;
select pg_temp.actor('b6000000-0000-4000-8000-000000000001');
select throws_ok($q$select public.send_contact_request_message_once(current_setting('q.second')::uuid,'Another reply',gen_random_uuid())$q$,
 'PT429','abuse_quota_exceeded','new request ID for the same pair does not reset message quota');
select throws_ok($q$select * from public.send_contact_request_message(current_setting('q.first')::uuid,'Legacy excess')$q$,
 'PT429','abuse_quota_exceeded','legacy message RPC cannot bypass quota');
select is(pg_temp.usage('message_send','b6000000-0000-4000-8000-000000000001'),2::bigint,'message denials preserve exact account usage');
select pg_temp.actor('b6000000-0000-4000-8000-000000000002');
select is(public.get_conversation_write_receipt(current_setting('q.message_operation')::uuid),null::jsonb,'another account cannot discover a receipt');
select pg_temp.actor('b6000000-0000-4000-8000-000000000011');
select lives_ok($q$select public.send_contact_request_message_once(current_setting('q.first')::uuid,'Provider reply',gen_random_uuid())$q$,'provider has its own per-sender pair allowance');
select lives_ok($q$select public.send_contact_request_message_once(current_setting('q.second')::uuid,'Provider second reply',gen_random_uuid())$q$,'provider requests share its canonical pair allowance');
select set_config('q.status_operation',gen_random_uuid()::text,true);
select throws_ok($q$select public.update_contact_request_status_once(current_setting('q.first')::uuid,'rejected','Provider note',current_setting('q.status_operation')::uuid)$q$,
 'PT429','abuse_quota_exceeded','rejection note shares exhausted provider message quota');
select is(pg_temp.usage('conversation_activity','b6000000-0000-4000-8000-000000000011'),0::bigint,'failed note rolls back preceding activity charge');
reset role;
select pg_temp.configure('message_send','pair',60,3);
set local role authenticated;
select is(public.update_contact_request_status_once(current_setting('q.first')::uuid,'rejected','Provider note',current_setting('q.status_operation')::uuid)->>'status','rejected','same previously denied operation can succeed once eligible');
select is(public.update_contact_request_status_once(current_setting('q.first')::uuid,'rejected','Provider note',current_setting('q.status_operation')::uuid)->>'replayed','true','status retry creates no second note');
select is(pg_temp.usage('conversation_activity','b6000000-0000-4000-8000-000000000011'),1::bigint,'status retry adds no activity charge');
select is(pg_temp.usage('message_send','b6000000-0000-4000-8000-000000000011'),3::bigint,'note is counted as exactly one provider message');
select throws_ok($q$select * from public.update_contact_request_conversation_status(current_setting('q.second')::uuid,'rejected','Legacy excess note')$q$,
 'PT429','abuse_quota_exceeded','legacy rejection-note RPC cannot bypass message quota');
select is(public.update_contact_request_status_once(current_setting('q.first')::uuid,'archived',null,gen_random_uuid())->>'status','archived','archiving uses activity budget without spending a message');
select is(public.update_contact_request_status_once(current_setting('q.first')::uuid,'rejected','Provider note',current_setting('q.status_operation')::uuid)->>'replayed','true','saved status receipt remains recoverable after later archive');
select pg_temp.actor('b6000000-0000-4000-8000-000000000001');
select is(public.send_contact_request_message_once(current_setting('q.first')::uuid,'Saved reply',current_setting('q.message_operation')::uuid)->>'message_id',
 current_setting('q.message_receipt')::jsonb->>'message_id','message recovery still works after archive');
select throws_ok($q$select public.send_contact_request_message_once(current_setting('q.first')::uuid,'New archived reply',gen_random_uuid())$q$,
 '42501','contact_request_archived','new message cannot reopen archived request');
select is((select status::text from public.contact_requests where id=current_setting('q.first')::uuid),'archived','replayed writes never undo newer conversation state');
reset role;
update app_private.abuse_quota_operations set admitted_at=clock_timestamp()-interval '49 hours'
 where action='message_send' and operation_id=current_setting('q.message_operation')::uuid;
update app_private.abuse_quota_events e set admitted_at=o.admitted_at from app_private.abuse_quota_operations o
 where e.operation_row_id=o.id and o.admitted_at<clock_timestamp()-interval '48 hours';
select is(app_private.prune_abuse_quota_usage(),1,'old quota metadata can expire');
set local role authenticated;
select is(public.send_contact_request_message_once(current_setting('q.first')::uuid,'Saved reply',current_setting('q.message_operation')::uuid)->>'replayed','true','durable business receipt outlives quota retention');
select is(pg_temp.usage('message_send','b6000000-0000-4000-8000-000000000001'),1::bigint,'old saved reply does not create a new quota charge');
select pg_temp.actor('b6000000-0000-4000-8000-000000000011');
select * from public.mark_contact_request_conversation_read(current_setting('q.second')::uuid);
select set_config('q.activity_before',pg_temp.usage('conversation_activity','b6000000-0000-4000-8000-000000000011')::text,true);
select * from public.mark_contact_request_conversation_read(current_setting('q.second')::uuid);
select is(pg_temp.usage('conversation_activity','b6000000-0000-4000-8000-000000000011'),current_setting('q.activity_before')::bigint,'already-read conversation does not spend another mutation charge');
reset role;

-- Worker gates: no real SMTP, no key rotation, no new inquiry on exhaustion.
create function pg_temp.select_job(request_id uuid) returns void language plpgsql as $$begin
 perform set_config('q.job',(select id::text from app_private.inquiry_email_jobs where contact_request_id=request_id),true);
 update app_private.inquiry_email_jobs set next_attempt_at=clock_timestamp()+interval '2 days' where state in ('ready','retry_wait');
 update app_private.inquiry_email_jobs set next_attempt_at=clock_timestamp()-interval '1 second' where id=current_setting('q.job')::uuid;
end;$$;
create function pg_temp.job() returns jsonb language sql security definer as $$
 select to_jsonb(j) from app_private.inquiry_email_jobs j where id=current_setting('q.job')::uuid;
$$;
create function pg_temp.prepare_job() returns void language plpgsql as $$declare claim jsonb;begin
 claim:=public.claim_inquiry_email_job(gen_random_uuid(),clock_timestamp());
 if claim->'job'->>'id' is distinct from current_setting('q.job') then raise exception 'unexpected_fixture_job';end if;
 perform set_config('q.lease',claim->'job'->>'lease_token',true);
 perform public.prepare_inquiry_email_job(current_setting('q.job')::uuid,current_setting('q.lease')::uuid,
  jsonb_build_object('version',1,'recipient',pg_temp.job()->>'recipient_email','from_address','no-reply@myrealhub.ca',
   'message_id','<inquiry-'||(pg_temp.job()->>'idempotency_key')||'@myrealhub.ca>','transport_binding',repeat('1',64),
   'raw_base64',encode(convert_to('SQL fixture MIME not sent','UTF8'),'base64')));
end;$$;
select pg_temp.configure('inquiry_email_attempt','global',3600,1);
select pg_temp.select_job(current_setting('q.first')::uuid);
set local role service_role;
select pg_temp.prepare_job();
select set_config('q.attempt',public.start_inquiry_email_attempt(current_setting('q.job')::uuid,current_setting('q.lease')::uuid)->>'attempt_id',true);
select is(pg_temp.job()->>'attempt_count','1','eligible SMTP gate spends one attempt');
select public.finish_inquiry_email_attempt(current_setting('q.job')::uuid,current_setting('q.lease')::uuid,
 current_setting('q.attempt')::uuid,'temporary_failure','smtp_temporary_failure',null);
reset role;
select pg_temp.select_job(current_setting('q.second')::uuid);
select set_config('q.queued_key',pg_temp.job()->>'idempotency_key',true);
set local role service_role;
select pg_temp.prepare_job();
select is(public.start_inquiry_email_attempt(current_setting('q.job')::uuid,current_setting('q.lease')::uuid)->>'state','retry_wait','exhausted SMTP budget defers the existing job');
select is(pg_temp.job()->>'attempt_count','0','budget wait does not use an SMTP attempt');
select is(pg_temp.job()->>'first_attempt_at',null::text,'safe SMTP window does not start while just waiting for allowance');
select is(pg_temp.job()->>'last_error_code','notification_quota_wait','budget waiting is observable');
select is(pg_temp.job()->>'lease_token',null::text,'budget deferral releases the worker lease');
select is(pg_temp.job()->>'idempotency_key',current_setting('q.queued_key'),'deferral preserves email identity');
reset role;
select is((select email_delivery_status::text from public.contact_requests where id=current_setting('q.second')::uuid),'pending','inquiry remains saved with pending notification');
select is((select count(*) from public.contact_requests),5::bigint,'notification deferral creates no extra inquiry');
select pg_temp.select_job(current_setting('q.first')::uuid);
update app_private.inquiry_email_jobs set first_attempt_at=clock_timestamp()-interval '22 hours 45 minutes'
 where id=current_setting('q.job')::uuid;
set local role service_role;
select pg_temp.prepare_job();
select is(public.start_inquiry_email_attempt(current_setting('q.job')::uuid,current_setting('q.lease')::uuid)->>'state','needs_attention','quota delay cannot extend R6 safe retry window');
select is(pg_temp.job()->>'attempt_count','1','unsafe delayed retry starts no additional attempt');
reset role;
update app_private.abuse_quota_operations set admitted_at=clock_timestamp()-interval '61 minutes' where action='inquiry_email_attempt';
update app_private.abuse_quota_events set admitted_at=clock_timestamp()-interval '61 minutes' where action='inquiry_email_attempt';
select pg_temp.select_job(current_setting('q.second')::uuid);
set local role service_role;
select pg_temp.prepare_job();
select is(public.start_inquiry_email_attempt(current_setting('q.job')::uuid,current_setting('q.lease')::uuid)->>'status','send','same deferred job can send when allowance becomes available');
select is(pg_temp.job()->>'attempt_count','1','eventual send starts the first real attempt');
select is(pg_temp.job()->>'last_error_code',null::text,'resolved allowance wait does not remain as the sending error');
select is(pg_temp.job()->>'idempotency_key',current_setting('q.queued_key'),'eventual send retains original email key');
reset role;
select finish();
rollback;
