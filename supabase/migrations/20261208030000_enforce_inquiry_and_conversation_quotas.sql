begin;

-- Business receipts outlive the 48-hour quota ledger; only the account's Auth
-- deletion or the conversation's deletion cascades them.
create table app_private.conversation_write_receipts (
 actor_id uuid not null references auth.users(id) on delete cascade,
 operation_id uuid not null,
 contact_request_id uuid not null references public.contact_requests(id) on delete cascade,
 fingerprint text not null check(fingerprint ~ '^[0-9a-f]{64}$'),
 receipt jsonb not null check(jsonb_typeof(receipt)='object'),
 created_at timestamptz not null default clock_timestamp(),
 primary key(actor_id,operation_id)
);
alter table app_private.conversation_write_receipts owner to postgres;
alter table app_private.conversation_write_receipts enable row level security;
revoke all on app_private.conversation_write_receipts from public,anon,authenticated,service_role;

-- Keep the old row projections/business updates private. Every public old/new
-- signature below enters the same canonical authorization and quota gate.
alter function public.send_contact_request_message(uuid,text) set schema app_private;
alter function app_private.send_contact_request_message(uuid,text) rename to send_contact_request_message_base;
alter function public.update_contact_request_conversation_status(uuid,public.contact_request_status,text) set schema app_private;
alter function app_private.update_contact_request_conversation_status(uuid,public.contact_request_status,text) rename to update_contact_request_conversation_status_base;
alter function public.mark_contact_request_conversation_read(uuid) set schema app_private;
alter function app_private.mark_contact_request_conversation_read(uuid) rename to mark_contact_request_conversation_read_base;

create function app_private.lock_abuse_conversation(target_request_id uuid,provider_only boolean default false)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare actor uuid:=app_private.require_abuse_account(); actor_role public.profile_role; r record;
begin
 select p.role into actor_role from public.profiles p where p.id=actor;
 select c.*,p.user_id as provider_user_id into r from public.contact_requests c
  join public.provider_profiles p on p.id=c.provider_profile_id
  where c.id=target_request_id for update of c;
 if not found or (r.provider_user_id is distinct from actor and r.sender_user_id is distinct from actor)
  or (provider_only and r.provider_user_id is distinct from actor) then
  raise exception 'contact_request_not_found' using errcode='42501';
 end if;
 if (r.provider_user_id=actor and actor_role<>'provider') or
  (r.provider_user_id is distinct from actor and actor_role not in ('user','provider')) then
  raise exception 'insufficient_role' using errcode='42501';
 end if;
 return pg_catalog.jsonb_build_object('actor',actor,'request_id',r.id,
  -- Scope the canonical customer/listing pair by the sending actor. The
  -- derived UUID keeps the private quota subject bounded without storing text.
  'pair',actor::text||':'||(pg_catalog.left(pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(
   pg_catalog.jsonb_build_array(coalesce(r.sender_user_id,r.id),r.provider_profile_id)::text,'UTF8')),'hex'),32)::uuid)::text,'status',r.status,
  'read_current',coalesce(case when r.provider_user_id=actor then
   r.status<>'new' and r.provider_last_read_at>=coalesce(r.last_message_at,r.created_at)
   else r.sender_last_read_at>=coalesce(r.last_message_at,r.created_at) end,false));
end;
$$;

create function app_private.apply_conversation_write(
 target_kind text,target_request_id uuid,target_text text,target_status public.contact_request_status,target_operation_id uuid
)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare actor uuid:=app_private.require_abuse_account(); context jsonb; normalized text:=nullif(pg_catalog.btrim(target_text),'');
 fingerprint text; saved app_private.conversation_write_receipts; rows jsonb; receipt jsonb; subjects jsonb;
begin
 if target_kind is null or target_kind not in ('message','status') or target_operation_id is null then
  raise exception 'invalid_conversation_operation' using errcode='22023';
 end if;
 if target_kind='message' and normalized is null then raise exception 'message_required' using errcode='23514';end if;
 if pg_catalog.char_length(normalized)>2000 then raise exception 'message_too_long' using errcode='22001';end if;
 if target_kind='status' and (target_status is null or target_status not in ('rejected','archived')) then
  raise exception 'unsupported_status' using errcode='22000';
 end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('conversation-write:'||actor::text||':'||target_operation_id::text,0));
 context:=app_private.lock_abuse_conversation(target_request_id,target_kind='status');
 fingerprint:=pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.jsonb_build_array(
  target_kind,target_request_id,normalized,target_status)::text,'UTF8')),'hex');
 select * into saved from app_private.conversation_write_receipts where actor_id=actor and operation_id=target_operation_id;
 if found then
  if saved.fingerprint<>fingerprint then raise exception 'conversation_operation_conflict' using errcode='PT409';end if;
  return pg_catalog.jsonb_build_object('receipt',saved.receipt||'{"replayed":true}'::jsonb);
 end if;
 if context->>'status'='archived' and (target_kind='message' or target_status is distinct from 'archived') then
  raise exception 'contact_request_archived' using errcode='42501';
 end if;
 subjects:=pg_catalog.jsonb_build_object('account',actor,'pair',context->>'pair');
 -- Business context first; action fences in lexical order when both are used.
 if target_kind='status' then
  perform app_private.ensure_abuse_quota('conversation_activity',subjects,target_operation_id,fingerprint);
 end if;
 if target_kind='message' or (target_status='rejected' and normalized is not null) then
  perform app_private.ensure_abuse_quota('message_send',subjects,target_operation_id,fingerprint);
 end if;
 if target_kind='message' then
  select pg_catalog.jsonb_agg(pg_catalog.to_jsonb(x)) into rows
   from app_private.send_contact_request_message_base(target_request_id,normalized) x;
 else
  select pg_catalog.jsonb_agg(pg_catalog.to_jsonb(x)) into rows
   from app_private.update_contact_request_conversation_status_base(target_request_id,target_status,normalized) x;
 end if;
 if rows is null or pg_catalog.jsonb_array_length(rows)<>1 then
  raise exception 'conversation_write_unconfirmed' using errcode='55000';
 end if;
 receipt:=pg_catalog.jsonb_build_object('operation_id',target_operation_id,'contact_request_id',target_request_id,
  'kind',target_kind,'replayed',false,'status',case when target_kind='message' then rows->0->>'contact_status' else rows->0->>'status' end,
  'message_id',case when target_kind='message' then rows->0->>'id' else null end);
 insert into app_private.conversation_write_receipts(actor_id,operation_id,contact_request_id,fingerprint,receipt)
  values(actor,target_operation_id,target_request_id,fingerprint,receipt);
 return pg_catalog.jsonb_build_object('receipt',receipt,'rows',rows);
end;
$$;

create function public.send_contact_request_message_once(target_contact_request_id uuid,message_body text,target_operation_id uuid)
returns jsonb language sql security definer set search_path='' as $$
 select app_private.apply_conversation_write('message',target_contact_request_id,message_body,null,target_operation_id)->'receipt';
$$;
create function public.update_contact_request_status_once(target_contact_request_id uuid,target_status public.contact_request_status,
 target_provider_note text,target_operation_id uuid)
returns jsonb language sql security definer set search_path='' as $$
 select app_private.apply_conversation_write('status',target_contact_request_id,target_provider_note,target_status,target_operation_id)->'receipt';
$$;
create function public.get_conversation_write_receipt(target_operation_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_abuse_account(); saved app_private.conversation_write_receipts;
begin
 if target_operation_id is null then raise exception 'invalid_conversation_operation' using errcode='22023';end if;
 select * into saved from app_private.conversation_write_receipts where actor_id=actor and operation_id=target_operation_id;
 if not found then return null;end if;
 perform app_private.lock_abuse_conversation(saved.contact_request_id,(saved.receipt->>'kind')='status');
 return saved.receipt||'{"replayed":true}'::jsonb;
end;
$$;

create or replace function public.send_contact_request_message(
  target_contact_request_id uuid,
  message_body text
)
returns table (
  id uuid,
  contact_request_id uuid,
  sender_user_id uuid,
  sender_name_snapshot text,
  sender_email_snapshot text,
  sender_avatar_url_snapshot text,
  body text,
  created_at timestamptz,
  contact_status public.contact_request_status,
  contact_read_at timestamptz,
  contact_responded_at timestamptz,
  contact_rejected_at timestamptz,
  contact_archived_at timestamptz,
  contact_last_message_at timestamptz,
  contact_provider_last_read_at timestamptz,
  contact_sender_last_read_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare result jsonb;
begin
 result:=app_private.apply_conversation_write('message',target_contact_request_id,message_body,null,pg_catalog.gen_random_uuid());
 return query select * from pg_catalog.jsonb_to_recordset(result->'rows') as x(
  id uuid,
  contact_request_id uuid,
  sender_user_id uuid,
  sender_name_snapshot text,
  sender_email_snapshot text,
  sender_avatar_url_snapshot text,
  body text,
  created_at timestamptz,
  contact_status public.contact_request_status,
  contact_read_at timestamptz,
  contact_responded_at timestamptz,
  contact_rejected_at timestamptz,
  contact_archived_at timestamptz,
  contact_last_message_at timestamptz,
  contact_provider_last_read_at timestamptz,
  contact_sender_last_read_at timestamptz
);
end;
$$;

create or replace function public.update_contact_request_conversation_status(
  target_contact_request_id uuid,
  target_status public.contact_request_status,
  target_provider_note text default null
)
returns table (
  id uuid,
  status public.contact_request_status,
  read_at timestamptz,
  responded_at timestamptz,
  rejected_at timestamptz,
  archived_at timestamptz,
  last_message_at timestamptz,
  provider_last_read_at timestamptz,
  sender_last_read_at timestamptz,
  updated_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare result jsonb;
begin
 result:=app_private.apply_conversation_write('status',target_contact_request_id,target_provider_note,target_status,pg_catalog.gen_random_uuid());
 return query select * from pg_catalog.jsonb_to_recordset(result->'rows') as x(
  id uuid,
  status public.contact_request_status,
  read_at timestamptz,
  responded_at timestamptz,
  rejected_at timestamptz,
  archived_at timestamptz,
  last_message_at timestamptz,
  provider_last_read_at timestamptz,
  sender_last_read_at timestamptz,
  updated_at timestamptz
);
end;
$$;

create or replace function public.mark_contact_request_conversation_read(
  target_contact_request_id uuid
)
returns table (
  id uuid,
  status public.contact_request_status,
  read_at timestamptz,
  last_message_at timestamptz,
  provider_last_read_at timestamptz,
  sender_last_read_at timestamptz,
  updated_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare context jsonb; actor uuid; decision jsonb;
begin
 context:=app_private.lock_abuse_conversation(target_contact_request_id);
 if (context->>'read_current')::boolean then
  return query select r.id,r.status,r.read_at,r.last_message_at,r.provider_last_read_at,r.sender_last_read_at,r.updated_at
   from public.contact_requests r where r.id=target_contact_request_id;
  return;
 end if;
 actor:=(context->>'actor')::uuid;
 decision:=app_private.ensure_abuse_quota('conversation_activity',
  pg_catalog.jsonb_build_object('account',actor,'pair',context->>'pair'),pg_catalog.gen_random_uuid(),
  pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to('read:'||target_contact_request_id::text,'UTF8')),'hex'));
 return query select * from app_private.mark_contact_request_conversation_read_base(target_contact_request_id);
end;
$$;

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
  perform app_private.require_abuse_account();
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

  -- Serialize identical account/key pairs, including when the first transaction
  -- has not inserted yet. The unique constraint is the final database invariant.
  -- Hash collisions merely serialize unrelated requests; they do not share data.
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

  -- Recovery above remains possible after a listing stops accepting inquiries.
  -- New creation snapshots the delivery preference under a provider row lock.
  select p.* into selected_provider from public.provider_profiles p
    where p.id=target_provider_profile_id for share;
  if not found or selected_provider.status <> 'active'
    or not selected_provider.accept_new_inquiries or selected_provider.user_id=actor_id then
    raise exception 'provider_not_available' using errcode='42501';
  end if;

  perform app_private.ensure_abuse_quota('inquiry_create',pg_catalog.jsonb_build_object(
    'account',actor_id,'pair',actor_id::text||':'||target_provider_profile_id::text),target_submission_id,fingerprint);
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
  -- Preserve R6's post-trigger receipt, including initial delivery failures.
  select r.* into strict saved from public.contact_requests r where r.id=saved.id;
  return app_private.inquiry_submission_receipt(saved,true);
end;
$$;
create or replace function public.start_inquiry_email_attempt(target_job_id uuid,target_lease_token uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare job app_private.inquiry_email_jobs; context jsonb; reason text; attempt_id uuid; decision jsonb; eligible_at timestamptz;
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
  decision:=app_private.consume_abuse_quota('inquiry_email_attempt',
    pg_catalog.jsonb_build_object('provider',(select r.provider_profile_id from public.contact_requests r where r.id=job.contact_request_id)),target_lease_token,
    pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(
      pg_catalog.jsonb_build_array(job.id,job.attempt_count+1)::text,'UTF8')),'hex'));
  if not (decision->>'allowed')::boolean then
    eligible_at:=pg_catalog.clock_timestamp()+pg_catalog.make_interval(secs=>(decision->>'retry_after_seconds')::integer);
    if job.first_attempt_at is not null and eligible_at>=job.first_attempt_at+interval '23 hours' then
      return app_private.stop_inquiry_email_job(job.id,'retry_outside_safe_window',false);
    end if;
    update app_private.inquiry_email_jobs set state='retry_wait',next_attempt_at=eligible_at,
      lease_token=null,lease_expires_at=null,last_error_code='notification_quota_wait' where id=job.id;
    update app_private.inquiry_worker_dispatches set result='handled',finished_at=pg_catalog.clock_timestamp()
      where job_id=job.id and lease_token=target_lease_token and result='claimed';
    return pg_catalog.jsonb_build_object('status','handled','state','retry_wait','next_attempt_at',eligible_at);
  end if;
  update app_private.inquiry_email_jobs set attempt_count=attempt_count+1,
    last_error_code=case when last_error_code='notification_quota_wait' then null else last_error_code end,
    first_attempt_at=coalesce(first_attempt_at,pg_catalog.clock_timestamp()),last_attempt_at=pg_catalog.clock_timestamp()
    where id=job.id returning * into job;
  insert into app_private.inquiry_email_attempts(job_id,attempt_number,lease_token)
    values(job.id,job.attempt_count,target_lease_token) returning id into attempt_id;
  return pg_catalog.jsonb_build_object('status','send','attempt_id',attempt_id,
    'lease_expires_at',job.lease_expires_at,'payload',job.delivery_payload);
end;
$$;

do $$
declare f record;
begin
 for f in select p.oid::regprocedure signature from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where (n.nspname='app_private' and p.proname in ('send_contact_request_message_base','update_contact_request_conversation_status_base',
   'mark_contact_request_conversation_read_base','lock_abuse_conversation','apply_conversation_write'))
   or (n.nspname='public' and p.proname in ('send_contact_request_message','update_contact_request_conversation_status',
    'mark_contact_request_conversation_read','send_contact_request_message_once','update_contact_request_status_once',
    'get_conversation_write_receipt','create_inquiry_submission','start_inquiry_email_attempt'))
 loop
  execute pg_catalog.format('alter function %s owner to postgres',f.signature);
  execute pg_catalog.format('revoke all on function %s from public,anon,authenticated,service_role',f.signature);
 end loop;
end;
$$;
grant execute on function public.send_contact_request_message(uuid,text),
 public.update_contact_request_conversation_status(uuid,public.contact_request_status,text),
 public.mark_contact_request_conversation_read(uuid),
 public.send_contact_request_message_once(uuid,text,uuid),
 public.update_contact_request_status_once(uuid,public.contact_request_status,text,uuid),
 public.get_conversation_write_receipt(uuid),
 public.create_inquiry_submission(uuid,uuid,text,text,text,text,text) to authenticated;
grant execute on function public.start_inquiry_email_attempt(uuid,uuid) to service_role;
commit;

