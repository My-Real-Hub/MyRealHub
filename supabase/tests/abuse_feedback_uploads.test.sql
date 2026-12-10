-- Disposable database only. Metadata below is a rollback-only policy fixture;
-- scripts/test-abuse-uploads.mjs separately exercises real Storage API bytes.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select no_plan();
insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data) values
 ('b7000000-0000-4000-8000-000000000001','upload-customer@example.invalid',now(),'{}'),
 ('b7000000-0000-4000-8000-000000000002','upload-other@example.invalid',now(),'{}'),
 ('b7000000-0000-4000-8000-000000000003','upload-provider@example.invalid',now(),'{"role":"provider"}'),
 ('b7000000-0000-4000-8000-000000000004','upload-admin@example.invalid',now(),'{}'),
 ('b7000000-0000-4000-8000-000000000005','upload-missing@example.invalid',now(),'{}'),
 ('b7000000-0000-4000-8000-000000000006','upload-unconfirmed@example.invalid',null,'{}');
update public.profiles set role='admin' where id='b7000000-0000-4000-8000-000000000004';
delete from public.profiles where id='b7000000-0000-4000-8000-000000000005';
create function pg_temp.id(n integer) returns uuid language sql immutable as $$
 select ('b7000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid;
$$;
create function pg_temp.actor(n integer) returns void language plpgsql as $$begin
 perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',pg_temp.id(n))::text,true);
 perform set_config('request.jwt.claim.role','authenticated',true);perform set_config('request.jwt.claim.sub',pg_temp.id(n)::text,true);
end;$$;
create function pg_temp.upload(n integer,purpose text default 'account_avatar') returns jsonb language sql as $$
 select public.reserve_image_upload(pg_temp.id(100+n),purpose,'image/png',1,repeat('a',64));
$$;
create function pg_temp.feedback(n integer,title text default 'Report') returns jsonb language sql as $$
 select public.submit_platform_feedback_once(pg_temp.id(200+n),'bug',title,'Description','https://myrealhub.ca/feedback',null);
$$;
create function pg_temp.usage(action text,actor integer) returns bigint language sql security definer as $$
 select count(*) from app_private.abuse_quota_events e where e.action=$1 and e.scope='account' and e.subject=pg_temp.id($2)::text;
$$;
select ok((select bool_and(relrowsecurity) from pg_class where oid in
 ('app_private.image_upload_reservations'::regclass,'app_private.feedback_submission_receipts'::regclass)),'private durable records have RLS');
select ok((select bool_and(not has_table_privilege(role,t,p)) from
 unnest(array['anon','authenticated','service_role']) role cross join
 unnest(array['app_private.image_upload_reservations','app_private.feedback_submission_receipts']) t cross join
 unnest(array['SELECT','INSERT','UPDATE','DELETE']) p),'no API raw grants on reservations or receipts');
select ok((select bool_and(not has_function_privilege(role,proc.oid,'EXECUTE')) from pg_proc proc
 cross join unnest(array['anon','authenticated','service_role']) role where proc.pronamespace='app_private'::regnamespace
 and proc.proname in ('require_uploaded_image','guard_application_image','submit_platform_feedback_base','validate_provider_listing_content_base')),'unmetered helpers are private');
set local role anon;
select throws_ok($q$select pg_temp.upload(1)$q$,'42501',null,'anonymous cannot reserve uploads');
select throws_ok($q$select pg_temp.feedback(1)$q$,'42501',null,'anonymous cannot submit keyed feedback');
reset role;
set local role service_role;
select throws_ok($q$select pg_temp.upload(1)$q$,'42501',null,'service role cannot impersonate an upload caller');
reset role;
set local role authenticated;
select pg_temp.actor(5);
select throws_ok($q$select pg_temp.upload(1)$q$,'42501','abuse_account_required','missing profile denied');
select throws_ok($q$select pg_temp.feedback(1)$q$,'42501','abuse_account_required','missing profile feedback denied');
select pg_temp.actor(6);
select throws_ok($q$select pg_temp.upload(1)$q$,'42501','abuse_account_required','unconfirmed upload denied');
select pg_temp.actor(1);
select throws_ok($q$select public.reserve_image_upload(pg_temp.id(100),'account_avatar','image/svg+xml',1,repeat('a',64))$q$,'22023','invalid_upload_request','unsafe MIME denied');
select throws_ok($q$select public.reserve_image_upload(pg_temp.id(100),'account_avatar','image/png',5242881,repeat('a',64))$q$,'22023','invalid_upload_request','oversized claim denied');
select throws_ok($q$select public.reserve_image_upload(pg_temp.id(100),'account_avatar','image/png',0,repeat('a',64))$q$,'22023','invalid_upload_request','empty file denied');
select throws_ok($q$select pg_temp.upload(1,'listing_image')$q$,'42501','provider_required','customer cannot request a listing upload');
select is(pg_temp.usage('upload_ticket',1),0::bigint,'invalid requests consume no quota');
select set_config('r7.screenshot',pg_temp.upload(1,'feedback_screenshot')->>'object_path',true);
select is(pg_temp.upload(1,'feedback_screenshot')->>'bucket_id','feedback-screenshots','screenshots stay in private bucket');
select is(pg_temp.upload(1,'feedback_screenshot')->>'object_path',current_setting('r7.screenshot'),'retry reuses immutable path');
select throws_ok($q$select pg_temp.upload(1,'account_avatar')$q$,'PT409','upload_intent_conflict','key cannot change upload purpose');
select throws_ok($q$select public.reserve_image_upload(pg_temp.id(101),'feedback_screenshot','image/png',2,repeat('a',64))$q$,'PT409','upload_intent_conflict','key cannot change file identity');
select lives_ok($q$select pg_temp.upload(2,'feedback_screenshot')$q$,'second screenshot allowed');
select throws_ok($q$select pg_temp.upload(3,'feedback_screenshot')$q$,'PT429','abuse_quota_exceeded','third screenshot is throttled even if URLs abandoned');
select set_config('r7.avatar',pg_temp.upload(3)->>'object_path',true);
select lives_ok($q$select pg_temp.upload(4)$q$,'fourth combined upload allowed');
select lives_ok($q$select pg_temp.upload(5)$q$,'fifth combined upload allowed');
select throws_ok($q$select pg_temp.upload(6)$q$,'PT429','abuse_quota_exceeded','sixth combined upload is throttled');
select is(pg_temp.usage('upload_ticket',1),5::bigint,'only admitted tickets charged once');
reset role;
select is((select sum(cost_units) from app_private.abuse_quota_events where action='upload_ticket' and scope='account'),26214400::numeric,'every claimed one-byte file reserves full 5 MiB');
insert into storage.objects(bucket_id,name,metadata)
 select bucket_id,object_path,jsonb_build_object('mimetype',mime_type,'size',1) from app_private.image_upload_reservations;
select lives_ok($q$select app_private.require_uploaded_image(pg_temp.id(1),current_setting('r7.avatar'),'account_avatar')$q$,'own purpose can link real uploaded object');
select throws_ok($q$select app_private.require_uploaded_image(pg_temp.id(1),current_setting('r7.avatar'),'listing_image')$q$,'23514','invalid_uploaded_image','account photo cannot be silently used as listing photo');
select throws_ok($q$select app_private.require_uploaded_image(pg_temp.id(2),current_setting('r7.avatar'),'account_avatar')$q$,'23514','invalid_uploaded_image','other account cannot attach image');
select throws_ok($q$select app_private.require_uploaded_image(pg_temp.id(1),pg_temp.id(1)::text||'/_r7/missing.png','account_avatar')$q$,'23514','invalid_uploaded_image','unuploaded object cannot be attached');
set local role authenticated;
select pg_temp.actor(1);
select is(pg_temp.upload(1,'feedback_screenshot')->>'uploaded','true','lost upload response can recover saved object');
select set_config('r7.feedback',pg_temp.feedback(1)->>'id',true);
select lives_ok($q$select pg_temp.feedback(2)$q$,'second feedback in burst allowed');
select throws_ok($q$select pg_temp.feedback(3)$q$,'PT429','abuse_quota_exceeded','new keyed feedback is throttled');
select throws_ok($q$select public.submit_platform_feedback('bug','Legacy','Description','https://myrealhub.ca/feedback',null)$q$,'PT429','abuse_quota_exceeded','legacy RPC cannot bypass feedback limit');
select is(pg_temp.feedback(1)->>'id',current_setting('r7.feedback'),'lost feedback response reuses saved report at quota');
select is(pg_temp.feedback(1)->>'replayed','true','feedback replay acknowledged');
select throws_ok($q$select pg_temp.feedback(1,'Changed')$q$,'PT409','feedback_intent_conflict','different report cannot reuse pending key');
select is(public.get_feedback_submission_receipt(pg_temp.id(201))->>'id',current_setting('r7.feedback'),'caller recovers own receipt');
select is(pg_temp.usage('feedback_submit',1),2::bigint,'feedback retries do not consume additional quota');
select pg_temp.actor(2);
select is(public.get_feedback_submission_receipt(pg_temp.id(201)),null::jsonb,'other account cannot recover receipt');
select isnt(pg_temp.feedback(1)->>'id',current_setting('r7.feedback'),'same UUID is isolated by account');
select pg_temp.actor(3);
select lives_ok($q$select pg_temp.upload(1,'listing_image')$q$,'provider can reserve listing image');
select pg_temp.actor(4);
select lives_ok($q$select pg_temp.feedback(1)$q$,'administrator can submit feedback within quota');
reset role;
select is((select count(*) from public.platform_feedback),4::bigint,'duplicates and denials leave exact number of reports');
update app_private.abuse_quota_operations set admitted_at=clock_timestamp()-interval '49 hours';
select app_private.prune_abuse_quota_usage(1000);
select is((select count(*) from app_private.abuse_quota_operations),0::bigint,'usage retention can expire');
set local role authenticated;
select pg_temp.actor(1);
select is(pg_temp.feedback(1)->>'id',current_setting('r7.feedback'),'feedback receipt outlives quota retention');
select is(pg_temp.upload(1,'feedback_screenshot')->>'object_path',current_setting('r7.screenshot'),'upload binding outlives quota retention');
select is(pg_temp.usage('upload_ticket',1),0::bigint,'old reservation is not charged again after ledger cleanup');
reset role;
-- Exercise the longer rolling windows through the real wrappers. Aging is a
-- transaction-local history fixture; quotas are never raised for these checks.
create function pg_temp.age_account(action text,actor integer,seconds integer) returns void
language sql security definer as $$
 update app_private.abuse_quota_events e set admitted_at=clock_timestamp()-make_interval(secs=>$3)
 where e.action=$1 and e.scope in ('account','feedback_account') and e.subject=pg_temp.id($2)::text
  and e.admitted_at>clock_timestamp()-interval '10 minutes';
$$;
set local role authenticated;
select pg_temp.actor(2);
select pg_temp.feedback(10);
select pg_temp.feedback(11);
select pg_temp.age_account('feedback_submit',2,601);
select pg_temp.feedback(12);
select pg_temp.feedback(13);
select pg_temp.age_account('feedback_submit',2,601);
select pg_temp.feedback(14);
select throws_ok($q$select pg_temp.feedback(15)$q$,'PT429','abuse_quota_exceeded','feedback account hour limit applies after burst clears');
reset role;
update app_private.abuse_quota_events set admitted_at=clock_timestamp()-interval '61 minutes'
 where action='feedback_submit' and scope='account' and subject=pg_temp.id(2)::text;
set local role authenticated;
select pg_temp.feedback(15);
select pg_temp.feedback(16);
select pg_temp.age_account('feedback_submit',2,601);
select pg_temp.feedback(17);
select pg_temp.feedback(18);
select pg_temp.age_account('feedback_submit',2,601);
select pg_temp.feedback(19);
reset role;
update app_private.abuse_quota_events set admitted_at=clock_timestamp()-interval '61 minutes'
 where action='feedback_submit' and scope='account' and subject=pg_temp.id(2)::text;
set local role authenticated;
select throws_ok($q$select pg_temp.feedback(20)$q$,'PT429','abuse_quota_exceeded','feedback daily cap applies while hour and burst are clear');
select is(pg_temp.usage('feedback_submit',2),10::bigint,'ten daily feedback admissions, no denied report charge');
select pg_temp.actor(1);
do $$begin
 for n in 1000..1019 loop
  perform pg_temp.upload(n);
  if n%5=4 then perform pg_temp.age_account('upload_ticket',1,601); end if;
 end loop;
end;$$;
select throws_ok($q$select pg_temp.upload(1020)$q$,'PT429','abuse_quota_exceeded','twenty daily uploads / 100 MiB cap applies after burst clears');
select is(pg_temp.usage('upload_ticket',1),20::bigint,'all abandoned tickets consume the daily count and cost allowance');
select pg_temp.actor(2);
do $$begin
 for n in 2000..2009 loop
  perform pg_temp.upload(n,'feedback_screenshot');
  if n%2=1 then perform pg_temp.age_account('upload_ticket',2,601); end if;
 end loop;
end;$$;
select throws_ok($q$select pg_temp.upload(2010,'feedback_screenshot')$q$,'PT429','abuse_quota_exceeded','ten daily screenshots apply while combined allowance remains');
select is(pg_temp.usage('upload_ticket',2),10::bigint,'screenshot daily cap does not charge rejected tickets');
reset role;
select app_private.configure_abuse_quota_allowance('feedback_submit','global','count',86400,11,
 (select revision from app_private.abuse_quota_rules where action='feedback_submit' and scope='global' and metric='count' and window_seconds=86400),
 'rollback-only feedback global admission fixture');
select app_private.configure_abuse_quota_allowance('upload_ticket','global','cost',86400,
 (select sum(cost_units)+5242880 from app_private.abuse_quota_events where action='upload_ticket' and scope='global')::bigint,
 (select revision from app_private.abuse_quota_rules where action='upload_ticket' and scope='global' and metric='cost' and window_seconds=86400),
 'rollback-only upload global admission fixture');
set local role authenticated;
select pg_temp.actor(3);
select lives_ok($q$select pg_temp.feedback(30)$q$,'last global feedback slot admitted for another account');
select lives_ok($q$select pg_temp.upload(3000,'listing_image')$q$,'last global upload byte slot admitted');
select pg_temp.actor(4);
select throws_ok($q$select pg_temp.feedback(30)$q$,'PT429','abuse_quota_exceeded','global feedback cap holds despite unused administrator allowance');
select throws_ok($q$select pg_temp.upload(3000)$q$,'PT429','abuse_quota_exceeded','global upload byte cap holds despite unused personal allowance');
reset role;
select * from finish();
rollback;

