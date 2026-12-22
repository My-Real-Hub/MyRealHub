-- Disposable model only. No accounts, production rows or persistent objects.
-- The harness initializes this file in a fresh in-memory database.
create function pg_temp.fixture_id(value text) returns uuid language sql immutable as $$
  select overlay(overlay(md5(value) placing '4' from 13 for 1) placing '8' from 17 for 1)::uuid
$$;
create temp table provider_profiles as
with sample as (
  select n, (n * 71 % 101) as mix, (n * 37 % 103) as area
  from generate_series(1, 10000) as g(n)
)
select pg_temp.fixture_id('profile' || n) as id, 'sample-' || n as slug,
  case when n % 20 = 0 then 'inactive' else 'active' end as status,
  pg_temp.fixture_id('category' || case when mix < 45 then 1 when mix < 75 then 2
    when mix < 92 then 3 else 4 end) as category_id,
  'Sample Realty ' || lpad(((n - 1) / 3)::text, 5, '0') as business_name,
  'Team ' || n as display_name,
  (case when n % 500 = 1 then 'Cedargrove ' when n % 7 = 2 then 'Lakeside ' else '' end)
    || 'Residential transactions and relocation advice for buyers and sellers.' as bio,
  null::text as phone,
  case when area < 50 then 'Toronto' when area < 73 then 'Ottawa'
    when area < 91 then 'Montreal' else 'Calgary' end as city,
  case when area < 73 then 'ON' when area < 91 then 'QC' else 'AB' end as province_state,
  'Canada' as country, 'City and surrounding communities' as service_area,
  null::text as profile_image_url, n % 6 <> 0 as accept_new_inquiries
from sample;
alter table provider_profiles add primary key (id);
create unique index provider_profiles_slug_key on provider_profiles (slug);
create index provider_profiles_status_idx on provider_profiles (status);
create index provider_profiles_category_id_idx on provider_profiles (category_id);
create index provider_profiles_status_category_id_idx on provider_profiles (status, category_id);

create temp table provider_languages as
select id as provider_profile_id, pg_temp.fixture_id('language1') as language_id from provider_profiles
union all
select id, pg_temp.fixture_id('language2') from provider_profiles where city in ('Montreal','Ottawa')
union all
select id, pg_temp.fixture_id('language3') from provider_profiles where substring(slug from 8)::int % 79 = 0;
alter table provider_languages add primary key (provider_profile_id, language_id);
create index provider_languages_language_id_idx on provider_languages (language_id);

create temp table provider_service_regions as
select id as provider_profile_id, pg_temp.fixture_id(city) as service_region_id, slug as created_at
from provider_profiles;
alter table provider_service_regions add primary key (provider_profile_id, service_region_id);
create index provider_service_regions_service_region_id_idx on provider_service_regions (service_region_id);

create temp table provider_specialties as
select id as provider_profile_id, pg_temp.fixture_id('specialty1') as specialty_id
from provider_profiles where substring(slug from 8)::int % 23 = 1;
alter table provider_specialties add primary key (provider_profile_id, specialty_id);
create index provider_specialties_specialty_id_idx on provider_specialties (specialty_id);

create temp table provider_ratings as
select id as provider_profile_id, (n % 5) + 1 as rating,
  case when n = 7 then 'hidden' else 'visible' end as moderation_status, n as created_at
from provider_profiles cross join lateral generate_series(1, substring(slug from 8)::int % 10) g(n);
create index provider_ratings_provider_profile_id_idx on provider_ratings (provider_profile_id);
create index provider_ratings_provider_status_created_idx
  on provider_ratings (provider_profile_id, moderation_status, created_at desc);
analyze provider_profiles;
analyze provider_languages;
analyze provider_service_regions;
analyze provider_specialties;
analyze provider_ratings;
