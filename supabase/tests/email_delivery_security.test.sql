-- Disposable database only. Everything, including test grants, is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select no_plan();
-- Exercise the independent delivery-field trigger even after the final
-- contract removes ordinary INSERT. This fixture-only grant is uncommitted and
-- rolls back with the suite. inquiry_contract.test.sql checks the real ACLs.
grant insert on public.contact_requests to authenticated;

insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data) values
 ('97000000-0000-4000-8000-000000000001','mail-customer@example.invalid',now(),'{"role":"user"}'),
 ('97000000-0000-4000-8000-000000000002','mail-unrelated@example.invalid',now(),'{"role":"user"}'),
 ('97000000-0000-4000-8000-000000000011','mail-provider-a@example.invalid',now(),'{"role":"provider"}'),
 ('97000000-0000-4000-8000-000000000012','mail-provider-b@example.invalid',now(),'{"role":"provider"}'),
 ('97000000-0000-4000-8000-000000000013','mail-provider-c@example.invalid',now(),'{"role":"provider"}'),
 ('97000000-0000-4000-8000-000000000091','mail-admin@example.invalid',now(),'{}'),
 ('97000000-0000-4000-8000-000000000099','mail-orphan@example.invalid',now(),'{}');
update public.profiles set role='admin' where id='97000000-0000-4000-8000-000000000091';
-- Synthetic verified session for the administrator. Rolled back with this test.
insert into auth.mfa_factors(id,user_id,factor_type,status,created_at,updated_at)
 values('97000000-0000-4000-8300-000000000091','97000000-0000-4000-8000-000000000091','totp','verified',now(),now());
insert into auth.sessions(id,user_id,factor_id,aal)
 values('97000000-0000-4000-8400-000000000091','97000000-0000-4000-8000-000000000091','97000000-0000-4000-8300-000000000091','aal2');
delete from public.profiles where id='97000000-0000-4000-8000-000000000099';
insert into public.provider_profiles(id,user_id,slug,status,display_name,contact_delivery_method,new_message_email_enabled) values
 ('97000000-0000-4000-8100-000000000011','97000000-0000-4000-8000-000000000011','mail-security-provider-a','active','A','email',false),
 ('97000000-0000-4000-8100-000000000012','97000000-0000-4000-8000-000000000012','mail-security-provider-b','active','B','in_app',true),
 ('97000000-0000-4000-8100-000000000013','97000000-0000-4000-8000-000000000013','mail-security-provider-c','active','C','in_app',false);
insert into public.provider_notification_preferences(provider_profile_id,notification_email) values
 ('97000000-0000-4000-8100-000000000011','private-mail-a@example.invalid'),
 ('97000000-0000-4000-8100-000000000012','private-mail-b@example.invalid'),
 ('97000000-0000-4000-8100-000000000013','private-mail-c@example.invalid');
insert into public.contact_requests(id,provider_profile_id,sender_user_id,sender_name,sender_email,message,delivery_method,email_delivery_status) values
 ('97000000-0000-4000-8200-000000000001','97000000-0000-4000-8100-000000000011','97000000-0000-4000-8000-000000000001','Customer','customer@example.invalid','Pending relay','email','pending'),
 ('97000000-0000-4000-8200-000000000002','97000000-0000-4000-8100-000000000012','97000000-0000-4000-8000-000000000001','Customer','customer@example.invalid','Pending alert','in_app','pending'),
 ('97000000-0000-4000-8200-000000000003','97000000-0000-4000-8100-000000000013','97000000-0000-4000-8000-000000000001','Customer','customer@example.invalid','No alert','in_app','not_requested');

select ok(not has_function_privilege('anon','public.record_contact_request_email_delivery(uuid,public.contact_email_delivery_status,text)','EXECUTE'),'anonymous has no acknowledgement grant');
select ok(not has_function_privilege('authenticated','public.record_contact_request_email_delivery(uuid,public.contact_email_delivery_status,text)','EXECUTE'),'authenticated has no acknowledgement grant');
select ok(has_function_privilege('service_role','public.record_contact_request_email_delivery(uuid,public.contact_email_delivery_status,text)','EXECUTE'),'trusted service retains acknowledgement grant');
select ok(not (select prosecdef from pg_proc where oid='public.record_contact_request_email_delivery(uuid,public.contact_email_delivery_status,text)'::regprocedure),'acknowledgement does not elevate its caller');
select ok(not has_function_privilege('authenticated','public.guard_contact_request_email_delivery()','EXECUTE'),'internal trigger is not callable by clients');

set local role anon;
select throws_ok($q$select public.record_contact_request_email_delivery('97000000-0000-4000-8200-000000000001','sent')$q$,'42501',null,'anonymous cannot report delivery');
select throws_ok('select notification_email from public.provider_notification_preferences','42501',null,'anonymous cannot read notification addresses');
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','',true);
select throws_ok($q$select public.record_contact_request_email_delivery('97000000-0000-4000-8200-000000000001','sent')$q$,'42501',null,'missing identity cannot report delivery');
select set_config('request.jwt.claim.sub','97000000-0000-4000-8000-000000000001',true);
select throws_ok($q$select public.record_contact_request_email_delivery('97000000-0000-4000-8200-000000000001','sent')$q$,'42501',null,'conversation sender cannot report delivery');
select is((select count(*) from public.provider_notification_preferences),0::bigint,'customer cannot read private notification destinations');
select set_config('request.jwt.claims','{"role":"service_role"}',true);
select throws_ok($q$select public.record_contact_request_email_delivery('97000000-0000-4000-8200-000000000001','sent')$q$,'42501',null,'a forged role claim cannot bypass the database grant');
select set_config('request.jwt.claims','{"role":"authenticated","aal":"aal1"}',true);
select set_config('request.jwt.claim.sub','97000000-0000-4000-8000-000000000011',true);
select throws_ok($q$select public.record_contact_request_email_delivery('97000000-0000-4000-8200-000000000001','sent')$q$,'42501',null,'owning provider cannot report delivery');
select is((select count(*) from public.provider_notification_preferences),1::bigint,'provider sees only its own private address');
select set_config('request.jwt.claim.sub','97000000-0000-4000-8000-000000000091',true);
select is((select count(*) from public.provider_notification_preferences),0::bigint,'password-only administrator cannot read private notification destinations');
select set_config('request.jwt.claims','{"role":"authenticated","sub":"97000000-0000-4000-8000-000000000091","session_id":"97000000-0000-4000-8400-000000000091","aal":"aal2"}',true);
select throws_ok($q$select public.record_contact_request_email_delivery('97000000-0000-4000-8200-000000000001','sent')$q$,'42501',null,'administrator client cannot report delivery');
select is((select count(*) from public.provider_notification_preferences),3::bigint,'authorized administrator retains private-preference access');
select set_config('request.jwt.claims','{"role":"authenticated","aal":"aal1"}',true);
select set_config('request.jwt.claim.sub','97000000-0000-4000-8000-000000000099',true);
select throws_ok($q$select public.record_contact_request_email_delivery('97000000-0000-4000-8200-000000000001','sent')$q$,'42501',null,'missing-profile account cannot report delivery');
select is((select count(*) from public.provider_notification_preferences),0::bigint,'missing profile cannot read private destinations');
select set_config('request.jwt.claim.sub','97000000-0000-4000-8000-000000000002',true);
select throws_ok($q$select public.record_contact_request_email_delivery('97000000-0000-4000-8200-000000000001','failed')$q$,'42501',null,'unrelated account cannot modify delivery');
select is((select count(*) from public.provider_notification_preferences),0::bigint,'unrelated account cannot read private destinations');

select set_config('request.jwt.claim.sub','97000000-0000-4000-8000-000000000001',true);
select throws_ok($q$insert into public.contact_requests(provider_profile_id,sender_user_id,sender_name,sender_email,message,email_delivery_status) values('97000000-0000-4000-8100-000000000011',auth.uid(),'Customer','customer@example.invalid','Forged sent','sent')$q$,'42501','email_delivery_fields_server_only','INSERT cannot forge sent');
select throws_ok($q$insert into public.contact_requests(provider_profile_id,sender_user_id,sender_name,sender_email,message,email_delivery_status) values('97000000-0000-4000-8100-000000000011',auth.uid(),'Customer','customer@example.invalid','Forged failed','failed')$q$,'42501','email_delivery_fields_server_only','INSERT cannot forge failed');
select throws_ok($q$insert into public.contact_requests(provider_profile_id,sender_user_id,sender_name,sender_email,message,email_delivered_at) values('97000000-0000-4000-8100-000000000011',auth.uid(),'Customer','customer@example.invalid','Forged timestamp',now())$q$,'42501','email_delivery_fields_server_only','INSERT cannot forge acceptance time');
select throws_ok($q$insert into public.contact_requests(provider_profile_id,sender_user_id,sender_name,sender_email,message,email_delivery_error) values('97000000-0000-4000-8100-000000000011',auth.uid(),'Customer','customer@example.invalid','Forged error','private data')$q$,'42501','email_delivery_fields_server_only','INSERT cannot publish arbitrary delivery errors');

select lives_ok($q$insert into public.contact_requests(id,provider_profile_id,sender_user_id,sender_name,sender_email,message,delivery_method,email_delivery_status) values('97000000-0000-4000-8200-000000000004','97000000-0000-4000-8100-000000000011',auth.uid(),'Customer','customer@example.invalid','Current preferences win','in_app','not_requested')$q$,'old client defaults remain compatible with authoritative preferences');
select is((select delivery_method::text||':'||email_delivery_status::text from public.contact_requests where id='97000000-0000-4000-8200-000000000004'),'email:pending','database derives relay state instead of trusting old client data');
select lives_ok($q$insert into public.contact_requests(id,provider_profile_id,sender_user_id,sender_name,sender_email,message) values('97000000-0000-4000-8200-000000000005','97000000-0000-4000-8100-000000000012',auth.uid(),'Customer','customer@example.invalid','Derived alert')$q$,'client can omit all delivery metadata');
select is((select email_delivery_status::text from public.contact_requests where id='97000000-0000-4000-8200-000000000005'),'pending','in-app alerts derive pending state');
select lives_ok($q$insert into public.contact_requests(id,provider_profile_id,sender_user_id,sender_name,sender_email,message,email_delivery_status) values('97000000-0000-4000-8200-000000000006','97000000-0000-4000-8100-000000000013',auth.uid(),'Customer','customer@example.invalid','No alert','pending')$q$,'legacy pending input is normalized for disabled notifications');
select is((select email_delivery_status::text from public.contact_requests where id='97000000-0000-4000-8200-000000000006'),'not_requested','client cannot manufacture a notification request');
select throws_ok($q$update public.contact_requests set email_delivery_status='sent' where id='97000000-0000-4000-8200-000000000001'$q$,'42501',null,'ordinary direct result update remains denied');
reset role;

-- Prove the trigger also rejects result writes if a future grant/policy widens.
grant update(email_delivery_status) on public.contact_requests to authenticated;
create policy audit_email_update on public.contact_requests for update to authenticated using(sender_user_id=auth.uid()) with check(sender_user_id=auth.uid());
set local role authenticated;
select set_config('request.jwt.claim.sub','97000000-0000-4000-8000-000000000001',true);
select throws_ok($q$update public.contact_requests set email_delivery_status='sent' where id='97000000-0000-4000-8200-000000000001'$q$,'42501','email_delivery_fields_server_only','trigger prevents spoofing even with a broader table grant');
reset role;
drop policy audit_email_update on public.contact_requests;
revoke update(email_delivery_status) on public.contact_requests from authenticated;

set local role service_role;
select lives_ok($q$select public.record_contact_request_email_delivery('97000000-0000-4000-8200-000000000001','sent')$q$,'trusted service can acknowledge SMTP acceptance');
select is((select email_delivery_status::text from public.contact_requests where id='97000000-0000-4000-8200-000000000001'),'sent','trusted acknowledgement persists sent');
select ok((select email_delivered_at is not null and email_delivery_error is null from public.contact_requests where id='97000000-0000-4000-8200-000000000001'),'trusted acceptance supplies time without an error');
select set_config('audit.email_row_ctid',(select ctid::text from public.contact_requests where id='97000000-0000-4000-8200-000000000001'),true);
select lives_ok($q$select public.record_contact_request_email_delivery('97000000-0000-4000-8200-000000000001','sent')$q$,'repeated matching acknowledgement is safe');
select is((select ctid::text from public.contact_requests where id='97000000-0000-4000-8200-000000000001'),current_setting('audit.email_row_ctid'),'matching acknowledgement is read-only');
select throws_ok($q$select public.record_contact_request_email_delivery('97000000-0000-4000-8200-000000000001','failed')$q$,'PT409','email_delivery_already_recorded','conflicting result cannot replace accepted delivery');
select lives_ok($q$select public.record_contact_request_email_delivery('97000000-0000-4000-8200-000000000002','failed','SMTP private-mail-a@example.invalid password-canary')$q$,'trusted service can acknowledge a failed send');
select is((select email_delivery_error from public.contact_requests where id='97000000-0000-4000-8200-000000000002'),'Email delivery failed.','participant-visible error cannot contain raw SMTP data');
select ok((select email_delivered_at is null from public.contact_requests where id='97000000-0000-4000-8200-000000000002'),'failed send has no acceptance time');
select throws_ok($q$select public.record_contact_request_email_delivery('97000000-0000-4000-8200-000000000003','sent')$q$,'22023','email_delivery_not_requested','unrequested mail cannot be marked sent');
select throws_ok($q$select public.record_contact_request_email_delivery('97000000-0000-4000-8200-000000000004','pending')$q$,'22023','invalid_email_delivery_status','acknowledgement cannot reset pending state');
select throws_ok($q$select public.record_contact_request_email_delivery('97000000-0000-4000-8200-000000000004',null)$q$,'22023','invalid_email_delivery_status','null acknowledgement is rejected');
select throws_ok($q$select public.record_contact_request_email_delivery('97000000-0000-4000-8200-000000000999','sent')$q$,'22023','contact_request_not_found','nonexistent target is rejected');
reset role;

select * from finish();
rollback;
