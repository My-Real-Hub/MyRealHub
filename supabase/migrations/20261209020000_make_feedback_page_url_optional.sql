begin;
set local lock_timeout='5s';

-- Preserve historical reports; validate new URLs and explicit URL changes.
-- The optional field is never fetched by the server.
create function app_private.normalize_feedback_page_url(target_url text)
returns text language plpgsql immutable security invoker set search_path='' as $$
declare value text:=nullif(btrim(target_url),'');
begin
 if value is null then return null; end if;
 if length(target_url)>2048 or target_url ~ '[[:cntrl:]]'
  or position(chr(92) in target_url)>0 or value ~ '[[:space:]]'
  or value !~* '^https://(www[.])?myrealhub[.]ca([/?#][^[:space:]]*)?$' then
  raise exception 'invalid_current_page_url' using errcode='23514';
 end if;
 value:=regexp_replace(value,'^https://(www[.])?myrealhub[.]ca','https://myrealhub.ca','i');
 if value='https://myrealhub.ca' then value:=value||'/';
 elsif substring(value from 21 for 1) in ('?','#') then
  value:='https://myrealhub.ca/'||substring(value from 21);
 end if;
 return value;
end;
$$;

alter table public.platform_feedback alter column current_page_url drop not null;

create function app_private.guard_feedback_page_url()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 new.current_page_url:=app_private.normalize_feedback_page_url(new.current_page_url);
 return new;
end;
$$;
create trigger platform_feedback_page_url_guard
 before insert or update of current_page_url on public.platform_feedback
 for each row execute function app_private.guard_feedback_page_url();

create or replace function app_private.submit_platform_feedback_base(
 target_type text,target_title text,target_description text,
 target_current_page_url text default null,target_screenshot_path text default null
)
returns table(id uuid,status public.platform_feedback_status)
language plpgsql security definer set search_path='' as $$
declare
 actor uuid:=app_private.require_abuse_account();
 normalized_type text:=lower(btrim(coalesce(target_type,'')));
 normalized_title text:=nullif(btrim(target_title),'');
 normalized_description text:=nullif(btrim(target_description),'');
 normalized_url text:=app_private.normalize_feedback_page_url(target_current_page_url);
 screenshot text:=nullif(btrim(target_screenshot_path),'');
 reporter record;
 saved public.platform_feedback%rowtype;
begin
 if normalized_type not in ('bug','suggestion') then
  raise exception 'unsupported_feedback_type' using errcode='22000';
 end if;
 if normalized_title is null or length(normalized_title)>160 then
  raise exception 'invalid_title' using errcode='23514';
 end if;
 if normalized_description is null or length(normalized_description)>3000 then
  raise exception 'invalid_description' using errcode='23514';
 end if;
 select full_name,email into strict reporter from public.profiles where profiles.id=actor;
 perform app_private.require_uploaded_image(actor,screenshot,'feedback_screenshot');
 insert into public.platform_feedback(type,title,description,current_page_url,reporter_user_id,
  reporter_name_snapshot,reporter_email_snapshot,screenshot_path)
 values(normalized_type::public.platform_feedback_type,normalized_title,normalized_description,normalized_url,
  actor,nullif(btrim(reporter.full_name),''),nullif(btrim(reporter.email),''),screenshot)
 returning * into saved;
 return query select saved.id,saved.status;
end;
$$;

create or replace function public.submit_platform_feedback_once(
 target_operation_id uuid,target_type text,target_title text,target_description text,
 target_current_page_url text default null,target_screenshot_path text default null
)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 actor uuid:=app_private.require_abuse_account();
 fingerprint text;
 prior app_private.feedback_submission_receipts;
 saved record;
 normalized_url text:=app_private.normalize_feedback_page_url(target_current_page_url);
 screenshot text:=nullif(btrim(target_screenshot_path),'');
begin
 if target_operation_id is null then raise exception 'invalid_feedback_operation' using errcode='22023'; end if;
 fingerprint:=encode(extensions.digest(jsonb_build_array(lower(btrim(target_type)),btrim(target_title),
  btrim(target_description),normalized_url,screenshot)::text,'sha256'),'hex');
 perform pg_advisory_xact_lock(hashtextextended('feedback:'||actor::text||':'||target_operation_id::text,0));
 select * into prior from app_private.feedback_submission_receipts
  where actor_id=actor and operation_id=target_operation_id;
 if found then
  if prior.fingerprint<>fingerprint then raise exception 'feedback_intent_conflict' using errcode='PT409'; end if;
  return jsonb_build_object('operation_id',target_operation_id,'id',prior.feedback_id,'replayed',true);
 end if;
 perform app_private.require_uploaded_image(actor,screenshot,'feedback_screenshot');
 perform app_private.ensure_abuse_quota('feedback_submit',jsonb_build_object('account',actor::text),
  target_operation_id,fingerprint);
 select * into saved from app_private.submit_platform_feedback_base(
  target_type,target_title,target_description,normalized_url,screenshot);
 insert into app_private.feedback_submission_receipts(actor_id,operation_id,feedback_id,fingerprint)
 values(actor,target_operation_id,saved.id,fingerprint);
 return jsonb_build_object('operation_id',target_operation_id,'id',saved.id,'replayed',false);
end;
$$;

create or replace function public.submit_platform_feedback(
 target_type text,target_title text,target_description text,
 target_current_page_url text default null,target_screenshot_path text default null
)
returns table(id uuid,status public.platform_feedback_status)
language plpgsql security definer set search_path='' as $$
declare receipt jsonb;
begin
 receipt:=public.submit_platform_feedback_once(gen_random_uuid(),target_type,target_title,target_description,
  target_current_page_url,target_screenshot_path);
 return query select f.id,f.status from public.platform_feedback f where f.id=(receipt->>'id')::uuid;
end;
$$;

alter function app_private.normalize_feedback_page_url(text) owner to postgres;
alter function app_private.guard_feedback_page_url() owner to postgres;
alter function app_private.submit_platform_feedback_base(text,text,text,text,text) owner to postgres;
alter function public.submit_platform_feedback_once(uuid,text,text,text,text,text) owner to postgres;
alter function public.submit_platform_feedback(text,text,text,text,text) owner to postgres;
revoke all on function app_private.normalize_feedback_page_url(text),app_private.guard_feedback_page_url(),
 app_private.submit_platform_feedback_base(text,text,text,text,text) from public,anon,authenticated,service_role;
revoke all on function public.submit_platform_feedback_once(uuid,text,text,text,text,text),
 public.submit_platform_feedback(text,text,text,text,text) from public,anon,authenticated,service_role;
grant execute on function public.submit_platform_feedback_once(uuid,text,text,text,text,text),
 public.submit_platform_feedback(text,text,text,text,text) to authenticated;
commit;
