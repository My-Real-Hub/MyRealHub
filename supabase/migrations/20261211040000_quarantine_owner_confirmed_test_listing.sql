begin;
set local lock_timeout='5s';
set local statement_timeout='30s';

-- The owner explicitly identified this additional listing as a test on
-- December 11, 2026. Match its reviewed ID/owner pair, not its business name.
-- The real account remains usable; only this test listing is unpublished.
create function app_private.guard_owner_confirmed_test_publication()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.id='49aa0fb4-c28b-4667-bc31-024639593d4e'::uuid
  and new.user_id='54203100-9561-4c89-a72a-488f208a043a'::uuid
  and new.status='active' then
  raise exception 'example_listing_cannot_be_published' using errcode='23514';
 end if;
 return new;
end;
$$;
create trigger provider_owner_confirmed_test_publication_guard
 before insert or update of id,user_id,status on public.provider_profiles
 for each row execute function app_private.guard_owner_confirmed_test_publication();
revoke all on function app_private.guard_owner_confirmed_test_publication()
 from public,anon,authenticated,service_role;

-- Hide the confirmed test listing without banning or deleting its real owner.
do $$
begin
 perform 1 from public.provider_profiles
  where id='49aa0fb4-c28b-4667-bc31-024639593d4e'::uuid for update;
 if exists(select 1 from public.provider_profiles
  where id='49aa0fb4-c28b-4667-bc31-024639593d4e'::uuid
   and user_id is distinct from '54203100-9561-4c89-a72a-488f208a043a'::uuid) then
  raise exception 'test_listing_owner_changed_requires_review' using errcode='55000';
 end if;
end;
$$;
update public.provider_profiles set status='inactive',accept_new_inquiries=false,new_message_email_enabled=false
 where id='49aa0fb4-c28b-4667-bc31-024639593d4e'::uuid
  and user_id='54203100-9561-4c89-a72a-488f208a043a'::uuid
  and (status<>'inactive' or accept_new_inquiries or new_message_email_enabled);
update app_private.inquiry_email_jobs j
 set state='cancelled',lease_token=null,lease_expires_at=null,completed_at=clock_timestamp()
 where j.state not in ('sent','cancelled') and j.contact_request_id in (
  select r.id from public.contact_requests r join public.provider_profiles p on p.id=r.provider_profile_id
   where p.id='49aa0fb4-c28b-4667-bc31-024639593d4e'::uuid
    and p.user_id='54203100-9561-4c89-a72a-488f208a043a'::uuid);
update public.contact_requests r set status='archived',archived_at=coalesce(r.archived_at,clock_timestamp()),
 email_delivery_status=case when r.email_delivery_status='pending' then 'not_requested'::public.contact_email_delivery_status else r.email_delivery_status end
 where r.provider_profile_id in(select p.id from public.provider_profiles p
  where p.id='49aa0fb4-c28b-4667-bc31-024639593d4e'::uuid
   and p.user_id='54203100-9561-4c89-a72a-488f208a043a'::uuid)
  and (r.status<>'archived' or r.email_delivery_status='pending');

-- No Auth/profile update, deletion of conversations/files, or email send.
commit;
