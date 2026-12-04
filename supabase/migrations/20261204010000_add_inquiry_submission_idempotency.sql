begin;

-- Expand only: legacy clients can still insert unkeyed inquiries until the
-- outbox-backed application is deployed and the later contract migration runs.
-- Do not backfill keys or replay historical notification work.
alter table public.contact_requests
  add column submission_id uuid,
  add column submission_fingerprint text,
  add constraint contact_requests_submission_identity_check check (
    (submission_id is null and submission_fingerprint is null)
    or (submission_id is not null and submission_fingerprint is not null
      and submission_fingerprint ~ '^[0-9a-f]{64}$')
  ),
  add constraint contact_requests_sender_submission_key unique (sender_user_id, submission_id);

create schema app_private authorization postgres;
revoke all on schema app_private from public, anon, authenticated, service_role;

create function app_private.normalize_inquiry_text(value text)
returns text language sql immutable parallel safe set search_path = '' as $$
  select pg_catalog.btrim(
    pg_catalog.replace(pg_catalog.replace(coalesce(value,''), E'\r\n', E'\n'), E'\r', E'\n'),
    U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'
  );
$$;

-- Lock Auth before the application profile, consistently with confirmed-email
-- synchronization. A concurrent ban, role change or account deletion must not
-- race past authorization. Never trust caller-supplied sender/role metadata.
create function app_private.require_inquiry_sender()
returns uuid language plpgsql security invoker set search_path = '' as $$
declare actor_id uuid := auth.uid(); actor_role public.profile_role;
begin
  if auth.role() is distinct from 'authenticated' or actor_id is null then
    raise exception 'inquiry_sender_required' using errcode='42501';
  end if;
  perform 1 from auth.users u where u.id=actor_id
    and u.email is not null and u.email_confirmed_at is not null
    and not coalesce(u.is_anonymous,false) and u.deleted_at is null
    and (u.banned_until is null or u.banned_until <= pg_catalog.now())
    for share;
  if not found then
    raise exception 'inquiry_sender_required' using errcode='42501';
  end if;
  select p.role into actor_role from public.profiles p where p.id=actor_id for share;
  if not found or actor_role not in ('user','provider') then
    raise exception 'inquiry_sender_required' using errcode='42501';
  end if;
  return actor_id;
end;
$$;

create function app_private.inquiry_submission_receipt(request public.contact_requests, was_created boolean)
returns jsonb language sql stable set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'contact_request_id', request.id,
    'provider_profile_id', request.provider_profile_id,
    'submission_id', request.submission_id,
    'created_at', request.created_at,
    'delivery_method', request.delivery_method,
    'email_delivery_status', request.email_delivery_status,
    'created', was_created
  );
$$;

create function public.guard_inquiry_submission_identity()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if tg_op='INSERT' then
    if (new.submission_id is not null or new.submission_fingerprint is not null)
      and current_user <> 'postgres' then
      raise exception 'inquiry_submission_rpc_required' using errcode='42501';
    end if;
  elsif row(new.submission_id,new.submission_fingerprint)
    is distinct from row(old.submission_id,old.submission_fingerprint) then
    raise exception 'inquiry_submission_identity_immutable' using errcode='42501';
  end if;
  -- sender_user_id may become NULL through its existing ON DELETE SET NULL FK.
  -- This retains inquiry history without blocking legitimate account deletion.
  return new;
end;
$$;

create trigger contact_requests_guard_submission_identity before insert or update
on public.contact_requests for each row execute function public.guard_inquiry_submission_identity();

create function public.create_inquiry_submission(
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
  -- The existing AFTER INSERT trigger creates the first conversation message in
  -- this transaction. The atomic outbox is added before switching the UI to RPC.
  return app_private.inquiry_submission_receipt(saved,true);
end;
$$;

create function public.get_inquiry_submission_receipt(target_submission_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare actor_id uuid := app_private.require_inquiry_sender(); saved public.contact_requests;
begin
  if target_submission_id is null then
    raise exception 'invalid_inquiry_submission' using errcode='22023';
  end if;
  select r.* into saved from public.contact_requests r
    where r.sender_user_id=actor_id and r.submission_id=target_submission_id;
  if not found then return null; end if;
  return app_private.inquiry_submission_receipt(saved,false);
end;
$$;

alter function app_private.normalize_inquiry_text(text) owner to postgres;
alter function app_private.require_inquiry_sender() owner to postgres;
alter function app_private.inquiry_submission_receipt(public.contact_requests,boolean) owner to postgres;
alter function public.guard_inquiry_submission_identity() owner to postgres;
alter function public.create_inquiry_submission(uuid,uuid,text,text,text,text,text) owner to postgres;
alter function public.get_inquiry_submission_receipt(uuid) owner to postgres;

revoke all on all functions in schema app_private from public, anon, authenticated, service_role;
revoke all on function public.guard_inquiry_submission_identity() from public, anon, authenticated, service_role;
revoke all on function public.create_inquiry_submission(uuid,uuid,text,text,text,text,text) from public, anon, authenticated, service_role;
revoke all on function public.get_inquiry_submission_receipt(uuid) from public, anon, authenticated, service_role;
-- Publish both authenticated entry points only at the end of the following
-- atomic-outbox migration. This unreleased expansion must never expose a
-- callable creation RPC in the interval before its required queue trigger.

comment on column public.contact_requests.submission_id is
  'Opaque inquiry intent UUID scoped to sender_user_id. NULL only for legacy inserts during expand rollout.';
comment on column public.contact_requests.submission_fingerprint is
  'Database-computed binding of the original normalized submission. Immutable; never a client authorization credential.';

commit;
