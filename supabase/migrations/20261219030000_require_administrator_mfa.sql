begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

-- The caller cannot supply the role, session or factor. Reject an old AAL1
-- token even after its session upgrades, and an old AAL2 token after logout.
create function public.admin_session_verified()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles p
    join auth.users u on u.id = p.id
    join auth.sessions s on s.user_id = u.id
    join auth.mfa_factors f on f.user_id = u.id and f.id = s.factor_id
    where p.id = auth.uid() and p.role = 'admin'
      and auth.jwt()->>'role' = 'authenticated'
      and auth.jwt()->>'aal' = 'aal2'
      and auth.jwt()->>'session_id' = s.id::text
      and s.aal = 'aal2' and (s.not_after is null or s.not_after > now())
      and f.status = 'verified' and f.factor_type = 'totp'
      and u.email_confirmed_at is not null and u.deleted_at is null
      and not coalesce(u.is_anonymous, false)
      and (u.banned_until is null or u.banned_until <= now())
  );
$$;
alter function public.admin_session_verified() owner to postgres;
revoke all on function public.admin_session_verified() from public, anon, authenticated, service_role;
grant execute on function public.admin_session_verified() to authenticated;

-- These tables have administrator policies, including mixed owner/admin reads.
-- Restrictive policies intersect the existing grants. Reading one's own profile
-- remains possible for sign-in and enrollment. Do not change ordinary users' RLS.
do $policies$
declare relation regclass;
begin
  foreach relation in array array[
    'public.categories'::regclass, 'public.languages'::regclass, 'public.specialties'::regclass,
    'public.contact_requests'::regclass, 'public.platform_feedback'::regclass,
    'public.provider_languages'::regclass, 'public.provider_listing_changes'::regclass,
    'public.provider_notification_preferences'::regclass, 'public.provider_profiles'::regclass,
    'public.provider_ratings'::regclass, 'public.provider_service_regions'::regclass,
    'public.provider_specialties'::regclass, 'storage.objects'::regclass
  ] loop
    execute format($policy$
      create policy administrator_requires_mfa on %s as restrictive for all to authenticated
      using (
        not exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'admin')
        or (select public.admin_session_verified())
      )
    $policy$, relation);
    -- FOR ALL inherits USING for WITH CHECK when the latter is omitted.
  end loop;
end;
$policies$;

-- Definer RPCs bypass RLS. Keep existing signatures, defaults, ACLs, role
-- checks and business logic. Patch only the first PL/pgSQL block of each
-- reviewed entry point and abort the transaction on a missing/ambiguous match.
do $guard$
declare
  fn text;
  definition text;
  replacement text;
begin
  foreach fn in array array[
    'get_admin_inquiry_email_operations','pause_inquiry_email_dispatch',
    'resume_inquiry_email_dispatch','recover_inquiry_email_notification',
    'get_admin_platform_feedback','get_admin_platform_feedback_with_replies',
    'update_platform_feedback','update_platform_feedback_with_reply',
    'get_admin_platform_growth_counts','get_admin_provider_ratings',
    'moderate_provider_rating','get_provider_listing_editor','review_provider_listing'
  ] loop
    select pg_get_functiondef(p.oid) into strict definition
    from pg_proc p join pg_language l on l.oid = p.prolang
    where p.pronamespace = 'public'::regnamespace and p.proname = fn
      and p.prosecdef and l.lanname = 'plpgsql' and p.prokind = 'f'
      and p.proowner = 'postgres'::regrole
      and has_function_privilege('authenticated', p.oid, 'execute');
    replacement := regexp_replace(definition, '\mbegin\M', $body$begin
  if exists (select 1 from public.profiles as mfa_profile
             where mfa_profile.id = auth.uid() and mfa_profile.role = 'admin')
     and not public.admin_session_verified() then
    raise exception 'administrator_mfa_required' using errcode = '42501';
  end if;
$body$, 'i');
    if replacement = definition or position('admin_session_verified' in definition) > 0 then
      raise exception 'unexpected administrator function definition: %', fn;
    end if;
    execute replacement;
  end loop;
end;
$guard$;
commit;
