begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select no_plan();
create function pg_temp.id(n integer) returns uuid language sql immutable as $$
 select ('e1830000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid;
$$;
create function pg_temp.actor(n integer) returns void language plpgsql as $$begin
 perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',pg_temp.id(n))::text,true);
 perform set_config('request.jwt.claim.sub',pg_temp.id(n)::text,true);
 perform set_config('request.jwt.claim.role','authenticated',true);
end;$$;
insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data)
 select pg_temp.id(n),'inbox-read-'||n||'@example.invalid',case when n=6 then null else now() end,
 case when n in(3,8) then '{"role":"provider"}'::jsonb else '{}'::jsonb end from generate_series(1,8) n;
update public.profiles set role='admin' where id=pg_temp.id(4);
delete from public.profiles where id=pg_temp.id(5);
update auth.users set banned_until=now()+interval '1 day' where id=pg_temp.id(7);
insert into public.provider_profiles(id,user_id,business_name,slug,status)
 values(pg_temp.id(201),pg_temp.id(3),'Read provider','read-provider','active'),
 (pg_temp.id(202),pg_temp.id(8),'Other provider','other-read-provider','active');
insert into public.contact_requests(id,provider_profile_id,sender_user_id,sender_name,sender_email,subject,message,created_at)
 select pg_temp.id(10000+n),pg_temp.id(201),pg_temp.id(1),'Customer','customer@example.invalid',
 'Read inquiry '||n,'Initial inquiry',now()-n*interval '1 minute' from generate_series(1,130) n;
insert into public.contact_requests(id,provider_profile_id,sender_user_id,sender_name,sender_email,subject,message)
 values(pg_temp.id(301),pg_temp.id(202),pg_temp.id(2),'Other customer','other@example.invalid','Other','Other body');
update public.contact_requests set provider_last_read_at=null;
select set_config('r8.seen',(select max(last_message_at)::text from public.contact_requests where provider_profile_id=pg_temp.id(201)),true);

set local role anon;
select throws_ok($q$select public.mark_my_inbox_thread_read('provider',pg_temp.id(10001),now())$q$,'42501',null,'anonymous cannot mark history');
set local role service_role;
select throws_ok($q$select public.mark_my_inbox_thread_read('provider',pg_temp.id(10001),now())$q$,'42501',null,'service cannot impersonate an inbox actor');
set local role authenticated;
select pg_temp.actor(4);
select throws_ok($q$select public.mark_my_inbox_thread_read('consumer',pg_temp.id(10001),now())$q$,'42501',null,'administrator denied customer/provider read action');
select pg_temp.actor(5);
select throws_ok($q$select public.mark_my_inbox_thread_read('consumer',pg_temp.id(10001),now())$q$,'42501',null,'missing profile denied read action');
select pg_temp.actor(6);
select throws_ok($q$select public.mark_my_inbox_thread_read('consumer',pg_temp.id(10001),now())$q$,'42501',null,'unconfirmed account denied read action');
select pg_temp.actor(7);
select throws_ok($q$select public.mark_my_inbox_thread_read('consumer',pg_temp.id(10001),now())$q$,'42501',null,'banned account denied read action');
select pg_temp.actor(1);
select throws_ok($q$select public.mark_my_inbox_thread_read('provider',pg_temp.id(10001),now())$q$,'42501',null,'customer cannot use provider mode');
select is(public.mark_my_inbox_thread_read('consumer',pg_temp.id(301),now()),false,'unrelated request is unavailable');
select is(public.mark_my_inbox_thread_read('consumer',pg_temp.id(99999),now()),false,'missing request has same outcome');
select pg_temp.actor(3);
select throws_ok($q$select public.mark_my_inbox_thread_read('provider',pg_temp.id(10001),null)$q$,'22023',null,'snapshot time is required');
select throws_ok($q$select public.mark_my_inbox_thread_read('provider',pg_temp.id(10001),'infinity')$q$,'22023',null,'infinite marker rejected');
select throws_ok($q$select public.mark_my_inbox_thread_read('provider',pg_temp.id(10001),now()+interval '1 day')$q$,'22023',null,'marker cannot exceed known activity');
select ok(public.mark_my_inbox_thread_read('provider',pg_temp.id(10130),current_setting('r8.seen')::timestamptz),'old inquiry link marks its full provider group');
select is((public.get_my_inbox_thread('provider',pg_temp.id(10001))->'summary'->>'unread')::boolean,false,'group is no longer unread');
reset role;
select is((select count(*) from public.contact_requests where provider_profile_id=pg_temp.id(201) and provider_last_read_at>=last_message_at),130::bigint,'all 130 requests marked, beyond the old page limit');
select is((select count(*) from app_private.abuse_quota_operations where action='conversation_activity'),1::bigint,'one shared quota charge for one thread read');
select is((select provider_last_read_at from public.contact_requests where id=pg_temp.id(301)),null::timestamptz,'unrelated history remains unchanged');
set local role authenticated;
select pg_temp.actor(3);
select ok(public.mark_my_inbox_thread_read('provider',pg_temp.id(10001),current_setting('r8.seen')::timestamptz),'repeat marker succeeds without another charge');
reset role;
select is((select count(*) from app_private.abuse_quota_operations where action='conversation_activity'),1::bigint,'reopening already-read snapshot is quota neutral');
insert into public.contact_request_messages(contact_request_id,sender_user_id,sender_name_snapshot,body,created_at)
 values(pg_temp.id(10130),pg_temp.id(1),'Customer','New incoming message',current_setting('r8.seen')::timestamptz+interval '1 second');
select set_config('myrealhub.quota_change_reason','R8 isolated denial fixture',true);
update app_private.abuse_quota_rules set allowance=1 where action='conversation_activity' and scope='account' and window_seconds=60;
set local role authenticated;
select pg_temp.actor(3);
select ok(public.mark_my_inbox_thread_read('provider',pg_temp.id(10001),current_setting('r8.seen')::timestamptz),'old snapshot remains a safe no-op after a new message');
select is((public.get_my_inbox_thread('provider',pg_temp.id(10001))->'summary'->>'unread')::boolean,true,'incoming message after the snapshot stays unread');
select throws_ok($q$select public.mark_my_inbox_thread_read('provider',pg_temp.id(10001),current_setting('r8.seen')::timestamptz+interval '1 second')$q$,'PT429',null,'read action uses existing R7 limits');
select is((public.get_my_inbox_thread('provider',pg_temp.id(10001))->'summary'->>'unread')::boolean,true,'quota denial rolls back markers without hiding messages');
reset role;
select is((select count(*) from app_private.abuse_quota_operations where action='conversation_activity'),1::bigint,'denial creates no additional operation');
select is((select count(*) from app_private.inquiry_email_jobs),0::bigint,'read action never queues email');
select * from finish();
rollback;
