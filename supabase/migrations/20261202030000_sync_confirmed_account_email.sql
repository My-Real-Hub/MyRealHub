begin;

-- Clients request email changes through Auth, never by assigning app identity.
revoke update(email) on public.profiles from public,anon,authenticated;

create function public.guard_profile_email_identity()
returns trigger language plpgsql security definer set search_path='' as $$
declare canonical_email text; confirmed_at timestamptz;
begin
  if new.email is not distinct from old.email then return new; end if;
  select nullif(lower(btrim(u.email)),''),u.email_confirmed_at
    into canonical_email,confirmed_at from auth.users u where u.id=new.id;
  if not found or confirmed_at is null or canonical_email is null
    or nullif(lower(btrim(new.email)),'') is distinct from canonical_email then
    raise exception 'verified_auth_email_required' using errcode='42501';
  end if;
  new.email:=canonical_email;
  return new;
end;
$$;

create trigger profiles_guard_email_identity before update of email
on public.profiles for each row execute function public.guard_profile_email_identity();

create function public.sync_confirmed_auth_email()
returns trigger language plpgsql security definer set search_path='' as $$
declare canonical_email text:=nullif(lower(btrim(new.email)),'');
begin
  -- Pending email_change/token fields are not identity. Auth decides when the
  -- canonical email has changed and is confirmed; do not infer it from metadata.
  if new.email_confirmed_at is null or canonical_email is null
    or coalesce(new.is_anonymous,false) or new.deleted_at is not null then
    return new;
  end if;
  -- Auth holds its user row first, matching the account/listing RPC lock order.
  -- Existing profile triggers advance its version and stage approved-listing
  -- contact edits while preserving publication and other draft fields.
  update public.profiles set email=canonical_email
  where id=new.id and email is distinct from canonical_email;
  -- A missing application profile is not silently recreated or assigned a role.
  return new;
end;
$$;

create trigger on_auth_user_confirmed_email_changed
after update of email,email_confirmed_at on auth.users
for each row execute function public.sync_confirmed_auth_email();

alter function public.guard_profile_email_identity() owner to postgres;
alter function public.sync_confirmed_auth_email() owner to postgres;
revoke all on function public.guard_profile_email_identity() from public,anon,authenticated,service_role;
revoke all on function public.sync_confirmed_auth_email() from public,anon,authenticated,service_role;

-- Repair only existing verified identity mismatches. Do not change a business
-- contact or private notification address merely because it differs from Auth.
-- The normal R4 profile trigger governs any resulting provider draft edit.
update public.profiles p set email=lower(btrim(u.email))
from auth.users u where u.id=p.id and u.email_confirmed_at is not null
  and nullif(btrim(u.email),'') is not null and not coalesce(u.is_anonymous,false)
  and u.deleted_at is null and p.email is distinct from lower(btrim(u.email));

commit;
