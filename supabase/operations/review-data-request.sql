-- OPERATOR TEMPLATE, not a migration/RPC. Generate validated values with
-- scripts/prepare-data-request.mjs. Never run unresolved placeholders.
-- Result is restricted review material, NOT a customer-ready export.
-- Verify the intended project (eywzwkfeghbhwtsnjuti) in the dashboard first.
begin isolation level repeatable read read only;
set local statement_timeout = '15s';
set local lock_timeout = '2s';
set local search_path = pg_catalog;

do $guard$
declare
  history_count integer;
  history_digest text;
begin
  if current_user not in ('postgres', 'supabase_admin') then
    raise exception 'data_request_operator_required' using errcode = '42501';
  end if;
  if '__MODE__' not in ('plan', 'review') then
    raise exception 'data_request_invalid_mode' using errcode = '22023';
  end if;
  select count(*), encode(sha256(convert_to(string_agg(version, ',' order by version), 'UTF8')), 'hex')
    into history_count, history_digest from supabase_migrations.schema_migrations;
  if history_count <> __SCHEMA_COUNT__ or history_digest is distinct from '__SCHEMA_SHA256__' then
    raise exception 'data_request_schema_review_required' using errcode = '55000';
  end if;
  if not exists (select 1 from auth.users where id = '__SUBJECT_ID__'::uuid) then
    raise exception 'data_request_subject_not_found' using errcode = '22023';
  end if;
  if '__MODE__' = 'review' and not exists (
    select 1 from auth.users u where u.id = '__SUBJECT_ID__'::uuid
      and u.email_confirmed_at is not null and nullif(btrim(u.email), '') is not null
      and encode(sha256(convert_to(lower(btrim(u.email)), 'UTF8')), 'hex') = '__EMAIL_DIGEST__'
  ) then
    raise exception 'data_request_verified_recipient_changed_or_unconfirmed' using errcode = '42501';
  end if;
end;
$guard$;

with
subject as materialized (select '__SUBJECT_ID__'::uuid as id),
listing_ids as materialized (
  select p.id from public.provider_profiles p join subject s on p.user_id = s.id
  union select unnest(c.listing_ids) from app_private.privacy_cases c join subject s on c.subject_id = s.id
),
request_ids as materialized (
  select r.id from public.contact_requests r cross join subject s
  where r.sender_user_id = s.id or r.provider_profile_id in (select id from listing_ids)
    or exists (select 1 from public.contact_request_messages m
      where m.contact_request_id = r.id and m.sender_user_id = s.id)
  union select unnest(c.request_ids) from app_private.privacy_cases c join subject s on c.subject_id = s.id
),
jobs as materialized (
  select j.id from app_private.inquiry_email_jobs j
  where j.contact_request_id in (select id from request_ids)
),
records(section, record_id, data) as materialized (
  select 'account', u.id::text, jsonb_build_object(
    'id', u.id, 'email', u.email, 'phone', u.phone,
    'created_at', u.created_at, 'updated_at', u.updated_at,
    'email_confirmed_at', u.email_confirmed_at, 'phone_confirmed_at', u.phone_confirmed_at,
    'last_sign_in_at', u.last_sign_in_at, 'deleted_at', u.deleted_at,
    'metadata_full_name', u.raw_user_meta_data -> 'full_name',
    'metadata_avatar_url', u.raw_user_meta_data -> 'avatar_url')
  from auth.users u join subject s on u.id = s.id
  union all
  select 'profile', p.id::text, jsonb_build_object(
    'id', p.id, 'full_name', p.full_name, 'email', p.email, 'role', p.role,
    'phone', p.phone, 'bio', p.bio, 'avatar_url', p.avatar_url, 'avatar_path', p.avatar_path,
    'created_at', p.created_at, 'updated_at', p.updated_at)
  from public.profiles p join subject s on p.id = s.id
  union all
  select 'listings', p.id::text, jsonb_build_object(
    'id', p.id, 'user_id', p.user_id, 'category_id', p.category_id,
    'business_name', p.business_name, 'display_name', p.display_name, 'bio', p.bio,
    'phone', p.phone, 'email', p.email, 'website_url', p.website_url,
    'city', p.city, 'province_state', p.province_state, 'country', p.country,
    'service_area', p.service_area, 'years_experience', p.years_experience,
    'license_number', p.license_number, 'profile_image_url', p.profile_image_url,
    'profile_image_path', p.profile_image_path, 'slug', p.slug, 'status', p.status,
    'rejection_reason', p.rejection_reason, 'submitted_at', p.submitted_at,
    'approved_at', p.approved_at, 'created_at', p.created_at, 'updated_at', p.updated_at,
    'accept_new_inquiries', p.accept_new_inquiries, 'contact_delivery_method', p.contact_delivery_method,
    'new_message_email_enabled', p.new_message_email_enabled, 'privacy_closed_at', p.privacy_closed_at)
  from public.provider_profiles p where p.id in (select id from listing_ids)
  union all
  select 'listing_changes', c.provider_profile_id::text, jsonb_build_object(
    'provider_profile_id', c.provider_profile_id, 'fields', c.fields,
    'language_ids', c.language_ids, 'specialty_ids', c.specialty_ids, 'region_ids', c.region_ids,
    'state', c.state, 'rejection_reason', c.rejection_reason, 'submitted_at', c.submitted_at,
    'created_at', c.created_at, 'updated_at', c.updated_at)
  from public.provider_listing_changes c where c.provider_profile_id in (select id from listing_ids)
  union all
  select 'notification_preferences', p.provider_profile_id::text, jsonb_build_object(
    'provider_profile_id', p.provider_profile_id, 'notification_email', p.notification_email,
    'created_at', p.created_at, 'updated_at', p.updated_at)
  from public.provider_notification_preferences p where p.provider_profile_id in (select id from listing_ids)
  union all
  select 'listing_languages', p.provider_profile_id::text || ':' || p.language_id::text,
    jsonb_build_object('provider_profile_id', p.provider_profile_id, 'id', l.id, 'name', l.name)
  from public.provider_languages p join public.languages l on l.id = p.language_id
  where p.provider_profile_id in (select id from listing_ids)
  union all
  select 'listing_specialties', p.provider_profile_id::text || ':' || p.specialty_id::text,
    jsonb_build_object('provider_profile_id', p.provider_profile_id, 'id', x.id, 'name', x.name)
  from public.provider_specialties p join public.specialties x on x.id = p.specialty_id
  where p.provider_profile_id in (select id from listing_ids)
  union all
  select 'listing_regions', p.provider_profile_id::text || ':' || p.service_region_id::text,
    jsonb_build_object('provider_profile_id', p.provider_profile_id, 'id', x.id,
      'name', x.name, 'province_code', x.province_code)
  from public.provider_service_regions p join public.service_regions x on x.id = p.service_region_id
  where p.provider_profile_id in (select id from listing_ids)
  union all
  select 'saved_providers', p.id::text, jsonb_build_object(
    'id', p.id, 'provider_profile_id', p.provider_profile_id, 'created_at', p.created_at)
  from public.saved_providers p join subject s on p.user_id = s.id
  union all
  select 'conversations_requires_review', r.id::text, jsonb_build_object(
    'id', r.id, 'provider_profile_id', r.provider_profile_id, 'sender_user_id', r.sender_user_id,
    'sender_name', r.sender_name, 'sender_email', r.sender_email, 'sender_phone', r.sender_phone,
    'subject', r.subject, 'message', r.message, 'provider_response', r.provider_response,
    'status', r.status, 'delivery_method', r.delivery_method,
    'email_delivery_status', r.email_delivery_status, 'email_delivery_error', r.email_delivery_error,
    'email_delivered_at', r.email_delivered_at, 'created_at', r.created_at, 'updated_at', r.updated_at,
    'read_at', r.read_at, 'responded_at', r.responded_at, 'rejected_at', r.rejected_at,
    'archived_at', r.archived_at, 'last_message_at', r.last_message_at,
    'provider_last_read_at', r.provider_last_read_at, 'sender_last_read_at', r.sender_last_read_at)
  from public.contact_requests r where r.id in (select id from request_ids)
  union all
  select 'messages_requires_review', m.id::text, jsonb_build_object(
    'id', m.id, 'contact_request_id', m.contact_request_id, 'sender_user_id', m.sender_user_id,
    'sender_name_snapshot', m.sender_name_snapshot, 'sender_email_snapshot', m.sender_email_snapshot,
    'sender_avatar_url_snapshot', m.sender_avatar_url_snapshot, 'body', m.body, 'created_at', m.created_at)
  from public.contact_request_messages m where m.contact_request_id in (select id from request_ids)
  union all
  select 'ratings_requires_review', r.id::text, jsonb_build_object(
    'id', r.id, 'provider_profile_id', r.provider_profile_id, 'rater_user_id', r.rater_user_id,
    'rating', r.rating, 'review', r.review, 'moderation_status', r.moderation_status,
    'moderated_at', r.moderated_at, 'moderated_by', r.moderated_by,
    'created_at', r.created_at, 'updated_at', r.updated_at)
  from public.provider_ratings r cross join subject s
  where r.rater_user_id = s.id or r.provider_profile_id in (select id from listing_ids) or r.moderated_by = s.id
  union all
  select 'feedback_requires_review', f.id::text, jsonb_build_object(
    'id', f.id, 'type', f.type, 'title', f.title, 'description', f.description,
    'current_page_url', f.current_page_url, 'reporter_user_id', f.reporter_user_id,
    'reporter_name_snapshot', f.reporter_name_snapshot, 'reporter_email_snapshot', f.reporter_email_snapshot,
    'screenshot_path', f.screenshot_path, 'status', f.status, 'internal_notes', f.internal_notes,
    'reviewed_by', f.reviewed_by, 'reviewed_at', f.reviewed_at, 'user_reply', f.user_reply,
    'user_reply_updated_at', f.user_reply_updated_at, 'created_at', f.created_at, 'updated_at', f.updated_at)
  from public.platform_feedback f cross join subject s
  where f.reporter_user_id = s.id or f.reviewed_by = s.id
  union all
  select 'email_jobs_requires_review', j.id::text, jsonb_build_object(
    'id', j.id, 'contact_request_id', j.contact_request_id, 'generation', j.generation,
    'notification_kind', j.notification_kind, 'recipient_email', j.recipient_email,
    'message_snapshot', jsonb_build_object(
      'provider_name', j.message_snapshot -> 'provider_name', 'sender_name', j.message_snapshot -> 'sender_name',
      'sender_email', j.message_snapshot -> 'sender_email', 'sender_phone', j.message_snapshot -> 'sender_phone',
      'subject', j.message_snapshot -> 'subject', 'message', j.message_snapshot -> 'message'),
    'state', j.state, 'attempt_count', j.attempt_count, 'last_error_code', j.last_error_code,
    'first_attempt_at', j.first_attempt_at, 'last_attempt_at', j.last_attempt_at,
    'next_attempt_at', j.next_attempt_at, 'completed_at', j.completed_at,
    'created_at', j.created_at, 'updated_at', j.updated_at,
    'prepared_email_copy_present', j.delivery_payload is not null)
  from app_private.inquiry_email_jobs j where j.id in (select id from jobs)
  union all
  select 'email_attempts', a.id::text, jsonb_build_object(
    'id', a.id, 'job_id', a.job_id, 'attempt_number', a.attempt_number,
    'outcome', a.outcome, 'error_code', a.error_code, 'started_at', a.started_at, 'finished_at', a.finished_at)
  from app_private.inquiry_email_attempts a where a.job_id in (select id from jobs)
  union all
  select 'email_recoveries_requires_review', a.id::text, jsonb_build_object(
    'id', a.id, 'actor_id', a.actor_id, 'contact_request_id', a.contact_request_id,
    'previous_job_id', a.previous_job_id, 'new_job_id', a.new_job_id,
    'resolution', a.resolution, 'created_at', a.created_at)
  from app_private.inquiry_email_recoveries a cross join subject s
  where a.contact_request_id in (select id from request_ids) or a.actor_id = s.id
  union all
  select 'upload_reservations', r.object_path, jsonb_build_object(
    'purpose', r.purpose, 'bucket_id', r.bucket_id, 'object_path', r.object_path,
    'mime_type', r.mime_type, 'declared_size', r.declared_size, 'created_at', r.created_at,
    'sign_until', r.sign_until, 'last_signed_at', r.last_signed_at)
  from app_private.image_upload_reservations r join subject s on r.actor_id = s.id
  union all
  select 'storage_candidates_requires_review', o.id::text, jsonb_build_object(
    'id', o.id, 'bucket_id', o.bucket_id, 'name', o.name,
    'created_at', o.created_at, 'updated_at', o.updated_at,
    'mime_type', o.metadata -> 'mimetype', 'size', o.metadata -> 'size',
    'scope_reason', case when split_part(o.name, '/', 1) = s.id::text then 'subject_path' else 'recorded_owner' end)
  from storage.objects o cross join subject s
  where o.bucket_id in ('provider-profile-images', 'feedback-screenshots')
    and (split_part(o.name, '/', 1) = s.id::text or o.owner_id = s.id::text or o.owner = s.id)
  union all
  select 'conversation_receipts', r.contact_request_id::text || ':' || r.created_at::text,
    jsonb_build_object('contact_request_id', r.contact_request_id, 'created_at', r.created_at)
  from app_private.conversation_write_receipts r join subject s on r.actor_id = s.id
  union all
  select 'feedback_receipts', r.feedback_id::text || ':' || r.created_at::text,
    jsonb_build_object('feedback_id', r.feedback_id, 'created_at', r.created_at)
  from app_private.feedback_submission_receipts r join subject s on r.actor_id = s.id
  union all
  select 'privacy_cases_requires_review', c.id::text, jsonb_build_object(
    'id', c.id, 'state', c.state, 'created_at', c.created_at, 'not_before', c.not_before,
    'redacted_at', c.redacted_at, 'completed_at', c.completed_at,
    'retained_listing_ids', c.listing_ids, 'retained_request_ids', c.request_ids)
  from app_private.privacy_cases c join subject s on c.subject_id = s.id
  union all
  select 'privacy_holds_requires_review', h.id::text, jsonb_build_object(
    'id', h.id, 'subject_id', h.subject_id, 'feedback_id', h.feedback_id,
    'bucket_id', h.bucket_id, 'object_path', h.object_path,
    'created_at', h.created_at, 'review_at', h.review_at, 'released_at', h.released_at)
  from app_private.privacy_holds h cross join subject s
  where h.subject_id = s.id or split_part(h.object_path, '/', 1) = s.id::text
    or h.feedback_id in (select f.id from public.platform_feedback f where f.reporter_user_id = s.id)
  union all
  select 'file_cleanup_requires_review', j.id::text, jsonb_build_object(
    'id', j.id, 'bucket_id', j.bucket_id, 'object_path', j.object_path,
    'reason', j.reason, 'state', j.state, 'attempts', j.attempts, 'last_error', j.last_error,
    'created_at', j.created_at, 'completed_at', j.completed_at)
  from app_private.privacy_file_jobs j cross join subject s
  where split_part(j.object_path, '/', 1) = s.id::text
    or j.case_id in (select c.id from app_private.privacy_cases c where c.subject_id = s.id)
  union all
  select 'privacy_events', e.id::text, jsonb_build_object(
    'action', e.action, 'outcome', e.outcome, 'recorded_at', e.recorded_at)
  from app_private.privacy_cleanup_events e cross join subject s
  where e.case_id in (select c.id from app_private.privacy_cases c where c.subject_id = s.id)
    or e.job_id in (select j.id from app_private.privacy_file_jobs j where split_part(j.object_path, '/', 1) = s.id::text)
  union all
  select 'quota_activity_summary', q.action, jsonb_build_object(
    'action', q.action, 'operations', count(*), 'first_recorded_at', min(q.admitted_at),
    'last_recorded_at', max(q.admitted_at))
  from app_private.abuse_quota_operations q cross join subject s
  where q.namespace_subject = s.id::text or exists (
    select 1 from app_private.abuse_quota_events e where e.operation_row_id = q.id
      and ((e.scope in ('account', 'feedback_account') and e.subject = s.id::text)
        or (e.scope = 'provider' and e.subject in (select id::text from listing_ids))))
  group by q.action
),
sizes as materialized (
  select count(*) as row_count, coalesce(sum(octet_length(data::text)), 0) as payload_bytes from records
),
counts as (
  select coalesce(jsonb_object_agg(section, n), '{}'::jsonb) as data
    from (select section, count(*) as n from records group by section) x
)
select jsonb_build_object(
  'format_version', 1, 'case_id', '__CASE_ID__', 'subject_id', '__SUBJECT_ID__',
  'expected_project_ref', 'eywzwkfeghbhwtsnjuti', 'mode', '__MODE__',
  'generated_at', transaction_timestamp(), 'schema_count', __SCHEMA_COUNT__,
  'release_status', 'operator_review_required_not_customer_ready',
  'confirmed_account_email_sha256', (select case when u.email_confirmed_at is not null
    then encode(sha256(convert_to(lower(btrim(u.email)), 'UTF8')), 'hex') else null end
    from auth.users u join subject s on u.id = s.id),
  'scope_counts', counts.data, 'row_count', sizes.row_count, 'payload_bytes', sizes.payload_bytes,
  'limit_exceeded', sizes.row_count > __MAX_ROWS__ or sizes.payload_bytes > __MAX_BYTES__,
  'deletion_impact', jsonb_build_object(
    'profile_missing', not exists (select 1 from public.profiles p join subject s on p.id = s.id),
    'administrator', exists (select 1 from public.profiles p join subject s on p.id = s.id where p.role = 'admin'),
    'owned_listings', (select count(*) from listing_ids),
    'provider_history_requests', (select count(*) from public.contact_requests r
      where r.provider_profile_id in (select id from listing_ids)),
    'history_preserved_by_closure', true,
    'other_customers_affected', (select count(distinct r.sender_user_id) from public.contact_requests r cross join subject s
      where r.provider_profile_id in (select id from listing_ids) and r.sender_user_id is distinct from s.id),
    'unlinked_sender_requests_affected', (select count(*) from public.contact_requests r
      where r.provider_profile_id in (select id from listing_ids) and r.sender_user_id is null),
    'customer_snapshots_survive_auth_delete', exists (select 1 from public.contact_requests r join subject s on r.sender_user_id = s.id)
      or exists (select 1 from public.contact_request_messages m join subject s on m.sender_user_id = s.id)
      or exists (select 1 from public.platform_feedback f join subject s on f.reporter_user_id = s.id),
    'unfinished_email_jobs', (select count(*) from app_private.inquiry_email_jobs j
      where j.id in (select id from jobs) and j.state not in ('sent', 'cancelled')),
    'execution_ready', false),
  'additional_review', jsonb_build_object(
    'unreviewed_auth_metadata_keys', (select coalesce(jsonb_agg(k order by k), '[]'::jsonb)
      from auth.users u join subject s on u.id = s.id,
      lateral jsonb_object_keys(coalesce(u.raw_user_meta_data, '{}'::jsonb)) k
      where k not in ('full_name', 'avatar_url')),
    'prepared_email_copies', (select count(*) from app_private.inquiry_email_jobs j
      where j.id in (select id from jobs) and j.delivery_payload is not null),
    'required_sources', jsonb_build_array(
      'third_party_and_admin_context_redaction', 'legacy_unlinked_and_previous_email_records',
      'auth_metadata_and_security_audit_records', 'image_bytes_and_all_reference_locations',
      'prepared_smtp_payloads_and_dispatch_metadata', 'support_mailbox_and_service_provider_records',
      'backups_logs_and_lawful_retention_holds')),
  'review_records', case when '__MODE__' = 'review'
      and sizes.row_count <= __MAX_ROWS__ and sizes.payload_bytes <= __MAX_BYTES__
    then (select coalesce(jsonb_object_agg(section, items), '{}'::jsonb) from (
      select section, jsonb_agg(data order by record_id) as items from records group by section
    ) grouped) else null end
) as data_request_review
from sizes cross join counts;

rollback;
