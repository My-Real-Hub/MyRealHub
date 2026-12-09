begin;

create table app_private.inquiry_email_attempts (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references app_private.inquiry_email_jobs(id) on delete cascade,
  attempt_number integer not null check (attempt_number between 1 and 6),
  lease_token uuid not null,
  outcome text not null default 'started'
    check (outcome in ('started','accepted','temporary_failure','permanent_failure','unknown')),
  error_code text check (error_code is null or error_code ~ '^[a-z][a-z0-9_]{0,63}$'),
  started_at timestamptz not null default clock_timestamp(),
  finished_at timestamptz,
  unique(job_id,attempt_number),
  check ((outcome='started' and finished_at is null) or (outcome<>'started' and finished_at is not null))
);
create table app_private.inquiry_worker_dispatches (
  nonce uuid primary key,
  signed_at timestamptz not null,
  received_at timestamptz not null default clock_timestamp(),
  job_id uuid references app_private.inquiry_email_jobs(id) on delete set null,
  lease_token uuid,
  result text not null default 'received'
    check (result in ('received','claimed','idle','handled','completed','interrupted')),
  finished_at timestamptz
);
create index inquiry_worker_dispatches_received_idx on app_private.inquiry_worker_dispatches(received_at);
alter table app_private.inquiry_email_attempts enable row level security;
alter table app_private.inquiry_worker_dispatches enable row level security;
revoke all on app_private.inquiry_email_attempts,app_private.inquiry_worker_dispatches from public,anon,authenticated,service_role;

create function app_private.require_inquiry_email_worker()
returns void language plpgsql security invoker set search_path='' as $$
begin
  -- SECURITY DEFINER changes current_user. The session's SET ROLE still records
  -- PostgREST's verified caller role, even through nested definer functions.
  -- A forged JWT setting in a widened authenticated grant cannot satisfy this.
  if pg_catalog.current_setting('role',true) is distinct from 'service_role' then
    raise exception 'trusted_inquiry_worker_required' using errcode='42501';
  end if;
end;
$$;

create function app_private.lock_inquiry_email_context(target_job_id uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  job app_private.inquiry_email_jobs;
  request public.contact_requests;
  owner_valid boolean:=false;
  profile_valid boolean:=false;
  provider public.provider_profiles;
  destination text;
begin
  select j.* into job from app_private.inquiry_email_jobs j where j.id=target_job_id;
  if not found then return null; end if;
  select r.* into request from public.contact_requests r where r.id=job.contact_request_id;
  if not found then return null; end if;
  -- Acquire ownership locks BEFORE the job lock, in Auth/profile/provider order.
  -- Account deletion/email synchronization acquire these rows in the same order.
  perform 1 from auth.users u where u.id=job.provider_user_id
    and u.email_confirmed_at is not null and not coalesce(u.is_anonymous,false)
    and u.deleted_at is null and (u.banned_until is null or u.banned_until<=pg_catalog.clock_timestamp()) for share;
  owner_valid:=found;
  perform 1 from public.profiles p where p.id=job.provider_user_id and p.role='provider' for share;
  profile_valid:=found;
  select p.* into provider from public.provider_profiles p
    where p.id=request.provider_profile_id and p.user_id=job.provider_user_id for share;
  owner_valid:=owner_valid and profile_valid and found;
  select pg_catalog.lower(app_private.normalize_inquiry_text(p.notification_email)) into destination
    from public.provider_notification_preferences p where p.provider_profile_id=request.provider_profile_id for share;
  return pg_catalog.jsonb_build_object(
    'owner_valid',owner_valid,'optional_enabled',coalesce(provider.new_message_email_enabled,false),
    'destination_matches',destination is not null and destination=job.recipient_email,
    'public_status',request.email_delivery_status
  );
end;
$$;

create function app_private.inquiry_email_is_uncertain(target_job_id uuid)
returns boolean language sql stable set search_path='' as $$
  select exists(select 1 from app_private.inquiry_email_attempts a
    where a.job_id=target_job_id and a.outcome in ('started','unknown','accepted'));
$$;

create function app_private.stop_inquiry_email_job(target_job_id uuid, target_code text, cancel_unsent boolean default false)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare job app_private.inquiry_email_jobs; final_state text:=case when cancel_unsent then 'cancelled' else 'needs_attention' end;
begin
  select j.* into strict job from app_private.inquiry_email_jobs j where j.id=target_job_id;
  update app_private.inquiry_email_jobs set state=final_state,lease_token=null,lease_expires_at=null,
    last_error_code=target_code,completed_at=pg_catalog.clock_timestamp() where id=job.id;
  update public.contact_requests set
    email_delivery_status=case when cancel_unsent then 'not_requested'::public.contact_email_delivery_status
      else 'failed'::public.contact_email_delivery_status end,
    email_delivery_error=case when cancel_unsent then null else 'Email notification needs attention. Your inquiry remains saved.' end,
    email_delivered_at=null
  where id=job.contact_request_id and email_delivery_status<>'sent';
  update app_private.inquiry_worker_dispatches set result='handled',finished_at=pg_catalog.clock_timestamp()
    where job_id=job.id and lease_token=job.lease_token and result='claimed';
  return pg_catalog.jsonb_build_object('status','handled','state',final_state);
end;
$$;

create function app_private.inquiry_email_stop_reason(job app_private.inquiry_email_jobs, context jsonb)
returns text language plpgsql security invoker set search_path='' as $$
begin
  if context is null or not coalesce((context->>'owner_valid')::boolean,false) then return 'provider_owner_unavailable'; end if;
  if context->>'public_status' is distinct from 'pending' then return 'delivery_state_inconsistent'; end if;
  if job.notification_kind='inbox_alert' and not (context->>'optional_enabled')::boolean then
    return case when app_private.inquiry_email_is_uncertain(job.id)
      then 'notification_disabled_uncertain' else 'notification_disabled' end;
  end if;
  if not coalesce((context->>'destination_matches')::boolean,false) then return 'notification_destination_changed'; end if;
  if job.attempt_count>=6 then return 'attempt_limit_reached'; end if;
  if job.first_attempt_at is not null and job.first_attempt_at+interval '23 hours'<=pg_catalog.clock_timestamp() then
    return 'idempotency_window_expired';
  end if;
  return null;
end;
$$;

create function public.claim_inquiry_email_job(target_nonce uuid, target_signed_at timestamptz)
returns jsonb language plpgsql security definer set search_path='' as $$
declare candidate uuid; context jsonb; job app_private.inquiry_email_jobs; reason text; token uuid; inserted integer;
begin
  perform app_private.require_inquiry_email_worker();
  if target_nonce is null or target_signed_at is null
    or target_signed_at<pg_catalog.clock_timestamp()-interval '120 seconds'
    or target_signed_at>pg_catalog.clock_timestamp()+interval '10 seconds' then
    raise exception 'invalid_inquiry_worker_dispatch' using errcode='22023';
  end if;
  delete from app_private.inquiry_worker_dispatches where received_at<pg_catalog.clock_timestamp()-interval '7 days';
  insert into app_private.inquiry_worker_dispatches(nonce,signed_at) values(target_nonce,target_signed_at) on conflict do nothing;
  get diagnostics inserted=row_count;
  if inserted=0 then return '{"status":"replayed"}'::jsonb; end if;
  select j.id into candidate from app_private.inquiry_email_jobs j
    where (j.state in ('ready','retry_wait') and j.next_attempt_at<=pg_catalog.clock_timestamp())
      or (j.state='processing' and j.lease_expires_at<=pg_catalog.clock_timestamp())
    order by coalesce(j.lease_expires_at,j.next_attempt_at),j.created_at,j.id limit 1;
  if candidate is not null then
    context:=app_private.lock_inquiry_email_context(candidate);
    select j.* into job from app_private.inquiry_email_jobs j where j.id=candidate
      and ((j.state in ('ready','retry_wait') and j.next_attempt_at<=pg_catalog.clock_timestamp())
        or (j.state='processing' and j.lease_expires_at<=pg_catalog.clock_timestamp()))
      for update skip locked;
  end if;
  if job.id is null then
    update app_private.inquiry_worker_dispatches set result='idle',finished_at=pg_catalog.clock_timestamp() where nonce=target_nonce;
    return '{"status":"idle"}'::jsonb;
  end if;
  if job.state='processing' then
    update app_private.inquiry_email_attempts set outcome='unknown',error_code='worker_interrupted',finished_at=pg_catalog.clock_timestamp()
      where job_id=job.id and lease_token=job.lease_token and outcome='started';
    update app_private.inquiry_worker_dispatches set result='interrupted',finished_at=pg_catalog.clock_timestamp()
      where job_id=job.id and lease_token=job.lease_token and result='claimed';
  end if;
  reason:=app_private.inquiry_email_stop_reason(job,context);
  if reason is not null then
    perform app_private.stop_inquiry_email_job(job.id,reason,reason='notification_disabled');
    update app_private.inquiry_worker_dispatches set job_id=job.id,result='handled',finished_at=pg_catalog.clock_timestamp() where nonce=target_nonce;
    return '{"status":"handled"}'::jsonb;
  end if;
  token:=pg_catalog.gen_random_uuid();
  update app_private.inquiry_email_jobs set state='processing',lease_token=token,
    lease_expires_at=pg_catalog.clock_timestamp()+interval '120 seconds',completed_at=null where id=job.id returning * into job;
  update app_private.inquiry_worker_dispatches set job_id=job.id,lease_token=token,result='claimed' where nonce=target_nonce;
  return pg_catalog.jsonb_build_object('status','claimed','job',pg_catalog.jsonb_build_object(
    'id',job.id,'contact_request_id',job.contact_request_id,'notification_kind',job.notification_kind,
    'recipient_email',job.recipient_email,'message_snapshot',job.message_snapshot,'idempotency_key',job.idempotency_key,
    'lease_token',job.lease_token,'lease_expires_at',job.lease_expires_at,'attempt_count',job.attempt_count,
    'delivery_payload',job.delivery_payload
  ));
end;
$$;

create function app_private.lock_leased_inquiry_email_job(target_job_id uuid,target_lease_token uuid)
returns app_private.inquiry_email_jobs language plpgsql security invoker set search_path='' as $$
declare job app_private.inquiry_email_jobs;
begin
  select j.* into job from app_private.inquiry_email_jobs j where j.id=target_job_id for update;
  if not found or target_lease_token is null or job.state<>'processing'
    or job.lease_token is distinct from target_lease_token or job.lease_expires_at<=pg_catalog.clock_timestamp() then
    raise exception 'inquiry_email_lease_lost' using errcode='42501';
  end if;
  return job;
end;
$$;

create function public.prepare_inquiry_email_job(target_job_id uuid,target_lease_token uuid,target_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare job app_private.inquiry_email_jobs;
begin
  perform app_private.require_inquiry_email_worker();
  perform app_private.lock_inquiry_email_context(target_job_id);
  job:=app_private.lock_leased_inquiry_email_job(target_job_id,target_lease_token);
  if target_payload is null or pg_catalog.jsonb_typeof(target_payload)<>'object'
    or target_payload->>'version' is distinct from '1'
    or target_payload->>'recipient' is distinct from job.recipient_email
    or target_payload->>'message_id' is distinct from ('<inquiry-'||job.idempotency_key::text||'@myrealhub.ca>')
    or coalesce(target_payload->>'from_address','') !~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$'
    or coalesce(target_payload->>'transport_binding','') !~ '^[0-9a-f]{64}$'
    or pg_catalog.length(coalesce(target_payload->>'raw_base64','')) not between 16 and 200000
    or coalesce(target_payload->>'raw_base64','') !~ '^[A-Za-z0-9+/]+={0,2}$' then
    raise exception 'invalid_inquiry_email_payload' using errcode='22023';
  end if;
  if job.delivery_payload is not null then
    if job.delivery_payload is distinct from target_payload then
      raise exception 'inquiry_email_payload_conflict' using errcode='PT409';
    end if;
    return job.delivery_payload;
  end if;
  update app_private.inquiry_email_jobs set delivery_payload=target_payload where id=job.id;
  return target_payload;
end;
$$;

create function public.start_inquiry_email_attempt(target_job_id uuid,target_lease_token uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare job app_private.inquiry_email_jobs; context jsonb; reason text; attempt_id uuid;
begin
  perform app_private.require_inquiry_email_worker();
  context:=app_private.lock_inquiry_email_context(target_job_id);
  job:=app_private.lock_leased_inquiry_email_job(target_job_id,target_lease_token);
  if exists(select 1 from app_private.inquiry_email_attempts a where a.job_id=job.id and a.lease_token=target_lease_token and a.outcome='started') then
    raise exception 'inquiry_email_attempt_already_started' using errcode='PT409';
  end if;
  reason:=app_private.inquiry_email_stop_reason(job,context);
  if reason is not null then return app_private.stop_inquiry_email_job(job.id,reason,reason='notification_disabled'); end if;
  if job.delivery_payload is null then raise exception 'inquiry_email_payload_required' using errcode='22023'; end if;
  update app_private.inquiry_email_jobs set attempt_count=attempt_count+1,
    first_attempt_at=coalesce(first_attempt_at,pg_catalog.clock_timestamp()),last_attempt_at=pg_catalog.clock_timestamp()
    where id=job.id returning * into job;
  insert into app_private.inquiry_email_attempts(job_id,attempt_number,lease_token)
    values(job.id,job.attempt_count,target_lease_token) returning id into attempt_id;
  return pg_catalog.jsonb_build_object('status','send','attempt_id',attempt_id,
    'lease_expires_at',job.lease_expires_at,'payload',job.delivery_payload);
end;
$$;

create function public.pause_inquiry_email_job(target_job_id uuid,target_lease_token uuid,target_error_code text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare job app_private.inquiry_email_jobs;
begin
  perform app_private.require_inquiry_email_worker();
  if target_error_code is null or target_error_code not in ('worker_configuration_invalid','payload_invalid','sender_configuration_changed') then
    raise exception 'invalid_inquiry_email_error' using errcode='22023';
  end if;
  perform app_private.lock_inquiry_email_context(target_job_id);
  job:=app_private.lock_leased_inquiry_email_job(target_job_id,target_lease_token);
  if exists(select 1 from app_private.inquiry_email_attempts a where a.job_id=job.id and a.lease_token=target_lease_token and a.outcome='started') then
    raise exception 'inquiry_email_attempt_requires_result' using errcode='PT409';
  end if;
  return app_private.stop_inquiry_email_job(job.id,target_error_code,false);
end;
$$;

create function public.finish_inquiry_email_attempt(
  target_job_id uuid,target_lease_token uuid,target_attempt_id uuid,
  target_outcome text,target_error_code text default null,target_retry_after_seconds integer default null
)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  job app_private.inquiry_email_jobs;
  attempt app_private.inquiry_email_attempts;
  delay_seconds integer;
  retry_at timestamptz;
  final_state text;
  final_code text;
begin
  perform app_private.require_inquiry_email_worker();
  if target_outcome is null or target_outcome not in ('accepted','temporary_failure','permanent_failure','unknown')
    or (target_outcome='accepted' and target_error_code is not null)
    or (target_outcome<>'accepted' and (target_error_code is null or target_error_code not in
      ('smtp_temporary_failure','smtp_permanent_rejection','smtp_authentication_failed','smtp_outcome_unknown',
       'worker_configuration_invalid','payload_invalid','sender_configuration_changed'))) then
    raise exception 'invalid_inquiry_email_result' using errcode='22023';
  end if;
  perform app_private.lock_inquiry_email_context(target_job_id);
  select j.* into job from app_private.inquiry_email_jobs j where j.id=target_job_id for update;
  select a.* into attempt from app_private.inquiry_email_attempts a where a.id=target_attempt_id
    and a.job_id=target_job_id and a.lease_token=target_lease_token for update;
  if not found then raise exception 'inquiry_email_attempt_not_found' using errcode='42501'; end if;
  if attempt.outcome<>'started' then
    if attempt.outcome=target_outcome and attempt.error_code is not distinct from target_error_code then
      return '{"status":"already_recorded"}'::jsonb;
    end if;
    raise exception 'inquiry_email_result_conflict' using errcode='PT409';
  end if;
  if job.state<>'processing' or job.lease_token is distinct from target_lease_token
    or job.lease_expires_at<=pg_catalog.clock_timestamp() then
    raise exception 'inquiry_email_lease_lost' using errcode='42501';
  end if;
  update app_private.inquiry_email_attempts set outcome=target_outcome,error_code=target_error_code,
    finished_at=pg_catalog.clock_timestamp() where id=attempt.id;
  if target_outcome='accepted' then
    final_state:='sent'; final_code:=null;
  elsif target_outcome='permanent_failure' then
    final_state:='needs_attention'; final_code:=target_error_code;
  elsif job.attempt_count>=6 then
    final_state:='needs_attention'; final_code:='attempt_limit_reached';
  else
    delay_seconds:=(array[60,300,900,3600,14400])[job.attempt_count];
    if target_retry_after_seconds is not null and target_retry_after_seconds>0 then
      delay_seconds:=greatest(delay_seconds,target_retry_after_seconds);
    end if;
    retry_at:=pg_catalog.clock_timestamp()+pg_catalog.make_interval(secs=>delay_seconds);
    if retry_at>=job.first_attempt_at+interval '23 hours' then
      final_state:='needs_attention'; final_code:='idempotency_window_expired';
    else
      final_state:='retry_wait'; final_code:=target_error_code;
    end if;
  end if;
  update app_private.inquiry_email_jobs set state=final_state,last_error_code=final_code,
    lease_token=null,lease_expires_at=null,next_attempt_at=coalesce(retry_at,next_attempt_at),
    completed_at=case when final_state in ('sent','needs_attention') then pg_catalog.clock_timestamp() else null end
    where id=job.id;
  update public.contact_requests set
    email_delivery_status=case when final_state='sent' then 'sent'::public.contact_email_delivery_status
      when final_state='needs_attention' then 'failed'::public.contact_email_delivery_status
      else 'pending'::public.contact_email_delivery_status end,
    email_delivery_error=case when final_state='needs_attention' then 'Email notification needs attention. Your inquiry remains saved.' else null end,
    email_delivered_at=case when final_state='sent' then pg_catalog.clock_timestamp() else null end
    where id=job.contact_request_id;
  update app_private.inquiry_worker_dispatches set result='completed',finished_at=pg_catalog.clock_timestamp()
    where job_id=job.id and lease_token=target_lease_token and result='claimed';
  return pg_catalog.jsonb_build_object('status','recorded','state',final_state);
end;
$$;

-- No private schema/table grants are needed by the service client. Public,
-- narrowly scoped definer RPCs validate the actual session role themselves.
do $$
declare f record;
begin
  for f in select p.oid::regprocedure signature from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='app_private'
  loop
    execute pg_catalog.format('alter function %s owner to postgres',f.signature);
    execute pg_catalog.format('revoke all on function %s from public,anon,authenticated,service_role',f.signature);
  end loop;
  for f in select p.oid::regprocedure signature from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname in ('claim_inquiry_email_job','prepare_inquiry_email_job',
      'start_inquiry_email_attempt','pause_inquiry_email_job','finish_inquiry_email_attempt')
  loop
    execute pg_catalog.format('alter function %s owner to postgres',f.signature);
    execute pg_catalog.format('revoke all on function %s from public,anon,authenticated,service_role',f.signature);
    execute pg_catalog.format('grant execute on function %s to service_role',f.signature);
  end loop;
end;
$$;

commit;
