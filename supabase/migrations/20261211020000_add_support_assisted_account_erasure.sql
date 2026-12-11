begin;
set local lock_timeout='5s';
set local statement_timeout='30s';

-- Keep an inactive, stripped listing shell so another customer's history is not
-- cascaded away with the departing provider's Auth/profile rows.
alter table public.provider_profiles add column privacy_closed_at timestamptz;
alter table public.provider_profiles alter column user_id drop not null;
alter table public.provider_profiles drop constraint provider_profiles_user_id_fkey;
alter table public.provider_profiles add constraint provider_profiles_user_id_fkey
 foreign key(user_id) references public.profiles(id) on delete set null;
alter table public.provider_profiles add constraint provider_profiles_closed_owner_check
 check(user_id is not null or (privacy_closed_at is not null and status='inactive'));

create function app_private.privacy_case_held(target_subject uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from app_private.privacy_holds h where h.released_at is null and
  (h.global_hold or h.subject_id=target_subject
   or split_part(h.object_path,'/',1)=target_subject::text
   or h.feedback_id in(select f.id from public.platform_feedback f where f.reporter_user_id=target_subject)
   or h.subject_id in(select r.sender_user_id from public.contact_requests r join public.provider_profiles p on p.id=r.provider_profile_id
      where r.sender_user_id=target_subject or p.user_id=target_subject or r.id in(select unnest(c.request_ids) from app_private.privacy_cases c where c.subject_id=target_subject))
   or h.subject_id in(select p.user_id from public.contact_requests r join public.provider_profiles p on p.id=r.provider_profile_id
      where r.sender_user_id=target_subject or p.user_id=target_subject or r.id in(select unnest(c.request_ids) from app_private.privacy_cases c where c.subject_id=target_subject))));
$$;

create function public.begin_account_erasure(target_case_id uuid,target_subject_id uuid,target_email_digest text,target_operator_reference text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare u auth.users; c app_private.privacy_cases; cutoff timestamptz;
begin
 perform app_private.require_privacy_operator();
 if target_case_id is null or target_subject_id is null or target_email_digest is null or target_operator_reference is null
  or target_email_digest !~ '^[0-9a-f]{64}$' or target_operator_reference !~ '^[A-Za-z0-9_-]{1,80}$' then
  raise exception 'invalid_privacy_case' using errcode='22023';end if;
 if not exists(select 1 from app_private.privacy_retention_policy where singleton and account_erasure_enabled
  and reviewed_at is not null and review_reference is not null) then
  raise exception 'account_erasure_not_activated' using errcode='55000';end if;
 select * into u from auth.users where id=target_subject_id for update;
 if not found or u.email_confirmed_at is null or encode(sha256(convert_to(lower(btrim(u.email)),'UTF8')),'hex') is distinct from target_email_digest then
  raise exception 'privacy_identity_changed_or_unconfirmed' using errcode='42501';end if;
 select * into c from app_private.privacy_cases where id=target_case_id for update;
 if found then
  if c.subject_id<>target_subject_id or c.email_digest<>target_email_digest then
   raise exception 'privacy_case_conflict' using errcode='PT409';end if;
  return jsonb_build_object('id',c.id,'state',c.state,'not_before',c.not_before);
 end if;
 if exists(select 1 from public.profiles where id=target_subject_id and role='admin') then
  raise exception 'transfer_administrator_role_before_erasure' using errcode='55000';end if;
 if app_private.privacy_case_held(target_subject_id) then raise exception 'privacy_case_held' using errcode='55000';end if;
 perform 1 from public.provider_profiles where user_id=target_subject_id for update;
 perform 1 from public.contact_requests r where r.sender_user_id=target_subject_id
  or r.provider_profile_id in(select id from public.provider_profiles where user_id=target_subject_id) order by id for update;
 perform pg_advisory_xact_lock(hashtextextended('privacy-file-references',0));
 -- Canonical guards already reject banned accounts; the Auth row lock also
 -- serializes outstanding upload signing acknowledgements and normal writes.
 update auth.users set banned_until=clock_timestamp()+interval '100 years' where id=target_subject_id;
 update public.provider_profiles set status='inactive',accept_new_inquiries=false,new_message_email_enabled=false
  where user_id=target_subject_id;
 select greatest(clock_timestamp(),coalesce(max(greatest(sign_until,last_signed_at)),clock_timestamp()))
   +interval '2 hours 15 minutes' into cutoff
  from app_private.image_upload_reservations where actor_id=target_subject_id;
 insert into app_private.privacy_cases(id,subject_id,email_digest,operator_reference,not_before,listing_ids,request_ids)
  values(target_case_id,target_subject_id,target_email_digest,target_operator_reference,cutoff,
   array(select id from public.provider_profiles where user_id=target_subject_id),
   array(select r.id from public.contact_requests r left join public.provider_profiles p on p.id=r.provider_profile_id
    where r.sender_user_id=target_subject_id or p.user_id=target_subject_id)) returning * into c;
 -- Stop new attempts for related work. An SMTP call already in flight may
 -- finish; the drain period outlasts the bounded worker lease/call lifetime.
 update app_private.inquiry_email_jobs set state='cancelled',lease_token=null,lease_expires_at=null,completed_at=clock_timestamp()
  where state not in ('sent','cancelled') and contact_request_id in(
   select r.id from public.contact_requests r left join public.provider_profiles p on p.id=r.provider_profile_id
    where r.sender_user_id=target_subject_id or p.user_id=target_subject_id);
 insert into app_private.privacy_cleanup_events(case_id,action,outcome) values(c.id,'account_fence','draining');
 return jsonb_build_object('id',c.id,'state',c.state,'not_before',c.not_before);
end;
$$;

create function public.redact_account_for_erasure(target_case_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare c app_private.privacy_cases; listings uuid[]; requests uuid[]; queued integer;
begin
 perform app_private.require_privacy_operator();
 select * into c from app_private.privacy_cases where id=target_case_id for update;
 if not found then raise exception 'privacy_case_not_found' using errcode='22023';end if;
 perform 1 from auth.users where id=c.subject_id for update;
 if c.state<>'fenced' then return jsonb_build_object('state',c.state);end if;
 if c.not_before>clock_timestamp() then raise exception 'privacy_upload_drain_incomplete' using errcode='55000';end if;
 if app_private.privacy_case_held(c.subject_id) then raise exception 'privacy_case_held' using errcode='55000';end if;
 select coalesce(array_agg(id),'{}') into listings from public.provider_profiles where user_id=c.subject_id;
 perform 1 from public.provider_profiles where id=any(listings) for update;
 select coalesce(array_agg(id),'{}') into requests from public.contact_requests
  where sender_user_id=c.subject_id or provider_profile_id=any(listings);
 perform 1 from public.contact_requests where id=any(requests) order by id for update;
 perform pg_advisory_xact_lock(hashtextextended('privacy-file-references',0));

 -- Content copies are removed as complete jobs, without weakening immutable
 -- snapshot guards or retaining rendered MIME elsewhere in the database.
 delete from app_private.inquiry_worker_dispatches where job_id in(select id from app_private.inquiry_email_jobs where contact_request_id=any(requests));
 delete from app_private.inquiry_email_recoveries where actor_id=c.subject_id or contact_request_id=any(requests);
 delete from app_private.inquiry_email_jobs where contact_request_id=any(requests);
 delete from app_private.conversation_write_receipts where actor_id=c.subject_id;
 delete from app_private.feedback_submission_receipts where actor_id=c.subject_id;
 delete from public.saved_providers where user_id=c.subject_id;
 delete from public.provider_ratings where rater_user_id=c.subject_id or provider_profile_id=any(listings);
 delete from public.platform_feedback where reporter_user_id=c.subject_id;
 delete from public.provider_listing_changes where provider_profile_id=any(listings);
 delete from public.provider_notification_preferences where provider_profile_id=any(listings);
 delete from public.provider_languages where provider_profile_id=any(listings);
 delete from public.provider_specialties where provider_profile_id=any(listings);
 delete from public.provider_service_regions where provider_profile_id=any(listings);
 update public.contact_request_messages set sender_user_id=null,sender_name_snapshot='Account removed',
  sender_email_snapshot=null,sender_avatar_url_snapshot=null,body='[Removed at account holder''s request]'
  where sender_user_id=c.subject_id;
 update public.contact_requests set sender_user_id=null,sender_name='Account removed',
  sender_email='deleted-'||c.id::text||'@account.invalid',sender_phone=null,
  subject='Removed inquiry',message='[Removed at account holder''s request]',submission_fingerprint=null,submission_id=null
  where sender_user_id=c.subject_id;
 update public.contact_requests set provider_response=null where provider_profile_id=any(listings);
 update public.contact_requests set status='archived',archived_at=coalesce(archived_at,clock_timestamp()),
  email_delivery_status='not_requested',email_delivery_error=null
  where id=any(requests);
 -- Keep the canonical private email invariant until hard Auth deletion removes
 -- both rows. Do not weaken R5's verified-email synchronization trigger.
 update public.profiles set full_name=null,phone=null,bio=null,avatar_url=null,avatar_path=null where id=c.subject_id;
 update auth.users set raw_user_meta_data='{}'::jsonb where id=c.subject_id;
 update public.provider_profiles set user_id=null,privacy_closed_at=clock_timestamp(),status='inactive',
  business_name='Closed provider',display_name='Closed provider',bio=null,phone=null,email=null,website_url=null,
  city=null,province_state=null,country=null,service_area=null,years_experience=null,license_number=null,
  profile_image_url=null,profile_image_path=null,slug='closed-'||id::text,category_id=null,
  rejection_reason=null,submitted_at=null,approved_at=null,accept_new_inquiries=false,new_message_email_enabled=false
  where id=any(listings);

 -- New and old object paths are considered. Shared references and unknown
 -- buckets block final closure rather than silently destroying another user’s file.
 insert into app_private.privacy_file_jobs(bucket_id,object_path,object_id,case_id,reason)
  select o.bucket_id,o.name,o.id,c.id,'account_erasure' from storage.objects o
  where o.bucket_id in ('provider-profile-images','feedback-screenshots')
   and (split_part(o.name,'/',1)=c.subject_id::text or o.owner_id=c.subject_id::text or o.owner=c.subject_id)
   and not app_private.privacy_file_referenced(o.bucket_id,o.name)
   and not app_private.privacy_file_held(o.bucket_id,o.name)
  on conflict(bucket_id,object_path) do update set case_id=excluded.case_id
   where app_private.privacy_file_jobs.state<>'done';
 get diagnostics queued=row_count;
 update app_private.privacy_cases set state='redacted',redacted_at=clock_timestamp() where id=c.id;
 insert into app_private.privacy_cleanup_events(case_id,action,outcome) values(c.id,'account_redact','committed');
 return jsonb_build_object('state','redacted','files_queued',queued);
end;
$$;

create function public.check_account_erasure(target_case_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare c app_private.privacy_cases; remaining integer; jobs integer;
begin
 perform app_private.require_privacy_operator();
 select * into c from app_private.privacy_cases where id=target_case_id;
 if not found then raise exception 'privacy_case_not_found' using errcode='22023';end if;
 select count(*) into remaining from storage.objects o where
  (o.bucket_id in ('provider-profile-images','feedback-screenshots') and split_part(o.name,'/',1)=c.subject_id::text)
  or o.owner_id=c.subject_id::text or o.owner=c.subject_id;
 select count(*) into jobs from app_private.privacy_file_jobs where case_id=c.id and state<>'done';
 return jsonb_build_object('state',c.state,'subject_id',c.subject_id,'not_before',c.not_before,
  'remaining_objects',remaining,'unfinished_jobs',jobs,
  'held',app_private.privacy_case_held(c.subject_id),
  'auth_delete_ready',c.state='redacted' and remaining=0 and jobs=0 and not app_private.privacy_case_held(c.subject_id)
    and exists(select 1 from auth.users where id=c.subject_id and banned_until>clock_timestamp()));
end;
$$;
create function public.stage_account_erasure_files(target_case_id uuid)
returns integer language plpgsql security definer set search_path='' as $$
declare c app_private.privacy_cases; n integer;
begin
 perform app_private.require_privacy_operator();
 select * into c from app_private.privacy_cases where id=target_case_id for update;
 if not found or c.state<>'redacted' or c.not_before>clock_timestamp() then
  raise exception 'privacy_case_not_ready' using errcode='55000';end if;
 perform pg_advisory_xact_lock(hashtextextended('privacy-file-references',0));
 if app_private.privacy_case_held(c.subject_id) then raise exception 'privacy_case_held' using errcode='55000';end if;
 insert into app_private.privacy_file_jobs(bucket_id,object_path,object_id,case_id,reason)
  select o.bucket_id,o.name,o.id,c.id,'account_erasure' from storage.objects o
  where o.bucket_id in ('provider-profile-images','feedback-screenshots')
   and (split_part(o.name,'/',1)=c.subject_id::text or o.owner_id=c.subject_id::text or o.owner=c.subject_id)
   and not app_private.privacy_file_referenced(o.bucket_id,o.name) and not app_private.privacy_file_held(o.bucket_id,o.name)
  on conflict(bucket_id,object_path) do update set case_id=excluded.case_id where app_private.privacy_file_jobs.state<>'done';
 get diagnostics n=row_count;
 return n;
end;
$$;
create function public.finish_account_erasure(target_case_id uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare c app_private.privacy_cases;
begin
 perform app_private.require_privacy_operator();
 select * into c from app_private.privacy_cases where id=target_case_id for update;
 if not found then raise exception 'privacy_case_not_found' using errcode='22023';end if;
 if c.state='complete' then return true;end if;
 if c.state<>'redacted' or exists(select 1 from auth.users where id=c.subject_id)
   or exists(select 1 from public.profiles where id=c.subject_id)
   or exists(select 1 from storage.objects where owner_id=c.subject_id::text or owner=c.subject_id
      or (bucket_id in ('provider-profile-images','feedback-screenshots') and split_part(name,'/',1)=c.subject_id::text))
   or exists(select 1 from app_private.privacy_file_jobs where case_id=c.id and state<>'done') then
  raise exception 'account_erasure_not_confirmed' using errcode='55000';end if;
 update app_private.privacy_cases set state='complete',email_digest=repeat('0',64),completed_at=clock_timestamp() where id=c.id;
 insert into app_private.privacy_cleanup_events(case_id,action,outcome) values(c.id,'account_finish','confirmed');
 return true;
end;
$$;

create function app_private.guard_privacy_auth_deletion()
returns trigger language plpgsql security definer set search_path='' as $$
declare c app_private.privacy_cases;
begin
 perform pg_advisory_xact_lock(hashtextextended('privacy-file-references',0));
 select * into c from app_private.privacy_cases where subject_id=old.id;
 if found and (c.state<>'redacted' or c.not_before>clock_timestamp() or app_private.privacy_case_held(old.id)
  or exists(select 1 from storage.objects where owner_id=old.id::text or owner=old.id
    or (bucket_id in ('provider-profile-images','feedback-screenshots') and split_part(name,'/',1)=old.id::text))
  or exists(select 1 from app_private.privacy_file_jobs where case_id=c.id and state<>'done')) then
  raise exception 'privacy_erasure_not_ready_for_auth_delete' using errcode='55000';
 end if;
 return old;
end;
$$;
create trigger auth_privacy_deletion_guard before delete on auth.users for each row execute function app_private.guard_privacy_auth_deletion();

-- No customer/admin UI can invoke these operations. The service key remains
-- server/operator-only, and no schedule is created or activated by this file.
revoke all on function app_private.privacy_case_held(uuid) from public,anon,authenticated,service_role;
revoke all on function app_private.guard_privacy_auth_deletion() from public,anon,authenticated,service_role;
revoke all on function public.begin_account_erasure(uuid,uuid,text,text),public.redact_account_for_erasure(uuid),
 public.check_account_erasure(uuid),public.stage_account_erasure_files(uuid),public.finish_account_erasure(uuid) from public,anon,authenticated,service_role;
grant execute on function public.begin_account_erasure(uuid,uuid,text,text),public.redact_account_for_erasure(uuid),
 public.check_account_erasure(uuid),public.stage_account_erasure_files(uuid),public.finish_account_erasure(uuid) to service_role;
commit;
