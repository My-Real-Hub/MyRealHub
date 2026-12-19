begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select no_plan();
create function pg_temp.id(n integer) returns uuid language sql immutable as $$
 select ('b9900000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid;
$$;
insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data)
 select pg_temp.id(n),'history-'||n||'@example.invalid',case when n=6 then null else now() end,
 case when n=3 then '{"role":"provider"}'::jsonb else '{}'::jsonb end from generate_series(1,6) n;
update public.profiles set role='admin' where id=pg_temp.id(4);
-- Synthetic verified session for this administrator only. Rolled back with the fixture.
insert into auth.mfa_factors(id,user_id,factor_type,status,created_at,updated_at)
 values(pg_temp.id(4),pg_temp.id(4),'totp','verified',now(),now());
insert into auth.sessions(id,user_id,factor_id,aal) values(pg_temp.id(4),pg_temp.id(4),pg_temp.id(4),'aal2');
delete from public.profiles where id=pg_temp.id(5);
insert into public.platform_feedback(id,type,title,description,reporter_user_id,reporter_email_snapshot,internal_notes,created_at)
 select pg_temp.id(100+n),'bug','My report '||n,repeat('description ',30),pg_temp.id(1),
 'PRIVATE SNAPSHOT','PRIVATE ADMIN NOTE',now()-n*interval '1 minute' from generate_series(1,45) n;
insert into public.platform_feedback(id,type,title,description,reporter_user_id,internal_notes)
 select pg_temp.id(200+n),'suggestion','Other owner','Only this account',pg_temp.id(n),'PRIVATE OTHER NOTE'
 from generate_series(2,4) n;
create function pg_temp.actor(n integer) returns void language plpgsql as $$begin
 perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',pg_temp.id(n),'session_id',pg_temp.id(n),'aal',case when pg_temp.id(n)=pg_temp.id(4) then 'aal2' else 'aal1' end)::text,true);
 perform set_config('request.jwt.claim.role','authenticated',true);perform set_config('request.jwt.claim.sub',pg_temp.id(n)::text,true);
end;$$;
set local role anon;
select throws_ok($q$select public.get_my_platform_feedback()$q$,'42501',null,'anonymous list denied');
select throws_ok($q$select public.get_my_platform_feedback_entry(pg_temp.id(101))$q$,'42501',null,'anonymous detail denied');
set local role service_role;
select throws_ok($q$select public.get_my_platform_feedback()$q$,'42501',null,'service role cannot stand in for a sender');
set local role authenticated;
select pg_temp.actor(5);
select throws_ok($q$select public.get_my_platform_feedback()$q$,'42501','abuse_account_required','missing profile denied');
select pg_temp.actor(6);
select throws_ok($q$select public.get_my_platform_feedback_entry(pg_temp.id(101))$q$,'42501','abuse_account_required','unconfirmed account denied');
select pg_temp.actor(1);
select is((public.get_my_platform_feedback()->>'total_count')::integer,45,'only own total is returned');
select is(jsonb_array_length(public.get_my_platform_feedback()->'items'),20,'first page is bounded to twenty');
select is(public.get_my_platform_feedback()->'items'->0->>'id',pg_temp.id(101)::text,'newest report comes first');
select is(public.get_my_platform_feedback(2)->'items'->0->>'id',pg_temp.id(121)::text,'second page reaches older reports');
select is(jsonb_array_length(public.get_my_platform_feedback(3)->'items'),5,'last page preserves remaining reports');
select is((public.get_my_platform_feedback(1000000)->>'page')::integer,3,'out-of-range page clamps to available own history');
select ok(not (public.get_my_platform_feedback()::text like '%PRIVATE%'),'list excludes administrator notes and snapshots');
select ok(not (public.get_my_platform_feedback()::text like '%internal_notes%'),'no private note key in list');
select ok(not (public.get_my_platform_feedback_entry(pg_temp.id(101))::text like '%PRIVATE%'),'detail excludes administrator notes and snapshots');
select is(public.get_my_platform_feedback_entry(pg_temp.id(202)),null::jsonb,'other account detail indistinguishable from missing');
select is(public.get_my_platform_feedback_entry(pg_temp.id(999)),null::jsonb,'missing report returns no content');
select throws_ok($q$select public.get_my_platform_feedback(0)$q$,'22023','invalid_feedback_page','zero page rejected');
select throws_ok($q$select public.get_my_platform_feedback(null)$q$,'22023','invalid_feedback_page','null page rejected');
select throws_ok($q$select public.get_my_platform_feedback(1000001)$q$,'22023','invalid_feedback_page','unbounded page rejected');
select throws_ok($q$select public.get_my_platform_feedback_entry(null)$q$,'22023','invalid_feedback_id','null ID rejected');
select throws_ok($q$select internal_notes from public.platform_feedback$q$,'42501',null,'raw administrator fields remain inaccessible');
select throws_ok($q$select public.update_platform_feedback(pg_temp.id(101),'reviewing','FORGED')$q$,'42501',null,'sender cannot change moderation status');
select pg_temp.actor(2);
select is((public.get_my_platform_feedback()->>'total_count')::integer,1,'second user sees only its own report');
select is(public.get_my_platform_feedback_entry(pg_temp.id(101)),null::jsonb,'first owner detail denied to second user');
select pg_temp.actor(3);
select is((public.get_my_platform_feedback()->>'total_count')::integer,1,'provider can view own sent feedback');
select pg_temp.actor(4);
select is((public.get_my_platform_feedback()->>'total_count')::integer,1,'administrator My feedback is still owner-scoped');
select lives_ok($q$select public.update_platform_feedback(pg_temp.id(101),'reviewing','PRIVATE NEW NOTE')$q$,'administrator can update moderation status');
select pg_temp.actor(1);
select is(public.get_my_platform_feedback_entry(pg_temp.id(101))->>'status','reviewing','sender sees updated status');
select ok(not (public.get_my_platform_feedback_entry(pg_temp.id(101))::text like '%PRIVATE%'),'updated internal note stays private');
reset role;
select is((select count(*) from app_private.abuse_quota_operations),0::bigint,'history reads do not create write admissions');
select * from finish();
rollback;
