begin;
set local lock_timeout='3s';

-- Opening a provider group is one conversation activity, not one write per
-- historical inquiry. Reuse R7's shared account/pair/global quota engine.
create function public.mark_my_inbox_thread_read(
 target_mode text,target_conversation_id uuid,target_seen_at timestamptz
)
returns boolean language plpgsql security definer set search_path=''
 set lock_timeout='2s' set statement_timeout='5s' as $$
declare actor uuid:=app_private.require_abuse_account(); actor_role public.profile_role;
 wanted_key text; request_ids uuid[]; latest_at timestamptz; context jsonb;
begin
 select p.role into actor_role from public.profiles p where p.id=actor;
 if actor_role not in ('user','provider') or (target_mode='provider' and actor_role<>'provider') then
  raise exception 'insufficient_role' using errcode='42501';
 end if;
 if target_mode is null or target_mode not in ('consumer','provider')
  or target_conversation_id is null or target_seen_at is null or not isfinite(target_seen_at) then
  raise exception 'invalid_inbox_read_marker' using errcode='22023';
 end if;
 select r.thread_key into wanted_key from app_private.inbox_request_rows(target_mode,actor) r
  where r.request_id=target_conversation_id;
 if wanted_key is null then return false;end if;
 select array_agg(r.request_id order by r.request_id),max(r.activity_at) into request_ids,latest_at
  from app_private.inbox_request_rows(target_mode,actor) r where r.thread_key=wanted_key;
 if target_seen_at>latest_at then raise exception 'invalid_inbox_read_marker' using errcode='22023';end if;

 -- Deterministic row locks serialize read markers with incoming messages.
 perform r.id from public.contact_requests r where r.id=any(request_ids) order by r.id for update;
 if not exists(select 1 from public.contact_requests r where r.id=any(request_ids) and r.created_at<=target_seen_at
  and coalesce(case when target_mode='provider' then r.provider_last_read_at else r.sender_last_read_at end,
    '-infinity'::timestamptz)<target_seen_at) then
  return true;
 end if;
 context:=app_private.lock_abuse_conversation(request_ids[1],target_mode='provider');
 perform app_private.ensure_abuse_quota('conversation_activity',
  jsonb_build_object('account',actor,'pair',context->>'pair'),gen_random_uuid(),
  encode(sha256(convert_to(jsonb_build_array('inbox-read',wanted_key,target_seen_at)::text,'UTF8')),'hex'));
 if target_mode='provider' then
  update public.contact_requests r set
   provider_last_read_at=greatest(r.provider_last_read_at,target_seen_at),
   status=case when r.status='new' and coalesce(r.last_message_at,r.created_at)<=target_seen_at
    then 'read'::public.contact_request_status else r.status end,
   read_at=case when coalesce(r.last_message_at,r.created_at)<=target_seen_at then coalesce(r.read_at,now()) else r.read_at end
  where r.id=any(request_ids) and r.created_at<=target_seen_at
   and coalesce(r.provider_last_read_at,'-infinity'::timestamptz)<target_seen_at;
 else
  update public.contact_requests r set
   sender_last_read_at=greatest(r.sender_last_read_at,target_seen_at)
  where r.id=any(request_ids) and r.created_at<=target_seen_at
   and coalesce(r.sender_last_read_at,'-infinity'::timestamptz)<target_seen_at;
 end if;
 return true;
end;
$$;
alter function public.mark_my_inbox_thread_read(text,uuid,timestamptz) owner to postgres;
revoke all on function public.mark_my_inbox_thread_read(text,uuid,timestamptz) from public,anon,authenticated,service_role;
grant execute on function public.mark_my_inbox_thread_read(text,uuid,timestamptz) to authenticated;
commit;
