begin;

alter table public.profiles add column settings_revision bigint not null default 1
  check (settings_revision > 0);

-- Version personal fields independently of provider listings and role changes.
-- Also invalidate open forms after trusted or legacy profile writes.
create function public.touch_account_settings_revision()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if row(new.full_name, new.email, new.phone, new.bio, new.avatar_path, new.avatar_url)
    is distinct from row(old.full_name, old.email, old.phone, old.bio, old.avatar_path, old.avatar_url) then
    new.settings_revision := old.settings_revision + 1;
  else
    new.settings_revision := old.settings_revision;
  end if;
  return new;
end;
$$;

create trigger profiles_touch_settings_revision before update on public.profiles
  for each row execute function public.touch_account_settings_revision();

create function public.save_account_profile(expected_revision bigint, profile_fields jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  account_id uuid := auth.uid();
  confirmed_email text;
  current_profile public.profiles;
  saved_profile public.profiles;
  desired_name text;
  desired_phone text;
  desired_bio text;
  desired_path text;
  desired_url text;
begin
  if account_id is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  -- Match Auth deletion/conversion lock order: Auth, profile, provider listing.
  select u.email into confirmed_email from auth.users u
  where u.id = account_id and u.email_confirmed_at is not null
    and not coalesce(u.is_anonymous, false) and u.deleted_at is null
    and (u.banned_until is null or u.banned_until <= pg_catalog.now())
  for update;
  if not found then
    raise exception 'verified_account_required' using errcode = '42501';
  end if;

  select * into current_profile from public.profiles where id = account_id for update;
  if not found or current_profile.role not in ('user', 'provider') then
    raise exception 'account_settings_not_allowed' using errcode = '42501';
  end if;
  if expected_revision is null or expected_revision <> current_profile.settings_revision then
    -- PT409 is a final HTTP conflict, not an automatically retried serialization error.
    raise exception 'account_settings_changed' using errcode = 'PT409';
  end if;

  if profile_fields is null or jsonb_typeof(profile_fields) <> 'object'
    or profile_fields - array['full_name','phone','bio','avatar_path','avatar_url'] <> '{}'::jsonb
    or not (profile_fields ?& array['full_name','phone','bio','avatar_path','avatar_url']) then
    raise exception 'invalid_profile_fields' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_each(profile_fields) field
    where jsonb_typeof(field.value) not in ('string', 'null')) then
    raise exception 'invalid_profile_fields' using errcode = '22023';
  end if;

  desired_name := btrim(profile_fields->>'full_name');
  desired_phone := nullif(btrim(profile_fields->>'phone'), '');
  desired_bio := nullif(btrim(profile_fields->>'bio'), '');
  desired_path := nullif(btrim(profile_fields->>'avatar_path'), '');
  desired_url := nullif(btrim(profile_fields->>'avatar_url'), '');
  if coalesce(length(desired_name), 0) not between 1 and 120
    or coalesce(length(desired_phone), 0) > 40
    or coalesce(length(desired_bio), 0) > 600 then
    raise exception 'invalid_profile_fields' using errcode = '22023';
  end if;
  if desired_path is not null and (
    left(desired_path, 37) <> account_id::text || '/'
    or length(desired_path) not between 38 and 512
    or position('..' in desired_path) > 0
    or position(chr(92) in desired_path) > 0
    or desired_path ~ '[[:cntrl:]]') then
    raise exception 'invalid_profile_image' using errcode = '22023';
  end if;
  if (desired_path is null) <> (desired_url is null)
    or (desired_url is not null and (
      desired_url !~ '^https?://'
      or right(desired_url, length('/storage/v1/object/public/provider-profile-images/' || desired_path))
        <> '/storage/v1/object/public/provider-profile-images/' || desired_path)) then
    raise exception 'invalid_profile_image' using errcode = '22023';
  end if;

  update public.profiles set full_name = desired_name, email = confirmed_email,
    phone = desired_phone, bio = desired_bio, avatar_path = desired_path, avatar_url = desired_url
  where id = account_id returning * into saved_profile;

  -- Keep Auth's display-name metadata in the same transaction. A conflict or
  -- downstream trigger failure rolls back both stores. Email change requests
  -- remain a separate, explicit Auth operation after this save succeeds.
  update auth.users set raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb)
    || jsonb_build_object('full_name', desired_name)
  where id = account_id;

  return jsonb_build_object('settings_revision', saved_profile.settings_revision::text);
end;
$$;

alter function public.touch_account_settings_revision() owner to postgres;
alter function public.save_account_profile(bigint,jsonb) owner to postgres;
revoke all on function public.touch_account_settings_revision() from public, anon, authenticated, service_role;
revoke all on function public.save_account_profile(bigint,jsonb) from public, anon, authenticated, service_role;
grant execute on function public.save_account_profile(bigint,jsonb) to authenticated;

commit;
