-- Synthetic data for the fresh, unlinked local R11 load stack only.
-- Keep all real constraints, triggers, grants and row policies enabled.
begin;
create function pg_temp.fixture_id(value text) returns uuid language sql immutable as $$
  select overlay(overlay(md5(value) placing '4' from 13 for 1) placing '8' from 17 for 1)::uuid
$$;

do $$
declare job record;
begin
  if exists(select 1 from auth.users) or exists(select 1 from public.provider_profiles) then
    raise exception 'load_fixture_requires_empty_database';
  end if;
  for job in select jobid from cron.job loop
    perform cron.alter_job(job.jobid, active := false);
  end loop;
end;
$$;

insert into public.categories(id,name,slug,is_active)
select pg_temp.fixture_id('category'||n),name,'load-'||lower(name),true
from (values(1,'Agents'),(2,'Brokers'),(3,'Inspectors'),(4,'Lawyers')) c(n,name);
insert into public.languages(id,name,slug,is_active)
select pg_temp.fixture_id('language'||n),name,'load-'||lower(name),true
from (values(1,'English'),(2,'French'),(3,'Punjabi')) l(n,name);
insert into public.specialties(id,category_id,name,slug,is_active)
values(pg_temp.fixture_id('specialty1'),pg_temp.fixture_id('category1'),'Commercial','load-commercial',true);
insert into public.service_regions(id,province_code,name,slug,is_active,center_latitude,center_longitude)
select pg_temp.fixture_id(city),province,city,'load-'||lower(city),true,latitude,longitude
from (values('Toronto','ON',43.6532,-79.3832),('Ottawa','ON',45.4215,-75.6972),
  ('Montreal','QC',45.5019,-73.5674),('Calgary','AB',51.0447,-114.0719)) r(city,province,latitude,longitude)
on conflict(province_code,name) do nothing;

insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data)
select pg_temp.fixture_id('load-owner'||n),'load-owner-'||n||'@example.invalid',now(),'{"role":"provider"}'::jsonb
from generate_series(1,10000) n;
insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data)
select pg_temp.fixture_id('load-rater'||n),'load-rater-'||n||'@example.invalid',now(),'{"role":"user"}'::jsonb
from generate_series(1,10) n;

insert into public.provider_profiles(id,user_id,category_id,business_name,display_name,slug,status,
  bio,city,province_state,country,service_area,accept_new_inquiries)
with sample as (select n,n*71%101 mix,n*37%103 area from generate_series(1,10000) n)
select pg_temp.fixture_id('profile'||n),pg_temp.fixture_id('load-owner'||n),
  pg_temp.fixture_id('category'||case when mix<45 then 1 when mix<75 then 2 when mix<92 then 3 else 4 end),
  'Sample Realty '||lpad(((n-1)/3)::text,5,'0'),'Team '||n,'sample-'||n,'draft',
  (case when n%500=1 then 'Cedargrove ' when n%7=2 then 'Lakeside ' else '' end)
    ||'Residential transactions and relocation advice for buyers and sellers.',
  case when area<50 then 'Toronto' when area<73 then 'Ottawa' when area<91 then 'Montreal' else 'Calgary' end,
  case when area<73 then 'ON' when area<91 then 'QC' else 'AB' end,
  'Canada','City and surrounding communities',n%6<>0
from sample;

insert into public.provider_languages(provider_profile_id,language_id)
select id,pg_temp.fixture_id('language1') from public.provider_profiles
union all
select id,pg_temp.fixture_id('language2') from public.provider_profiles where city in ('Montreal','Ottawa')
union all
select id,pg_temp.fixture_id('language3') from public.provider_profiles where substring(slug from 8)::integer%79=0;
insert into public.provider_specialties(provider_profile_id,specialty_id)
select id,pg_temp.fixture_id('specialty1') from public.provider_profiles where substring(slug from 8)::integer%23=1;
insert into public.provider_service_regions(provider_profile_id,service_region_id)
select p.id,r.id from public.provider_profiles p join public.service_regions r
on r.province_code=p.province_state and r.name=p.city;

-- Publish after relationship construction, as required by the R4 approval triggers.
update public.provider_profiles set
  status=case when substring(slug from 8)::integer%20=0 then 'inactive'::public.provider_profile_status else 'active'::public.provider_profile_status end,
  approved_at=now();
insert into public.provider_ratings(provider_profile_id,rater_user_id,rating,moderation_status)
select p.id,pg_temp.fixture_id('load-rater'||n),(n%5+1)::smallint,
  case when n=7 then 'hidden'::public.provider_rating_moderation_status else 'visible'::public.provider_rating_moderation_status end
from public.provider_profiles p cross join lateral generate_series(1,substring(p.slug from 8)::integer%10) n;

analyze public.profiles;
analyze public.provider_profiles;
analyze public.provider_languages;
analyze public.provider_specialties;
analyze public.provider_service_regions;
analyze public.provider_ratings;
commit;
