-- Read-only sample-lineage inventory. No private email or password is returned.
with known(provider_id,original_owner_id,original_business_name) as (values
 ('10000000-0000-4000-8000-000000000001'::uuid,'00000000-0000-4000-8000-000000000001'::uuid,'Northline Realty Group'),
 ('10000000-0000-4000-8000-000000000002'::uuid,'00000000-0000-4000-8000-000000000002'::uuid,'ClearPath Mortgage'),
 ('10000000-0000-4000-8000-000000000003'::uuid,'00000000-0000-4000-8000-000000000003'::uuid,'Keystone Home Inspections'),
 ('10000000-0000-4000-8000-000000000004'::uuid,'00000000-0000-4000-8000-000000000004'::uuid,'Moreau Legal'),
 ('10000000-0000-4000-8000-000000000005'::uuid,'00000000-0000-4000-8000-000000000005'::uuid,'Rivera Valuations'),
 ('10000000-0000-4000-8000-000000000006'::uuid,'00000000-0000-4000-8000-000000000006'::uuid,'Harbour Shield Insurance'),
 ('10000000-0000-4000-8000-000000000007'::uuid,'00000000-0000-4000-8000-000000000007'::uuid,'Haddad Home Works'),
 ('10000000-0000-4000-8000-000000000008'::uuid,'00000000-0000-4000-8000-000000000008'::uuid,'Brooks Listing Media'),
 ('10000000-0000-4000-8000-000000000009'::uuid,'00000000-0000-4000-8000-000000000009'::uuid,'Graceful Spaces Staging'),
 ('10000000-0000-4000-8000-000000000010'::uuid,'00000000-0000-4000-8000-000000000010'::uuid,'Malik Property Care'),
 ('10000000-0000-4000-8000-000000000011'::uuid,'00000000-0000-4000-8000-000000000011'::uuid,'Singh Smooth Moves'),
 ('10000000-0000-4000-8000-000000000012'::uuid,'00000000-0000-4000-8000-000000000012'::uuid,'Walker Fresh Start Cleaning')
), targets as (
 select p.id,p.user_id from public.provider_profiles p join known k
  on k.provider_id=p.id and k.original_owner_id=p.user_id
  join auth.users u on u.id=p.user_id where lower(u.email) ~ '@example[.]com$'
 union all
 select p.id,p.user_id from public.provider_profiles p
  where p.id='49aa0fb4-c28b-4667-bc31-024639593d4e'::uuid
   and p.user_id='54203100-9561-4c89-a72a-488f208a043a'::uuid
)
select jsonb_build_object(
 'checked_at',clock_timestamp(),
 'migration_count',(select count(*) from supabase_migrations.schema_migrations),
 'total_listings',(select count(*) from public.provider_profiles),
 'active_listings',(select count(*) from public.provider_profiles where status='active'),
 'delivery_clearance',jsonb_build_object(
  'enabled',(select enabled from app_private.inquiry_email_dispatch_control),
  'schedule_active',(select active from cron.job where jobname='myrealhub-inquiry-email-dispatch' and username='postgres'),
  'unexpired_worker_leases',(select count(*) from app_private.inquiry_email_jobs
   where state='processing' and lease_expires_at>clock_timestamp()),
  'unfinished_started_attempts',(select count(*) from app_private.inquiry_email_attempts where outcome='started')),
 -- Minimum status-only recovery evidence; no email, message/MIME or bearer token.
 -- Keep the result private. These records never authorize automatic rollback,
 -- republication, unbanning or requeueing a notification.
 'provider_before_state',coalesce((select jsonb_agg(jsonb_build_object(
  'id',p.id,'owner_id',p.user_id,'status',p.status,'accept_new_inquiries',p.accept_new_inquiries,
  'email_alerts',p.new_message_email_enabled,'owner_banned_until',u.banned_until) order by p.id)
  from targets t join public.provider_profiles p on p.id=t.id left join auth.users u on u.id=t.user_id),'[]'::jsonb),
 'conversation_before_state',coalesce((select jsonb_agg(jsonb_build_object(
  'id',r.id,'provider_id',r.provider_profile_id,'status',r.status,'archived_at',r.archived_at,
  'email_delivery_status',r.email_delivery_status,
  'message_count',(select count(*) from public.contact_request_messages m where m.contact_request_id=r.id)) order by r.id)
  from public.contact_requests r join targets t on t.id=r.provider_profile_id),'[]'::jsonb),
 'notification_before_state',coalesce((select jsonb_agg(jsonb_build_object(
  'id',j.id,'inquiry_id',j.contact_request_id,'state',j.state,'completed_at',j.completed_at,
  'attempt_count',j.attempt_count) order by j.id)
  from app_private.inquiry_email_jobs j join public.contact_requests r on r.id=j.contact_request_id
   join targets t on t.id=r.provider_profile_id),'[]'::jsonb),
 'other_active_listings',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'name',p.business_name,'slug',p.slug) order by p.id)
  from public.provider_profiles p where p.status='active' and p.id not in(select provider_id from known)),'[]'::jsonb),
 'owner_confirmed_test_listing',coalesce((select jsonb_build_object(
  'id',p.id,'name',p.business_name,'status',p.status,
  'reviewed_owner_unchanged',p.user_id='54203100-9561-4c89-a72a-488f208a043a'::uuid,
  'owner_banned',coalesce(u.banned_until>clock_timestamp(),false),
  'accept_new_inquiries',p.accept_new_inquiries,'email_alerts',p.new_message_email_enabled,
  'inquiries',(select count(*) from public.contact_requests r where r.provider_profile_id=p.id))
  from public.provider_profiles p left join auth.users u on u.id=p.user_id
  where p.id='49aa0fb4-c28b-4667-bc31-024639593d4e'::uuid),'null'::jsonb),
 'known_seed_lineage',coalesce((select jsonb_agg(jsonb_build_object(
  'id',k.provider_id,'seed_name',k.original_business_name,'exists',p.id is not null,
  'current_name',p.business_name,'status',p.status,
  'original_owner_unchanged',p.user_id=k.original_owner_id,
  'owner_has_reserved_example_email',coalesce(lower(u.email) ~ '@example[.]com$',false),
  'owner_banned',coalesce(u.banned_until>clock_timestamp(),false),
  'owner_is_admin',coalesce(owner.role='admin',false),
  'inquiries',(select count(*) from public.contact_requests r where r.provider_profile_id=p.id)
 ) order by k.provider_id) from known k left join public.provider_profiles p on p.id=k.provider_id
  left join auth.users u on u.id=p.user_id left join public.profiles owner on owner.id=p.user_id),'[]'::jsonb)
) as example_listing_review;
