begin;
set local lock_timeout='5s';
set local statement_timeout='30s';

-- Proven seed lineage only: exact provider/owner pairs AND a reserved fixture
-- email domain. A name, UUID shape or email domain alone never classifies a user.
create function app_private.is_seed_example_provider(provider_id uuid,owner_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from (values
  ('10000000-0000-4000-8000-000000000001'::uuid,'00000000-0000-4000-8000-000000000001'::uuid),
  ('10000000-0000-4000-8000-000000000002'::uuid,'00000000-0000-4000-8000-000000000002'::uuid),
  ('10000000-0000-4000-8000-000000000003'::uuid,'00000000-0000-4000-8000-000000000003'::uuid),
  ('10000000-0000-4000-8000-000000000004'::uuid,'00000000-0000-4000-8000-000000000004'::uuid),
  ('10000000-0000-4000-8000-000000000005'::uuid,'00000000-0000-4000-8000-000000000005'::uuid),
  ('10000000-0000-4000-8000-000000000006'::uuid,'00000000-0000-4000-8000-000000000006'::uuid),
  ('10000000-0000-4000-8000-000000000007'::uuid,'00000000-0000-4000-8000-000000000007'::uuid),
  ('10000000-0000-4000-8000-000000000008'::uuid,'00000000-0000-4000-8000-000000000008'::uuid),
  ('10000000-0000-4000-8000-000000000009'::uuid,'00000000-0000-4000-8000-000000000009'::uuid),
  ('10000000-0000-4000-8000-000000000010'::uuid,'00000000-0000-4000-8000-000000000010'::uuid),
  ('10000000-0000-4000-8000-000000000011'::uuid,'00000000-0000-4000-8000-000000000011'::uuid),
  ('10000000-0000-4000-8000-000000000012'::uuid,'00000000-0000-4000-8000-000000000012'::uuid)
 ) known(provider_id,owner_id) join auth.users u on u.id=known.owner_id
 where known.provider_id=$1
  and known.owner_id=$2
  and lower(u.email) ~ '@example[.]com$');
$$;

create function app_private.guard_seed_example_publication()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.status='active' and app_private.is_seed_example_provider(new.id,new.user_id) then
  raise exception 'example_listing_cannot_be_published' using errcode='23514';
 end if;
 return new;
end;
$$;
create trigger provider_seed_example_publication_guard
 before insert or update of id,user_id,status on public.provider_profiles
 for each row execute function app_private.guard_seed_example_publication();
revoke all on function app_private.is_seed_example_provider(uuid,uuid),app_private.guard_seed_example_publication()
 from public,anon,authenticated,service_role;

-- Hide, do not delete: preserve the original inquiries and other participants'
-- history. No actual user-owned listing outside the verified pairs is changed.
do $$
begin
 if exists(select 1 from public.provider_profiles p join public.profiles owner on owner.id=p.user_id
  where owner.role='admin' and app_private.is_seed_example_provider(p.id,p.user_id)) then
  raise exception 'sample_administrator_requires_manual_review' using errcode='55000';
 end if;
end;
$$;
update public.provider_profiles p set status='inactive',accept_new_inquiries=false,new_message_email_enabled=false
 where app_private.is_seed_example_provider(p.id,p.user_id)
  and (p.status<>'inactive' or p.accept_new_inquiries or p.new_message_email_enabled);
update app_private.inquiry_email_jobs j set state='cancelled',lease_token=null,lease_expires_at=null,completed_at=clock_timestamp()
 where j.state not in ('sent','cancelled') and j.contact_request_id in (
  select r.id from public.contact_requests r join public.provider_profiles p on p.id=r.provider_profile_id
   where app_private.is_seed_example_provider(p.id,p.user_id));
update public.contact_requests r set status='archived',archived_at=coalesce(r.archived_at,clock_timestamp()),
 email_delivery_status=case when r.email_delivery_status='pending' then 'not_requested'::public.contact_email_delivery_status else r.email_delivery_status end
 where r.provider_profile_id in(select p.id from public.provider_profiles p
  where app_private.is_seed_example_provider(p.id,p.user_id)) and (r.status<>'archived' or r.email_delivery_status='pending');
update auth.users u set banned_until=greatest(coalesce(u.banned_until,clock_timestamp()),clock_timestamp()+interval '100 years')
 where u.id in(select p.user_id from public.provider_profiles p where app_private.is_seed_example_provider(p.id,p.user_id))
  and (u.banned_until is null or u.banned_until<clock_timestamp()+interval '99 years');

-- No seed import, Auth deletion, profile deletion, or replay of sent email.
commit;
