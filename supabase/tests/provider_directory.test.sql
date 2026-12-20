-- Disposable database only. The same name on every row forces an ID tie-break.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();

create function pg_temp.directory_id(n integer) returns uuid language sql immutable as $$
  select ('d6300000-0000-4000-8000-' || lpad(n::text,12,'0'))::uuid;
$$;

insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data)
select pg_temp.directory_id(n),'directory-' || n || '@example.invalid',now(),'{"role":"provider"}'::jsonb
from generate_series(1,23) n;
insert into public.categories(id,name,slug,is_active)
values(pg_temp.directory_id(80),'Directory 63','directory-63',true);
insert into public.languages(id,name,slug,is_active)
values(pg_temp.directory_id(81),'Directory language','directory-language-63',true);
insert into public.specialties(id,category_id,name,slug,is_active)
values(pg_temp.directory_id(82),pg_temp.directory_id(80),'Directory specialty','directory-specialty-63',true);
insert into public.provider_profiles(id,user_id,category_id,business_name,slug,status)
select pg_temp.directory_id(100+n),pg_temp.directory_id(n),pg_temp.directory_id(80),
  'Directory tie','directory-63-' || n,
  'draft'::public.provider_profile_status
from generate_series(23,1,-1) n;
insert into public.provider_languages(provider_profile_id,language_id)
values(pg_temp.directory_id(121),pg_temp.directory_id(81));
insert into public.provider_specialties(provider_profile_id,specialty_id)
values(pg_temp.directory_id(121),pg_temp.directory_id(82)),
      (pg_temp.directory_id(122),pg_temp.directory_id(82));

-- Finish trusted fixture construction before publication. Assignment triggers
-- invalidate approval on active listings; provider 123 must remain a draft.
update public.provider_profiles set status='active',approved_at=now()
where id in (select pg_temp.directory_id(100+n) from generate_series(1,22) n);

select ok(not (select prosecdef from pg_proc
  where oid='public.search_provider_directory(integer,uuid,uuid,uuid,uuid[],text,uuid[],uuid[])'::regprocedure),
  'directory runs with caller privileges');

set local role anon;
select is((select count(*) from public.search_provider_directory(
  1,pg_temp.directory_id(80),null,null,null,null,'{}','{}')),20::bigint,'first page has 20 rows');
select is((select min(total_count) from public.search_provider_directory(
  1,pg_temp.directory_id(80),null,null,null,null,'{}','{}')),22::bigint,'active count spans both pages');
select results_eq(
  $$select id from public.search_provider_directory(2,pg_temp.directory_id(80),null,null,null,null,'{}','{}')$$,
  $$values (pg_temp.directory_id(121)),(pg_temp.directory_id(122))$$,
  'ID order is stable across the page boundary');
select results_eq(
  $$select id from public.search_provider_directory(1,pg_temp.directory_id(80),pg_temp.directory_id(81),
    pg_temp.directory_id(82),null,'TIE','{}','{}')$$,
  $$values (pg_temp.directory_id(121))$$, 'combined filters apply before the page limit');
select is((select count(*) from public.search_provider_directory(
  1,null,null,null,null,'no text match','{}',array[pg_temp.directory_id(82)])),2::bigint,
  'specialty keyword matches are included');
select is_empty($$select * from public.search_provider_directory(
  1,null,null,null,'{}',null,'{}','{}')$$,'empty region set does not widen a search');
select throws_ok($$select * from public.search_provider_directory(
  0,null,null,null,null,null,'{}','{}')$$,'22023','invalid_directory_page','invalid page rejected');

reset role;
select set_config('request.jwt.claim.sub',pg_temp.directory_id(23)::text,true);
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',pg_temp.directory_id(23))::text,true);
set local role authenticated;
select is((select count(*) from public.provider_profiles where id=pg_temp.directory_id(123)),1::bigint,
  'owner can read their draft directly');
select is_empty($$select * from public.search_provider_directory(
  2,pg_temp.directory_id(80),null,null,null,null,'{}','{}') where id=pg_temp.directory_id(123)$$,
  'even the owner cannot see their draft in the directory');
reset role;
select * from finish();
rollback;
