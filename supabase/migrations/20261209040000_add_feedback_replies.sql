begin;
-- A sender-visible reply is distinct from private administrator triage notes.
alter table public.platform_feedback
 add column user_reply text,
 add column user_reply_updated_at timestamptz,
 add constraint platform_feedback_user_reply_length check
  (user_reply is null or char_length(btrim(user_reply)) between 1 and 3000),
 add constraint platform_feedback_user_reply_timestamp check
  ((user_reply is null) = (user_reply_updated_at is null));
revoke select(user_reply,user_reply_updated_at), insert(user_reply,user_reply_updated_at),
 update(user_reply,user_reply_updated_at) on public.platform_feedback from anon,authenticated;

-- Keep the legacy RPC contracts available to already deployed clients.
create function public.get_admin_platform_feedback_with_replies(
 target_status text default null,target_type text default null,result_limit integer default 50
) returns table (
 id uuid,type public.platform_feedback_type,title text,description text,current_page_url text,
 reporter_user_id uuid,reporter_name text,reporter_email text,screenshot_path text,
 status public.platform_feedback_status,internal_notes text,reviewed_by uuid,
 reviewed_at timestamptz,created_at timestamptz,updated_at timestamptz,
 user_reply text,user_reply_updated_at timestamptz
) language plpgsql security definer set search_path='' set lock_timeout='2s' as $$
declare actor uuid:=app_private.require_abuse_account();
begin
 if (select p.role from public.profiles p where p.id=actor) is distinct from 'admin'::public.profile_role then
  raise exception 'insufficient_role' using errcode='42501';
 end if;
 return query select r.*,f.user_reply,f.user_reply_updated_at
 from public.get_admin_platform_feedback(target_status,target_type,result_limit) r
 join public.platform_feedback f on f.id=r.id order by r.created_at desc,r.id desc;
end;
$$;

create function public.update_platform_feedback_with_reply(
 target_feedback_id uuid,target_status text,target_internal_notes text,
 target_user_reply text,target_expected_updated_at timestamptz
) returns jsonb language plpgsql security definer set search_path='' set lock_timeout='2s' as $$
declare
 actor uuid:=app_private.require_abuse_account();
 normalized_status text:=lower(btrim(coalesce(target_status,'')));
 normalized_notes text:=nullif(btrim(target_internal_notes),'');
 normalized_reply text:=nullif(btrim(target_user_reply),'');
 current_feedback public.platform_feedback%rowtype;
 saved public.platform_feedback%rowtype;
begin
 if (select p.role from public.profiles p where p.id=actor) is distinct from 'admin'::public.profile_role then
  raise exception 'insufficient_role' using errcode='42501';
 end if;
 if normalized_status not in ('new','reviewing','planned','resolved','closed') then
  raise exception 'unsupported_feedback_status' using errcode='22023';
 end if;
 if char_length(normalized_notes)>3000 or char_length(normalized_reply)>3000 then
  raise exception 'feedback_response_too_long' using errcode='22001';
 end if;
 if target_expected_updated_at is null then
  raise exception 'feedback_version_required' using errcode='22023';
 end if;
 select f.* into current_feedback from public.platform_feedback f where f.id=target_feedback_id for update;
 if not found then raise exception 'feedback_not_found' using errcode='42501'; end if;
 if current_feedback.updated_at is distinct from target_expected_updated_at then
  raise exception 'feedback_changed' using errcode='PT409';
 end if;
 update public.platform_feedback f set
  status=normalized_status::public.platform_feedback_status,
  internal_notes=normalized_notes,user_reply=normalized_reply,
  user_reply_updated_at=case
   when normalized_reply is null then null
   when current_feedback.user_reply is distinct from normalized_reply then clock_timestamp()
   else current_feedback.user_reply_updated_at end,
  reviewed_by=actor,reviewed_at=now()
 where f.id=target_feedback_id returning f.* into saved;
 return jsonb_build_object('id',saved.id,'status',saved.status,'updated_at',saved.updated_at);
end;
$$;

create or replace function public.get_my_platform_feedback(target_page integer default 1)
returns jsonb language plpgsql security definer set search_path='' set lock_timeout='2s' as $$
declare actor uuid:=app_private.require_abuse_account(); result jsonb;
begin
 if target_page is null or target_page<1 or target_page>1000000 then
  raise exception 'invalid_feedback_page' using errcode='22023';
 end if;
 select jsonb_build_object('page',p.page,'page_size',20,'total_count',s.total,
  'items',coalesce((select jsonb_agg(item order by item.created_at desc,item.id desc) from
   (select f.id,f.type,f.title,left(f.description,180) as preview,f.status,f.created_at,f.updated_at,
     (f.user_reply is not null) as has_reply,f.user_reply_updated_at
    from public.platform_feedback f where f.reporter_user_id=actor
    order by f.created_at desc,f.id desc limit 20 offset ((p.page-1)*20)) item),'[]'::jsonb))
 into result
 from (select count(*) as total from public.platform_feedback f where f.reporter_user_id=actor) s
 cross join lateral (select greatest(1,least(target_page,((s.total+19)/20)::integer)) as page) p;
 return result;
end;
$$;
create or replace function public.get_my_platform_feedback_entry(target_feedback_id uuid)
returns jsonb language plpgsql security definer set search_path='' set lock_timeout='2s' as $$
declare actor uuid:=app_private.require_abuse_account(); result jsonb;
begin
 if target_feedback_id is null then raise exception 'invalid_feedback_id' using errcode='22023'; end if;
 select jsonb_build_object('id',f.id,'type',f.type,'title',f.title,'description',f.description,
  'current_page_url',f.current_page_url,'screenshot_path',f.screenshot_path,
  'status',f.status,'created_at',f.created_at,'updated_at',f.updated_at,
  'has_reply',f.user_reply is not null,'user_reply',f.user_reply,'user_reply_updated_at',f.user_reply_updated_at)
 into result from public.platform_feedback f where f.id=target_feedback_id and f.reporter_user_id=actor;
 return result;
end;
$$;
alter function public.get_admin_platform_feedback_with_replies(text,text,integer) owner to postgres;
alter function public.update_platform_feedback_with_reply(uuid,text,text,text,timestamptz) owner to postgres;
alter function public.get_my_platform_feedback(integer) owner to postgres;
alter function public.get_my_platform_feedback_entry(uuid) owner to postgres;
revoke all on function public.get_admin_platform_feedback_with_replies(text,text,integer),
 public.update_platform_feedback_with_reply(uuid,text,text,text,timestamptz),
 public.get_my_platform_feedback(integer),public.get_my_platform_feedback_entry(uuid)
 from public,anon,authenticated,service_role;
grant execute on function public.get_admin_platform_feedback_with_replies(text,text,integer),
 public.update_platform_feedback_with_reply(uuid,text,text,text,timestamptz),
 public.get_my_platform_feedback(integer),public.get_my_platform_feedback_entry(uuid) to authenticated;
commit;
