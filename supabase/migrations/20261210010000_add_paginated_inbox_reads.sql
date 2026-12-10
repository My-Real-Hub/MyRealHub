begin;
set local lock_timeout='3s';

create index contact_requests_consumer_inbox_idx
 on public.contact_requests(sender_user_id,last_message_at desc,id desc);
create index contact_requests_provider_inbox_idx
 on public.contact_requests(provider_profile_id,sender_user_id,last_message_at desc,id desc);
create index contact_request_messages_inbox_order_idx
 on public.contact_request_messages(contact_request_id,created_at desc,id desc);

-- Internal projections use only the actor supplied by the guarded public RPCs.
-- A provider's current private/unpublished listing fields are not customer data.
create function app_private.inbox_request_rows(target_mode text,target_actor uuid)
returns table (
 thread_key text,request_id uuid,provider_profile_id uuid,sender_user_id uuid,
 sender_name text,sender_email text,sender_phone text,subject text,message text,
 delivery_method text,email_status text,email_error text,status text,
 created_at timestamptz,updated_at timestamptz,activity_at timestamptz,
 provider_read_at timestamptz,sender_read_at timestamptz,
 last_sender_id uuid,preview text,unread boolean,
 provider_name text,provider_subtitle text,provider_slug text,provider_image text
) language sql stable security invoker set search_path='' as $$
 select case when target_mode='consumer' then 'c:'||r.id::text
  else 'p:'||encode(sha256(convert_to(jsonb_build_array(p.id,
   case when r.sender_user_id is not null then 'user:'||r.sender_user_id::text
    else 'email:'||lower(btrim(r.sender_email)) end)::text,'UTF8')),'hex') end,
 r.id,r.provider_profile_id,r.sender_user_id,r.sender_name,r.sender_email,r.sender_phone,
 r.subject,r.message,coalesce(r.delivery_method::text,'in_app'),coalesce(r.email_delivery_status::text,'not_requested'),r.email_delivery_error,
 r.status::text,r.created_at,r.updated_at,coalesce(r.last_message_at,m.created_at,r.created_at),
 r.provider_last_read_at,r.sender_last_read_at,coalesce(m.sender_user_id,r.sender_user_id),
 coalesce(m.body,r.message),
 coalesce(coalesce(m.sender_user_id,r.sender_user_id) is distinct from target_actor and
  coalesce(r.last_message_at,m.created_at,r.created_at)>
   coalesce(case when target_mode='provider' then r.provider_last_read_at else r.sender_last_read_at end,
    '-infinity'::timestamptz),false),
 case when p.status='active' or p.user_id=target_actor then
  coalesce(nullif(btrim(p.business_name),''),nullif(btrim(p.display_name),''),'Provider profile') else 'Provider profile' end,
 case when p.status='active' or p.user_id=target_actor then
  nullif(concat_ws(', ',p.city,p.province_state,p.country),'') end,
 case when p.status='active' or p.user_id=target_actor then p.slug end,
 case when p.status='active' or p.user_id=target_actor then p.profile_image_url end
 from public.contact_requests r join public.provider_profiles p on p.id=r.provider_profile_id
 left join lateral (select mm.sender_user_id,mm.body,mm.created_at from public.contact_request_messages mm
  where mm.contact_request_id=r.id order by mm.created_at desc,mm.id desc limit 1) m on true
 where (target_mode='consumer' and r.sender_user_id=target_actor)
  or (target_mode='provider' and p.user_id=target_actor);
$$;

create function app_private.inbox_thread_summaries(target_mode text,target_actor uuid,target_query text)
returns table(thread_key text,representative_id uuid,activity_at timestamptz,unread boolean,matched boolean,summary jsonb)
language sql stable security invoker set search_path='' as $$
 with rows as materialized (
  select r.*,row_number() over(partition by r.thread_key order by r.activity_at desc,r.created_at desc,r.request_id desc) as latest_rank,
   row_number() over(partition by r.thread_key order by (r.status='archived'),r.activity_at desc,r.created_at desc,r.request_id desc) as primary_rank
  from app_private.inbox_request_rows(target_mode,target_actor) r
 ), groups as (
  select r.thread_key,count(*) as requests,min(r.created_at) as first_at,max(r.updated_at) as updated_at,
   bool_or(r.unread) as unread,bool_and(r.status='archived') as archived,bool_or(r.email_status='failed') as failed,
   (array_agg(r.sender_phone order by r.activity_at desc,r.request_id desc)
     filter(where nullif(btrim(r.sender_phone),'') is not null))[1] as phone,
   (array_agg(r.email_error order by r.activity_at desc,r.request_id desc)
     filter(where r.email_status='failed'))[1] as failure,
   bool_or(target_query='' or strpos(lower(concat_ws(' ',r.subject,r.message,r.status,
     case when target_mode='provider' then r.sender_name else r.provider_name end,
     case when target_mode='provider' then r.sender_email else r.provider_subtitle end)),target_query)>0
    or exists(select 1 from public.contact_request_messages m where m.contact_request_id=r.request_id
     and strpos(lower(m.body),target_query)>0)) as matched
  from rows r group by r.thread_key
 )
 select g.thread_key,p.request_id,l.activity_at,g.unread,g.matched,jsonb_build_object(
  'id',p.request_id,'threadKey',g.thread_key,'providerProfileId',p.provider_profile_id,'requestCount',g.requests,
  'subject',case when target_mode='provider' and g.requests>1 then g.requests||' inquiries with '||l.sender_name else p.subject end,
  'status',case when target_mode='provider' and g.archived then 'archived'
    when target_mode='provider' and g.unread then 'new' else p.status end,
  'deliveryMethod',p.delivery_method,'emailDeliveryStatus',case when g.failed then 'failed' else p.email_status end,
  'emailDeliveryError',case when g.failed then g.failure else p.email_error end,
  'createdAt',g.first_at,'updatedAt',g.updated_at,'lastMessageAt',l.activity_at,
  'providerLastReadAt',p.provider_read_at,'senderLastReadAt',p.sender_read_at,
  'preview',l.preview,'unread',g.unread,'lastSenderUserId',l.last_sender_id,
  'participant',jsonb_build_object(
   'name',case when target_mode='provider' then l.sender_name else p.provider_name end,
   'subtitle',case when target_mode='provider' then l.sender_email else p.provider_subtitle end,
   'avatarUrl',case when target_mode='consumer' then p.provider_image end,
   'href',case when target_mode='consumer' and p.provider_slug is not null then '/providers/'||p.provider_slug end),
  'senderContact',case when target_mode='provider' then jsonb_build_object('email',l.sender_email,'phone',g.phone) end)
 from groups g join rows l on l.thread_key=g.thread_key and l.latest_rank=1
 join rows p on p.thread_key=g.thread_key and p.primary_rank=1;
$$;

create function public.get_my_inbox_page(target_mode text,target_page integer default 1,
 target_query text default '',target_unread_only boolean default false)
returns jsonb language plpgsql security definer set search_path='' set lock_timeout='2s' set statement_timeout='5s' as $$
declare actor uuid:=app_private.require_abuse_account(); actor_role public.profile_role; query_text text:=lower(btrim(coalesce(target_query,''))); result jsonb;
begin
 select p.role into actor_role from public.profiles p where p.id=actor;
 if actor_role not in ('user','provider') or (target_mode='provider' and actor_role<>'provider') then
  raise exception 'insufficient_role' using errcode='42501';
 end if;
 if target_mode is null or target_mode not in ('consumer','provider') or target_page is null
  or target_page<1 or target_page>1000000 or target_unread_only is null
  or char_length(coalesce(target_query,''))>200 or target_query ~ '[[:cntrl:]]' then
  raise exception 'invalid_inbox_query' using errcode='22023';
 end if;
 with all_threads as materialized (select * from app_private.inbox_thread_summaries(target_mode,actor,query_text)),
 filtered as materialized (select * from all_threads t where t.matched and (not target_unread_only or t.unread)),
 totals as (select (select count(*) from all_threads) as total_conversations,
  (select count(*) from all_threads where unread) as unread_count,(select count(*) from filtered) as total_count),
 bounds as (select s.*,greatest(1,least(target_page,((s.total_count+24)/25)::integer)) as page from totals s)
 select jsonb_build_object('mode',target_mode,'page',b.page,'pageSize',25,'totalCount',b.total_count,
  'totalConversations',b.total_conversations,'unreadCount',b.unread_count,
  'items',coalesce((select jsonb_agg(i.summary order by i.activity_at desc,i.thread_key) from
   (select f.* from filtered f order by f.activity_at desc,f.thread_key limit 25 offset (b.page-1)*25) i),'[]'::jsonb))
 into result from bounds b;
 return result;
end;
$$;

create function public.get_my_inbox_thread(target_mode text,target_conversation_id uuid,
 target_before_created_at timestamptz default null,target_before_id uuid default null)
returns jsonb language plpgsql security definer set search_path='' set lock_timeout='2s' set statement_timeout='5s' as $$
declare actor uuid:=app_private.require_abuse_account(); actor_role public.profile_role; wanted_key text; thread jsonb; result jsonb;
begin
 select p.role into actor_role from public.profiles p where p.id=actor;
 if actor_role not in ('user','provider') or (target_mode='provider' and actor_role<>'provider') then
  raise exception 'insufficient_role' using errcode='42501';
 end if;
 if target_mode is null or target_mode not in ('consumer','provider') or target_conversation_id is null
  or (target_before_created_at is null)<>(target_before_id is null) then
  raise exception 'invalid_inbox_thread_query' using errcode='22023';
 end if;
 select r.thread_key into wanted_key from app_private.inbox_request_rows(target_mode,actor) r where r.request_id=target_conversation_id;
 if wanted_key is null then return null;end if;
 select s.summary into thread from app_private.inbox_thread_summaries(target_mode,actor,'') s where s.thread_key=wanted_key;
 with members as (select r.request_id from app_private.inbox_request_rows(target_mode,actor) r where r.thread_key=wanted_key),
 candidates as materialized (
  select m.* from public.contact_request_messages m join members r on r.request_id=m.contact_request_id
  where target_before_created_at is null or (m.created_at,m.id)<(target_before_created_at,target_before_id)
  order by m.created_at desc,m.id desc limit 51
 ), page as materialized (select * from candidates order by created_at desc,id desc limit 50),
 oldest as (select p.created_at,p.id from page p order by p.created_at,p.id limit 1)
 select jsonb_build_object('summary',thread,'pageSize',50,'hasOlder',(select count(*) from candidates)>50,
  'nextCursor',case when (select count(*) from candidates)>50 then
   (select jsonb_build_object('createdAt',o.created_at,'id',o.id) from oldest o) end,
  'messages',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'contactRequestId',p.contact_request_id,
    'senderUserId',p.sender_user_id,'senderName',p.sender_name_snapshot,'senderEmail',p.sender_email_snapshot,
    'senderAvatarUrl',p.sender_avatar_url_snapshot,'body',p.body,'createdAt',p.created_at,'isOwn',coalesce(p.sender_user_id=actor,false))
   order by p.created_at,p.id) from page p),'[]'::jsonb)) into result;
 return result;
end;
$$;

alter function app_private.inbox_request_rows(text,uuid) owner to postgres;
alter function app_private.inbox_thread_summaries(text,uuid,text) owner to postgres;
alter function public.get_my_inbox_page(text,integer,text,boolean) owner to postgres;
alter function public.get_my_inbox_thread(text,uuid,timestamptz,uuid) owner to postgres;
revoke all on function app_private.inbox_request_rows(text,uuid),app_private.inbox_thread_summaries(text,uuid,text)
 from public,anon,authenticated,service_role;
revoke all on function public.get_my_inbox_page(text,integer,text,boolean),public.get_my_inbox_thread(text,uuid,timestamptz,uuid)
 from public,anon,authenticated,service_role;
grant execute on function public.get_my_inbox_page(text,integer,text,boolean),public.get_my_inbox_thread(text,uuid,timestamptz,uuid)
 to authenticated;
commit;
