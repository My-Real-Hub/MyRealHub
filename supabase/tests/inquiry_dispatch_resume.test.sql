-- Isolated database only. Account, grant, Cron and Vault fixtures all roll back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select no_plan();

insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data) values
 ('b3000000-0000-4000-8000-000000000001','resume-customer@example.invalid',now(),'{}'),
 ('b3000000-0000-4000-8000-000000000011','resume-provider@example.invalid',now(),'{"role":"provider"}'),
 ('b3000000-0000-4000-8000-000000000091','resume-admin@example.invalid',now(),'{}'),
 ('b3000000-0000-4000-8000-000000000092','resume-missing@example.invalid',now(),'{}');
update public.profiles set role='admin' where id='b3000000-0000-4000-8000-000000000091';
-- Synthetic verified session for this administrator only. Rolled back with the fixture.
insert into auth.mfa_factors(id,user_id,factor_type,status,created_at,updated_at)
 values('b3000000-0000-4000-8000-000000000091','b3000000-0000-4000-8000-000000000091','totp','verified',now(),now());
insert into auth.sessions(id,user_id,factor_id,aal) values('b3000000-0000-4000-8000-000000000091','b3000000-0000-4000-8000-000000000091','b3000000-0000-4000-8000-000000000091','aal2');
delete from public.profiles where id='b3000000-0000-4000-8000-000000000092';
create function pg_temp.actor(id uuid) returns void language plpgsql as $$begin
 perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',id,'session_id',id,'aal',case when id='b3000000-0000-4000-8000-000000000091' then 'aal2' else 'aal1' end)::text,true);
 perform set_config('request.jwt.claim.role','authenticated',true);
 perform set_config('request.jwt.claim.sub',id::text,true);
end;$$;
create function pg_temp.control() returns jsonb language sql security definer as $$
 select jsonb_build_object('enabled',enabled,'revision',revision::text)
 from app_private.inquiry_email_dispatch_control where singleton;
$$;
create function pg_temp.resume() returns jsonb language sql as $$
 select public.resume_inquiry_email_dispatch(current_setting('r.expected')::bigint);
$$;
create function pg_temp.receipt() returns jsonb language plpgsql as $$declare result jsonb;begin
 result:=pg_temp.resume();perform set_config('r.receipt',result::text,true);return result;
end;$$;

select ok((select not enabled from app_private.inquiry_email_dispatch_control),'migration does not enable delivery');
select ok((select not active from cron.job where jobname='myrealhub-inquiry-email-dispatch'),'migration does not enable Cron');
select ok((select p.proowner='postgres'::regrole and p.prosecdef and p.proconfig=array['search_path=""']
 from pg_proc p where p.oid='public.resume_inquiry_email_dispatch(bigint)'::regprocedure),'resume has a fixed owner and empty search path');
select ok(has_function_privilege('authenticated','public.resume_inquiry_email_dispatch(bigint)','EXECUTE')
 and not has_function_privilege('anon','public.resume_inquiry_email_dispatch(bigint)','EXECUTE')
 and not has_function_privilege('service_role','public.resume_inquiry_email_dispatch(bigint)','EXECUTE'),'only authenticated API role can enter canonical admin check');
select set_config('r.expected',pg_temp.control()->>'revision',true);
select set_config('r.original',pg_temp.control()::text,true);

set local role anon;
select throws_ok($q$select pg_temp.resume()$q$,'42501',null,'anonymous API role cannot resume');
reset role;
set local role service_role;
select throws_ok($q$select pg_temp.resume()$q$,'42501',null,'service API role cannot resume');
reset role;
-- Even an accidental wider grant cannot bypass the actual session-role guard.
grant execute on function public.resume_inquiry_email_dispatch(bigint) to service_role;
set local role service_role;
select pg_temp.actor('b3000000-0000-4000-8000-000000000091');
select throws_ok($q$select pg_temp.resume()$q$,'42501','inquiry_email_administrator_required','service role with forged admin claims still rejected');
reset role;
revoke execute on function public.resume_inquiry_email_dispatch(bigint) from service_role;
set local role authenticated;
select pg_temp.actor('b3000000-0000-4000-8000-000000000001');
select throws_ok($q$select pg_temp.resume()$q$,'42501','inquiry_email_administrator_required','customer cannot resume');
select pg_temp.actor('b3000000-0000-4000-8000-000000000011');
select throws_ok($q$select pg_temp.resume()$q$,'42501','inquiry_email_administrator_required','provider cannot resume');
select pg_temp.actor('b3000000-0000-4000-8000-000000000092');
select throws_ok($q$select pg_temp.resume()$q$,'42501','inquiry_email_administrator_required','missing profile cannot resume');
select pg_temp.actor(null);
select throws_ok($q$select pg_temp.resume()$q$,'42501','inquiry_email_administrator_required','missing identity cannot resume');
select pg_temp.actor('b3000000-0000-4000-8000-000000000091');
reset role;
update auth.users set banned_until=now()+interval '1 day' where id='b3000000-0000-4000-8000-000000000091';
set local role authenticated;
select throws_ok($q$select pg_temp.resume()$q$,'42501','inquiry_email_administrator_required','banned administrator cannot resume');
reset role;
update auth.users set banned_until=null,email_confirmed_at=null where id='b3000000-0000-4000-8000-000000000091';
set local role authenticated;
select throws_ok($q$select pg_temp.resume()$q$,'42501','inquiry_email_administrator_required','unconfirmed administrator cannot resume');
reset role;
update auth.users set email_confirmed_at=now(),is_anonymous=true where id='b3000000-0000-4000-8000-000000000091';
set local role authenticated;
select throws_ok($q$select pg_temp.resume()$q$,'42501','inquiry_email_administrator_required','anonymous Auth administrator cannot resume');
reset role;
update auth.users set is_anonymous=false,deleted_at=now() where id='b3000000-0000-4000-8000-000000000091';
set local role authenticated;
select throws_ok($q$select pg_temp.resume()$q$,'42501','inquiry_email_administrator_required','deleted administrator cannot resume');
reset role;
update auth.users set deleted_at=null where id='b3000000-0000-4000-8000-000000000091';
select is(pg_temp.control(),current_setting('r.original')::jsonb,'denied callers leave delivery and revision unchanged');
set local role authenticated;
select throws_ok($q$select public.resume_inquiry_email_dispatch(null)$q$,'PT409','inquiry_dispatch_changed','missing revision is rejected');
select throws_ok($q$select public.resume_inquiry_email_dispatch(-1)$q$,'PT409','inquiry_dispatch_changed','stale revision is rejected');
reset role;

-- No fixture grant or private key is committed or used for real requests.
grant insert on public.contact_requests to authenticated;
set local role authenticated;
select throws_ok($q$select pg_temp.resume()$q$,'42501','inquiry_email_contract_incomplete','unsafe insertion surface blocks admin resume');
reset role;
revoke insert on public.contact_requests from authenticated;
update app_private.inquiry_email_dispatch_control set contract_applied_at=null;
set local role authenticated;
select throws_ok($q$select pg_temp.resume()$q$,'42501','inquiry_email_contract_incomplete','missing recorded contract blocks resume');
reset role;
select app_private.record_inquiry_email_contract();
select set_config('r.expected',pg_temp.control()->>'revision',true);
select set_config('r.original',pg_temp.control()::text,true);
set local role authenticated;
select throws_ok($q$select pg_temp.resume()$q$,'22023','worker_signing_key_missing','missing private signing key blocks resume');
reset role;
select is(pg_temp.control(),current_setting('r.original')::jsonb,'blocked resume does not partially change control');
select ok((select not active from cron.job where jobname='myrealhub-inquiry-email-dispatch'),'blocked resume keeps Cron inactive');
select vault.create_secret(repeat('c',64),'myrealhub_inquiry_worker_signing_key','rollback-only fixture');
set local role authenticated;
select is(pg_temp.receipt()->>'enabled','true','valid administrator explicitly resumes');
select is(current_setting('r.receipt')::jsonb->>'revision',(current_setting('r.expected')::bigint+1)::text,'receipt carries the new revision');
select is((select array_agg(k order by k) from jsonb_object_keys(current_setting('r.receipt')::jsonb) k),array['enabled','revision'],'receipt contains no private credentials');
select throws_ok($q$select pg_temp.resume()$q$,'PT409','inquiry_dispatch_changed','repeated stale click cannot resume again');
select throws_ok($q$select public.resume_inquiry_email_dispatch((current_setting('r.receipt')::jsonb->>'revision')::bigint)$q$,
 'PT409','inquiry_dispatch_changed','already active delivery rejects another resume');
reset role;
select ok((pg_temp.control()->>'enabled')::boolean,'control records resumed state');
select ok((select active from cron.job where jobname='myrealhub-inquiry-email-dispatch'),'resume enables Cron in the same transaction');
select is((select count(*) from app_private.inquiry_email_dispatch_events),0::bigint,'resume itself does not send or enqueue an email');

select set_config('r.expected',pg_temp.control()->>'revision',true);
set local role authenticated;
select is(public.pause_inquiry_email_dispatch(current_setting('r.expected')::bigint)->>'enabled','false','administrator can pause again');
reset role;
select set_config('r.expected',pg_temp.control()->>'revision',true);
select set_config('r.original',pg_temp.control()::text,true);
set local role authenticated;
select is(public.get_admin_inquiry_email_operations()->'dispatch'->>'enabled','false','refreshing operations leaves delivery paused');
select is(public.get_admin_inquiry_email_operations()->'dispatch'->>'enabled','false','repeated status reads do not automatically resume');
reset role;
select is(app_private.dispatch_inquiry_email_jobs()->>'status','disabled','scheduled work stays paused without explicit resume');
select is(pg_temp.control(),current_setting('r.original')::jsonb,'reads and paused ticks preserve control revision');
select is((select count(*) from app_private.inquiry_email_dispatch_events),0::bigint,'paused tick makes no HTTP request');
set local role authenticated;
select lives_ok($q$select pg_temp.resume()$q$,'fresh reviewed revision can resume after a later pause');
reset role;
select set_config('r.expected',pg_temp.control()->>'revision',true);
set local role authenticated;
select public.pause_inquiry_email_dispatch(current_setting('r.expected')::bigint);
reset role;
select set_config('r.expected',pg_temp.control()->>'revision',true);
select set_config('r.original',pg_temp.control()::text,true);
select cron.unschedule((select jobid from cron.job where jobname='myrealhub-inquiry-email-dispatch'));
set local role authenticated;
select throws_ok($q$select pg_temp.resume()$q$,'22023','inquiry_email_scheduler_missing','missing scheduler is reported safely');
reset role;
select is(pg_temp.control(),current_setting('r.original')::jsonb,'missing scheduler cannot partially enable delivery');

select finish();
rollback;
