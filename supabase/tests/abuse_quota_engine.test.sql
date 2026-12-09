-- Dedicated isolated database only. Every account/configuration/usage fixture rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select no_plan();
select set_config('q.audit_start',(select count(*)::text from app_private.abuse_quota_policy_audit),true);
create function pg_temp.actor(id uuid) returns void language plpgsql as $$begin
 perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',id)::text,true);
 perform set_config('request.jwt.claim.role','authenticated',true);
 perform set_config('request.jwt.claim.sub',id::text,true);
end;$$;
create function pg_temp.account() returns uuid language sql security definer as $$select app_private.require_abuse_account();$$;
create function pg_temp.server() returns void language sql security definer as $$select app_private.require_abuse_server();$$;
create function pg_temp.operator() returns void language sql security definer as $$select app_private.require_abuse_operator();$$;
create function pg_temp.subjects(actor uuid default 'b4000000-0000-4000-8000-000000000001',
 provider uuid default 'b4000000-0000-4000-8100-000000000011') returns jsonb language sql as $$
 select jsonb_build_object('account',actor::text,'pair',actor::text||':'||provider::text);
$$;
create function pg_temp.consume(operation uuid default gen_random_uuid(),payload text default repeat('a',64),
 subjects jsonb default pg_temp.subjects()) returns jsonb language sql as $$
 select app_private.consume_abuse_quota('inquiry_create',subjects,operation,payload);
$$;
create function pg_temp.configure(action text,scope text,seconds integer,allowance bigint,metric text default 'count') returns jsonb
 language sql as $$
 select app_private.configure_abuse_quota_allowance(action,scope,metric,seconds,allowance,
  (select revision from app_private.abuse_quota_rules r where r.action=$1 and r.scope=$2 and r.window_seconds=$3 and r.metric=$5),
  'rollback-only quota fixture');
$$;
create function pg_temp.failed_business() returns void language plpgsql as $$begin
 perform pg_temp.consume(current_setting('q.rollback')::uuid,repeat('a',64),pg_temp.subjects('b4000000-0000-4000-8000-000000000088'));
 raise exception 'fixture_business_failure' using errcode='XX000';
end;$$;

select is((select count(*) from app_private.abuse_quota_actions),9::bigint,'bounded action registry installed');
select is((select count(*) from app_private.abuse_quota_fences),9::bigint,'only fixed action fences allocated');
select ok((select bool_and(relrowsecurity) from pg_class where relnamespace='app_private'::regnamespace and relname like 'abuse_quota_%'
 and relkind='r'),'every quota table has RLS');
select ok((select bool_and(not has_table_privilege(r,p.oid,op)) from pg_class p
 cross join unnest(array['anon','authenticated','service_role']) r cross join unnest(array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','TRIGGER']) op
 where p.relnamespace='app_private'::regnamespace and p.relname like 'abuse_quota_%' and p.relkind='r'),'API roles have no raw quota grants');
select ok((select bool_and(p.proowner='postgres'::regrole and not p.prosecdef and p.proconfig @> array['search_path=""']
 and not has_function_privilege(r,p.oid,'EXECUTE')) from pg_proc p
 cross join unnest(array['anon','authenticated','service_role']) r where p.pronamespace='app_private'::regnamespace
 and p.proname in ('consume_abuse_quota','ensure_abuse_quota','configure_abuse_quota_allowance','prune_abuse_quota_usage',
 'require_abuse_account','require_abuse_server','require_abuse_operator')),'quota helpers have fixed owner/search path and no API execution');
select is((select count(*) from pg_proc p where p.pronamespace='public'::regnamespace and p.proname ~ 'abuse_quota'),0::bigint,'foundation exposes no generic public meter/reset RPC');
select ok((select not active from cron.job where jobname='myrealhub-abuse-quota-cleanup' and username='postgres'),'bounded cleanup is installed inactive');
select ok((select bool_and(window_seconds<=86400 and allowance>0) from app_private.abuse_quota_rules),'retention exceeds every configured window');

set local role anon;
select throws_ok($q$select app_private.consume_abuse_quota('geocoder_call','{}',gen_random_uuid(),repeat('a',64))$q$,'42501',null,'anonymous cannot enter private limiter');
select throws_ok($q$select * from app_private.abuse_quota_events$q$,'42501',null,'anonymous cannot read usage');
reset role;
set local role authenticated;
select throws_ok($q$select app_private.prune_abuse_quota_usage()$q$,'42501',null,'ordinary caller cannot erase usage');
select throws_ok($q$update app_private.abuse_quota_rules set allowance=100000$q$,'42501',null,'ordinary caller cannot raise quota');
reset role;
set local role service_role;
select throws_ok($q$select app_private.consume_abuse_quota('geocoder_call','{}',gen_random_uuid(),repeat('a',64))$q$,'42501',null,'service role has no raw private meter access');
reset role;
-- Widened helper/schema grants still do not grant underlying table access.
grant usage on schema app_private to authenticated;
grant execute on function app_private.consume_abuse_quota(text,jsonb,uuid,text) to authenticated;
set local role authenticated;
select throws_ok($q$select app_private.consume_abuse_quota('geocoder_call','{}',gen_random_uuid(),repeat('a',64))$q$,'42501',null,'accidental helper grant cannot bypass private table permissions');
reset role;
revoke usage on schema app_private from authenticated;
revoke execute on function app_private.consume_abuse_quota(text,jsonb,uuid,text) from authenticated;

insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data) values
 ('b4000000-0000-4000-8000-000000000001','quota-customer@example.invalid',now(),'{}'),
 ('b4000000-0000-4000-8000-000000000011','quota-provider@example.invalid',now(),'{"role":"provider"}'),
 ('b4000000-0000-4000-8000-000000000091','quota-admin@example.invalid',now(),'{}'),
 ('b4000000-0000-4000-8000-000000000092','quota-missing@example.invalid',now(),'{}');
update public.profiles set role='admin' where id='b4000000-0000-4000-8000-000000000091';
delete from public.profiles where id='b4000000-0000-4000-8000-000000000092';
set local role authenticated;
select pg_temp.actor('b4000000-0000-4000-8000-000000000001');
select is(pg_temp.account(),'b4000000-0000-4000-8000-000000000001'::uuid,'account helper derives canonical customer identity');
select throws_ok($q$select pg_temp.server()$q$,'42501','trusted_abuse_server_required','customer cannot impersonate trusted server');
select throws_ok($q$select pg_temp.operator()$q$,'42501','abuse_quota_operator_required','definer wrapper cannot make customer an operator');
select pg_temp.actor('b4000000-0000-4000-8000-000000000011');
select lives_ok($q$select pg_temp.account()$q$,'provider can use account admission');
select pg_temp.actor('b4000000-0000-4000-8000-000000000091');
select lives_ok($q$select pg_temp.account()$q$,'admin account gets identity without a quota exemption');
select pg_temp.actor('b4000000-0000-4000-8000-000000000092');
select throws_ok($q$select pg_temp.account()$q$,'42501','abuse_account_required','missing profile rejected');
select pg_temp.actor(null);
select throws_ok($q$select pg_temp.account()$q$,'42501','abuse_account_required','missing identity rejected');
reset role;
update auth.users set banned_until=now()+interval '1 day' where id='b4000000-0000-4000-8000-000000000001';
set local role authenticated;
select pg_temp.actor('b4000000-0000-4000-8000-000000000001');
select throws_ok($q$select pg_temp.account()$q$,'42501','abuse_account_required','banned account rejected');
reset role;
update auth.users set banned_until=null,email_confirmed_at=null where id='b4000000-0000-4000-8000-000000000001';
set local role authenticated;
select throws_ok($q$select pg_temp.account()$q$,'42501','abuse_account_required','unconfirmed account rejected');
reset role;
update auth.users set email_confirmed_at=now(),is_anonymous=true where id='b4000000-0000-4000-8000-000000000001';
set local role authenticated;
select throws_ok($q$select pg_temp.account()$q$,'42501','abuse_account_required','anonymous Auth account rejected');
reset role;
update auth.users set is_anonymous=false,deleted_at=now() where id='b4000000-0000-4000-8000-000000000001';
set local role authenticated;
select throws_ok($q$select pg_temp.account()$q$,'42501','abuse_account_required','deleted account rejected');
reset role;
set local role service_role;
select throws_ok($q$select pg_temp.account()$q$,'42501','abuse_account_required','service session with forged account claims rejected');
select set_config('request.jwt.claims','{"role":"service_role"}',true);
select set_config('request.jwt.claim.role','service_role',true);
select lives_ok($q$select pg_temp.server()$q$,'actual service role and claims accepted by narrow server guard');
reset role;
set local role authenticated;
select throws_ok($q$select pg_temp.server()$q$,'42501','trusted_abuse_server_required','forged service claims under authenticated role rejected');
reset role;

select throws_ok($q$select pg_temp.consume(null)$q$,'22023','invalid_abuse_quota_request','missing operation ID rejected');
select throws_ok($q$select pg_temp.consume(gen_random_uuid(),'bad')$q$,'22023','invalid_abuse_quota_request','malformed fingerprint rejected');
select throws_ok($q$select pg_temp.consume(gen_random_uuid(),repeat('a',64),'[]')$q$,'22023','invalid_abuse_quota_request','non-object scopes rejected');
select throws_ok($q$select pg_temp.consume(gen_random_uuid(),repeat('a',64),'{}')$q$,'22023','invalid_abuse_quota_request','missing required account/pair rejected');
select throws_ok($q$select pg_temp.consume(gen_random_uuid(),repeat('a',64),pg_temp.subjects()||'{"global":"other"}')$q$,'22023','invalid_abuse_quota_request','caller cannot select another global namespace');
select throws_ok($q$select pg_temp.consume(gen_random_uuid(),repeat('a',64),pg_temp.subjects()||'{"limit":1000}')$q$,'22023','invalid_abuse_quota_request','caller cannot supply a limit');
select throws_ok($q$select pg_temp.consume(gen_random_uuid(),repeat('a',64),pg_temp.subjects()||'{"account":"victim@example.invalid"}')$q$,'22023','invalid_abuse_quota_request','raw identifying scope rejected');
select throws_ok($q$select app_private.consume_abuse_quota('location_request','{"network":"127.0.0.1"}',gen_random_uuid(),repeat('a',64))$q$,
 '22023','invalid_abuse_quota_request','raw network address rejected');
select throws_ok($q$select app_private.consume_abuse_quota('unknown_action','{}',gen_random_uuid(),repeat('a',64))$q$,
 '55000','abuse_quota_configuration_invalid','unknown action fails closed');
select is((select count(*) from app_private.abuse_quota_operations),0::bigint,'invalid admissions leave no usage');

select set_config('q.original',gen_random_uuid()::text,true);
select is(pg_temp.consume(current_setting('q.original')::uuid)->>'allowed','true','first action admitted');
select is((select count(*) from app_private.abuse_quota_events),3::bigint,'one action charges account, pair and global atomically');
select is(pg_temp.consume(current_setting('q.original')::uuid)->>'replayed','true','identical operation reuses charge');
select is((select count(*) from app_private.abuse_quota_operations),1::bigint,'replay adds no operation');
select throws_ok($q$select pg_temp.consume(current_setting('q.original')::uuid,repeat('b',64))$q$,'PT409','abuse_quota_operation_conflict','changed payload conflicts');
select throws_ok($q$select pg_temp.consume(current_setting('q.original')::uuid,repeat('a',64),pg_temp.subjects(
 'b4000000-0000-4000-8000-000000000001','b4000000-0000-4000-8100-000000000099'))$q$,'PT409','abuse_quota_operation_conflict','changed recipient binding conflicts');
select is(pg_temp.consume(current_setting('q.original')::uuid,repeat('a',64),pg_temp.subjects(
 'b4000000-0000-4000-8000-000000000002'))->>'replayed','false','same UUID under a different account is independent');
select is(pg_temp.consume()->>'allowed','true','second inquiry to same pair admitted');
select set_config('q.denied',gen_random_uuid()::text,true);
select set_config('q.denial',pg_temp.consume(current_setting('q.denied')::uuid)::text,true);
select is(current_setting('q.denial')::jsonb->>'allowed','false','third inquiry to pair is restricted');
select ok((current_setting('q.denial')::jsonb->>'retry_after_seconds')::integer between 3597 and 3600,'hourly pair limit returns a bounded accurate wait');
select is((select count(*) from app_private.abuse_quota_operations),3::bigint,'denial spends no partial account/global allowance');
select is((select count(*) from app_private.abuse_quota_fences),9::bigint,'denials allocate no subject-specific lock rows');
select is(pg_temp.consume(gen_random_uuid(),repeat('a',64),pg_temp.subjects(
 'b4000000-0000-4000-8000-000000000001','b4000000-0000-4000-8100-000000000099'))->>'allowed','true','another pair uses remaining account allowance');
select ok((pg_temp.consume(current_setting('q.denied')::uuid)->>'retry_after_seconds')::integer
 <=(current_setting('q.denial')::jsonb->>'retry_after_seconds')::integer,'denied retry does not extend waiting period');
select throws_ok($q$select app_private.ensure_abuse_quota('inquiry_create',pg_temp.subjects(),gen_random_uuid(),repeat('a',64))$q$,
 'PT429','abuse_quota_exceeded','business admission emits a typed rate-limit error');
select is((select count(*) from app_private.abuse_quota_operations),4::bigint,'typed denial does not change charge count');
select set_config('q.rollback',gen_random_uuid()::text,true);
select throws_ok($q$select pg_temp.failed_business()$q$,'XX000','fixture_business_failure','later business failure rolls quota back');
select is((select count(*) from app_private.abuse_quota_operations where operation_id=current_setting('q.rollback')::uuid),0::bigint,'failed transaction leaves no charge to recover or refund');

select pg_temp.configure('geocoder_call','global',60,2);
select app_private.consume_abuse_quota('geocoder_call','{}',gen_random_uuid(),repeat('a',64));
select app_private.consume_abuse_quota('geocoder_call','{}',gen_random_uuid(),repeat('a',64));
select is(app_private.consume_abuse_quota('geocoder_call','{}',gen_random_uuid(),repeat('a',64))->>'allowed','false','shared global quota restricts upstream work');
update app_private.abuse_quota_events set admitted_at=clock_timestamp()-interval '61 seconds'
 where operation_row_id=(select id from app_private.abuse_quota_operations where action='geocoder_call' order by admitted_at limit 1);
select is(app_private.consume_abuse_quota('geocoder_call','{}',gen_random_uuid(),repeat('a',64))->>'allowed','true','rolling expiration admits one new operation without resetting all usage');
select pg_temp.configure('geocoder_call','global',86400,1);
select ok((app_private.consume_abuse_quota('geocoder_call','{}',gen_random_uuid(),repeat('a',64))->>'retry_after_seconds')::integer
 between 86397 and 86400,'retry time satisfies the longest violated window');
select is((select count(*) from app_private.abuse_quota_operations where action='geocoder_call'),3::bigint,'configuration reduction retains existing usage');
select throws_ok($q$select app_private.configure_abuse_quota_allowance('geocoder_call','global','count',60,3,1,'stale fixture')$q$,
 'PT409','abuse_quota_policy_changed','stale operator policy update rejected');
select throws_ok($q$select pg_temp.configure('geocoder_call','global',60,0)$q$,'22023','invalid_abuse_quota_configuration','zero allowance cannot disable enforcement accidentally');
select throws_ok($q$select pg_temp.configure('upload_ticket','account',86400,1,'cost')$q$,'22023','invalid_abuse_quota_configuration','cost rule cannot be smaller than one reserved upload');
select is((select count(*) from app_private.abuse_quota_policy_audit),current_setting('q.audit_start')::bigint+2,'configuration edits are audited without counter reset');

select pg_temp.configure('upload_ticket','account',86400,10485760,'cost');
select app_private.consume_abuse_quota('upload_ticket','{"account":"b4000000-0000-4000-8000-000000000001"}',gen_random_uuid(),repeat('a',64));
select app_private.consume_abuse_quota('upload_ticket','{"account":"b4000000-0000-4000-8000-000000000001"}',gen_random_uuid(),repeat('a',64));
select is((select sum(cost_units) from app_private.abuse_quota_events where action='upload_ticket' and scope='account'),10485760::numeric,'upload cost is fixed by trusted policy, not claimed file size');
select is(app_private.consume_abuse_quota('upload_ticket','{"account":"b4000000-0000-4000-8000-000000000001"}',gen_random_uuid(),repeat('a',64))->>'allowed','false','byte quota blocks despite remaining count allowance');
select throws_ok($q$select app_private.consume_abuse_quota('upload_ticket','{"account":"b4000000-0000-4000-8000-000000000001","feedback_account":"b4000000-0000-4000-8000-000000000002"}',gen_random_uuid(),repeat('a',64))$q$,
 '22023','invalid_abuse_quota_request','conditional screenshot account cannot shift usage to another account');
select app_private.consume_abuse_quota('upload_ticket','{"account":"b4000000-0000-4000-8000-000000000002","feedback_account":"b4000000-0000-4000-8000-000000000002"}',gen_random_uuid(),repeat('a',64));
select app_private.consume_abuse_quota('upload_ticket','{"account":"b4000000-0000-4000-8000-000000000002","feedback_account":"b4000000-0000-4000-8000-000000000002"}',gen_random_uuid(),repeat('a',64));
select is(app_private.consume_abuse_quota('upload_ticket','{"account":"b4000000-0000-4000-8000-000000000002","feedback_account":"b4000000-0000-4000-8000-000000000002"}',gen_random_uuid(),repeat('a',64))->>'allowed','false','screenshot reservation is restricted by its extra scope');
select is(app_private.consume_abuse_quota('location_request',jsonb_build_object('network',repeat('c',64)),gen_random_uuid(),repeat('a',64))->>'allowed','true','anonymous network request needs no pretend account');
select is(app_private.consume_abuse_quota('location_request',jsonb_build_object('network',repeat('d',64),'account','b4000000-0000-4000-8000-000000000001'),gen_random_uuid(),repeat('a',64))->>'allowed','true','verified account can carry an additional network budget');

select set_config('myrealhub.quota_change_reason','',true);
select throws_ok($q$update app_private.abuse_quota_rules set allowance=100 where action='geocoder_call'$q$,
 '22023','abuse_quota_change_reason_required','unexplained direct policy change is rejected');
select set_config('myrealhub.quota_change_reason','rollback-only policy safety fixture',true);
select throws_ok($q$update app_private.abuse_quota_actions set namespace_scope='global' where action='inquiry_create'$q$,
 '22023','abuse_quota_action_identity_immutable','operation namespace cannot be changed to forget prior charges');
update app_private.abuse_quota_actions set enabled=false where action='inquiry_create';
select throws_ok($q$select pg_temp.consume()$q$,'55000','abuse_quota_unavailable','disabled action fails closed for new operations');
select is(pg_temp.consume(current_setting('q.original')::uuid)->>'replayed','true','existing admission remains recoverable after policy pause');
delete from app_private.abuse_quota_rules where action='feedback_submit' and scope='global';
select throws_ok($q$select app_private.consume_abuse_quota('feedback_submit','{"account":"b4000000-0000-4000-8000-000000000001"}',gen_random_uuid(),repeat('a',64))$q$,
 '55000','abuse_quota_configuration_invalid','incomplete rule configuration fails closed');
delete from app_private.abuse_quota_fences where action='message_send';
select throws_ok($q$select app_private.consume_abuse_quota('message_send',pg_temp.subjects(),gen_random_uuid(),repeat('a',64))$q$,
 '55000','abuse_quota_configuration_invalid','missing shared synchronization state fails closed');

select set_config('q.total_before_cleanup',(select count(*)::text from app_private.abuse_quota_operations),true);
update app_private.abuse_quota_operations set admitted_at=clock_timestamp()-interval '49 hours'
 where id in (select id from app_private.abuse_quota_operations order by admitted_at,id limit 2);
update app_private.abuse_quota_events e set admitted_at=o.admitted_at from app_private.abuse_quota_operations o
 where o.id=e.operation_row_id and o.admitted_at<clock_timestamp()-interval '48 hours';
select throws_ok($q$select app_private.prune_abuse_quota_usage(0)$q$,'22023','invalid_abuse_quota_cleanup_batch','cleanup batch is bounded');
select is(app_private.prune_abuse_quota_usage(1),1,'one cleanup call removes at most its batch');
select is((select count(*) from app_private.abuse_quota_operations),current_setting('q.total_before_cleanup')::bigint-1,'unexpired usage is retained');
select is(app_private.prune_abuse_quota_usage(1000),1,'remaining expired fixture is removed');
select is(app_private.prune_abuse_quota_usage(),0,'cleanup does not erase current-window usage');
select is((select count(*) from app_private.abuse_quota_events e left join app_private.abuse_quota_operations o on o.id=e.operation_row_id where o.id is null),0::bigint,'expired event rows cascade without orphans');
select finish();
rollback;
