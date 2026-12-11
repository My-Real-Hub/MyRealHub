begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select no_plan();
create function pg_temp.id(n integer) returns uuid language sql immutable as $$
 select ('e1800000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid;
$$;
create function pg_temp.actor(n integer) returns void language plpgsql as $$begin
 perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',pg_temp.id(n))::text,true);
 perform set_config('request.jwt.claim.sub',pg_temp.id(n)::text,true);
 perform set_config('request.jwt.claim.role','authenticated',true);
end;$$;
insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data)
 select pg_temp.id(n),'inbox-'||n||'@example.invalid',case when n=7 then null else now() end,
 case when n in(3,4) then '{"role":"provider"}'::jsonb else '{}'::jsonb end
 from (select generate_series(1,8) n union all select generate_series(1001,1125)) s;
update public.profiles set role='admin' where id=pg_temp.id(5);
delete from public.profiles where id=pg_temp.id(6);
update auth.users set banned_until=now()+interval '1 day' where id=pg_temp.id(8);
insert into public.provider_profiles(id,user_id,business_name,display_name,slug,status)
 values(pg_temp.id(201),pg_temp.id(3),'Public Provider A','Provider A','inbox-provider-a','active'),
 (pg_temp.id(202),pg_temp.id(4),'Public Provider B','Provider B','inbox-provider-b','active');
insert into public.provider_notification_preferences(provider_profile_id,notification_email)
 values(pg_temp.id(201),'PRIVATE-NOTIFICATION@example.invalid');
insert into public.contact_requests(id,provider_profile_id,sender_user_id,sender_name,sender_email,subject,message,created_at)
 select pg_temp.id(10000+n),pg_temp.id(201),pg_temp.id(1),'Customer A','sender-a@example.invalid',
 'Inquiry '||n,'Initial '||n,now()-n*interval '1 minute' from generate_series(1,130) n;
insert into public.contact_requests(id,provider_profile_id,sender_user_id,sender_name,sender_email,subject,message,created_at)
 select pg_temp.id(20000+n),pg_temp.id(201),pg_temp.id(n),'Customer '||n,'sender-'||n||'@example.invalid',
 'Other inquiry '||n,'Other initial',now()-n*interval '1 second' from generate_series(1001,1125) n;
insert into public.contact_requests(id,provider_profile_id,sender_user_id,sender_name,sender_email,subject,message)
 values(pg_temp.id(301),pg_temp.id(202),pg_temp.id(2),'Customer B','b@example.invalid','PRIVATE UNRELATED','PRIVATE UNRELATED'),
 (pg_temp.id(302),pg_temp.id(202),pg_temp.id(3),'Provider as customer','provider-customer@example.invalid','Own customer activity','Own initial'),
 (pg_temp.id(303),pg_temp.id(201),null,'Legacy sender','Legacy@example.invalid','Legacy one','Legacy first'),
 (pg_temp.id(304),pg_temp.id(201),null,'Legacy sender',' legacy@example.invalid ','Legacy two','Legacy second');
insert into public.contact_request_messages(id,contact_request_id,sender_user_id,sender_name_snapshot,body,created_at)
 select pg_temp.id(40000+n),pg_temp.id(10130),pg_temp.id(1),'Customer A',
 case when n=1 then 'Buried 100%_needle' else 'Old body '||n end,'2026-01-01T12:00:00.123456Z'::timestamptz
 from generate_series(1,120) n;
update public.contact_requests r set last_message_at=(select max(m.created_at) from public.contact_request_messages m where m.contact_request_id=r.id);
create function pg_temp.markers() returns text language sql as $$
 select md5(string_agg(id::text||coalesce(provider_last_read_at::text,'')||coalesce(sender_last_read_at::text,''),',' order by id))
 from public.contact_requests;
$$;
select set_config('r8.markers',pg_temp.markers(),true);
create function pg_temp.message_ids(mode text,request_id uuid) returns setof uuid language plpgsql as $$
declare cursor_at timestamptz; cursor_id uuid; response jsonb; item jsonb; rounds integer:=0;
begin loop
 response:=public.get_my_inbox_thread(mode,request_id,cursor_at,cursor_id);
 for item in select value from jsonb_array_elements(response->'messages') loop return next (item->>'id')::uuid;end loop;
 exit when not (response->>'hasOlder')::boolean;
 cursor_at:=(response->'nextCursor'->>'createdAt')::timestamptz;cursor_id:=(response->'nextCursor'->>'id')::uuid;
 rounds:=rounds+1;if rounds>20 then raise exception 'cursor_did_not_advance';end if;
 end loop;end;$$;
select ok((select bool_and(not has_function_privilege(r,p.oid,'EXECUTE')) from pg_proc p
 cross join unnest(array['anon','authenticated','service_role']) r
 where p.pronamespace='app_private'::regnamespace and p.proname in('inbox_request_rows','inbox_thread_summaries')),'internal projections are not API endpoints');
set local role anon;
select throws_ok($q$select public.get_my_inbox_page('consumer')$q$,'42501',null,'anonymous inbox denied');
select throws_ok($q$select public.get_my_inbox_thread('consumer',pg_temp.id(10001))$q$,'42501',null,'anonymous thread denied');
set local role service_role;
select throws_ok($q$select public.get_my_inbox_page('consumer')$q$,'42501',null,'service cannot impersonate inbox owner');
select throws_ok($q$select public.get_my_inbox_thread('provider',pg_temp.id(10001))$q$,'42501',null,'service thread denied');
set local role authenticated;
select pg_temp.actor(6);
select throws_ok($q$select public.get_my_inbox_page('consumer')$q$,'42501','abuse_account_required','missing profile denied');
select pg_temp.actor(7);
select throws_ok($q$select public.get_my_inbox_thread('consumer',pg_temp.id(10001))$q$,'42501','abuse_account_required','unconfirmed denied');
select pg_temp.actor(8);
select throws_ok($q$select public.get_my_inbox_page('consumer')$q$,'42501','abuse_account_required','banned identity denied');
select pg_temp.actor(5);
select throws_ok($q$select public.get_my_inbox_page('consumer')$q$,'42501','insufficient_role','administrator is not an inbox participant');
select pg_temp.actor(1);
select throws_ok($q$select public.get_my_inbox_page('provider')$q$,'42501','insufficient_role','customer cannot select provider scope');
select is((public.get_my_inbox_page('consumer')->>'totalCount')::integer,130,'customer can reach all 130 inquiries');
select is(jsonb_array_length(public.get_my_inbox_page('consumer')->'items'),25,'customer page is bounded to 25');
select is(public.get_my_inbox_page('consumer')->'items'->0->>'id',pg_temp.id(10001)::text,'first page has newest request');
select is(jsonb_array_length(public.get_my_inbox_page('consumer',6)->'items'),5,'last page reaches requests beyond first 100');
select is(public.get_my_inbox_page('consumer',6)->'items'->4->>'id',pg_temp.id(10130)::text,'oldest inquiry remains reachable');
select is((public.get_my_inbox_page('consumer',1000000)->>'page')::integer,6,'page clamps to authorized available history');
select is((select count(distinct item->>'id') from generate_series(1,6) p
 cross join lateral jsonb_array_elements(public.get_my_inbox_page('consumer',p)->'items') item),130::bigint,'navigation has no duplicate/missing requests');
select is((public.get_my_inbox_page('consumer',1,'bUrIeD 100%_needle')->>'totalCount')::integer,1,'search reaches old message bodies case insensitively');
select is(public.get_my_inbox_page('consumer',1,'%_needle')->'items'->0->>'id',pg_temp.id(10130)::text,'search treats SQL wildcard characters literally');
select ok(not (public.get_my_inbox_page('consumer')::text like '%PRIVATE%'),'unrelated content and notification address are absent');
select is((public.get_my_inbox_page('consumer',1,'PRIVATE UNRELATED')->>'totalCount')::integer,0,'search cannot reveal unrelated private text');
select is(public.get_my_inbox_thread('consumer',pg_temp.id(301)),null::jsonb,'unrelated thread is indistinguishable from missing');
select is(public.get_my_inbox_thread('consumer',pg_temp.id(999)),null::jsonb,'missing thread returns no content');
select is(public.get_my_inbox_thread('consumer',pg_temp.id(10130))->'summary'->>'id',pg_temp.id(10130)::text,'old direct conversation link works outside list page');
select is(jsonb_array_length(public.get_my_inbox_thread('consumer',pg_temp.id(10130))->'messages'),50,'message page is bounded');
select ok((public.get_my_inbox_thread('consumer',pg_temp.id(10130))->>'hasOlder')::boolean,'older messages remain available');
select is((select count(*) from pg_temp.message_ids('consumer',pg_temp.id(10130))),121::bigint,'all 121 thread messages remain accessible');
select is((select count(distinct id) from pg_temp.message_ids('consumer',pg_temp.id(10130)) id),121::bigint,'timestamp ties do not duplicate or skip message cursors');
select throws_ok($q$select public.get_my_inbox_page('consumer',0)$q$,'22023','invalid_inbox_query','invalid page rejected');
select throws_ok($q$select public.get_my_inbox_page('consumer',1,repeat('x',201))$q$,'22023','invalid_inbox_query','oversized search rejected');
select throws_ok($q$select public.get_my_inbox_page('consumer',1,E'bad\nquery')$q$,'22023','invalid_inbox_query','control characters rejected');
select throws_ok($q$select public.get_my_inbox_thread('consumer',pg_temp.id(10130),now(),null)$q$,'22023','invalid_inbox_thread_query','partial cursor rejected');
select pg_temp.actor(3);
select is((public.get_my_inbox_page('provider')->>'totalCount')::integer,127,'provider counts visible groups across all requests');
select is(jsonb_array_length(public.get_my_inbox_page('provider',6)->'items'),2,'provider last page includes older groups');
select is((select count(distinct item->>'threadKey') from generate_series(1,6) p
 cross join lateral jsonb_array_elements(public.get_my_inbox_page('provider',p)->'items') item),127::bigint,'provider pages do not split or duplicate groups');
select is((public.get_my_inbox_thread('provider',pg_temp.id(10130))->'summary'->>'requestCount')::integer,130,'group includes all requests even beyond the first 100');
select is((public.get_my_inbox_page('provider',1,'Buried 100%_needle')->>'totalCount')::integer,1,'provider search finds a whole group through old message text');
select is((public.get_my_inbox_thread('provider',pg_temp.id(303))->'summary'->>'requestCount')::integer,2,'normalized legacy email grouping remains complete');
select ok(position('@' in (public.get_my_inbox_thread('provider',pg_temp.id(303))->'summary'->>'threadKey'))=0,'group key does not expose a legacy email');
select is(public.get_my_inbox_thread('provider',pg_temp.id(301)),null::jsonb,'provider cannot read another provider thread');
select is((public.get_my_inbox_page('consumer')->>'totalCount')::integer,1,'provider retains separate customer inbox access');
select set_config('r8.thread_key',public.get_my_inbox_thread('provider',pg_temp.id(10001))->'summary'->>'threadKey',true);
reset role;
select is(pg_temp.markers(),current_setting('r8.markers'),'history paging/search do not change read markers');
insert into public.contact_requests(id,provider_profile_id,sender_user_id,sender_name,sender_email,subject,message)
 values(pg_temp.id(50001),pg_temp.id(201),pg_temp.id(1),'Customer A','sender-a@example.invalid','New inquiry','New message');
insert into public.contact_request_messages(id,contact_request_id,sender_user_id,sender_name_snapshot,body)
 values(pg_temp.id(50002),pg_temp.id(10129),pg_temp.id(3),'Provider A','Incoming provider reply');
select set_config('r8.markers',pg_temp.markers(),true);
set local role authenticated;
select pg_temp.actor(3);
select is(public.get_my_inbox_thread('provider',pg_temp.id(10001))->'summary'->>'threadKey',current_setting('r8.thread_key'),'new activity does not change group identity');
select is((public.get_my_inbox_thread('provider',pg_temp.id(10130))->'summary'->>'requestCount')::integer,131,'old request link resolves complete current group');
select pg_temp.actor(1);
select is((public.get_my_inbox_page('consumer',1,'',true)->>'totalCount')::integer,1,'unread filter sees incoming reply across complete history');
select is((public.get_my_inbox_page('consumer',1,'',true)->>'unreadCount')::integer,1,'unread total covers full inbox');
select is((public.get_my_inbox_page('consumer',1,'',true)->>'totalConversations')::integer,131,'full total is independent of filtering');
reset role;
update public.provider_profiles set status='inactive',business_name='PRIVATE UNPUBLISHED NAME' where id=pg_temp.id(201);
set local role authenticated;
select pg_temp.actor(1);
select ok(not (public.get_my_inbox_page('consumer')::text like '%PRIVATE%'),'inactive listing private fields are not exposed through inbox');
select is(public.get_my_inbox_thread('consumer',pg_temp.id(10130))->'summary'->'participant'->'href','null'::jsonb,'inactive listing has no public-profile link');
select pg_temp.actor(3);
select lives_ok($q$select public.get_my_inbox_thread('provider',pg_temp.id(10130))$q$,'owner keeps history when their listing is inactive');
reset role;
select is((select count(*) from app_private.abuse_quota_operations),0::bigint,'history reads do not spend mutation quotas');
select is((select count(*) from app_private.conversation_write_receipts),0::bigint,'history reads create no send/status receipts');
select is((select count(*) from app_private.inquiry_email_jobs),0::bigint,'history reads create no notification jobs');
select is(pg_temp.markers(),current_setting('r8.markers'),'later history reads do not change read markers');
select * from finish();
rollback;
