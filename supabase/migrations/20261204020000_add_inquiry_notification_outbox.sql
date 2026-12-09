begin;

create table app_private.inquiry_email_jobs (
  id uuid primary key default gen_random_uuid(),
  contact_request_id uuid not null references public.contact_requests(id) on delete cascade,
  generation integer not null default 1 check (generation >= 1),
  notification_kind text not null check (notification_kind in ('relay','inbox_alert')),
  provider_user_id uuid not null,
  recipient_email text,
  message_snapshot jsonb not null check (jsonb_typeof(message_snapshot)='object'),
  idempotency_key uuid not null default gen_random_uuid() unique,
  state text not null default 'ready'
    check (state in ('ready','processing','retry_wait','needs_attention','sent','cancelled')),
  attempt_count integer not null default 0 check (attempt_count between 0 and 6),
  next_attempt_at timestamptz not null default now(),
  first_attempt_at timestamptz,
  last_attempt_at timestamptz,
  lease_token uuid,
  lease_expires_at timestamptz,
  delivery_payload jsonb check (delivery_payload is null or jsonb_typeof(delivery_payload)='object'),
  last_error_code text check (last_error_code is null or last_error_code ~ '^[a-z][a-z0-9_]{0,63}$'),
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (contact_request_id,generation),
  constraint inquiry_email_jobs_lease_check check (
    (state='processing' and lease_token is not null and lease_expires_at is not null)
    or (state<>'processing' and lease_token is null and lease_expires_at is null)
  ),
  constraint inquiry_email_jobs_attempt_time_check check (
    (attempt_count=0 and first_attempt_at is null and last_attempt_at is null)
    or (attempt_count>0 and first_attempt_at is not null and last_attempt_at is not null)
  )
);

create unique index inquiry_email_jobs_one_live_generation_idx
  on app_private.inquiry_email_jobs(contact_request_id)
  where state in ('ready','processing','retry_wait','needs_attention');
create index inquiry_email_jobs_due_idx on app_private.inquiry_email_jobs(next_attempt_at,id)
  where state in ('ready','retry_wait');
create index inquiry_email_jobs_expired_lease_idx on app_private.inquiry_email_jobs(lease_expires_at,id)
  where state='processing';

alter table app_private.inquiry_email_jobs enable row level security;
revoke all on table app_private.inquiry_email_jobs from public,anon,authenticated,service_role;

create function app_private.guard_inquiry_email_job_snapshot()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
  if row(new.id,new.contact_request_id,new.generation,new.notification_kind,new.provider_user_id,
      new.recipient_email,new.message_snapshot,new.idempotency_key,new.created_at)
    is distinct from row(old.id,old.contact_request_id,old.generation,old.notification_kind,old.provider_user_id,
      old.recipient_email,old.message_snapshot,old.idempotency_key,old.created_at)
    or (old.delivery_payload is not null and new.delivery_payload is distinct from old.delivery_payload) then
    raise exception 'inquiry_email_snapshot_immutable' using errcode='42501';
  end if;
  new.updated_at:=pg_catalog.now();
  return new;
end;
$$;
create trigger inquiry_email_jobs_guard_snapshot before update on app_private.inquiry_email_jobs
  for each row execute function app_private.guard_inquiry_email_job_snapshot();

create function app_private.enqueue_inquiry_notification()
returns trigger language plpgsql security definer set search_path='' as $$
declare
  provider public.provider_profiles;
  recipient text;
  recipient_valid boolean;
begin
  -- Expand rollout: old unkeyed inquiries retain their existing inline path.
  -- Historical failed/pending emails are never adopted or replayed automatically.
  if new.submission_id is null or new.email_delivery_status <> 'pending' then return new; end if;
  select p.* into strict provider from public.provider_profiles p where p.id=new.provider_profile_id for share;
  select pg_catalog.lower(app_private.normalize_inquiry_text(p.notification_email)) into recipient
    from public.provider_notification_preferences p where p.provider_profile_id=provider.id for share;
  recipient_valid:=coalesce(pg_catalog.char_length(recipient) <= 254
    and recipient ~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$'
    and recipient !~ U&'[\00A0\1680\2000-\200A\2028\2029\202F\205F\3000\FEFF]',false);

  insert into app_private.inquiry_email_jobs(
    contact_request_id,notification_kind,provider_user_id,recipient_email,message_snapshot,state,last_error_code
  ) values (
    new.id,case when new.delivery_method='email' then 'relay' else 'inbox_alert' end,
    provider.user_id,case when recipient_valid then recipient else null end,
    pg_catalog.jsonb_build_object(
      'provider_name',coalesce(nullif(pg_catalog.btrim(provider.business_name),''),nullif(pg_catalog.btrim(provider.display_name),''),'Provider'),
      'sender_name',new.sender_name,'sender_email',new.sender_email,'sender_phone',new.sender_phone,
      'subject',new.subject,'message',new.message
    ),
    case when recipient_valid then 'ready' else 'needs_attention' end,
    case when recipient_valid then null else 'recipient_unavailable' end
  );
  -- Missing email configuration is a notification failure, not inquiry loss.
  -- An actual queue INSERT error remains fatal and rolls back parent/message.
  if not recipient_valid then
    update public.contact_requests set email_delivery_status='failed',
      email_delivery_error='Email notification needs attention. Your inquiry remains saved.',
      email_delivered_at=null where id=new.id;
  end if;
  return new;
end;
$$;
create trigger contact_requests_enqueue_inquiry_notification after insert on public.contact_requests
  for each row execute function app_private.enqueue_inquiry_notification();

-- Legacy service acknowledgements cannot bypass the future leased worker for
-- keyed inquiries, even if an old deployment calls the R5 acknowledgement RPC.
create function app_private.guard_queued_inquiry_email_result()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
  if old.submission_id is not null and current_user <> 'postgres'
    and row(new.delivery_method,new.email_delivery_status,new.email_delivery_error,new.email_delivered_at)
      is distinct from row(old.delivery_method,old.email_delivery_status,old.email_delivery_error,old.email_delivered_at) then
    raise exception 'queued_inquiry_delivery_worker_required' using errcode='42501';
  end if;
  return new;
end;
$$;
create trigger contact_requests_guard_queued_email_result before update on public.contact_requests
  for each row execute function app_private.guard_queued_inquiry_email_result();

-- Keep the checkpoint-2 authorization/binding contract. Re-read after the AFTER
-- triggers so a receipt reflects an initial recipient/configuration failure.
create or replace function public.create_inquiry_submission(
  target_submission_id uuid,
  target_provider_profile_id uuid,
  target_sender_name text,
  target_sender_email text,
  target_subject text,
  target_message text,
  target_sender_phone text default null
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor_id uuid := app_private.require_inquiry_sender();
  normalized_name text := app_private.normalize_inquiry_text(target_sender_name);
  normalized_email text := pg_catalog.lower(app_private.normalize_inquiry_text(target_sender_email));
  normalized_phone text := app_private.normalize_inquiry_text(target_sender_phone);
  normalized_subject text := app_private.normalize_inquiry_text(target_subject);
  normalized_message text := app_private.normalize_inquiry_text(target_message);
  fingerprint text;
  saved public.contact_requests;
  selected_provider public.provider_profiles;
begin
  if target_submission_id is null or target_provider_profile_id is null
    or pg_catalog.char_length(normalized_name) not between 1 and 120
    or pg_catalog.char_length(normalized_email) > 254
    or normalized_email !~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$'
    or normalized_email ~ U&'[\00A0\1680\2000-\200A\2028\2029\202F\205F\3000\FEFF]'
    or pg_catalog.char_length(normalized_phone) > 40
    or pg_catalog.char_length(normalized_subject) not between 1 and 160
    or pg_catalog.char_length(normalized_message) not between 1 and 2000 then
    raise exception 'invalid_inquiry_submission' using errcode='22023';
  end if;
  fingerprint := pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(
    pg_catalog.jsonb_build_array(target_provider_profile_id,normalized_name,normalized_email,
      normalized_phone,normalized_subject,normalized_message)::text, 'UTF8')), 'hex');
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    actor_id::text || ':' || target_submission_id::text, 0));
  select r.* into saved from public.contact_requests r
    where r.sender_user_id=actor_id and r.submission_id=target_submission_id for share;
  if found then
    if saved.submission_fingerprint is distinct from fingerprint then
      raise exception 'inquiry_submission_conflict' using errcode='PT409';
    end if;
    return app_private.inquiry_submission_receipt(saved,false);
  end if;
  select p.* into selected_provider from public.provider_profiles p
    where p.id=target_provider_profile_id for share;
  if not found or selected_provider.status <> 'active'
    or not selected_provider.accept_new_inquiries or selected_provider.user_id=actor_id then
    raise exception 'provider_not_available' using errcode='42501';
  end if;
  insert into public.contact_requests(
    provider_profile_id,sender_user_id,sender_name,sender_email,sender_phone,
    subject,message,submission_id,submission_fingerprint,delivery_method,email_delivery_status
  ) values (
    target_provider_profile_id,actor_id,normalized_name,normalized_email,nullif(normalized_phone,''),
    normalized_subject,normalized_message,target_submission_id,fingerprint,
    selected_provider.contact_delivery_method,
    case when selected_provider.contact_delivery_method='email' or selected_provider.new_message_email_enabled
      then 'pending'::public.contact_email_delivery_status
      else 'not_requested'::public.contact_email_delivery_status end
  ) returning * into saved;
  -- Both the initial message and requested job now exist in this transaction.
  select r.* into strict saved from public.contact_requests r where r.id=saved.id;
  return app_private.inquiry_submission_receipt(saved,true);
end;
$$;

alter function app_private.guard_inquiry_email_job_snapshot() owner to postgres;
alter function app_private.enqueue_inquiry_notification() owner to postgres;
alter function app_private.guard_queued_inquiry_email_result() owner to postgres;
alter function public.create_inquiry_submission(uuid,uuid,text,text,text,text,text) owner to postgres;
revoke all on function app_private.guard_inquiry_email_job_snapshot() from public,anon,authenticated,service_role;
revoke all on function app_private.enqueue_inquiry_notification() from public,anon,authenticated,service_role;
revoke all on function app_private.guard_queued_inquiry_email_result() from public,anon,authenticated,service_role;
revoke all on function public.create_inquiry_submission(uuid,uuid,text,text,text,text,text) from public,anon,authenticated,service_role;
grant execute on function public.create_inquiry_submission(uuid,uuid,text,text,text,text,text) to authenticated;
grant execute on function public.get_inquiry_submission_receipt(uuid) to authenticated;

comment on table app_private.inquiry_email_jobs is
  'Durable private notification work for keyed inquiries. No historical replay. Worker claim/attempt/retry APIs are introduced separately.';
comment on column app_private.inquiry_email_jobs.delivery_payload is
  'Immutable rendered SMTP envelope/body/headers persisted before first send. NULL until the worker prepares this generation.';

commit;
