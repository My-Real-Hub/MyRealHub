begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

-- Operator-controlled maintenance. Installing the contract enables no schedule.
create table app_private.privacy_retention_policy (
 singleton boolean primary key default true check(singleton),
 enabled boolean not null default false,
 account_erasure_enabled boolean not null default false,
 orphan_grace interval not null default interval '24 hours' check(orphan_grace >= interval '24 hours'),
 feedback_grace interval not null default interval '90 days' check(feedback_grace >= interval '1 day'),
 reviewed_at timestamptz,
 review_reference text check(review_reference ~ '^[A-Za-z0-9_-]{1,80}$')
);
insert into app_private.privacy_retention_policy(singleton) values(true);

create table app_private.privacy_cases (
 id uuid primary key,
 subject_id uuid not null,
 email_digest text not null check(email_digest ~ '^[0-9a-f]{64}$'),
 operator_reference text not null check(operator_reference ~ '^[A-Za-z0-9_-]{1,80}$'),
 request_ids uuid[] not null default '{}',
 listing_ids uuid[] not null default '{}',
 state text not null default 'fenced' check(state in ('fenced','redacted','complete')),
 created_at timestamptz not null default clock_timestamp(),
 not_before timestamptz not null,
 redacted_at timestamptz,
 completed_at timestamptz,
 unique(subject_id)
);
create table app_private.privacy_holds (
 id uuid primary key default gen_random_uuid(),
 subject_id uuid,
 feedback_id uuid,
 bucket_id text,
 object_path text,
 global_hold boolean not null default false,
 evidence_reference text not null check(evidence_reference ~ '^[A-Za-z0-9_-]{1,80}$'),
 created_at timestamptz not null default clock_timestamp(),
 review_at timestamptz not null,
 released_at timestamptz,
 check(global_hold or subject_id is not null or feedback_id is not null or (bucket_id is not null and object_path is not null))
);
create table app_private.privacy_file_jobs (
 id uuid primary key default gen_random_uuid(),
 bucket_id text not null check(bucket_id in ('provider-profile-images','feedback-screenshots')),
 object_path text not null,
 object_id uuid not null,
 feedback_ids uuid[] not null default '{}',
 case_id uuid references app_private.privacy_cases(id),
 reason text not null check(reason in ('unused_upload','resolved_feedback','account_erasure')),
 state text not null default 'queued' check(state in ('queued','deleting','done','needs_attention')),
 attempts integer not null default 0 check(attempts between 0 and 6),
 lease_token uuid,
 lease_until timestamptz,
 last_error text check(last_error is null or last_error ~ '^[a-z_]{1,64}$'),
 created_at timestamptz not null default clock_timestamp(),
 completed_at timestamptz,
 unique(bucket_id,object_path)
);
create table app_private.privacy_cleanup_events (
 id bigint generated always as identity primary key,
 case_id uuid,
 job_id uuid,
 action text not null,
 outcome text not null,
 recorded_at timestamptz not null default clock_timestamp()
);

-- SQL editor (postgres) or a trusted server service-role call only.
create function app_private.require_privacy_operator()
returns void language plpgsql security invoker set search_path='' as $$
begin
 if not (current_setting('role',true)='service_role' or
   (current_setting('role',true) in ('none','postgres') and session_user in ('postgres','supabase_admin'))) then
  raise exception 'privacy_operator_required' using errcode='42501';
 end if;
end;
$$;

-- Decode only the object reference, never interpret a URL as executable content.
-- A foreign host with the same path is conservatively treated as a reference.
create function app_private.privacy_reference_path(value text,bucket text)
returns text language plpgsql immutable set search_path='' as $$
declare path text; marker text := '/storage/v1/object/public/'||bucket||'/';
 bytes bytea := ''::bytea; i integer := 1; c text;
begin
 if value is null then return null; end if;
 if position(marker in value)>0 then
  path:=split_part(split_part(substr(value,position(marker in value)+length(marker)),'?',1),'#',1);
 elsif value !~ '^[A-Za-z][A-Za-z0-9+.-]*:' then return value;
 else return null; end if;
 while i<=length(path) loop
  c:=substr(path,i,1);
  if c='%' then
   if substr(path,i+1,2) !~ '^[0-9A-Fa-f]{2}$' then return null;end if;
   bytes:=bytes||decode(substr(path,i+1,2),'hex');i:=i+3;
  else bytes:=bytes||convert_to(c,'UTF8');i:=i+1;end if;
 end loop;
 return convert_from(bytes,'UTF8');
exception when character_not_in_repertoire or untranslatable_character then return null;
end;
$$;

create function app_private.privacy_file_referenced(bucket text,path text)
returns boolean language sql stable security definer set search_path='' as $$
 select case when bucket='provider-profile-images' then
  exists(select 1 from public.profiles p where p.avatar_path=path or app_private.privacy_reference_path(p.avatar_url,bucket)=path)
  or exists(select 1 from public.provider_profiles p where p.profile_image_path=path or app_private.privacy_reference_path(p.profile_image_url,bucket)=path)
  or exists(select 1 from public.provider_listing_changes p where p.fields->>'profile_image_path'=path
   or app_private.privacy_reference_path(p.fields->>'profile_image_url',bucket)=path)
  or exists(select 1 from public.contact_request_messages m where app_private.privacy_reference_path(m.sender_avatar_url_snapshot,bucket)=path)
  or exists(select 1 from auth.users u where app_private.privacy_reference_path(u.raw_user_meta_data->>'avatar_url',bucket)=path
   or app_private.privacy_reference_path(u.raw_user_meta_data->>'avatar_path',bucket)=path)
 else exists(select 1 from public.platform_feedback f where f.screenshot_path=path) end;
$$;

create function app_private.privacy_file_held(bucket text,path text)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from app_private.privacy_holds h where h.released_at is null and
  (h.global_hold or (h.bucket_id=bucket and h.object_path=path)
   or h.subject_id::text=split_part(path,'/',1)
   or h.subject_id::text in(select o.owner_id from storage.objects o where o.bucket_id=bucket and o.name=path)
   or h.subject_id in(select o.owner from storage.objects o where o.bucket_id=bucket and o.name=path)
   or h.feedback_id in(select f.id from public.platform_feedback f where f.screenshot_path=path)
   or h.feedback_id in(select unnest(j.feedback_ids) from app_private.privacy_file_jobs j where j.bucket_id=bucket and j.object_path=path)
   or h.subject_id in(select f.reporter_user_id from public.platform_feedback f where f.screenshot_path=path)));
$$;

-- Every application reference change shares this lock with claim/staging.
-- Once staged, the immutable path cannot be reattached while Storage is called.
create function app_private.guard_privacy_file_reference()
returns trigger language plpgsql security definer set search_path='' as $$
declare refs text[]; value text; path text; bucket text := 'provider-profile-images';
begin
 perform pg_advisory_xact_lock(hashtextextended('privacy-file-references',0));
 case tg_table_name
 when 'profiles' then refs:=array[new.avatar_path,new.avatar_url];
 when 'provider_profiles' then refs:=array[new.profile_image_path,new.profile_image_url];
 when 'provider_listing_changes' then refs:=array[new.fields->>'profile_image_path',new.fields->>'profile_image_url'];
 when 'contact_request_messages' then refs:=array[new.sender_avatar_url_snapshot];
 when 'platform_feedback' then refs:=array[new.screenshot_path];bucket:='feedback-screenshots';
 when 'users' then
  if tg_op='UPDATE' and (new.raw_user_meta_data is distinct from old.raw_user_meta_data or new.email is distinct from old.email)
   and session_user not in ('postgres','supabase_admin') and current_setting('role',true) is distinct from 'service_role'
   and exists(select 1 from app_private.privacy_cases c where c.subject_id=new.id and c.state<>'complete') then
   raise exception 'account_closure_in_progress' using errcode='42501';
  end if;
  refs:=array[new.raw_user_meta_data->>'avatar_url',new.raw_user_meta_data->>'avatar_path'];
 end case;
 foreach value in array refs loop
  path:=app_private.privacy_reference_path(value,bucket);
  if path is not null and exists(select 1 from app_private.privacy_file_jobs j where j.bucket_id=bucket and j.object_path=path) then
   raise exception 'image_cleanup_in_progress_choose_new_file' using errcode='23514';
  end if;
 end loop;
 return new;
end;
$$;
create trigger profiles_privacy_file_reference before insert or update of avatar_path,avatar_url on public.profiles
 for each row execute function app_private.guard_privacy_file_reference();
create trigger listings_privacy_file_reference before insert or update of profile_image_path,profile_image_url on public.provider_profiles
 for each row execute function app_private.guard_privacy_file_reference();
create trigger listing_changes_privacy_file_reference before insert or update of fields on public.provider_listing_changes
 for each row execute function app_private.guard_privacy_file_reference();
create trigger message_privacy_file_reference before insert or update of sender_avatar_url_snapshot on public.contact_request_messages
 for each row execute function app_private.guard_privacy_file_reference();
create trigger feedback_privacy_file_reference before insert or update of screenshot_path on public.platform_feedback
 for each row execute function app_private.guard_privacy_file_reference();
create trigger auth_privacy_file_reference before insert or update of raw_user_meta_data,email on auth.users
 for each row execute function app_private.guard_privacy_file_reference();

-- Signed capabilities are independent of Auth. Refuse metadata recreation of
-- a fenced path, including a previously unused token after account redaction.
create function app_private.guard_privacy_storage_write()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.bucket_id not in ('provider-profile-images','feedback-screenshots') then return new;end if;
 perform pg_advisory_xact_lock(hashtextextended('privacy-file-references',0));
 if exists(select 1 from app_private.privacy_file_jobs j where j.bucket_id=new.bucket_id and j.object_path=new.name)
  or exists(select 1 from app_private.privacy_cases c where c.subject_id::text=split_part(new.name,'/',1)
    and c.state in ('redacted','complete')) then
  raise exception 'storage_path_closed_for_privacy_cleanup' using errcode='42501';
 end if;
 return new;
end;
$$;
create trigger objects_privacy_write_guard before insert or update of bucket_id,name on storage.objects
 for each row execute function app_private.guard_privacy_storage_write();

create function app_private.guard_privacy_hold()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 perform pg_advisory_xact_lock(hashtextextended('privacy-file-references',0));
 if new.released_at is null and exists(select 1 from app_private.privacy_file_jobs j where j.state='deleting' and j.lease_until>clock_timestamp()
  and (new.global_hold or (new.bucket_id=j.bucket_id and new.object_path=j.object_path)
    or new.subject_id::text=split_part(j.object_path,'/',1)
    or new.feedback_id=any(j.feedback_ids)
    or j.case_id in(select c.id from app_private.privacy_cases c where c.subject_id=new.subject_id
      or new.subject_id in(select r.sender_user_id from public.contact_requests r where r.id=any(c.request_ids))
      or new.subject_id in(select p.user_id from public.provider_profiles p join public.contact_requests r on r.provider_profile_id=p.id where r.id=any(c.request_ids)))
    or new.feedback_id in(select f.id from public.platform_feedback f where f.screenshot_path=j.object_path))) then
  raise exception 'file_deletion_already_in_progress' using errcode='55000';
 end if;
 if new.released_at is null and exists(select 1 from app_private.privacy_cases c where c.state='redacted'
  and not exists(select 1 from auth.users u where u.id=c.subject_id)
  and (new.global_hold or new.subject_id=c.subject_id)) then
  raise exception 'account_erasure_already_performed' using errcode='55000';
 end if;
 return new;
end;
$$;
create trigger privacy_hold_guard before insert or update on app_private.privacy_holds
 for each row execute function app_private.guard_privacy_hold();

-- A second check AFTER URL signing serializes delivery of the capability with
-- account fencing. A minted-but-unconfirmed token is never returned to a client.
alter table app_private.image_upload_reservations add column last_signed_at timestamptz;
create function public.confirm_image_upload_signing(target_operation_id uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_abuse_account(); r app_private.image_upload_reservations;
begin
 select * into r from app_private.image_upload_reservations
  where actor_id=actor and operation_id=target_operation_id for update;
 if not found or r.sign_until<=clock_timestamp() or
  exists(select 1 from app_private.privacy_cases c where c.subject_id=actor and c.state<>'complete') then
  raise exception 'upload_signing_expired_or_closed' using errcode='42501';
 end if;
 update app_private.image_upload_reservations set last_signed_at=clock_timestamp()
  where actor_id=actor and operation_id=target_operation_id;
 return true;
end;
$$;
revoke all on function public.confirm_image_upload_signing(uuid) from public,anon,authenticated,service_role;
grant execute on function public.confirm_image_upload_signing(uuid) to authenticated;

create function app_private.file_cleanup_candidates()
returns table(bucket_id text,object_path text,object_id uuid,reason text,blocked text)
language sql stable security definer set search_path='' as $$
 with policy as(select * from app_private.privacy_retention_policy where singleton),
 candidates as (
  select o.bucket_id,o.name as object_path,o.id as object_id,'unused_upload'::text as reason,
   r.sign_until,r.last_signed_at
  from storage.objects o join app_private.image_upload_reservations r
   on r.bucket_id=o.bucket_id and r.object_path=o.name cross join policy p
  where greatest(o.created_at,r.created_at)<clock_timestamp()-p.orphan_grace
   and not app_private.privacy_file_referenced(o.bucket_id,o.name)
  union all
  select o.bucket_id,o.name,o.id,'resolved_feedback',r.sign_until,r.last_signed_at
  from public.platform_feedback f join storage.objects o on o.bucket_id='feedback-screenshots' and o.name=f.screenshot_path
  left join app_private.image_upload_reservations r on r.bucket_id=o.bucket_id and r.object_path=o.name cross join policy p
  where f.status in ('resolved','closed') and f.updated_at<clock_timestamp()-p.feedback_grace
 )
 select c.bucket_id,c.object_path,c.object_id,c.reason,
  case when app_private.privacy_file_held(c.bucket_id,c.object_path) then 'held'
   when greatest(coalesce(c.sign_until,'infinity'::timestamptz),coalesce(c.last_signed_at,'-infinity'::timestamptz))
       +interval '2 hours 15 minutes'>clock_timestamp() then 'upload_drain'
   when exists(select 1 from public.platform_feedback f where f.screenshot_path=c.object_path
     and (f.status not in ('resolved','closed') or f.updated_at>clock_timestamp()-(select feedback_grace from policy))) then 'active_feedback'
   else null end
 from candidates c where not exists(select 1 from app_private.privacy_file_jobs j where j.bucket_id=c.bucket_id and j.object_path=c.object_path);
$$;

create function public.preview_file_cleanup(target_limit integer default 20)
returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 perform app_private.require_privacy_operator();
 if target_limit is null or target_limit not between 1 and 100 then raise exception 'invalid_cleanup_limit' using errcode='22023';end if;
 select coalesce(jsonb_agg(to_jsonb(c)),'[]'::jsonb) into result from
  (select * from app_private.file_cleanup_candidates() order by bucket_id,object_path limit target_limit) c;
 return jsonb_build_object('enabled',(select enabled from app_private.privacy_retention_policy where singleton),
  'candidates',result,'queued',(select count(*) from app_private.privacy_file_jobs where state in ('queued','deleting')),
  'needs_attention',(select count(*) from app_private.privacy_file_jobs where state='needs_attention'),
  'jobs',(select coalesce(jsonb_agg(x),'[]'::jsonb) from (select id,bucket_id,object_path,case_id,state,attempts,last_error
    from app_private.privacy_file_jobs where state<>'done' order by created_at,id limit target_limit) x));
end;
$$;
create function public.stage_file_cleanup(target_limit integer default 20)
returns integer language plpgsql security definer set search_path='' as $$
declare c record; n integer:=0; feedback_ids uuid[];
begin
 perform app_private.require_privacy_operator();
 if target_limit is null or target_limit not between 1 and 20 then raise exception 'invalid_cleanup_limit' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended('privacy-file-references',0));
 if not exists(select 1 from app_private.privacy_retention_policy where singleton and enabled and reviewed_at is not null and review_reference is not null) then
  raise exception 'retention_policy_not_activated' using errcode='55000';
 end if;
 for c in select * from app_private.file_cleanup_candidates() where blocked is null order by bucket_id,object_path limit target_limit loop
  if c.reason='resolved_feedback' then
   select array_agg(id) into feedback_ids from public.platform_feedback where screenshot_path=c.object_path;
   update public.platform_feedback set screenshot_path=null where screenshot_path=c.object_path;
  else feedback_ids:='{}';
  end if;
  if not app_private.privacy_file_referenced(c.bucket_id,c.object_path) then
   insert into app_private.privacy_file_jobs(bucket_id,object_path,object_id,reason,feedback_ids)
    values(c.bucket_id,c.object_path,c.object_id,c.reason,coalesce(feedback_ids,'{}')) on conflict do nothing;
   n:=n+1;
  end if;
 end loop;
 return n;
end;
$$;

create function public.claim_file_cleanup(target_case_id uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare j app_private.privacy_file_jobs;
begin
 perform app_private.require_privacy_operator();
 perform pg_advisory_xact_lock(hashtextextended('privacy-file-references',0));
 if target_case_id is null and not exists(select 1 from app_private.privacy_retention_policy where singleton and enabled) then
  raise exception 'retention_policy_not_activated' using errcode='55000';
 end if;
 if target_case_id is not null and not exists(select 1 from app_private.privacy_cases
  where id=target_case_id and state='redacted' and not_before<=clock_timestamp()) then
  raise exception 'privacy_case_not_ready' using errcode='55000';
 end if;
 if target_case_id is not null and app_private.privacy_case_held((select subject_id from app_private.privacy_cases where id=target_case_id)) then
  raise exception 'privacy_case_held' using errcode='55000';end if;
 update app_private.privacy_file_jobs set state='needs_attention',lease_token=null,lease_until=null,last_error='cleanup_attempts_exhausted'
  where case_id is not distinct from target_case_id and state='deleting' and lease_until<clock_timestamp() and attempts>=6;
 select * into j from app_private.privacy_file_jobs
  where case_id is not distinct from target_case_id and attempts<6
   and (state='queued' or (state='deleting' and lease_until<clock_timestamp()))
   and not app_private.privacy_file_held(bucket_id,object_path)
  order by created_at,id for update skip locked limit 1;
 if not found then return null;end if;
 if app_private.privacy_file_referenced(j.bucket_id,j.object_path) or
  exists(select 1 from storage.objects o where o.bucket_id=j.bucket_id and o.name=j.object_path and o.id<>j.object_id) then
  update app_private.privacy_file_jobs set state='needs_attention',last_error='reference_or_object_changed' where id=j.id;
  return jsonb_build_object('blocked',true,'id',j.id);
 end if;
 update app_private.privacy_file_jobs set state='deleting',attempts=attempts+1,
  lease_token=gen_random_uuid(),lease_until=clock_timestamp()+interval '2 minutes' where id=j.id returning * into j;
 insert into app_private.privacy_cleanup_events(case_id,job_id,action,outcome) values(j.case_id,j.id,'file_claim','started');
 return jsonb_build_object('id',j.id,'bucket',j.bucket_id,'path',j.object_path,'lease',j.lease_token);
end;
$$;
create function public.finish_file_cleanup(target_job_id uuid,target_lease uuid,target_success boolean)
returns boolean language plpgsql security definer set search_path='' as $$
declare j app_private.privacy_file_jobs;
begin
 perform app_private.require_privacy_operator();
 perform pg_advisory_xact_lock(hashtextextended('privacy-file-references',0));
 if target_success is null then raise exception 'invalid_cleanup_result' using errcode='22023';end if;
 select * into j from app_private.privacy_file_jobs where id=target_job_id for update;
 if not found then raise exception 'cleanup_job_not_found' using errcode='22023';end if;
 if j.state='done' then return true;end if;
 if j.state<>'deleting' or j.lease_token is distinct from target_lease or j.lease_until<clock_timestamp() then
  raise exception 'cleanup_lease_invalid' using errcode='42501';end if;
 if target_success and exists(select 1 from storage.objects where bucket_id=j.bucket_id and name=j.object_path) then
  raise exception 'file_removal_not_confirmed' using errcode='55000';end if;
 update app_private.privacy_file_jobs set state=case when target_success then 'done' when attempts>=6 then 'needs_attention' else 'queued' end,
  lease_token=null,lease_until=null,last_error=case when target_success then null else 'storage_remove_failed' end,
  completed_at=case when target_success then clock_timestamp() end where id=j.id;
 insert into app_private.privacy_cleanup_events(case_id,job_id,action,outcome)
  values(j.case_id,j.id,'file_remove',case when target_success then 'confirmed' else 'retry_required' end);
 return target_success;
end;
$$;

do $$
declare t text; item record;
begin
 foreach t in array array['privacy_retention_policy','privacy_cases','privacy_holds','privacy_file_jobs','privacy_cleanup_events'] loop
  execute format('alter table app_private.%I enable row level security',t);
  execute format('revoke all on table app_private.%I from public,anon,authenticated,service_role',t);
 end loop;
 for item in select p.oid::regprocedure as signature,n.nspname as schema_name from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where (n.nspname='app_private' and p.proname in ('require_privacy_operator','privacy_reference_path','privacy_file_referenced',
   'privacy_file_held','guard_privacy_file_reference','guard_privacy_storage_write','guard_privacy_hold','file_cleanup_candidates'))
   or (n.nspname='public' and p.proname in ('preview_file_cleanup','stage_file_cleanup','claim_file_cleanup','finish_file_cleanup')) loop
  execute format('revoke all on function %s from public,anon,authenticated,service_role',item.signature);
  if item.schema_name='public' then
   execute format('grant execute on function %s to service_role',item.signature);
  end if;
 end loop;
end;
$$;
commit;
