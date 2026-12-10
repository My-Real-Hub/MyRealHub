begin;
-- Existing reporter/created index supports owner-scoped pagination.
-- Do not expose raw feedback rows: they include administrator-only notes.
create function public.get_my_platform_feedback(target_page integer default 1)
returns jsonb language plpgsql security definer set search_path='' set lock_timeout='2s' as $$
declare actor uuid:=app_private.require_abuse_account(); result jsonb;
begin
 if target_page is null or target_page<1 or target_page>1000000 then
  raise exception 'invalid_feedback_page' using errcode='22023';
 end if;
 select jsonb_build_object('page',p.page,'page_size',20,'total_count',s.total,
  'items',coalesce((select jsonb_agg(item order by item.created_at desc,item.id desc) from
   (select f.id,f.type,f.title,left(f.description,180) as preview,f.status,f.created_at,f.updated_at
    from public.platform_feedback f where f.reporter_user_id=actor
    order by f.created_at desc,f.id desc limit 20 offset ((p.page-1)*20)) item),'[]'::jsonb))
 into result
 from (select count(*) as total from public.platform_feedback f where f.reporter_user_id=actor) s
 cross join lateral (select greatest(1,least(target_page,((s.total+19)/20)::integer)) as page) p;
 return result;
end;
$$;

create function public.get_my_platform_feedback_entry(target_feedback_id uuid)
returns jsonb language plpgsql security definer set search_path='' set lock_timeout='2s' as $$
declare actor uuid:=app_private.require_abuse_account(); result jsonb;
begin
 if target_feedback_id is null then
  raise exception 'invalid_feedback_id' using errcode='22023';
 end if;
 select jsonb_build_object('id',f.id,'type',f.type,'title',f.title,'description',f.description,
  'current_page_url',f.current_page_url,'screenshot_path',f.screenshot_path,
  'status',f.status,'created_at',f.created_at,'updated_at',f.updated_at)
 into result from public.platform_feedback f
 where f.id=target_feedback_id and f.reporter_user_id=actor;
 return result;
end;
$$;
alter function public.get_my_platform_feedback(integer) owner to postgres;
alter function public.get_my_platform_feedback_entry(uuid) owner to postgres;
revoke all on function public.get_my_platform_feedback(integer),
 public.get_my_platform_feedback_entry(uuid) from public,anon,authenticated,service_role;
grant execute on function public.get_my_platform_feedback(integer),
 public.get_my_platform_feedback_entry(uuid) to authenticated;
commit;
