-- Public directory reads keep the caller's column grants and row policies.
-- Match before slicing. A capped relation read must never determine eligibility.
create index provider_profiles_active_directory_idx
  on public.provider_profiles (business_name asc nulls last, id)
  where status = 'active';

create function public.search_provider_directory(
  page_number integer,
  category_filter uuid,
  language_filter uuid,
  specialty_filter uuid,
  region_filters uuid[],
  keyword_filter text,
  keyword_categories uuid[],
  keyword_specialties uuid[]
)
returns table (
  id uuid, slug text, category_id uuid, business_name text, display_name text,
  bio text, city text, profile_image_url text, accept_new_inquiries boolean,
  language_ids uuid[], specialty_ids uuid[], service_region_ids uuid[], total_count bigint
)
language plpgsql stable security invoker
set search_path = ''
-- Specialize optional filters for each request, including the no-filter path.
set plan_cache_mode = force_custom_plan
as $$
begin
  if page_number is null or page_number < 1 then
    raise exception 'invalid_directory_page' using errcode = '22023';
  end if;

  return query
  with page as materialized (
    select p.id, p.business_name, count(*) over () as total_count
    from public.provider_profiles p
    where p.status = 'active'
      and (category_filter is null or p.category_id = category_filter)
      and (language_filter is null or exists (
        select 1 from public.provider_languages l
        where l.provider_profile_id = p.id and l.language_id = language_filter
      ))
      and (specialty_filter is null or exists (
        select 1 from public.provider_specialties s
        where s.provider_profile_id = p.id and s.specialty_id = specialty_filter
      ))
      -- Null means unrestricted. An empty province must match no providers.
      and (region_filters is null or exists (
        select 1 from public.provider_service_regions r
        where r.provider_profile_id = p.id and r.service_region_id = any(region_filters)
      ))
      and (
        (nullif(keyword_filter, '') is null
          and coalesce(cardinality(keyword_categories), 0) = 0
          and coalesce(cardinality(keyword_specialties), 0) = 0)
        or (nullif(keyword_filter, '') is not null and (
          strpos(lower(p.business_name), lower(keyword_filter)) > 0
          or strpos(lower(p.display_name), lower(keyword_filter)) > 0
          or strpos(lower(p.bio), lower(keyword_filter)) > 0
          or strpos(lower(p.service_area), lower(keyword_filter)) > 0
        ))
        or p.category_id = any(keyword_categories)
        or (cardinality(keyword_specialties) > 0 and exists (
          select 1 from public.provider_specialties s
          where s.provider_profile_id = p.id and s.specialty_id = any(keyword_specialties)
        ))
      )
    order by p.business_name asc nulls last, p.id
    limit 20 offset (page_number::bigint - 1) * 20
  )
  select p.id, p.slug, p.category_id, p.business_name, p.display_name,
    p.bio, p.city, p.profile_image_url, p.accept_new_inquiries,
    array(select l.language_id from public.provider_languages l
          where l.provider_profile_id = p.id order by l.language_id),
    array(select s.specialty_id from public.provider_specialties s
          where s.provider_profile_id = p.id order by s.specialty_id),
    array(select r.service_region_id from public.provider_service_regions r
          where r.provider_profile_id = p.id order by r.created_at, r.service_region_id),
    page.total_count
  from page join public.provider_profiles p on p.id = page.id
  order by page.business_name asc nulls last, page.id;
end;
$$;

revoke all on function public.search_provider_directory(integer,uuid,uuid,uuid,uuid[],text,uuid[],uuid[])
  from public, anon, authenticated, service_role;
grant execute on function public.search_provider_directory(integer,uuid,uuid,uuid,uuid[],text,uuid[],uuid[])
  to anon, authenticated;
