-- Disposable local database only; all reports, users and usage roll back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select no_plan();

insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data) values
 ('b9600000-0000-4000-8000-000000000001','url-a@example.invalid',now(),'{}'),
 ('b9600000-0000-4000-8000-000000000002','url-b@example.invalid',now(),'{}'),
 ('b9600000-0000-4000-8000-000000000003','url-admin@example.invalid',now(),'{}');
update public.profiles set role='admin' where id='b9600000-0000-4000-8000-000000000003';
-- Synthetic verified session for this administrator only. Rolled back with the fixture.
insert into auth.mfa_factors(id,user_id,factor_type,status,created_at,updated_at)
 values('b9600000-0000-4000-8000-000000000003','b9600000-0000-4000-8000-000000000003','totp','verified',now(),now());
insert into auth.sessions(id,user_id,factor_id,aal) values('b9600000-0000-4000-8000-000000000003','b9600000-0000-4000-8000-000000000003','b9600000-0000-4000-8000-000000000003','aal2');
create function pg_temp.id(n integer) returns uuid language sql immutable as $$
 select ('b9600000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid;
$$;
create function pg_temp.actor(n integer) returns void language plpgsql as $$begin
 perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',pg_temp.id(n),'session_id',pg_temp.id(n),'aal',case when pg_temp.id(n)='b9600000-0000-4000-8000-000000000003' then 'aal2' else 'aal1' end)::text,true);
 perform set_config('request.jwt.claim.role','authenticated',true);
 perform set_config('request.jwt.claim.sub',pg_temp.id(n)::text,true);
end;$$;
create function pg_temp.send(n integer,url text default null) returns jsonb language sql as $$
 select public.submit_platform_feedback_once(pg_temp.id(100+n),'bug','Same report','Same description',url);
$$;

select ok((select not attnotnull from pg_attribute where attrelid='public.platform_feedback'::regclass
 and attname='current_page_url'),'page URL column permits null');
select ok((select bool_and(not has_function_privilege(r,p.oid,'EXECUTE')) from pg_proc p
 cross join unnest(array['anon','authenticated','service_role']) r
 where p.pronamespace='app_private'::regnamespace and p.proname in
 ('normalize_feedback_page_url','guard_feedback_page_url','submit_platform_feedback_base')),
 'private normalizer, trigger and unmetered base stay closed to API roles');
select is(app_private.normalize_feedback_page_url(' HTTPS://WWW.MYREALHUB.CA/search?q=home#results '),
 'https://myrealhub.ca/search?q=home#results','exact aliases canonicalize to the production host');
select is(app_private.normalize_feedback_page_url('https://myrealhub.ca'),
 'https://myrealhub.ca/','bare host gains a root slash');
select is(app_private.normalize_feedback_page_url('https://myrealhub.ca?section=home'),
 'https://myrealhub.ca/?section=home','root query remains on the production host');
select is(app_private.normalize_feedback_page_url('https://myrealhub.ca#feedback'),
 'https://myrealhub.ca/#feedback','root fragment remains on the production host');

set local role anon;
select throws_ok($q$select pg_temp.send(1)$q$,'42501',null,'anonymous submission still denied');
set local role authenticated;
select pg_temp.actor(1);
select set_config('url.empty',pg_temp.send(1)->>'id',true);
select is(pg_temp.send(1,'')->>'id',current_setting('url.empty'),'blank retry recovers original null-URL report');
select is(pg_temp.send(1,'   ')->>'replayed','true','spaces and null share one receipt');
select throws_ok($q$select pg_temp.send(1,'https://myrealhub.ca/settings')$q$,
 'PT409','feedback_intent_conflict','same ID cannot silently change optional page URL');
select set_config('url.site',pg_temp.send(2,'https://myrealhub.ca/settings')->>'id',true);
select is(pg_temp.send(2,'HTTPS://WWW.MYREALHUB.CA/settings')->>'id',
 current_setting('url.site'),'same operation recognizes a canonical alias');
select throws_ok(format('select pg_temp.send(3,%L)',value),'23514','invalid_current_page_url',
 'reject untrusted URL: '||label) from (values
 ('https://outside.test','external host'),
 ('https://myrealhub.ca.outside.test','host suffix'),
 ('https://myrealhub.ca@outside.test','userinfo disguise'),
 ('https://user:password@myrealhub.ca','credentials'),
 ('http://myrealhub.ca','HTTP'),
 ('https://myrealhub.ca:443/search','port'),
 ('https://myrealhub.ca./search','trailing-dot host'),
 ('https://myrealhub%2eca/search','encoded host'),
 ('//myrealhub.ca/search','protocol relative'),
 ('/search','relative path'),
 ('javascript:alert(1)','executable scheme'),
 ('https://myrealhub.ca'||chr(92)||'@outside.test','backslash'),
 ('https://myrealhub.ca/search'||chr(10),'control character'),
 ('https://myrealhub.ca/a b','space'),
 ('https://myrealhub.ca/'||repeat('x',2048),'oversize')
) invalid(value,label);
select throws_ok($q$select pg_temp.send(3,'https://myrealhub.ca/settings')$q$,
 'PT429','abuse_quota_exceeded','fresh IDs still share the account quota');
select pg_temp.actor(2);
select set_config('url.tab_a',pg_temp.send(11)->>'id',true);
select isnt(pg_temp.send(12)->>'id',current_setting('url.tab_a'),
 'fresh independent submission IDs can create two identical reports');
select throws_ok($q$select pg_temp.send(13)$q$,'PT429','abuse_quota_exceeded',
 'fresh tabs cannot bypass the shared feedback allowance');
select pg_temp.actor(3);
select lives_ok($q$select public.submit_platform_feedback('suggestion','Legacy optional','No URL supplied')$q$,
 'legacy RPC also accepts an omitted optional URL');
select is((select current_page_url from public.get_admin_platform_feedback()
 where id=current_setting('url.empty')::uuid),null::text,'administrator queue returns a nullable URL');
reset role;
select is((select current_page_url from public.platform_feedback where id=current_setting('url.empty')::uuid),
 null::text,'omitted page URL stays null rather than an inferred source');
select is((select current_page_url from public.platform_feedback where id=current_setting('url.site')::uuid),
 'https://myrealhub.ca/settings','explicit page URL is stored');
select is((select count(*) from app_private.abuse_quota_operations where action='feedback_submit'
 and namespace_subject=pg_temp.id(1)::text),2::bigint,'retries and invalid URLs added no quota charges');
select throws_ok($q$insert into public.platform_feedback(type,title,description,current_page_url)
 values('bug','Owner guard','Direct insert','https://outside.test')$q$,
 '23514','invalid_current_page_url','table trigger guards even privileged direct inserts');
select throws_ok($q$update public.platform_feedback set current_page_url='https://outside.test'
 where id=current_setting('url.site')::uuid$q$,'23514','invalid_current_page_url','URL updates cannot introduce an external link');
select lives_ok($q$update public.platform_feedback set current_page_url=null
 where id=current_setting('url.site')::uuid$q$,'an explicit URL can be cleared');
select * from finish();
rollback;
