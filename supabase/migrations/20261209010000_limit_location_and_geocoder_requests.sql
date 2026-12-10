begin;

-- Server-generated operations are admissions for one external/request attempt,
-- never replayable permissions to repeat a geocoder side effect.
create function public.admit_location_search(target_network_hash text)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 perform app_private.require_abuse_server();
 if target_network_hash is null or target_network_hash !~ '^[0-9a-f]{64}$' then
  raise exception 'invalid_network_identity' using errcode='22023';
 end if;
 return app_private.consume_abuse_quota('location_search',
  jsonb_build_object('network',target_network_hash),gen_random_uuid(),
  encode(extensions.digest('location-search:v1','sha256'),'hex'));
end;
$$;

create function public.admit_location_request(target_network_hash text,target_account_id uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare subjects jsonb;
begin
 perform app_private.require_abuse_server();
 if target_network_hash is null or target_network_hash !~ '^[0-9a-f]{64}$' then
  raise exception 'invalid_network_identity' using errcode='22023';
 end if;
 subjects:=jsonb_build_object('network',target_network_hash);
 -- The server derives this ID from its verified session, never request JSON.
 -- Check canonical status again before adding the optional account budget.
 if target_account_id is not null then
  perform 1 from auth.users u join public.profiles p on p.id=u.id
   where u.id=target_account_id and u.email_confirmed_at is not null
    and u.email is not null and not coalesce(u.is_anonymous,false)
    and u.deleted_at is null and (u.banned_until is null or u.banned_until<=clock_timestamp())
    and p.role in ('user','provider','admin') for share of u,p;
  if not found then raise exception 'abuse_account_required' using errcode='42501'; end if;
  subjects:=subjects||jsonb_build_object('account',target_account_id::text);
 end if;
 return app_private.consume_abuse_quota('location_request',subjects,gen_random_uuid(),
  encode(extensions.digest('location-request:v1','sha256'),'hex'));
end;
$$;

create function public.admit_geocoder_call()
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 perform app_private.require_abuse_server();
 return app_private.consume_abuse_quota('geocoder_call','{}'::jsonb,gen_random_uuid(),
  encode(extensions.digest('geocoder-attempt:v1','sha256'),'hex'));
end;
$$;

-- Geoapify's selected free plan permits up to five requests/second. Keep a
-- four-request rolling-second guard as well as the existing 20/minute, 1000/day.
select set_config('myrealhub.quota_change_reason','R7 selected Geoapify free tier; add conservative upstream burst protection',true);
insert into app_private.abuse_quota_rules(action,scope,metric,window_seconds,allowance)
 values('geocoder_call','global','count',1,4);

alter function public.admit_location_search(text) owner to postgres;
alter function public.admit_location_request(text,uuid) owner to postgres;
alter function public.admit_geocoder_call() owner to postgres;
revoke all on function public.admit_location_search(text),public.admit_location_request(text,uuid),
 public.admit_geocoder_call() from public,anon,authenticated,service_role;
grant execute on function public.admit_location_search(text),public.admit_location_request(text,uuid),
 public.admit_geocoder_call() to service_role;

commit;

