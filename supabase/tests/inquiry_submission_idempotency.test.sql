-- Dedicated isolated database only; every fixture and failure rolls back.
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
 ('98000000-0000-4000-8000-000000000001','inquiry-customer@example.invalid',now(),'{"role":"user"}'),
 ('98000000-0000-4000-8000-000000000002','inquiry-unrelated@example.invalid',now(),'{"role":"user"}'),
 ('98000000-0000-4000-8000-000000000011','inquiry-provider-a@example.invalid',now(),'{"role":"provider"}'),
 ('98000000-0000-4000-8000-000000000012','inquiry-provider-b@example.invalid',now(),'{"role":"provider"}'),
 ('98000000-0000-4000-8000-000000000013','inquiry-provider-c@example.invalid',now(),'{"role":"provider"}'),
 ('98000000-0000-4000-8000-000000000091','inquiry-admin@example.invalid',now(),'{}'),
 ('98000000-0000-4000-8000-000000000092','inquiry-unconfirmed@example.invalid',null,'{}'),
 ('98000000-0000-4000-8000-000000000093','inquiry-anonymous@example.invalid',now(),'{}'),
 ('98000000-0000-4000-8000-000000000094','inquiry-banned@example.invalid',now(),'{}'),
 ('98000000-0000-4000-8000-000000000095','inquiry-deleted@example.invalid',now(),'{}'),
 ('98000000-0000-4000-8000-000000000099','inquiry-missing@example.invalid',now(),'{}');
update public.profiles set role='admin' where id='98000000-0000-4000-8000-000000000091';
update auth.users set is_anonymous=true where id='98000000-0000-4000-8000-000000000093';
update auth.users set banned_until=now()+interval '1 day' where id='98000000-0000-4000-8000-000000000094';
update auth.users set deleted_at=now() where id='98000000-0000-4000-8000-000000000095';
delete from public.profiles where id='98000000-0000-4000-8000-000000000099';
insert into public.provider_profiles(id,user_id,slug,status,display_name,contact_delivery_method,new_message_email_enabled) values
 ('98000000-0000-4000-8100-000000000011','98000000-0000-4000-8000-000000000011','inquiry-idempotency-a','active','A','email',false),
 ('98000000-0000-4000-8100-000000000012','98000000-0000-4000-8000-000000000012','inquiry-idempotency-b','active','B','in_app',true),
 ('98000000-0000-4000-8100-000000000013','98000000-0000-4000-8000-000000000013','inquiry-idempotency-c','active','C','in_app',false);
insert into public.provider_notification_preferences(provider_profile_id,notification_email) values
 ('98000000-0000-4000-8100-000000000011','private-inquiry-destination@example.invalid'),
 ('98000000-0000-4000-8100-000000000012','private-inquiry-alert@example.invalid');

create function pg_temp.identity(id uuid) returns void language plpgsql as $$begin
 perform set_config('request.jwt.claim.sub',coalesce(id::text,''),true);
 perform set_config('request.jwt.claim.role','authenticated',true);
 perform set_config('request.jwt.claims',json_build_object('sub',id,'role','authenticated')::text,true);
end;$$;
create function pg_temp.submit(key uuid, changes jsonb default '{}') returns jsonb language sql as $$
 select public.create_inquiry_submission(key,
   coalesce(changes->>'provider','98000000-0000-4000-8100-000000000011')::uuid,
   coalesce(changes->>'name','Customer'),coalesce(changes->>'email','reply@example.invalid'),
   coalesce(changes->>'subject','An inquiry'),coalesce(changes->>'message','Original message'),
   changes->>'phone');
$$;

select ok((select contype='u' from pg_constraint where conname='contact_requests_sender_submission_key'),
 'database enforces account-scoped submission uniqueness');
select ok(not has_schema_privilege('authenticated','app_private','USAGE')
 and not has_schema_privilege('anon','app_private','USAGE')
 and not has_schema_privilege('service_role','app_private','USAGE'),'private helpers have no client or service schema access');
select ok((select bool_and(not has_function_privilege(r,p.oid,'EXECUTE'))
 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 cross join unnest(array['anon','authenticated','service_role']) r where n.nspname='app_private'),
 'private helpers cannot be invoked as client RPCs');
select ok((select bool_and(p.prosecdef and p.proowner='postgres'::regrole and p.proconfig=array['search_path=""'])
 from pg_proc p where p.oid in ('public.create_inquiry_submission(uuid,uuid,text,text,text,text,text)'::regprocedure,
 'public.get_inquiry_submission_receipt(uuid)'::regprocedure)),'public entry points fix owner and empty search path');
select ok((select bool_and(not has_function_privilege(r,f,'EXECUTE'))
 from unnest(array['anon','service_role']) r cross join unnest(array[
 'public.create_inquiry_submission(uuid,uuid,text,text,text,text,text)','public.get_inquiry_submission_receipt(uuid)']) f),
 'neither anonymous nor service calls can use the user creation/receipt API');

set local role authenticated;
select pg_temp.identity('98000000-0000-4000-8000-000000000001');
select set_config('inquiry.first',pg_temp.submit('98000000-0000-4000-8200-000000000001')::text,true);
select is((current_setting('inquiry.first')::jsonb->>'created')::boolean,true,'first submission creates an inquiry');
select is((current_setting('inquiry.first')::jsonb->>'email_delivery_status'),'pending','relay derives pending even with optional alerts disabled');
select is((current_setting('inquiry.first')::jsonb->>'delivery_method'),'email','database derives the relay channel');
select is(pg_temp.submit('98000000-0000-4000-8200-000000000001')->>'contact_request_id',
 current_setting('inquiry.first')::jsonb->>'contact_request_id','identical retry returns original inquiry');
select is((pg_temp.submit('98000000-0000-4000-8200-000000000001')->>'created')::boolean,false,'retry does not report another creation');
select is((select count(*)::integer from public.contact_requests where submission_id='98000000-0000-4000-8200-000000000001'),1,'retry creates exactly one inquiry');
select is((select count(*)::integer from public.contact_request_messages where contact_request_id=(current_setting('inquiry.first')::jsonb->>'contact_request_id')::uuid),1,'existing trigger creates exactly one initial message');
select is(public.get_inquiry_submission_receipt('98000000-0000-4000-8200-000000000001'),
 current_setting('inquiry.first')::jsonb||'{"created":false}','authenticated lookup recovers a lost success response');
select is(public.get_inquiry_submission_receipt('98000000-0000-4000-8200-000000000999'),null::jsonb,'lookup returns null when nothing is saved yet');
select is((select array_agg(k order by k) from jsonb_object_keys(current_setting('inquiry.first')::jsonb) k),
 array['contact_request_id','created','created_at','delivery_method','email_delivery_status','provider_profile_id','submission_id'],
 'receipt exposes only the approved opaque identifiers and public delivery state');
select ok(current_setting('inquiry.first') not like '%private-inquiry-destination%','receipt never includes the private destination');

-- Every bound field must conflict independently, with no mutation of the winner.
select throws_ok(format('select pg_temp.submit(%L,%L::jsonb)','98000000-0000-4000-8200-000000000001',change::text),
 'PT409','inquiry_submission_conflict','changed '||label||' cannot reuse a committed key')
 from (values ('name','{"name":"Other name"}'::jsonb),('email','{"email":"other@example.invalid"}'),
 ('phone','{"phone":"555-0199"}'),('subject','{"subject":"Other subject"}'),('message','{"message":"Other message"}'),
 ('provider','{"provider":"98000000-0000-4000-8100-000000000012"}')) v(label,change);
select is((select message from public.contact_requests where id=(current_setting('inquiry.first')::jsonb->>'contact_request_id')::uuid),
 'Original message','conflicts preserve the saved content');
select isnt(pg_temp.submit('98000000-0000-4000-8200-000000000002')->>'contact_request_id',
 current_setting('inquiry.first')::jsonb->>'contact_request_id','explicit new key permits a deliberate identical inquiry');

select set_config('inquiry.normalized',pg_temp.submit('98000000-0000-4000-8200-000000000003',
 jsonb_build_object('name',U&'\00A0Customer\FEFF','email',E'\tREPLY@EXAMPLE.INVALID\n','phone',E' \t ',
 'subject',E'\r\nAn inquiry\r','message',E'  Line one\r\nLine two\rLine three  '))::text,true);
select is((pg_temp.submit('98000000-0000-4000-8200-000000000003',
 jsonb_build_object('message',E'Line one\nLine two\nLine three'))->>'created')::boolean,false,
 'Unicode edge whitespace, email case, blank phone and line endings normalize before binding');
select is((select sender_phone from public.contact_requests where submission_id='98000000-0000-4000-8200-000000000003'),null::text,'empty phone persists as null');
select is((pg_temp.submit('98000000-0000-4000-8200-000000000004','{"provider":"98000000-0000-4000-8100-000000000012"}')->>'email_delivery_status'),
 'pending','in-app preference with alerts enabled requests notification');
select is((pg_temp.submit('98000000-0000-4000-8200-000000000005','{"provider":"98000000-0000-4000-8100-000000000013"}')->>'email_delivery_status'),
 'not_requested','in-app preference with alerts disabled does not request email');

select throws_ok(format('select pg_temp.submit(%L,%L::jsonb)','98000000-0000-4000-8200-000000000099',change::text),
 '22023','invalid_inquiry_submission','invalid '||label||' is rejected before creation')
 from (values ('blank name','{"name":""}'::jsonb),('long name',jsonb_build_object('name',repeat('x',121))),
 ('email','{"email":"invalid"}'),('long email',jsonb_build_object('email',repeat('x',245)||'@test.invalid')),
 ('email whitespace',jsonb_build_object('email',U&'reply\00A0@example.invalid')),
 ('phone',jsonb_build_object('phone',repeat('x',41))),('blank subject','{"subject":""}'),
 ('long subject',jsonb_build_object('subject',repeat('x',161))),('blank message','{"message":""}'),
 ('long message',jsonb_build_object('message',repeat('x',2001)))) v(label,change);
select throws_ok($q$select pg_temp.submit(null)$q$,'22023','invalid_inquiry_submission','null submission key is rejected');
select throws_ok($q$select public.get_inquiry_submission_receipt(null)$q$,'22023','invalid_inquiry_submission','null receipt key is rejected');
select is((select count(*)::integer from public.contact_requests where submission_id='98000000-0000-4000-8200-000000000099'),0,'invalid submissions persist nothing');
select throws_ok($q$insert into public.contact_requests(provider_profile_id,sender_user_id,sender_name,sender_email,message,submission_id,submission_fingerprint)
 values('98000000-0000-4000-8100-000000000011',auth.uid(),'Customer','reply@example.invalid','Forged',
 '98000000-0000-4000-8200-000000000099',repeat('0',64))$q$,'42501',null,'direct INSERT cannot forge a keyed submission');
select case when has_any_column_privilege('authenticated','public.contact_requests','INSERT') then lives_ok($q$insert into public.contact_requests(provider_profile_id,sender_user_id,sender_name,sender_email,message)
 values('98000000-0000-4000-8100-000000000011',auth.uid(),'Customer','reply@example.invalid','Legacy during expand')$q$,
 'expand migration retains the current unkeyed application until outbox rollout')
 else throws_ok($q$insert into public.contact_requests(provider_profile_id,sender_user_id,sender_name,sender_email,message)
 values('98000000-0000-4000-8100-000000000011',auth.uid(),'Customer','reply@example.invalid','Legacy after contract')$q$,
 '42501',null,'contract rejects the old unkeyed application path') end;

select pg_temp.identity('98000000-0000-4000-8000-000000000002');
select is(public.get_inquiry_submission_receipt('98000000-0000-4000-8200-000000000001'),null::jsonb,'unrelated customer cannot recover another sender receipt');
select isnt(pg_temp.submit('98000000-0000-4000-8200-000000000001')->>'contact_request_id',
 current_setting('inquiry.first')::jsonb->>'contact_request_id','same UUID in another account has its own scope');
select is((select count(*)::integer from public.contact_requests where submission_id='98000000-0000-4000-8200-000000000001'),1,'RLS hides the other account inquiry');
select pg_temp.identity('98000000-0000-4000-8000-000000000011');
select throws_ok($q$select pg_temp.submit('98000000-0000-4000-8200-000000000011')$q$,
 '42501','provider_not_available','provider cannot send an inquiry to itself');
select is((pg_temp.submit('98000000-0000-4000-8200-000000000011','{"provider":"98000000-0000-4000-8100-000000000012"}')->>'created')::boolean,
 true,'provider may consume another provider service');
select is(public.get_inquiry_submission_receipt('98000000-0000-4000-8200-000000000001'),null::jsonb,'recipient cannot use sender-only receipt recovery');
reset role;

-- Test the independent constraint, not just the RPC's lookup/advisory lock.
select throws_ok($q$insert into public.contact_requests(provider_profile_id,sender_user_id,sender_name,sender_email,message,submission_id,submission_fingerprint)
 values('98000000-0000-4000-8100-000000000011','98000000-0000-4000-8000-000000000001','Customer','reply@example.invalid','Bypass attempt',
 '98000000-0000-4000-8200-000000000001',repeat('0',64))$q$,'23505',null,'database uniqueness still rejects a trusted bypass duplicate');
select throws_ok($q$insert into public.contact_requests(provider_profile_id,sender_user_id,sender_name,sender_email,message,submission_id)
 values('98000000-0000-4000-8100-000000000011','98000000-0000-4000-8000-000000000001','Customer','reply@example.invalid','Missing binding',
 '98000000-0000-4000-8200-000000000099')$q$,'23514',null,'a keyed record cannot exist without its binding');

-- An error in the existing initial-message trigger rolls back the parent and
-- releases its key. A valid retry is a first creation, not a stranded receipt.
create function pg_temp.fail_initial_message() returns trigger language plpgsql as $$begin
 if new.body='Simulated initial-message failure' then
  raise exception 'simulated_initial_message_failure' using errcode='P0001';
 end if;
 return new;
end;$$;
create trigger r6_test_fail_initial_message before insert on public.contact_request_messages
 for each row execute function pg_temp.fail_initial_message();
set local role authenticated;
select pg_temp.identity('98000000-0000-4000-8000-000000000001');
select throws_ok($q$select pg_temp.submit('98000000-0000-4000-8200-000000000088','{"message":"Simulated initial-message failure"}')$q$,
 'P0001','simulated_initial_message_failure','initial-message failure aborts the creation transaction');
select is(public.get_inquiry_submission_receipt('98000000-0000-4000-8200-000000000088'),null::jsonb,'failed transaction leaves no inquiry or consumed submission key');
select is((select count(*)::integer from public.contact_request_messages where body='Simulated initial-message failure'),0,'failed transaction leaves no partial initial message');
select is((pg_temp.submit('98000000-0000-4000-8200-000000000088')->>'created')::boolean,true,'retry after rollback can create using the original key');
select is((select count(*)::integer from public.contact_request_messages where contact_request_id=(
 public.get_inquiry_submission_receipt('98000000-0000-4000-8200-000000000088')->>'contact_request_id')::uuid),1,'successful retry creates one initial message');
reset role;
drop trigger r6_test_fail_initial_message on public.contact_request_messages;

-- No stale profile/JWT, privileged application role or anonymous account bypass.
create function pg_temp.denied_senders() returns setof text language plpgsql as $$
declare item record;
begin
 for item in select * from (values
  ('98000000-0000-4000-8000-000000000091'::uuid,'administrator'),
  ('98000000-0000-4000-8000-000000000092'::uuid,'unconfirmed'),
  ('98000000-0000-4000-8000-000000000093'::uuid,'anonymous Auth'),
  ('98000000-0000-4000-8000-000000000094'::uuid,'banned'),
  ('98000000-0000-4000-8000-000000000095'::uuid,'deleted'),
  ('98000000-0000-4000-8000-000000000099'::uuid,'missing profile'),
  ('98000000-0000-4000-8000-000000000999'::uuid,'missing Auth'),
  (null::uuid,'missing identity')) v(actor,label)
 loop
  perform pg_temp.identity(item.actor);
  return next throws_ok($q$select pg_temp.submit('98000000-0000-4000-8200-000000000099')$q$,
    '42501','inquiry_sender_required',item.label||' cannot create');
  return next throws_ok($q$select public.get_inquiry_submission_receipt('98000000-0000-4000-8200-000000000001')$q$,
    '42501','inquiry_sender_required',item.label||' cannot recover');
 end loop;
end;$$;
set local role authenticated;
select * from pg_temp.denied_senders();
reset role;
set local role anon;
select throws_ok($q$select pg_temp.submit('98000000-0000-4000-8200-000000000099')$q$,'42501',null,'anonymous API role cannot create');
select throws_ok($q$select public.get_inquiry_submission_receipt('98000000-0000-4000-8200-000000000001')$q$,'42501',null,'anonymous API role cannot recover');
reset role;

update public.provider_profiles set accept_new_inquiries=false where id='98000000-0000-4000-8100-000000000011';
set local role authenticated;
select pg_temp.identity('98000000-0000-4000-8000-000000000001');
select is((pg_temp.submit('98000000-0000-4000-8200-000000000001')->>'created')::boolean,false,'existing submission recovers after inquiries pause');
select throws_ok($q$select pg_temp.submit('98000000-0000-4000-8200-000000000099')$q$,'42501','provider_not_available','paused provider denies genuinely new inquiry');
reset role;
update public.provider_profiles set status='inactive' where id='98000000-0000-4000-8100-000000000011';
set local role authenticated;
select pg_temp.identity('98000000-0000-4000-8000-000000000001');
select is(public.get_inquiry_submission_receipt('98000000-0000-4000-8200-000000000001')->>'contact_request_id',
 current_setting('inquiry.first')::jsonb->>'contact_request_id','receipt lookup survives unlisting');
select is((pg_temp.submit('98000000-0000-4000-8200-000000000001')->>'created')::boolean,false,'identical replay survives unlisting');
reset role;

select throws_ok($q$update public.contact_requests set submission_id=gen_random_uuid()
 where id=(current_setting('inquiry.first')::jsonb->>'contact_request_id')::uuid$q$,
 '42501','inquiry_submission_identity_immutable','even trusted updates cannot replace a committed key');
select throws_ok($q$update public.contact_requests set submission_fingerprint=repeat('0',64)
 where id=(current_setting('inquiry.first')::jsonb->>'contact_request_id')::uuid$q$,
 '42501','inquiry_submission_identity_immutable','original payload binding is immutable');
delete from auth.users where id='98000000-0000-4000-8000-000000000002';
select ok((select sender_user_id is null from public.contact_requests where submission_id='98000000-0000-4000-8200-000000000001'
 and id<>(current_setting('inquiry.first')::jsonb->>'contact_request_id')::uuid),'account deletion preserves anonymized inquiry history without breaking constraints');
select * from finish();
rollback;
