-- Isolated database only. All accounts, failures and confirmations roll back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select no_plan();

insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data) values
 ('95000000-0000-4000-8000-000000000001','sync-customer@example.invalid',now(),'{"role":"user","full_name":"Customer identity"}'),
 ('95000000-0000-4000-8000-000000000002','sync-provider@example.invalid',now(),'{"role":"provider","full_name":"Provider identity"}'),
 ('95000000-0000-4000-8000-000000000003','sync-admin@example.invalid',now(),'{}'),
 ('95000000-0000-4000-8000-000000000004','sync-missing@example.invalid',now(),'{}'),
 ('95000000-0000-4000-8000-000000000005','sync-unconfirmed@example.invalid',null,'{"role":"provider"}'),
 ('95000000-0000-4000-8000-000000000006','sync-inactive@example.invalid',now(),'{"role":"provider"}'),
 ('95000000-0000-4000-8000-000000000007','sync-anonymous@example.invalid',null,'{}'),
 ('95000000-0000-4000-8000-000000000008','sync-deleted@example.invalid',now(),'{}');
update public.profiles set role='admin' where id='95000000-0000-4000-8000-000000000003';
-- Synthetic verified session for this administrator only. Rolled back with the fixture.
insert into auth.mfa_factors(id,user_id,factor_type,status,created_at,updated_at)
 values('95000000-0000-4000-8000-000000000003','95000000-0000-4000-8000-000000000003','totp','verified',now(),now());
insert into auth.sessions(id,user_id,factor_id,aal) values('95000000-0000-4000-8000-000000000003','95000000-0000-4000-8000-000000000003','95000000-0000-4000-8000-000000000003','aal2');
delete from public.profiles where id='95000000-0000-4000-8000-000000000004';
update auth.users set is_anonymous=true where id='95000000-0000-4000-8000-000000000007';
update auth.users set deleted_at=now() where id='95000000-0000-4000-8000-000000000008';
insert into public.categories(id,name,slug,is_active) values
 ('95000000-0000-4000-8200-000000000001','Email synchronization','email-sync',true);
insert into public.languages(id,name,slug,is_active) values
 ('95000000-0000-4000-8200-000000000011','Sync English','sync-en',true);
insert into public.specialties(id,category_id,name,slug,is_active) values
 ('95000000-0000-4000-8200-000000000021','95000000-0000-4000-8200-000000000001','Email specialty','email-specialty',true);
insert into public.service_regions(id,province_code,name,slug,is_active,center_latitude,center_longitude) values
 ('95000000-0000-4000-8200-000000000031','ON','Sync region','sync-region',true,45,-75);
insert into public.provider_profiles(id,user_id,slug,display_name,business_name,bio,email,phone,status,approved_at,category_id,city,province_state,country) values
 ('95000000-0000-4000-8100-000000000002','95000000-0000-4000-8000-000000000002','sync-active','Public name','Public business','Approved biography','public-contact@example.invalid','555-0100','active',now(),'95000000-0000-4000-8200-000000000001','Ottawa','ON','Canada'),
 ('95000000-0000-4000-8100-000000000005','95000000-0000-4000-8000-000000000005','sync-draft','Draft name',null,null,'draft-contact@example.invalid',null,'draft',null,null,null,null,null),
 ('95000000-0000-4000-8100-000000000006','95000000-0000-4000-8000-000000000006','sync-inactive','Inactive name',null,null,'inactive-contact@example.invalid',null,'inactive',null,null,null,null,null);
insert into public.provider_languages values ('95000000-0000-4000-8100-000000000002','95000000-0000-4000-8200-000000000011');
insert into public.provider_specialties values ('95000000-0000-4000-8100-000000000002','95000000-0000-4000-8200-000000000021');
insert into public.provider_service_regions(provider_profile_id,service_region_id) values ('95000000-0000-4000-8100-000000000002','95000000-0000-4000-8200-000000000031');
-- Legacy assignment triggers demote an active listing when seeded directly.
-- Finish fixture publication only after its assignments have been installed.
update public.provider_profiles set status='active',approved_at=now() where id='95000000-0000-4000-8100-000000000002';
insert into public.provider_notification_preferences(provider_profile_id,notification_email) values
 ('95000000-0000-4000-8100-000000000002','private-notifications@example.invalid');
insert into public.provider_listing_changes(provider_profile_id,fields,language_ids,specialty_ids,region_ids,state,submitted_at)
 select p.id,public.provider_listing_public_fields(p)||'{"bio":"Other proposed biography"}',
 array['95000000-0000-4000-8200-000000000011']::uuid[],array['95000000-0000-4000-8200-000000000021']::uuid[],
 array['95000000-0000-4000-8200-000000000031']::uuid[],'pending_edit',now()
 from public.provider_profiles p where p.id='95000000-0000-4000-8100-000000000002';

create function pg_temp.snapshot() returns jsonb language sql as $$
 select jsonb_build_object('auth',(select to_jsonb(u) from auth.users u where u.id='95000000-0000-4000-8000-000000000002'),
 'profile',(select to_jsonb(p) from public.profiles p where p.id='95000000-0000-4000-8000-000000000002'),
 'listing',(select to_jsonb(p) from public.provider_profiles p where p.id='95000000-0000-4000-8100-000000000002'),
 'proposal',(select to_jsonb(c) from public.provider_listing_changes c where c.provider_profile_id='95000000-0000-4000-8100-000000000002'),
 'private',(select to_jsonb(n) from public.provider_notification_preferences n where n.provider_profile_id='95000000-0000-4000-8100-000000000002'));
$$;
select ok(not has_column_privilege('authenticated','public.profiles','email','UPDATE'),'clients cannot assign their account email');
select ok(not has_column_privilege('anon','public.profiles','email','UPDATE'),'anonymous clients cannot assign an email');
select ok((select bool_and(not has_function_privilege(r,f,'EXECUTE'))
 from unnest(array['anon','authenticated','service_role']) r
 cross join unnest(array['public.guard_profile_email_identity()','public.sync_confirmed_auth_email()']) f),'email trigger functions have no client or service RPC grants');
select ok((select bool_and(p.prosecdef and p.proowner='postgres'::regrole and p.proconfig=array['search_path=""'])
 from pg_proc p where p.oid in ('public.guard_profile_email_identity()'::regprocedure,'public.sync_confirmed_auth_email()'::regprocedure)),'email trigger functions have fixed authority and an empty search path');
select is((select email from public.profiles where id='95000000-0000-4000-8000-000000000005'),'sync-unconfirmed@example.invalid','signup profile creation remains compatible with unconfirmed accounts');
select is((select status::text from public.provider_profiles where id='95000000-0000-4000-8100-000000000002'),'active','fixture has a published listing with approved assignments before synchronization');

select set_config('sync.before',pg_temp.snapshot()::text,true);
update auth.users set email_change='pending-provider@example.invalid',email_change_confirm_status=1,
 raw_user_meta_data=raw_user_meta_data||'{"email":"forged@example.invalid","role":"admin"}'
 where id='95000000-0000-4000-8000-000000000002';
select is((select email from public.profiles where id='95000000-0000-4000-8000-000000000002'),'sync-provider@example.invalid','pending email_change and editable metadata are not verified identity');
select is((select settings_revision from public.profiles where id='95000000-0000-4000-8000-000000000002'),(current_setting('sync.before')::jsonb->'profile'->>'settings_revision')::bigint,'pending change does not invalidate personal forms');
select is((select to_jsonb(c) from public.provider_listing_changes c where c.provider_profile_id='95000000-0000-4000-8100-000000000002'),current_setting('sync.before')::jsonb->'proposal','pending confirmation does not disturb a listing review');
select is((select role::text from public.profiles where id='95000000-0000-4000-8000-000000000002'),'provider','editable Auth metadata cannot promote the application role');
select throws_ok($q$update public.profiles set email='pending-provider@example.invalid' where id='95000000-0000-4000-8000-000000000002'$q$,'42501','verified_auth_email_required','even a trusted write cannot make a pending address authoritative');

set local role authenticated;
select set_config('request.jwt.claim.sub','95000000-0000-4000-8000-000000000002',true);
select throws_ok($q$update public.profiles set email='forged@example.invalid' where id=auth.uid()$q$,'42501',null,'owner cannot bypass Auth with direct profile writes');
select throws_ok($q$update auth.users set email='forged@example.invalid' where id=auth.uid()$q$,'42501',null,'owner cannot write the Auth table');
select throws_ok($q$select public.sync_confirmed_auth_email()$q$,'42501',null,'internal synchronization is not an authenticated RPC');
reset role;

select set_config('sync.before',pg_temp.snapshot()::text,true);
update auth.users set email='verified-provider@example.invalid',email_change='',email_change_confirm_status=0
 where id='95000000-0000-4000-8000-000000000002';
select is((select email from public.profiles where id='95000000-0000-4000-8000-000000000002'),'verified-provider@example.invalid','final confirmed Auth email synchronizes automatically');
select is((select settings_revision from public.profiles where id='95000000-0000-4000-8000-000000000002'),(current_setting('sync.before')::jsonb->'profile'->>'settings_revision')::bigint+1,'confirmed change advances personal settings version once');
select is((select to_jsonb(p)-'email'-'settings_revision'-'updated_at' from public.profiles p where id='95000000-0000-4000-8000-000000000002'),(current_setting('sync.before')::jsonb->'profile')-'email'-'settings_revision'-'updated_at','email synchronization preserves account identity, role and other personal fields');
select is((select status::text from public.provider_profiles where id='95000000-0000-4000-8100-000000000002'),'active','approved provider stays active after a confirmed change');
select is((select email from public.provider_profiles where id='95000000-0000-4000-8100-000000000002'),'public-contact@example.invalid','published contact stays approved until moderation');
select is((select public.provider_listing_public_fields(p) from public.provider_profiles p where id='95000000-0000-4000-8100-000000000002'),public.provider_listing_public_fields(jsonb_populate_record(null::public.provider_profiles,current_setting('sync.before')::jsonb->'listing')),'all public listing fields remain unchanged');
select is((select approved_at from public.provider_profiles where id='95000000-0000-4000-8100-000000000002'),(current_setting('sync.before')::jsonb->'listing'->>'approved_at')::timestamptz,'publication approval is retained');
select is((select fields->>'email' from public.provider_listing_changes where provider_profile_id='95000000-0000-4000-8100-000000000002'),'verified-provider@example.invalid','new verified contact is staged privately');
select is((select fields->>'bio' from public.provider_listing_changes where provider_profile_id='95000000-0000-4000-8100-000000000002'),'Other proposed biography','unrelated proposed fields are retained');
select is((select to_jsonb(c)-'fields'-'state'-'submitted_at'-'rejection_reason'-'updated_at' from public.provider_listing_changes c where c.provider_profile_id='95000000-0000-4000-8100-000000000002'),(current_setting('sync.before')::jsonb->'proposal')-'fields'-'state'-'submitted_at'-'rejection_reason'-'updated_at','draft assignments and identity are retained');
select is((select state from public.provider_listing_changes where provider_profile_id='95000000-0000-4000-8100-000000000002'),'draft','changed review content requires owner resubmission');
select ok((select submitted_at is null from public.provider_listing_changes where provider_profile_id='95000000-0000-4000-8100-000000000002'),'prior review submission is cleared');
select is((select notification_email from public.provider_notification_preferences where provider_profile_id='95000000-0000-4000-8100-000000000002'),'private-notifications@example.invalid','independent private notification destination is preserved');

set local role authenticated;
select set_config('request.jwt.claim.sub','95000000-0000-4000-8000-000000000003',true);
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub','95000000-0000-4000-8000-000000000003','session_id','95000000-0000-4000-8000-000000000003','aal','aal2')::text,true);
select throws_ok($q$select public.review_provider_listing('95000000-0000-4000-8100-000000000002',(current_setting('sync.before')::jsonb->'listing'->>'revision')::bigint,'approve')$q$,'PT409','listing_conflict','administrator cannot approve content from before the email confirmation');
select set_config('request.jwt.claim.sub','95000000-0000-4000-8000-000000000002',true);
select set_config('request.jwt.claims','{"role":"authenticated","sub":"95000000-0000-4000-8000-000000000002","aal":"aal1"}',true);
select throws_ok($q$select public.save_account_profile((current_setting('sync.before')::jsonb->'profile'->>'settings_revision')::bigint,'{"full_name":"Stale personal name","phone":null,"bio":null,"avatar_path":null,"avatar_url":null}')$q$,'PT409','account_settings_changed','open personal form cannot overwrite a confirmed identity change');
select lives_ok($q$select public.save_provider_listing_details((select details_revision from public.provider_profiles where user_id=auth.uid()),(select fields from public.provider_listing_changes where provider_profile_id='95000000-0000-4000-8100-000000000002'),array['95000000-0000-4000-8200-000000000011']::uuid[],array['95000000-0000-4000-8200-000000000021']::uuid[],'submit')$q$,'owner can submit the merged verified contact for review');
select set_config('request.jwt.claim.sub','95000000-0000-4000-8000-000000000003',true);
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub','95000000-0000-4000-8000-000000000003','session_id','95000000-0000-4000-8000-000000000003','aal','aal2')::text,true);
select lives_ok($q$select public.review_provider_listing('95000000-0000-4000-8100-000000000002',(select revision from public.provider_profiles where id='95000000-0000-4000-8100-000000000002'),'approve')$q$,'authorized administrator can approve the new exact revision');
reset role;
select is((select email from public.provider_profiles where id='95000000-0000-4000-8100-000000000002'),'verified-provider@example.invalid','reviewed verified contact becomes public');
select is((select bio from public.provider_profiles where id='95000000-0000-4000-8100-000000000002'),'Other proposed biography','other reviewed edits are published together');

select set_config('sync.before',pg_temp.snapshot()::text,true);
update auth.users set email=email,email_confirmed_at=email_confirmed_at where id='95000000-0000-4000-8000-000000000002';
select is(pg_temp.snapshot(),current_setting('sync.before')::jsonb,'repeated canonical update is idempotent across profile and listing');
update auth.users set email='  VERIFIED-CUSTOMER@example.invalid  ' where id='95000000-0000-4000-8000-000000000001';
select is((select email from public.profiles where id='95000000-0000-4000-8000-000000000001'),'verified-customer@example.invalid','confirmed identity is normalized');
select is((select role::text from public.profiles where id='95000000-0000-4000-8000-000000000001'),'user','customer role is preserved');
update auth.users set email='verified-admin@example.invalid' where id='95000000-0000-4000-8000-000000000003';
select is((select email from public.profiles where id='95000000-0000-4000-8000-000000000003'),'verified-admin@example.invalid','administrator identity also follows verified Auth');
select is((select role::text from public.profiles where id='95000000-0000-4000-8000-000000000003'),'admin','administrator permissions remain intact');
update auth.users set email='verified-missing@example.invalid' where id='95000000-0000-4000-8000-000000000004';
select is((select count(*) from public.profiles where id='95000000-0000-4000-8000-000000000004'),0::bigint,'missing profile is not recreated or assigned privileges');
update auth.users set email='verified-later@example.invalid' where id='95000000-0000-4000-8000-000000000005';
select is((select email from public.profiles where id='95000000-0000-4000-8000-000000000005'),'sync-unconfirmed@example.invalid','unconfirmed Auth canonical write does not propagate');
select is((select email from public.provider_profiles where user_id='95000000-0000-4000-8000-000000000005'),'draft-contact@example.invalid','unconfirmed address does not enter a listing');
update auth.users set email_confirmed_at=now() where id='95000000-0000-4000-8000-000000000005';
select is((select email from public.profiles where id='95000000-0000-4000-8000-000000000005'),'verified-later@example.invalid','confirmation alone synchronizes the canonical email');
select is((select email from public.provider_profiles where user_id='95000000-0000-4000-8000-000000000005'),'verified-later@example.invalid','unpublished listing receives confirmed contact');
select is((select status::text from public.provider_profiles where user_id='95000000-0000-4000-8000-000000000005'),'draft','email confirmation does not publish a draft listing');
update auth.users set email='verified-inactive@example.invalid' where id='95000000-0000-4000-8000-000000000006';
select is((select email from public.provider_profiles where user_id='95000000-0000-4000-8000-000000000006'),'verified-inactive@example.invalid','inactive listing contact follows verified identity');
select is((select status::text from public.provider_profiles where user_id='95000000-0000-4000-8000-000000000006'),'inactive','email change cannot reactivate a listing');
update auth.users set email='anonymous-new@example.invalid',email_confirmed_at=now() where id='95000000-0000-4000-8000-000000000007';
select is((select email from public.profiles where id='95000000-0000-4000-8000-000000000007'),'sync-anonymous@example.invalid','anonymous identities cannot drive synchronization');
update auth.users set email='deleted-new@example.invalid' where id='95000000-0000-4000-8000-000000000008';
select is((select email from public.profiles where id='95000000-0000-4000-8000-000000000008'),'sync-deleted@example.invalid','deleted identities cannot drive synchronization');

-- A downstream failure must undo Auth, profile version, public listing and draft.
create function pg_temp.fail_email_proposal() returns trigger language plpgsql as $$
begin
 if new.fields->>'email'='rollback-email@example.invalid' then raise exception 'simulated_email_sync_failure'; end if;
 return new;
end;$$;
create trigger test_email_sync_failure before insert or update on public.provider_listing_changes
 for each row execute function pg_temp.fail_email_proposal();
select set_config('sync.before',pg_temp.snapshot()::text,true);
select throws_ok($q$update auth.users set email='rollback-email@example.invalid' where id='95000000-0000-4000-8000-000000000002'$q$,'P0001','simulated_email_sync_failure','downstream failure rejects the entire confirmed email update');
select is(pg_temp.snapshot(),current_setting('sync.before')::jsonb,'failed synchronization leaves no partially changed Auth, profile, listing or notification data');

select * from finish();
rollback;
