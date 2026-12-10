-- Disposable database only; every fixture and policy/history change rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select no_plan();
insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data) values
 ('b7400000-0000-4000-8000-000000000001','location-user@example.invalid',now(),'{}'),
 ('b7400000-0000-4000-8000-000000000002','location-missing@example.invalid',now(),'{}');
delete from public.profiles where id='b7400000-0000-4000-8000-000000000002';
create function pg_temp.server() returns void language plpgsql as $$begin
 perform set_config('request.jwt.claims','{"role":"service_role"}',true);
 perform set_config('request.jwt.claim.role','service_role',true);perform set_config('request.jwt.claim.sub','',true);
end;$$;
create function pg_temp.usage(action text) returns bigint language sql security definer as $$
 select count(*) from app_private.abuse_quota_operations where action=$1;
$$;
select ok((select bool_and(not has_function_privilege(role,p.oid,'EXECUTE')) from pg_proc p
 cross join unnest(array['anon','authenticated']) role where p.pronamespace='public'::regnamespace
 and p.proname in ('admit_location_search','admit_location_request','admit_geocoder_call')),'all location admissions deny direct browser roles');
select is((select allowance from app_private.abuse_quota_rules where action='geocoder_call' and window_seconds=1),4::bigint,'upstream burst cap stays below selected provider per-second limit');
select is((select allowance from app_private.abuse_quota_rules where action='geocoder_call' and window_seconds=60),20::bigint,'upstream minute cap retained');
select is((select allowance from app_private.abuse_quota_rules where action='geocoder_call' and window_seconds=86400),1000::bigint,'upstream daily cap retained');
set local role anon;
select throws_ok($q$select public.admit_location_search(repeat('a',64))$q$,'42501',null,'anonymous cannot allocate trusted location-search permits');
select throws_ok($q$select public.admit_location_request(repeat('a',64),null)$q$,'42501',null,'anonymous cannot allocate location API permits');
select throws_ok($q$select public.admit_geocoder_call()$q$,'42501',null,'anonymous cannot allocate upstream permits');
reset role;
set local role authenticated;
select throws_ok($q$select public.admit_geocoder_call()$q$,'42501',null,'authenticated role cannot impersonate trusted upstream worker');
reset role;
set local role service_role;
select pg_temp.server();
select throws_ok($q$select public.admit_location_request('203.0.113.1',null)$q$,'22023','invalid_network_identity','raw IP addresses are never accepted as network ledger subjects');
select throws_ok($q$select public.admit_location_request(repeat('a',64),'b7400000-0000-4000-8000-000000000002')$q$,
 '42501','abuse_account_required','missing profile cannot be supplied as an account budget');
select is(pg_temp.usage('location_request'),0::bigint,'invalid identities have no admissions');
do $$begin for n in 1..60 loop
 if not (public.admit_location_request(repeat('a',64),null)->>'allowed')::boolean then raise exception 'unexpected denial'; end if;
end loop;end;$$;
select is(public.admit_location_request(repeat('a',64),null)->>'allowed','false','61st same-network request is denied');
select cmp_ok((public.admit_location_request(repeat('a',64),null)->>'retry_after_seconds')::integer,'>',0,'denial has bounded retry guidance');
select is(pg_temp.usage('location_request'),60::bigint,'denied requests create no operation rows');
select is(public.admit_location_request(repeat('b',64),'b7400000-0000-4000-8000-000000000001')->>'allowed','true','verified account admission is supported on another network');
reset role;
select is((select count(*) from app_private.abuse_quota_events where action='location_request' and scope='account'),1::bigint,'account scope is added to the trusted request');
select is((select count(distinct fingerprint) from app_private.abuse_quota_operations where action='location_request' and namespace_subject=repeat('a',64)),1::bigint,'same network admissions contain no location-dependent fingerprint');
delete from app_private.abuse_quota_operations where action='location_request';
set local role service_role;
do $$begin for n in 1..60 loop
 if not (public.admit_location_request(md5(n::text)||md5(n::text),'b7400000-0000-4000-8000-000000000001')->>'allowed')::boolean then raise exception 'unexpected account denial'; end if;
end loop;end;$$;
select is(public.admit_location_request(repeat('f',64),'b7400000-0000-4000-8000-000000000001')->>'allowed','false','account budget holds even when network subject changes');
reset role;
delete from app_private.abuse_quota_operations where action='location_request';
select app_private.configure_abuse_quota_allowance('location_request','global','count',60,2,
 (select revision from app_private.abuse_quota_rules where action='location_request' and scope='global' and window_seconds=60),
 'rollback-only location global fixture');
set local role service_role;
select is(public.admit_location_request(repeat('c',64),null)->>'allowed','true','anonymous path first global permit');
select is(public.admit_location_request(repeat('d',64),'b7400000-0000-4000-8000-000000000001')->>'allowed','true','signed-in path shares global permit pool');
select is(public.admit_location_request(repeat('e',64),null)->>'allowed','false','new network cannot bypass exhausted global pool');
select is(pg_temp.usage('geocoder_call'),0::bigint,'request admission alone never authorizes an upstream side effect');
do $$begin for n in 1..60 loop
 if not (public.admit_location_search(repeat('a',64))->>'allowed')::boolean then raise exception 'unexpected search denial'; end if;
end loop;end;$$;
select is(public.admit_location_search(repeat('a',64))->>'allowed','false','location-filtered searches have their own network cap');
select is(public.admit_location_search(repeat('b',64))->>'allowed','true','another network can use remaining search capacity');
select is(pg_temp.usage('location_search'),61::bigint,'each actual search admission uses a fresh server operation');
do $$begin for n in 1..4 loop
 if not (public.admit_geocoder_call()->>'allowed')::boolean then raise exception 'unexpected upstream denial'; end if;
end loop;end;$$;
select is(public.admit_geocoder_call()->>'allowed','false','fifth upstream request in a rolling second is denied');
select is(pg_temp.usage('geocoder_call'),4::bigint,'blocked upstream work adds no cost');
reset role;
update app_private.abuse_quota_events set admitted_at=clock_timestamp()-interval '2 seconds' where action='geocoder_call';
set local role service_role;
select is(public.admit_geocoder_call()->>'allowed','true','legitimate upstream retry succeeds after burst window clears');
reset role;
select is((select count(distinct operation_id) from app_private.abuse_quota_operations where action='geocoder_call'),5::bigint,'same caller cannot replay a permit for free external requests');
select ok((select bool_and(namespace_subject='application') and count(distinct fingerprint)=1
 from app_private.abuse_quota_operations where action='geocoder_call'),'upstream ledger stores only application usage, no locations');
select * from finish();
rollback;

