-- Both expansion and contracted isolated schemas. Every fixture/grant rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select no_plan();

select is(has_any_column_privilege('authenticated','public.contact_requests','INSERT'),
 not exists(select 1 from supabase_migrations.schema_migrations where version='20261204050000'),
 'actual INSERT privileges match the recorded expand/contract migration phase');
select is((select contract_applied_at is not null from app_private.inquiry_email_dispatch_control),
 exists(select 1 from supabase_migrations.schema_migrations where version='20261204050000'),
 'actual contract marker matches migration history');
select ok(not has_any_column_privilege('anon','public.contact_requests','INSERT'),'anonymous never has inquiry INSERT');

-- Rehearse the exact privilege closure from the reviewed deferred artifact,
-- without requiring the contract to be present in the expansion migration set.
revoke insert on public.contact_requests from public,anon,authenticated;
do $$declare c text;begin
 for c in select attname from pg_attribute where attrelid='public.contact_requests'::regclass and attnum>0 and not attisdropped loop
  execute format('revoke insert (%I) on public.contact_requests from public,anon,authenticated',c);
 end loop;
end;$$;
select app_private.record_inquiry_email_contract();
select ok(app_private.inquiry_email_contract_ready(),'contract keeps authorized RPC, required outbox trigger and no orphaned keyed jobs');
select ok(not has_table_privilege('authenticated','public.contact_requests','INSERT')
 and not has_any_column_privilege('authenticated','public.contact_requests','INSERT'),'table and column ordinary INSERT grants are closed');
select ok(has_table_privilege('service_role','public.contact_requests','INSERT'),'trusted service remains available for controlled server operations');
select set_config('contract.stamp',(select contract_applied_at::text from app_private.inquiry_email_dispatch_control),true);
select app_private.record_inquiry_email_contract();
select is((select contract_applied_at::text from app_private.inquiry_email_dispatch_control),
 current_setting('contract.stamp'),'repeated contract recording does not restart the historical-send settlement period');
select ok((select not enabled from app_private.inquiry_email_dispatch_control)
 and (select not active from cron.job where jobname='myrealhub-inquiry-email-dispatch'),'contract alone never activates scheduled sending');
select ok(has_function_privilege('authenticated','public.create_inquiry_submission(uuid,uuid,text,text,text,text,text)','EXECUTE')
 and has_function_privilege('authenticated','public.get_inquiry_submission_receipt(uuid)','EXECUTE'),'authenticated creation and receipt APIs remain granted');
select ok(not has_function_privilege('anon','public.create_inquiry_submission(uuid,uuid,text,text,text,text,text)','EXECUTE')
 and not has_function_privilege('anon','public.get_inquiry_submission_receipt(uuid)','EXECUTE'),'anonymous cannot call protected inquiry APIs');
select ok(not has_schema_privilege('authenticated','app_private','USAGE')
 and not has_schema_privilege('anon','app_private','USAGE'),'closing the old surface does not expose the outbox schema');

insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data) values
 ('b6000000-0000-4000-8000-000000000001','contract-customer@example.invalid',now(),'{}'),
 ('b6000000-0000-4000-8000-000000000002','contract-unconfirmed@example.invalid',null,'{}'),
 ('b6000000-0000-4000-8000-000000000011','contract-provider@example.invalid',now(),'{"role":"provider"}'),
 ('b6000000-0000-4000-8000-000000000091','contract-admin@example.invalid',now(),'{}'),
 ('b6000000-0000-4000-8000-000000000099','contract-missing@example.invalid',now(),'{}');
update public.profiles set role='admin' where id='b6000000-0000-4000-8000-000000000091';
delete from public.profiles where id='b6000000-0000-4000-8000-000000000099';
insert into public.provider_profiles(id,user_id,slug,status,display_name,contact_delivery_method) values
 ('b6000000-0000-4000-8100-000000000011','b6000000-0000-4000-8000-000000000011','contract-provider','active','Contract provider','email');
insert into public.provider_notification_preferences(provider_profile_id,notification_email) values
 ('b6000000-0000-4000-8100-000000000011','private-contract@example.invalid');
create function pg_temp.actor(id uuid) returns void language plpgsql as $$begin
 perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',id)::text,true);
 perform set_config('request.jwt.claim.role','authenticated',true);
 perform set_config('request.jwt.claim.sub',id::text,true);
end;$$;
create function pg_temp.submit() returns jsonb language sql as $$
 select public.create_inquiry_submission('b6000000-0000-4000-8200-000000000001','b6000000-0000-4000-8100-000000000011',
  ' Customer ','reply@example.invalid',' Contract inquiry ','Saved once after contract');
$$;
set local role authenticated;
select pg_temp.actor('b6000000-0000-4000-8000-000000000001');
select throws_ok($q$insert into public.contact_requests(provider_profile_id,sender_user_id,sender_name,sender_email,message)
 values('b6000000-0000-4000-8100-000000000011',auth.uid(),'Customer','reply@example.invalid','Old app path')$q$,
 '42501',null,'old immutable client cannot insert an unkeyed inquiry');
select is(pg_temp.submit()->>'created','true','authorized customer can use atomic API after contraction');
select is(pg_temp.submit()->>'created','false','repeated atomic API submission remains idempotent after contraction');
select is(public.get_inquiry_submission_receipt('b6000000-0000-4000-8200-000000000001')->>'created','false','sender can recover saved receipt after contraction');
select is((select sender_user_id from public.contact_requests where submission_id='b6000000-0000-4000-8200-000000000001'),auth.uid(),'atomic API binds canonical sender identity');
select is((select sender_name from public.contact_requests where submission_id='b6000000-0000-4000-8200-000000000001'),'Customer','normalization still applies after contraction');
select pg_temp.actor('b6000000-0000-4000-8000-000000000002');
select throws_ok($q$select pg_temp.submit()$q$,'42501',null,'unconfirmed account remains denied after contract');
select pg_temp.actor('b6000000-0000-4000-8000-000000000099');
select throws_ok($q$select pg_temp.submit()$q$,'42501',null,'missing profile remains denied after contract');
select pg_temp.actor('b6000000-0000-4000-8000-000000000091');
select throws_ok($q$select pg_temp.submit()$q$,'42501',null,'administrator cannot impersonate a customer after contract');
select pg_temp.actor('b6000000-0000-4000-8000-000000000011');
select throws_ok($q$select pg_temp.submit()$q$,'42501','provider_not_available','provider cannot inquire on its own listing');
reset role;
select is((select count(*) from public.contact_requests where submission_id='b6000000-0000-4000-8200-000000000001'),1::bigint,'one inquiry is saved');
select is((select count(*) from public.contact_request_messages where contact_request_id in
 (select id from public.contact_requests where submission_id='b6000000-0000-4000-8200-000000000001')),1::bigint,'one initial message is saved');
select is((select count(*) from app_private.inquiry_email_jobs where contact_request_id in
 (select id from public.contact_requests where submission_id='b6000000-0000-4000-8200-000000000001')),1::bigint,'one durable notification job is saved');
select ok(app_private.inquiry_email_contract_ready(),'denied callers and duplicate retries leave the final contract intact');
select finish();
rollback;
