-- Synthetic sessions only. Never run against hosted accounts.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select no_plan();

insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data)
values ('a6200000-0000-4000-8000-000000000001','mfa@example.invalid',now(),'{}');
update public.profiles set role='admin' where id='a6200000-0000-4000-8000-000000000001';
insert into auth.mfa_factors(id,user_id,factor_type,status,created_at,updated_at)
values ('a6200000-0000-4000-8000-000000000002','a6200000-0000-4000-8000-000000000001','totp','verified',now(),now());
insert into auth.sessions(id,user_id,factor_id,aal)
values ('a6200000-0000-4000-8000-000000000003','a6200000-0000-4000-8000-000000000001','a6200000-0000-4000-8000-000000000002','aal2');
insert into public.categories(id,name,slug,is_active)
values ('a6200000-0000-4000-8000-000000000004','MFA private','mfa-private',false);

select ok(not has_function_privilege('anon','public.admin_session_verified()','execute'),'no anonymous MFA lookup');
select is((select count(*)::integer from pg_policies where policyname='administrator_requires_mfa'
  and permissive='RESTRICTIVE' and cmd='ALL'),13,'all reviewed admin tables including Storage have an MFA restriction');
select is((select count(*)::integer from pg_proc p where p.pronamespace='public'::regnamespace
 and p.prosecdef and p.prosrc like '%administrator_mfa_required%'),13,'all reviewed administrator definer RPCs check MFA');

set local role authenticated;
select set_config('request.jwt.claims','{"role":"authenticated","sub":"a6200000-0000-4000-8000-000000000001","aal":"aal1","session_id":"a6200000-0000-4000-8000-000000000003","user_metadata":{"aal":"aal2"}}',true);
select ok(not public.admin_session_verified(),'old password-only token cannot use an upgraded session');
select is((select role::text from public.profiles where id=auth.uid()),'admin','own profile still available for enrollment');
select is((select count(*)::integer from public.categories where slug='mfa-private'),0,'inactive lookup hidden');
select throws_ok($$insert into public.categories(name,slug) values ('Blocked','mfa-blocked')$$,'42501',null,'password-only admin cannot insert');
select throws_ok($$select public.get_admin_platform_growth_counts()$$,'42501','administrator_mfa_required','growth unavailable');
select throws_ok($$select public.get_admin_platform_feedback(null,null,1)$$,'42501','administrator_mfa_required','feedback unavailable');
select throws_ok($$select public.review_provider_listing(null,1,'approve')$$,'42501','administrator_mfa_required','listing review unavailable');
select throws_ok($$select public.pause_inquiry_email_dispatch(1)$$,'42501','administrator_mfa_required','dispatch controls unavailable');

select set_config('request.jwt.claims','{"role":"authenticated","sub":"a6200000-0000-4000-8000-000000000001","aal":"aal2"}',true);
select ok(not public.admin_session_verified(),'missing session denied');
select set_config('request.jwt.claims','{"role":"authenticated","sub":"a6200000-0000-4000-8000-000000000001","aal":"aal2","session_id":"a6200000-0000-4000-8000-000000000003"}',true);
select ok(public.admin_session_verified(),'current verified administrator accepted');
select is((select count(*)::integer from public.categories where slug='mfa-private'),1,'inactive lookup visible after MFA');
select lives_ok($$select public.get_admin_platform_growth_counts()$$,'verified administrator can read dashboard');
reset role;
update auth.mfa_factors set status='unverified' where id='a6200000-0000-4000-8000-000000000002';
set local role authenticated;
select ok(not public.admin_session_verified(),'unverified factor denied');
reset role;
update auth.mfa_factors set status='verified' where id='a6200000-0000-4000-8000-000000000002';
update auth.users set banned_until=now()+interval '1 day' where id='a6200000-0000-4000-8000-000000000001';
set local role authenticated;
select ok(not public.admin_session_verified(),'banned account denied');
reset role;
update auth.users set banned_until=null where id='a6200000-0000-4000-8000-000000000001';
delete from auth.sessions where id='a6200000-0000-4000-8000-000000000003';
set local role authenticated;
select ok(not public.admin_session_verified(),'signed-out session denied even with a previously valid token');
select throws_ok($$select public.get_admin_platform_growth_counts()$$,'42501','administrator_mfa_required','signed-out session cannot call definer RPC');
reset role;
select * from finish();
rollback;
