begin;

-- These application-owned records outlive the 48-hour quota ledger. A reservation
-- permanently binds one account, purpose and content digest to one immutable path.
create table app_private.image_upload_reservations (
 actor_id uuid not null references auth.users(id) on delete cascade,
 operation_id uuid not null,
 purpose text not null check(purpose in ('account_avatar','listing_image','feedback_screenshot')),
 bucket_id text not null check(bucket_id in ('provider-profile-images','feedback-screenshots')),
 object_path text not null unique,
 mime_type text not null check(mime_type in ('image/jpeg','image/png','image/webp')),
 content_hash text not null check(content_hash ~ '^[0-9a-f]{64}$'),
 declared_size integer not null check(declared_size between 1 and 5242880),
 created_at timestamptz not null default clock_timestamp(),
 sign_until timestamptz not null default (clock_timestamp()+interval '10 minutes'),
 primary key(actor_id,operation_id)
);
alter table app_private.image_upload_reservations enable row level security;
revoke all on app_private.image_upload_reservations from public,anon,authenticated,service_role;

create function public.reserve_image_upload(target_operation_id uuid,target_purpose text,
 target_mime_type text,target_size integer,target_content_hash text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 actor uuid := app_private.require_abuse_account();
 reservation app_private.image_upload_reservations;
 fingerprint text;
 subjects jsonb := jsonb_build_object('account',actor::text);
 uploaded boolean;
begin
 if target_operation_id is null or target_purpose is null
  or target_purpose not in ('account_avatar','listing_image','feedback_screenshot')
  or target_mime_type is null or target_mime_type not in ('image/jpeg','image/png','image/webp')
  or target_size is null or target_size not between 1 and 5242880
  or target_content_hash is null or target_content_hash !~ '^[0-9a-f]{64}$' then
  raise exception 'invalid_upload_request' using errcode='22023';
 end if;
 if target_purpose='listing_image' and not exists(select 1 from public.profiles where id=actor and role='provider') then
  raise exception 'provider_required' using errcode='42501';
 end if;
 perform pg_advisory_xact_lock(hashtextextended('image-upload:'||actor::text||':'||target_operation_id::text,0));
 select * into reservation from app_private.image_upload_reservations where actor_id=actor and operation_id=target_operation_id;
 if found then
  if row(reservation.purpose,reservation.mime_type,reservation.declared_size,reservation.content_hash)
   is distinct from row(target_purpose,target_mime_type,target_size,target_content_hash) then
   raise exception 'upload_intent_conflict' using errcode='PT409';
  end if;
 else
  fingerprint:=encode(extensions.digest(jsonb_build_array(target_purpose,target_mime_type,target_size,target_content_hash)::text,'sha256'),'hex');
  if target_purpose='feedback_screenshot' then subjects:=subjects||jsonb_build_object('feedback_account',actor::text); end if;
  -- Fixed 5 MiB charge, independent of the client-supplied size. Abandoned URLs count.
  perform app_private.ensure_abuse_quota('upload_ticket',subjects,target_operation_id,fingerprint);
  insert into app_private.image_upload_reservations(actor_id,operation_id,purpose,bucket_id,object_path,mime_type,content_hash,declared_size)
  values(actor,target_operation_id,target_purpose,
   case when target_purpose='feedback_screenshot' then 'feedback-screenshots' else 'provider-profile-images' end,
   actor::text||'/_r7/'||gen_random_uuid()::text||
    case target_mime_type when 'image/png' then '.png' when 'image/webp' then '.webp' else '.jpg' end,
   target_mime_type,target_content_hash,target_size) returning * into reservation;
 end if;
 select exists(select 1 from storage.objects where bucket_id=reservation.bucket_id and name=reservation.object_path) into uploaded;
 return jsonb_build_object('operation_id',reservation.operation_id,'actor_id',actor,'purpose',reservation.purpose,
  'bucket_id',reservation.bucket_id,'object_path',reservation.object_path,'mime_type',reservation.mime_type,
  'sign_until',reservation.sign_until,'uploaded',uploaded);
end;
$$;

-- Storage performs its own 5 MiB / MIME validation. Only a trusted server may
-- mint upload capabilities after reserve_image_upload succeeds. Raw writes and
-- self-issued capabilities are denied, including overwrite/copy/move/delete.
drop policy provider_profile_images_insert_own on storage.objects;
drop policy provider_profile_images_update_own on storage.objects;
drop policy provider_profile_images_delete_own on storage.objects;
drop policy feedback_screenshots_insert_own on storage.objects;
drop policy feedback_screenshots_update_own on storage.objects;
drop policy feedback_screenshots_delete_own on storage.objects;
-- Restrictive policies also prevent a future permissive policy accidentally
-- reopening these buckets. Read policies remain separate.
create policy image_uploads_no_client_insert on storage.objects as restrictive for insert to anon,authenticated
 with check(bucket_id not in ('provider-profile-images','feedback-screenshots'));
create policy image_uploads_no_client_update on storage.objects as restrictive for update to anon,authenticated
 using(bucket_id not in ('provider-profile-images','feedback-screenshots'))
 with check(bucket_id not in ('provider-profile-images','feedback-screenshots'));
create policy image_uploads_no_client_delete on storage.objects as restrictive for delete to anon,authenticated
 using(bucket_id not in ('provider-profile-images','feedback-screenshots'));

create function app_private.require_uploaded_image(actor uuid,path text,purpose text)
returns void language plpgsql security invoker set search_path='' as $$
declare bucket text := case when purpose='feedback_screenshot' then 'feedback-screenshots' else 'provider-profile-images' end;
begin
 if path is null then return; end if;
 if length(path) not between 38 and 512 or left(path,37)<>actor::text||'/'
  or path ~ '[[:cntrl:]]' or position(chr(92) in path)>0
  or regexp_split_to_array(path,'/') && array['','.','..']
  or not exists(select 1 from storage.objects where bucket_id=bucket and name=path) then
  raise exception 'invalid_uploaded_image' using errcode='23514';
 end if;
 -- Existing legacy files remain usable. New reserved paths have strict purpose
 -- ownership; service-issued Storage objects do not necessarily have owner_id.
 if split_part(path,'/',2)='_r7' and not exists(
  select 1 from app_private.image_upload_reservations r join storage.objects o on o.bucket_id=r.bucket_id and o.name=r.object_path
  where r.actor_id=actor and r.object_path=path and r.purpose=require_uploaded_image.purpose and r.bucket_id=bucket
   and o.metadata->>'mimetype'=r.mime_type
   and (o.metadata->>'size')::bigint between 1 and 5242880
 ) then raise exception 'invalid_uploaded_image' using errcode='23514'; end if;
end;
$$;
create function app_private.guard_application_image()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_table_name='profiles' then
  if tg_op='UPDATE' and new.avatar_path is not distinct from old.avatar_path then return new; end if;
  perform app_private.require_uploaded_image(new.id,new.avatar_path,'account_avatar');
 elsif tg_table_name='provider_profiles' then
  if tg_op='UPDATE' and new.profile_image_path is not distinct from old.profile_image_path then return new; end if;
  perform app_private.require_uploaded_image(new.user_id,new.profile_image_path,'listing_image');
 end if;
 return new;
end;
$$;
create trigger profiles_validate_uploaded_image before insert or update of avatar_path on public.profiles
 for each row execute function app_private.guard_application_image();
create trigger listings_validate_uploaded_image before insert or update of profile_image_path on public.provider_profiles
 for each row execute function app_private.guard_application_image();

-- Validate staged edits at submission as well as their eventual approval.
alter function public.validate_provider_listing_content(public.provider_profiles,uuid[],uuid[],uuid[],boolean) set schema app_private;
alter function app_private.validate_provider_listing_content(public.provider_profiles,uuid[],uuid[],uuid[],boolean) rename to validate_provider_listing_content_base;
revoke all on function app_private.validate_provider_listing_content_base(public.provider_profiles,uuid[],uuid[],uuid[],boolean) from public,anon,authenticated,service_role;
create function public.validate_provider_listing_content(listing public.provider_profiles,language_ids uuid[],specialty_ids uuid[],region_ids uuid[],complete boolean)
returns void language plpgsql security definer set search_path='' as $$
begin
 perform app_private.validate_provider_listing_content_base(listing,language_ids,specialty_ids,region_ids,complete);
 perform app_private.require_uploaded_image(listing.user_id,listing.profile_image_path,'listing_image');
end;
$$;
alter function public.validate_provider_listing_content(public.provider_profiles,uuid[],uuid[],uuid[],boolean) owner to postgres;
revoke all on function public.validate_provider_listing_content(public.provider_profiles,uuid[],uuid[],uuid[],boolean) from public,anon,authenticated,service_role;

create table app_private.feedback_submission_receipts (
 actor_id uuid not null references auth.users(id) on delete cascade,
 operation_id uuid not null,
 feedback_id uuid not null references public.platform_feedback(id) on delete cascade,
 fingerprint text not null check(fingerprint ~ '^[0-9a-f]{64}$'),
 created_at timestamptz not null default clock_timestamp(),
 primary key(actor_id,operation_id)
);
alter table app_private.feedback_submission_receipts enable row level security;
revoke all on app_private.feedback_submission_receipts from public,anon,authenticated,service_role;

alter function public.submit_platform_feedback(text,text,text,text,text) set schema app_private;
alter function app_private.submit_platform_feedback(text,text,text,text,text) rename to submit_platform_feedback_base;
revoke all on function app_private.submit_platform_feedback_base(text,text,text,text,text) from public,anon,authenticated,service_role;

create function public.submit_platform_feedback_once(target_operation_id uuid,target_type text,target_title text,
 target_description text,target_current_page_url text,target_screenshot_path text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 actor uuid := app_private.require_abuse_account();
 fingerprint text;
 prior app_private.feedback_submission_receipts;
 saved record;
 screenshot text := nullif(btrim(target_screenshot_path),'');
begin
 if target_operation_id is null then raise exception 'invalid_feedback_operation' using errcode='22023'; end if;
 fingerprint:=encode(extensions.digest(jsonb_build_array(lower(btrim(target_type)),btrim(target_title),btrim(target_description),
  btrim(target_current_page_url),screenshot)::text,'sha256'),'hex');
 perform pg_advisory_xact_lock(hashtextextended('feedback:'||actor::text||':'||target_operation_id::text,0));
 select * into prior from app_private.feedback_submission_receipts where actor_id=actor and operation_id=target_operation_id;
 if found then
  if prior.fingerprint<>fingerprint then raise exception 'feedback_intent_conflict' using errcode='PT409'; end if;
  return jsonb_build_object('operation_id',target_operation_id,'id',prior.feedback_id,'replayed',true);
 end if;
 if target_current_page_url is null or length(btrim(target_current_page_url))>2048
  or target_current_page_url ~ '[[:cntrl:]]' or position(chr(92) in target_current_page_url)>0
  or (btrim(target_current_page_url) !~ '^/[^/]' and btrim(target_current_page_url)<>'/' and btrim(target_current_page_url) !~* '^https?://[^[:space:]]+$') then
  raise exception 'invalid_current_page_url' using errcode='23514';
 end if;
 perform app_private.require_uploaded_image(actor,screenshot,'feedback_screenshot');
 perform app_private.ensure_abuse_quota('feedback_submit',jsonb_build_object('account',actor::text),target_operation_id,fingerprint);
 select * into saved from app_private.submit_platform_feedback_base(target_type,target_title,target_description,target_current_page_url,screenshot);
 insert into app_private.feedback_submission_receipts(actor_id,operation_id,feedback_id,fingerprint)
 values(actor,target_operation_id,saved.id,fingerprint);
 return jsonb_build_object('operation_id',target_operation_id,'id',saved.id,'replayed',false);
end;
$$;
create function public.submit_platform_feedback(target_type text,target_title text,target_description text,
 target_current_page_url text,target_screenshot_path text default null)
returns table(id uuid,status public.platform_feedback_status)
language plpgsql security definer set search_path='' as $$
declare receipt jsonb;
begin
 receipt:=public.submit_platform_feedback_once(gen_random_uuid(),target_type,target_title,target_description,target_current_page_url,target_screenshot_path);
 return query select f.id,f.status from public.platform_feedback f where f.id=(receipt->>'id')::uuid;
end;
$$;
create function public.get_feedback_submission_receipt(target_operation_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid := app_private.require_abuse_account(); result jsonb;
begin
 select jsonb_build_object('operation_id',operation_id,'id',feedback_id,'replayed',true) into result
 from app_private.feedback_submission_receipts where actor_id=actor and operation_id=target_operation_id;
 return result;
end;
$$;

alter function public.reserve_image_upload(uuid,text,text,integer,text) owner to postgres;
alter function app_private.require_uploaded_image(uuid,text,text) owner to postgres;
alter function app_private.guard_application_image() owner to postgres;
alter function public.submit_platform_feedback_once(uuid,text,text,text,text,text) owner to postgres;
alter function public.submit_platform_feedback(text,text,text,text,text) owner to postgres;
alter function public.get_feedback_submission_receipt(uuid) owner to postgres;
revoke all on function app_private.require_uploaded_image(uuid,text,text),app_private.guard_application_image() from public,anon,authenticated,service_role;
revoke all on function public.reserve_image_upload(uuid,text,text,integer,text),
 public.submit_platform_feedback_once(uuid,text,text,text,text,text),public.submit_platform_feedback(text,text,text,text,text),
 public.get_feedback_submission_receipt(uuid) from public,anon,authenticated,service_role;
grant execute on function public.reserve_image_upload(uuid,text,text,integer,text),
 public.submit_platform_feedback_once(uuid,text,text,text,text,text),public.submit_platform_feedback(text,text,text,text,text),
 public.get_feedback_submission_receipt(uuid) to authenticated;

commit;

