begin;
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

alter table app_private.inquiry_email_jobs add column revision bigint not null default 1 check(revision>0);
create function app_private.advance_inquiry_email_revision()
returns trigger language plpgsql security invoker set search_path='' as $$
begin new.revision:=old.revision+1;return new;end;
$$;
create trigger inquiry_email_jobs_advance_revision before update on app_private.inquiry_email_jobs
 for each row execute function app_private.advance_inquiry_email_revision();

create table app_private.inquiry_email_dispatch_control (
 singleton boolean primary key default true check(singleton),
 enabled boolean not null default false,
 revision bigint not null default 1,
 contract_applied_at timestamptz,
 last_tick_at timestamptz,
 last_tick_outcome text,
 last_enqueue_at timestamptz,
 last_error_code text
);
insert into app_private.inquiry_email_dispatch_control(singleton) values(true);
create table app_private.inquiry_email_dispatch_events (
 nonce uuid primary key,
 request_id bigint unique,
 enqueued_at timestamptz not null default clock_timestamp(),
 response_at timestamptz,
 http_status integer,
 worker_seen_at timestamptz,
 error_code text
);
create index inquiry_email_dispatch_events_time_idx on app_private.inquiry_email_dispatch_events(enqueued_at);
create table app_private.inquiry_email_recoveries (
 id uuid primary key default gen_random_uuid(),
 actor_id uuid references public.profiles(id) on delete set null,
 operation_id uuid not null,
 contact_request_id uuid not null references public.contact_requests(id) on delete cascade,
 previous_job_id uuid references app_private.inquiry_email_jobs(id) on delete set null,
 expected_revision bigint,
 expected_request_updated_at timestamptz,
 resolution text not null check(resolution in ('definite_failure','confirmed_not_delivered')),
 new_job_id uuid references app_private.inquiry_email_jobs(id) on delete set null,
 created_at timestamptz not null default clock_timestamp(),
 unique(actor_id,operation_id)
);
alter table app_private.inquiry_email_dispatch_control enable row level security;
alter table app_private.inquiry_email_dispatch_events enable row level security;
alter table app_private.inquiry_email_recoveries enable row level security;
revoke all on app_private.inquiry_email_dispatch_control,app_private.inquiry_email_dispatch_events,
 app_private.inquiry_email_recoveries from public,anon,authenticated,service_role;

create function app_private.require_inquiry_email_administrator()
returns uuid language plpgsql security invoker set search_path='' as $$
declare actor uuid:=auth.uid();
begin
 if pg_catalog.current_setting('role',true) is distinct from 'authenticated'
  or auth.role() is distinct from 'authenticated' or actor is null then
  raise exception 'inquiry_email_administrator_required' using errcode='42501';
 end if;
 perform 1 from auth.users u where u.id=actor and u.email_confirmed_at is not null
  and not coalesce(u.is_anonymous,false) and u.deleted_at is null
  and (u.banned_until is null or u.banned_until<=pg_catalog.clock_timestamp()) for share;
 if not found then raise exception 'inquiry_email_administrator_required' using errcode='42501';end if;
 perform 1 from public.profiles p where p.id=actor and p.role='admin' for share;
 if not found then raise exception 'inquiry_email_administrator_required' using errcode='42501';end if;
 return actor;
end;
$$;

create function app_private.inquiry_email_contract_ready()
returns boolean language sql stable set search_path='' as $$
 select not pg_catalog.has_any_column_privilege('anon','public.contact_requests','INSERT')
  and not pg_catalog.has_any_column_privilege('authenticated','public.contact_requests','INSERT')
  and pg_catalog.has_function_privilege('authenticated','public.create_inquiry_submission(uuid,uuid,text,text,text,text,text)','EXECUTE')
  and exists(select 1 from pg_catalog.pg_trigger where tgrelid='public.contact_requests'::regclass
   and tgname='contact_requests_enqueue_inquiry_notification' and tgenabled in ('O','A'))
  and not exists(select 1 from public.contact_requests r where r.submission_id is not null
   and r.email_delivery_status<>'not_requested' and not exists(select 1 from app_private.inquiry_email_jobs j where j.contact_request_id=r.id));
$$;
create function app_private.record_inquiry_email_contract()
returns void language plpgsql security invoker set search_path='' as $$
begin
 if not app_private.inquiry_email_contract_ready() then raise exception 'inquiry_email_contract_incomplete' using errcode='42501';end if;
 update app_private.inquiry_email_dispatch_control set contract_applied_at=coalesce(contract_applied_at,pg_catalog.clock_timestamp()),
  revision=revision+1 where singleton;
end;
$$;
create function app_private.inquiry_email_signing_key()
returns text language sql stable security invoker set search_path='' as $$
 select pg_catalog.btrim(decrypted_secret) from vault.decrypted_secrets
  where name='myrealhub_inquiry_worker_signing_key';
$$;

create function app_private.post_inquiry_email_dispatch(target_headers jsonb)
returns bigint language sql security invoker set search_path='' as $$
 select net.http_post(url:='https://myrealhub.ca/api/internal/inquiry-email-worker',
  body:='{}'::jsonb,headers:=target_headers,timeout_milliseconds:=55000);
$$;

create function app_private.refresh_inquiry_email_dispatch_health()
returns void language plpgsql security invoker set search_path='' as $$
begin
 update app_private.inquiry_email_dispatch_events e set
  response_at=coalesce(e.response_at,r.created),http_status=r.status_code,
  worker_seen_at=coalesce(e.worker_seen_at,(select received_at from app_private.inquiry_worker_dispatches where nonce=e.nonce)),
  error_code=case when r.timed_out or r.error_msg is not null then 'dispatch_transport_failed'
   when r.status_code not between 200 and 299 then 'dispatch_http_failed'
   when not exists(select 1 from app_private.inquiry_worker_dispatches where nonce=e.nonce) then 'worker_not_observed' else null end
 from net._http_response r where r.id=e.request_id;
 update app_private.inquiry_email_dispatch_events set error_code='dispatch_response_missing'
  where response_at is null and enqueued_at<pg_catalog.clock_timestamp()-interval '90 seconds';
 delete from app_private.inquiry_email_dispatch_events where enqueued_at<pg_catalog.clock_timestamp()-interval '14 days';
end;
$$;

create function app_private.dispatch_inquiry_email_jobs()
returns jsonb language plpgsql security definer set search_path='' as $$
declare control app_private.inquiry_email_dispatch_control; secret text; nonce uuid; stamp text; signature text; request_id bigint;
begin
 if not pg_catalog.pg_try_advisory_xact_lock(pg_catalog.hashtextextended('myrealhub-inquiry-email-dispatch',0)) then
  return '{"status":"busy"}'::jsonb;
 end if;
 perform app_private.refresh_inquiry_email_dispatch_health();
 select * into strict control from app_private.inquiry_email_dispatch_control where singleton for update;
 update app_private.inquiry_email_dispatch_control set last_tick_at=pg_catalog.clock_timestamp() where singleton;
 if not control.enabled then
  update app_private.inquiry_email_dispatch_control set last_tick_outcome='disabled' where singleton;
  return '{"status":"disabled"}'::jsonb;
 end if;
 if not app_private.inquiry_email_contract_ready() then
  update app_private.inquiry_email_dispatch_control set last_tick_outcome='blocked',last_error_code='inquiry_email_contract_incomplete' where singleton;
  return '{"status":"blocked"}'::jsonb;
 end if;
 if not exists(select 1 from app_private.inquiry_email_jobs j where
  (j.state in ('ready','retry_wait') and j.next_attempt_at<=pg_catalog.clock_timestamp())
  or (j.state='processing' and j.lease_expires_at<=pg_catalog.clock_timestamp())) then
  update app_private.inquiry_email_dispatch_control set last_tick_outcome='idle',last_error_code=null where singleton;
  return '{"status":"idle"}'::jsonb;
 end if;
 if exists(select 1 from app_private.inquiry_email_dispatch_events where response_at is null
  and enqueued_at>pg_catalog.clock_timestamp()-interval '55 seconds') then return '{"status":"inflight"}'::jsonb;end if;
 secret:=app_private.inquiry_email_signing_key();
 if secret is null or secret !~ '^[0-9a-fA-F]{64}$' then
  update app_private.inquiry_email_dispatch_control set last_tick_outcome='blocked',last_error_code='worker_signing_key_missing' where singleton;
  return '{"status":"blocked"}'::jsonb;
 end if;
 nonce:=pg_catalog.gen_random_uuid();
 stamp:=pg_catalog.floor(extract(epoch from pg_catalog.clock_timestamp()))::bigint::text;
 signature:=pg_catalog.encode(extensions.hmac(
  'POST'||E'\n'||'/api/internal/inquiry-email-worker'||E'\n'||stamp||E'\n'||nonce::text||E'\n'||'{}',secret,'sha256'),'hex');
 request_id:=app_private.post_inquiry_email_dispatch(pg_catalog.jsonb_build_object(
  'Content-Type','application/json','x-myrealhub-worker-timestamp',stamp,
  'x-myrealhub-worker-nonce',nonce::text,'x-myrealhub-worker-signature',signature));
 insert into app_private.inquiry_email_dispatch_events(nonce,request_id) values(nonce,request_id);
 update app_private.inquiry_email_dispatch_control set last_tick_outcome='enqueued',last_error_code=null,last_enqueue_at=pg_catalog.clock_timestamp() where singleton;
 return '{"status":"enqueued"}'::jsonb;
exception when others then
 update app_private.inquiry_email_dispatch_control set last_tick_at=pg_catalog.clock_timestamp(),
  last_tick_outcome='failed',last_error_code='dispatch_enqueue_failed' where singleton;
 return '{"status":"failed"}'::jsonb;
end;
$$;

create function app_private.set_inquiry_email_dispatch_enabled(target_enabled boolean)
returns void language plpgsql security invoker set search_path='' as $$
declare scheduler_id bigint; secret text;
begin
 if target_enabled is null then raise exception 'invalid_dispatch_setting' using errcode='22023';end if;
 if target_enabled then
  if not app_private.inquiry_email_contract_ready() or
    (select contract_applied_at is null from app_private.inquiry_email_dispatch_control where singleton) then
   raise exception 'inquiry_email_contract_incomplete' using errcode='42501';
  end if;
  secret:=app_private.inquiry_email_signing_key();
  if secret is null or secret !~ '^[0-9a-fA-F]{64}$' then raise exception 'worker_signing_key_missing' using errcode='22023';end if;
 end if;
 select jobid into scheduler_id from cron.job where jobname='myrealhub-inquiry-email-dispatch' and username='postgres';
 if scheduler_id is null then raise exception 'inquiry_email_scheduler_missing' using errcode='22023';end if;
 update app_private.inquiry_email_dispatch_control set enabled=target_enabled,revision=revision+1 where singleton;
 perform cron.alter_job(scheduler_id,active:=target_enabled);
end;
$$;

select cron.schedule('myrealhub-inquiry-email-dispatch','* * * * *','select app_private.dispatch_inquiry_email_jobs();');
select cron.alter_job((select jobid from cron.job where jobname='myrealhub-inquiry-email-dispatch' and username='postgres'),active:=false);

-- Adopted legacy inquiries have a NULL submission ID. Fence their legacy
-- acknowledgements as soon as a queue job exists, including a racing UPDATE.
create function public.is_inquiry_notification_queued(target_request_id uuid)
returns boolean language plpgsql volatile security definer set search_path='' as $$
begin
 perform app_private.require_inquiry_email_worker();
 return exists(select 1 from app_private.inquiry_email_jobs where contact_request_id=target_request_id);
end;
$$;
create or replace function app_private.guard_queued_inquiry_email_result()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if current_user<>'postgres' and row(new.delivery_method,new.email_delivery_status,new.email_delivery_error,new.email_delivered_at)
  is distinct from row(old.delivery_method,old.email_delivery_status,old.email_delivery_error,old.email_delivered_at) then
  if old.submission_id is not null or (current_user='service_role' and public.is_inquiry_notification_queued(old.id)) then
   raise exception 'queued_inquiry_delivery_worker_required' using errcode='42501';
  end if;
 end if;
 return new;
end;
$$;

create function app_private.inquiry_has_unresolved_email_outcome(target_request_id uuid)
returns boolean language sql stable set search_path='' as $$
 select exists(select 1 from app_private.inquiry_email_attempts a
  join app_private.inquiry_email_jobs j on j.id=a.job_id
  where j.contact_request_id=target_request_id and a.outcome in ('started','unknown')
   and not exists(select 1 from app_private.inquiry_email_recoveries r
    where r.previous_job_id=j.id and r.resolution='confirmed_not_delivered'));
$$;

create function public.pause_inquiry_email_dispatch(target_expected_revision bigint)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_inquiry_email_administrator(); control app_private.inquiry_email_dispatch_control;
begin
 select * into strict control from app_private.inquiry_email_dispatch_control where singleton for update;
 if target_expected_revision is null or target_expected_revision<>control.revision then
  raise exception 'inquiry_dispatch_changed' using errcode='PT409';
 end if;
 perform app_private.set_inquiry_email_dispatch_enabled(false);
 return pg_catalog.jsonb_build_object('enabled',false,'revision',control.revision+1);
end;
$$;

-- Recovery and administrator projection are defined below. No secret, recipient,
-- raw MIME or submitted message is returned by the administrator API.

create function app_private.lock_inquiry_email_recovery_context(target_request_id uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare request public.contact_requests; provider public.provider_profiles; owner_id uuid;
 owner_valid boolean; profile_valid boolean; destination text;
begin
 select * into request from public.contact_requests where id=target_request_id;
 if not found then return null;end if;
 select user_id into owner_id from public.provider_profiles where id=request.provider_profile_id;
 perform 1 from auth.users u where u.id=owner_id and u.email_confirmed_at is not null
  and not coalesce(u.is_anonymous,false) and u.deleted_at is null
  and (u.banned_until is null or u.banned_until<=pg_catalog.clock_timestamp()) for share;
 owner_valid:=found;
 perform 1 from public.profiles where id=owner_id and role='provider' for share;
 profile_valid:=found;
 select * into provider from public.provider_profiles where id=request.provider_profile_id and user_id=owner_id for share;
 owner_valid:=owner_valid and profile_valid and found;
 select pg_catalog.lower(app_private.normalize_inquiry_text(notification_email)) into destination
  from public.provider_notification_preferences where provider_profile_id=request.provider_profile_id for share;
 if destination is null or pg_catalog.char_length(destination)>254
  or destination !~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$'
  or destination ~ U&'[\00A0\1680\2000-\200A\2028\2029\202F\205F\3000\FEFF]' then destination:=null;end if;
 return pg_catalog.jsonb_build_object('owner_valid',owner_valid,'owner_id',owner_id,
  'destination',destination,'optional_enabled',coalesce(provider.new_message_email_enabled,false),
  'provider_name',coalesce(nullif(pg_catalog.btrim(provider.business_name),''),nullif(pg_catalog.btrim(provider.display_name),''),'Provider'));
end;
$$;

create function public.recover_inquiry_email_notification(
 target_request_id uuid,target_expected_job_id uuid,target_expected_revision bigint,
 target_expected_request_updated_at timestamptz,target_operation_id uuid,target_resolution text
)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_inquiry_email_administrator();
 prior app_private.inquiry_email_recoveries; request public.contact_requests;
 previous app_private.inquiry_email_jobs; next_job app_private.inquiry_email_jobs;
 context jsonb; snapshot jsonb; generation integer; kind text; uncertain boolean;
begin
 if target_request_id is null or target_operation_id is null or target_resolution is null
  or target_resolution not in ('definite_failure','confirmed_not_delivered') then
  raise exception 'invalid_inquiry_email_recovery' using errcode='22023';
 end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(actor::text||':'||target_operation_id::text,0));
 select * into prior from app_private.inquiry_email_recoveries where actor_id=actor and operation_id=target_operation_id;
 if found then
  if prior.contact_request_id<>target_request_id or prior.previous_job_id is distinct from target_expected_job_id
   or prior.expected_revision is distinct from target_expected_revision
   or prior.expected_request_updated_at is distinct from target_expected_request_updated_at
   or prior.resolution<>target_resolution then raise exception 'inquiry_recovery_operation_conflict' using errcode='PT409';end if;
  select * into next_job from app_private.inquiry_email_jobs where id=prior.new_job_id;
  return pg_catalog.jsonb_build_object('job_id',next_job.id,'request_id',target_request_id,
   'generation',next_job.generation,'revision',next_job.revision::text,'already_requested',true);
 end if;
 context:=app_private.lock_inquiry_email_recovery_context(target_request_id);
 if context is null or not (context->>'owner_valid')::boolean then
  raise exception 'provider_owner_unavailable' using errcode='22023';
 end if;
 if context->>'destination' is null then raise exception 'recipient_unavailable' using errcode='22023';end if;
 if target_expected_job_id is not null then
  select * into previous from app_private.inquiry_email_jobs where id=target_expected_job_id and contact_request_id=target_request_id for update;
  if not found or target_expected_revision is null or previous.revision<>target_expected_revision
   or previous.state<>'needs_attention'
   or exists(select 1 from app_private.inquiry_email_jobs j where j.contact_request_id=target_request_id and j.generation>previous.generation) then
   raise exception 'inquiry_email_job_changed' using errcode='PT409';
  end if;
  if previous.provider_user_id::text is distinct from context->>'owner_id' then
   raise exception 'provider_owner_changed' using errcode='22023';
  end if;
 end if;
 -- Owner/profile/provider locks precede job/request locks, as in the worker.
 select * into request from public.contact_requests where id=target_request_id for update;
 if not found or request.email_delivery_status in ('sent','not_requested')
  or exists(select 1 from app_private.inquiry_email_jobs j where j.contact_request_id=target_request_id and j.state='sent')
  or exists(select 1 from app_private.inquiry_email_attempts a join app_private.inquiry_email_jobs j on j.id=a.job_id
   where j.contact_request_id=target_request_id and a.outcome='accepted') then
  raise exception 'inquiry_email_recovery_not_allowed' using errcode='22023';
 end if;
 kind:=case when request.delivery_method='email' then 'relay' else 'inbox_alert' end;
 if kind='inbox_alert' and not (context->>'optional_enabled')::boolean then
  raise exception 'provider_notifications_disabled' using errcode='22023';
 end if;
 if target_expected_job_id is null then
  if request.submission_id is not null or target_expected_revision is not null
   or target_expected_request_updated_at is null or request.updated_at<>target_expected_request_updated_at
   or exists(select 1 from app_private.inquiry_email_jobs where contact_request_id=target_request_id) then
   raise exception 'inquiry_email_job_changed' using errcode='PT409';
  end if;
  if not app_private.inquiry_email_contract_ready() or
   not coalesce((select contract_applied_at<pg_catalog.clock_timestamp()-interval '30 minutes'
    from app_private.inquiry_email_dispatch_control where singleton),false) then
   raise exception 'legacy_delivery_not_quiescent' using errcode='22023';
  end if;
  uncertain:=true;generation:=1;
  snapshot:=pg_catalog.jsonb_build_object('provider_name',context->>'provider_name',
   'sender_name',request.sender_name,'sender_email',request.sender_email,'sender_phone',request.sender_phone,
   'subject',request.subject,'message',request.message);
 else
  uncertain:=app_private.inquiry_has_unresolved_email_outcome(target_request_id);
  generation:=previous.generation+1;snapshot:=previous.message_snapshot;
 end if;
 if uncertain and target_resolution<>'confirmed_not_delivered' then
  raise exception 'inquiry_delivery_review_required' using errcode='22023';
 end if;
 if previous.id is not null then
  update app_private.inquiry_email_jobs set state='cancelled',completed_at=pg_catalog.clock_timestamp()
   where id=previous.id;
 end if;
 insert into app_private.inquiry_email_jobs(contact_request_id,generation,notification_kind,provider_user_id,recipient_email,message_snapshot)
  values(request.id,generation,kind,(context->>'owner_id')::uuid,context->>'destination',snapshot) returning * into next_job;
 insert into app_private.inquiry_email_recoveries(actor_id,operation_id,contact_request_id,previous_job_id,expected_revision,
  expected_request_updated_at,resolution,new_job_id)
 values(actor,target_operation_id,request.id,previous.id,target_expected_revision,target_expected_request_updated_at,target_resolution,next_job.id);
 update public.contact_requests set email_delivery_status='pending',email_delivery_error=null,email_delivered_at=null where id=request.id;
 return pg_catalog.jsonb_build_object('job_id',next_job.id,'request_id',request.id,'generation',next_job.generation,
  'revision',next_job.revision::text,'already_requested',false);
end;
$$;

create function app_private.inquiry_email_recovery_blocker(target_job_id uuid)
returns text language plpgsql stable security invoker set search_path='' as $$
declare job app_private.inquiry_email_jobs; request public.contact_requests; provider public.provider_profiles; destination text;
begin
 select * into job from app_private.inquiry_email_jobs where id=target_job_id;
 if not found then return 'job_unavailable';end if;
 if job.state='sent' then return 'already_accepted';end if;
 if job.state='cancelled' then return 'notification_cancelled';end if;
 if job.state<>'needs_attention' then return 'delivery_in_progress';end if;
 select * into request from public.contact_requests where id=job.contact_request_id;
 if request.email_delivery_status in ('sent','not_requested') or exists(select 1 from app_private.inquiry_email_jobs
  where contact_request_id=request.id and state='sent') or exists(select 1 from app_private.inquiry_email_attempts a
   join app_private.inquiry_email_jobs j on j.id=a.job_id where j.contact_request_id=request.id and a.outcome='accepted')
  then return 'already_accepted';end if;
 select * into provider from public.provider_profiles where id=request.provider_profile_id;
 if provider.user_id is distinct from job.provider_user_id then return 'provider_owner_changed';end if;
 if not exists(select 1 from auth.users u join public.profiles p on p.id=u.id where u.id=job.provider_user_id
  and p.role='provider' and u.email_confirmed_at is not null and u.deleted_at is null and not coalesce(u.is_anonymous,false)
  and (u.banned_until is null or u.banned_until<=pg_catalog.now())) then return 'provider_owner_unavailable';end if;
 if job.notification_kind='inbox_alert' and not provider.new_message_email_enabled then return 'notification_disabled';end if;
 select pg_catalog.lower(app_private.normalize_inquiry_text(notification_email)) into destination
  from public.provider_notification_preferences where provider_profile_id=provider.id;
 if destination is null or pg_catalog.length(destination)>254 or destination !~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$'
  or destination ~ U&'[\00A0\1680\2000-\200A\2028\2029\202F\205F\3000\FEFF]' then return 'recipient_unavailable';end if;
 return null;
end;
$$;

create function public.get_admin_inquiry_email_operations(target_filter text default 'needs_attention',target_page integer default 1)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_inquiry_email_administrator(); control app_private.inquiry_email_dispatch_control;
 rows jsonb; total integer; health jsonb; scheduler jsonb; latest_event jsonb; legacy_ready boolean;
begin
 if target_filter is null or target_filter not in ('needs_attention','active','all','sent','legacy')
  or target_page is null or target_page not between 1 and 10000 then
  raise exception 'invalid_inquiry_email_filter' using errcode='22023';
 end if;
 perform app_private.refresh_inquiry_email_dispatch_health();
 select * into strict control from app_private.inquiry_email_dispatch_control where singleton;
 legacy_ready:=app_private.inquiry_email_contract_ready() and control.contract_applied_at<pg_catalog.clock_timestamp()-interval '30 minutes';
 select pg_catalog.jsonb_build_object('active',active,'schedule',schedule,'last_status',
  (select status from cron.job_run_details d where d.jobid=c.jobid order by d.start_time desc limit 1))
 into scheduler from cron.job c where jobname='myrealhub-inquiry-email-dispatch' and username='postgres';
 select pg_catalog.jsonb_build_object('enqueued_at',enqueued_at,'response_at',response_at,'http_status',http_status,
  'worker_seen_at',worker_seen_at,'error_code',error_code) into latest_event
 from app_private.inquiry_email_dispatch_events order by enqueued_at desc limit 1;
 with latest as (select distinct on(contact_request_id) * from app_private.inquiry_email_jobs order by contact_request_id,generation desc)
 select pg_catalog.jsonb_build_object(
  'needs_attention',count(*) filter(where state='needs_attention'),'ready',count(*) filter(where state='ready'),
  'processing',count(*) filter(where state='processing'),'retry_wait',count(*) filter(where state='retry_wait'),
  'sent',count(*) filter(where state='sent'),'cancelled',count(*) filter(where state='cancelled'),
  'stale_due',count(*) filter(where (state in ('ready','retry_wait') and next_attempt_at<pg_catalog.clock_timestamp()-interval '5 minutes')
    or (state='processing' and lease_expires_at<pg_catalog.clock_timestamp())),
  'oldest_due_at',min(next_attempt_at) filter(where state in ('ready','retry_wait'))
 ) into health from latest;
 health:=health||pg_catalog.jsonb_build_object('legacy',
  (select count(*) from public.contact_requests r where r.submission_id is null and r.email_delivery_status in ('pending','failed')
   and not exists(select 1 from app_private.inquiry_email_jobs j where j.contact_request_id=r.id)),
  'orphaned_keyed',(select count(*) from public.contact_requests r where r.submission_id is not null and r.email_delivery_status<>'not_requested'
   and not exists(select 1 from app_private.inquiry_email_jobs j where j.contact_request_id=r.id)));
 if target_filter='legacy' then
  select count(*) into total from public.contact_requests r where r.submission_id is null and r.email_delivery_status in ('pending','failed')
   and not exists(select 1 from app_private.inquiry_email_jobs j where j.contact_request_id=r.id);
  select coalesce(pg_catalog.jsonb_agg(row),'[]') into rows from (
   select pg_catalog.jsonb_build_object('request_id',r.id,'job_id',null,'revision',null,'generation',0,'state','legacy_review',
    'provider_id',r.provider_profile_id,'provider_name',coalesce(p.business_name,p.display_name,'Provider'),
    'created_at',r.created_at,'updated_at',r.updated_at,'attempt_count',0,'last_error_code','legacy_outcome_unconfirmed',
    'next_attempt_at',null,'needs_confirmation',true,'blocked_reason',case when coalesce(legacy_ready,false) then null else 'legacy_delivery_not_quiescent' end,
    'attempts','[]'::jsonb,'prior_generations',0) row
   from public.contact_requests r join public.provider_profiles p on p.id=r.provider_profile_id
   where r.submission_id is null and r.email_delivery_status in ('pending','failed')
    and not exists(select 1 from app_private.inquiry_email_jobs j where j.contact_request_id=r.id)
   order by r.created_at desc,r.id limit 25 offset(target_page-1)*25
  ) q;
 else
  with latest as (select distinct on(contact_request_id) * from app_private.inquiry_email_jobs order by contact_request_id,generation desc)
  select count(*) into total from latest where target_filter='all' or state=target_filter
   or (target_filter='active' and state in ('ready','retry_wait','processing'));
  with latest as (select distinct on(contact_request_id) * from app_private.inquiry_email_jobs order by contact_request_id,generation desc)
  select coalesce(pg_catalog.jsonb_agg(row),'[]') into rows from (
   select pg_catalog.jsonb_build_object('request_id',j.contact_request_id,'job_id',j.id,'revision',j.revision::text,'generation',j.generation,
    'state',j.state,'provider_id',r.provider_profile_id,'provider_name',coalesce(j.message_snapshot->>'provider_name','Provider'),
    'created_at',j.created_at,'updated_at',r.updated_at,'attempt_count',j.attempt_count,'last_error_code',j.last_error_code,
    'next_attempt_at',j.next_attempt_at,'needs_confirmation',app_private.inquiry_has_unresolved_email_outcome(j.contact_request_id),
    'blocked_reason',app_private.inquiry_email_recovery_blocker(j.id),'prior_generations',j.generation-1,
    'attempts',(select coalesce(pg_catalog.jsonb_agg(a),'[]') from (
      select a.attempt_number,a.outcome,a.error_code,a.started_at,a.finished_at,p.generation
      from app_private.inquiry_email_attempts a join app_private.inquiry_email_jobs p on p.id=a.job_id
      where p.contact_request_id=j.contact_request_id order by p.generation desc,a.attempt_number desc limit 24
     ) a)
   ) row from latest j join public.contact_requests r on r.id=j.contact_request_id
   where target_filter='all' or j.state=target_filter or (target_filter='active' and j.state in ('ready','retry_wait','processing'))
   order by j.created_at desc,j.id limit 25 offset(target_page-1)*25
  ) q;
 end if;
 return pg_catalog.jsonb_build_object('health',health,'jobs',rows,'total',total,'page',target_page,'page_size',25,
  'dispatch',pg_catalog.jsonb_build_object('enabled',control.enabled,'revision',control.revision::text,
   'last_tick_at',control.last_tick_at,'last_tick_outcome',control.last_tick_outcome,'last_enqueue_at',control.last_enqueue_at,
   'last_error_code',control.last_error_code,'signing_key_configured',coalesce(app_private.inquiry_email_signing_key() ~ '^[0-9a-fA-F]{64}$',false),
   'contract_ready',app_private.inquiry_email_contract_ready(),'last_worker_seen_at',(select max(received_at) from app_private.inquiry_worker_dispatches),
   'scheduler',scheduler,'last_request',latest_event));
end;
$$;

do $$
declare f record;
begin
 for f in select p.oid::regprocedure signature from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='app_private'
 loop
  execute pg_catalog.format('alter function %s owner to postgres',f.signature);
  execute pg_catalog.format('revoke all on function %s from public,anon,authenticated,service_role',f.signature);
 end loop;
 for f in select p.oid::regprocedure signature from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and p.proname in ('is_inquiry_notification_queued','pause_inquiry_email_dispatch',
   'recover_inquiry_email_notification','get_admin_inquiry_email_operations')
 loop
  execute pg_catalog.format('alter function %s owner to postgres',f.signature);
  execute pg_catalog.format('revoke all on function %s from public,anon,authenticated,service_role',f.signature);
 end loop;
end;
$$;
grant execute on function public.is_inquiry_notification_queued(uuid) to service_role;
grant execute on function public.pause_inquiry_email_dispatch(bigint) to authenticated;
grant execute on function public.recover_inquiry_email_notification(uuid,uuid,bigint,timestamptz,uuid,text) to authenticated;
grant execute on function public.get_admin_inquiry_email_operations(text,integer) to authenticated;

commit;

