begin;

-- Foundation only. No existing application RPC calls this engine yet.
-- All admission/configuration state stays behind the private schema boundary.
create table app_private.abuse_quota_actions (
 action text primary key check(action ~ '^[a-z][a-z0-9_]{2,47}$'),
 namespace_scope text not null check(namespace_scope in ('account','network','global')),
 cost_units bigint not null default 1 check(cost_units between 1 and 1073741824),
 enabled boolean not null default true
);
create table app_private.abuse_quota_scopes (
 action text not null references app_private.abuse_quota_actions(action),
 scope text not null check(scope in ('account','pair','network','provider','global','feedback_account')),
 required boolean not null default true,
 primary key(action,scope)
);
create table app_private.abuse_quota_rules (
 action text not null,
 scope text not null,
 metric text not null check(metric in ('count','cost')),
 window_seconds integer not null check(window_seconds between 1 and 86400),
 allowance bigint not null check(allowance between 1 and 1000000000000),
 revision bigint not null default 1 check(revision>0),
 primary key(action,scope,metric,window_seconds),
 foreign key(action,scope) references app_private.abuse_quota_scopes(action,scope)
);
-- One fixed row per action, never one row per rejected client/IP. Updating it
-- serializes admission and forces a serialization failure for stale snapshots
-- at REPEATABLE READ/SERIALIZABLE rather than overspending their allowance.
create table app_private.abuse_quota_fences (
 action text primary key references app_private.abuse_quota_actions(action),
 observed_at timestamptz not null default clock_timestamp()
);
create table app_private.abuse_quota_operations (
 id uuid primary key default gen_random_uuid(),
 action text not null references app_private.abuse_quota_actions(action),
 namespace_subject text not null check(length(namespace_subject) between 1 and 128),
 operation_id uuid not null,
 fingerprint text not null check(fingerprint ~ '^[0-9a-f]{64}$'),
 cost_units bigint not null check(cost_units between 1 and 1073741824),
 admitted_at timestamptz not null,
 unique(action,namespace_subject,operation_id)
);
create index abuse_quota_operations_retention_idx on app_private.abuse_quota_operations(admitted_at,id);
create table app_private.abuse_quota_events (
 operation_row_id uuid not null references app_private.abuse_quota_operations(id) on delete cascade,
 action text not null,
 scope text not null,
 subject text not null check(length(subject) between 1 and 128),
 cost_units bigint not null check(cost_units between 1 and 1073741824),
 admitted_at timestamptz not null,
 primary key(operation_row_id,scope)
);
create index abuse_quota_events_window_idx on app_private.abuse_quota_events(action,scope,subject,admitted_at)
 include(cost_units);
create table app_private.abuse_quota_policy_audit (
 id uuid primary key default gen_random_uuid(),
 table_name text not null,
 previous_value jsonb,
 next_value jsonb,
 reason text not null check(length(reason) between 1 and 300),
 changed_by text not null,
 changed_at timestamptz not null default clock_timestamp()
);

insert into app_private.abuse_quota_actions(action,namespace_scope,cost_units) values
 ('inquiry_create','account',1),('message_send','account',1),('conversation_activity','account',1),
 ('feedback_submit','account',1),('upload_ticket','account',5242880),
 ('location_search','network',1),('location_request','network',1),
 ('geocoder_call','global',1),('inquiry_email_attempt','global',1);
insert into app_private.abuse_quota_fences(action) select action from app_private.abuse_quota_actions;
insert into app_private.abuse_quota_scopes(action,scope,required) values
 ('inquiry_create','account',true),('inquiry_create','pair',true),('inquiry_create','global',true),
 ('message_send','account',true),('message_send','pair',true),('message_send','global',true),
 ('conversation_activity','account',true),('conversation_activity','pair',true),('conversation_activity','global',true),
 ('feedback_submit','account',true),('feedback_submit','global',true),
 ('upload_ticket','account',true),('upload_ticket','global',true),('upload_ticket','feedback_account',false),
 ('location_search','network',true),('location_search','global',true),
 ('location_request','network',true),('location_request','global',true),('location_request','account',false),
 ('geocoder_call','global',true),
 ('inquiry_email_attempt','global',true),('inquiry_email_attempt','provider',true);
insert into app_private.abuse_quota_rules(action,scope,metric,window_seconds,allowance) values
 ('inquiry_create','account','count',60,3),('inquiry_create','account','count',3600,10),('inquiry_create','account','count',86400,30),
 ('inquiry_create','pair','count',3600,2),('inquiry_create','pair','count',86400,5),
 ('inquiry_create','global','count',3600,100),('inquiry_create','global','count',86400,500),
 ('message_send','account','count',60,20),('message_send','account','count',3600,300),('message_send','account','count',86400,1000),
 ('message_send','pair','count',60,10),('message_send','pair','count',3600,100),
 ('message_send','global','count',3600,2000),('message_send','global','count',86400,10000),
 ('conversation_activity','account','count',60,120),('conversation_activity','pair','count',60,30),
 ('conversation_activity','global','count',60,2000),('conversation_activity','global','count',86400,50000),
 ('feedback_submit','account','count',600,2),('feedback_submit','account','count',3600,5),('feedback_submit','account','count',86400,10),
 ('feedback_submit','global','count',86400,100),
 ('upload_ticket','account','count',600,5),('upload_ticket','account','count',86400,20),
 ('upload_ticket','account','cost',86400,104857600),('upload_ticket','global','cost',86400,524288000),
 ('upload_ticket','feedback_account','count',600,2),('upload_ticket','feedback_account','count',86400,10),
 ('location_search','network','count',60,60),('location_search','network','count',3600,1000),
 ('location_search','global','count',60,300),('location_search','global','count',86400,10000),
 ('location_request','network','count',60,60),('location_request','network','count',3600,1000),
 ('location_request','account','count',60,60),('location_request','account','count',86400,1000),
 ('location_request','global','count',60,300),('location_request','global','count',86400,10000),
 ('geocoder_call','global','count',60,20),('geocoder_call','global','count',86400,1000),
 ('inquiry_email_attempt','global','count',3600,20),('inquiry_email_attempt','global','count',86400,50),
 ('inquiry_email_attempt','provider','count',3600,10),('inquiry_email_attempt','provider','count',86400,25);

create function app_private.require_abuse_account()
returns uuid language plpgsql security invoker set search_path='' as $$
declare actor uuid:=auth.uid();
begin
 if pg_catalog.current_setting('role',true) is distinct from 'authenticated'
  or auth.role() is distinct from 'authenticated' or actor is null then
  raise exception 'abuse_account_required' using errcode='42501';
 end if;
 perform 1 from auth.users u where u.id=actor and u.email is not null and u.email_confirmed_at is not null
  and not coalesce(u.is_anonymous,false) and u.deleted_at is null
  and (u.banned_until is null or u.banned_until<=pg_catalog.clock_timestamp()) for share;
 if not found then raise exception 'abuse_account_required' using errcode='42501';end if;
 perform 1 from public.profiles p where p.id=actor and p.role in ('user','provider','admin') for share;
 if not found then raise exception 'abuse_account_required' using errcode='42501';end if;
 return actor;
end;
$$;
create function app_private.require_abuse_server()
returns void language plpgsql security invoker set search_path='' as $$
begin
 if pg_catalog.current_setting('role',true) is distinct from 'service_role'
  or auth.role() is distinct from 'service_role' then
  raise exception 'trusted_abuse_server_required' using errcode='42501';
 end if;
end;
$$;
create function app_private.require_abuse_operator()
returns void language plpgsql security invoker set search_path='' as $$
begin
 if current_user<>'postgres' or pg_catalog.current_setting('role',true) not in ('none','postgres') then
  raise exception 'abuse_quota_operator_required' using errcode='42501';
 end if;
end;
$$;

create function app_private.consume_abuse_quota(
 target_action text,target_subjects jsonb,target_operation_id uuid,target_fingerprint text
)
returns jsonb language plpgsql security invoker set search_path='' set lock_timeout='2s' as $$
declare
 action_row app_private.abuse_quota_actions;
 saved app_private.abuse_quota_operations;
 subjects jsonb; item record; rule_row record; bound_fingerprint text; namespace_key text;
 at_time timestamptz; used numeric; charge bigint; free_units numeric; frees_at timestamptz;
 retry_at timestamptz; operation_row_id uuid; canonical_uuid text:='[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
begin
 if target_action is null or pg_catalog.length(target_action)>48 or target_operation_id is null
  or target_fingerprint is null or target_fingerprint !~ '^[0-9a-f]{64}$'
  or pg_catalog.jsonb_typeof(target_subjects) is distinct from 'object'
  or pg_catalog.pg_column_size(target_subjects)>1024 or target_subjects ? 'global' then
  raise exception 'invalid_abuse_quota_request' using errcode='22023';
 end if;
 -- This fixed-row write is the cross-process admission boundary. It creates
 -- no subject-specific metadata for denied requests and rolls back on failure.
 update app_private.abuse_quota_fences set observed_at=pg_catalog.clock_timestamp() where action=target_action;
 if not found then raise exception 'abuse_quota_configuration_invalid' using errcode='55000';end if;
 select * into strict action_row from app_private.abuse_quota_actions where action=target_action;
 subjects:=target_subjects||'{"global":"application"}'::jsonb;
 for item in select key,value from pg_catalog.jsonb_each(subjects) loop
  if pg_catalog.jsonb_typeof(item.value)<>'string'
   or not exists(select 1 from app_private.abuse_quota_scopes s where s.action=target_action and s.scope=item.key) then
   raise exception 'invalid_abuse_quota_request' using errcode='22023';
  end if;
  if (item.key in ('account','provider','feedback_account') and (item.value#>>'{}') !~ ('^'||canonical_uuid||'$'))
   or (item.key='pair' and (item.value#>>'{}') !~ ('^'||canonical_uuid||':'||canonical_uuid||'$'))
   or (item.key='network' and (item.value#>>'{}') !~ '^[0-9a-f]{64}$') then
   raise exception 'invalid_abuse_quota_request' using errcode='22023';
  end if;
 end loop;
 if exists(select 1 from app_private.abuse_quota_scopes s where s.action=target_action and s.required and not subjects ? s.scope)
  or not subjects ? action_row.namespace_scope
  or (subjects ? 'feedback_account' and subjects->>'feedback_account' is distinct from subjects->>'account') then
  raise exception 'invalid_abuse_quota_request' using errcode='22023';
 end if;
 if not exists(select 1 from app_private.abuse_quota_scopes s where s.action=target_action and s.scope='global' and s.required)
  or exists(select 1 from app_private.abuse_quota_scopes s where s.action=target_action and
    not exists(select 1 from app_private.abuse_quota_rules r where r.action=s.action and r.scope=s.scope)) then
  raise exception 'abuse_quota_configuration_invalid' using errcode='55000';
 end if;
 namespace_key:=subjects->>action_row.namespace_scope;
 bound_fingerprint:=pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(
  pg_catalog.jsonb_build_array(target_action,subjects,target_fingerprint)::text,'UTF8')),'hex');
 select * into saved from app_private.abuse_quota_operations o
  where o.action=target_action and o.namespace_subject=namespace_key and o.operation_id=target_operation_id;
 if found then
  if saved.fingerprint<>bound_fingerprint then
   raise exception 'abuse_quota_operation_conflict' using errcode='PT409';
  end if;
  return pg_catalog.jsonb_build_object('allowed',true,'replayed',true,'decision_id',saved.id);
 end if;
 if not action_row.enabled then raise exception 'abuse_quota_unavailable' using errcode='55000';end if;
 at_time:=pg_catalog.clock_timestamp();
 for rule_row in select r.* from app_private.abuse_quota_rules r where r.action=target_action and subjects ? r.scope
  order by r.scope,r.metric,r.window_seconds loop
  charge:=case when rule_row.metric='count' then 1 else action_row.cost_units end;
  if charge>rule_row.allowance then raise exception 'abuse_quota_configuration_invalid' using errcode='55000';end if;
  select coalesce(sum(case when rule_row.metric='count' then 1 else e.cost_units end),0) into used
   from app_private.abuse_quota_events e where e.action=target_action and e.scope=rule_row.scope
    and e.subject=subjects->>rule_row.scope
    and e.admitted_at>at_time-pg_catalog.make_interval(secs=>rule_row.window_seconds);
  if used+charge>rule_row.allowance then
   free_units:=used+charge-rule_row.allowance;
   select min(expiring.admitted_at) into frees_at from (
    select e.admitted_at,sum(case when rule_row.metric='count' then 1 else e.cost_units end)
     over(order by e.admitted_at,e.operation_row_id rows unbounded preceding) as cumulative
    from app_private.abuse_quota_events e where e.action=target_action and e.scope=rule_row.scope
     and e.subject=subjects->>rule_row.scope
     and e.admitted_at>at_time-pg_catalog.make_interval(secs=>rule_row.window_seconds)
   ) expiring where expiring.cumulative>=free_units;
   retry_at:=greatest(retry_at,frees_at+pg_catalog.make_interval(secs=>rule_row.window_seconds));
  end if;
 end loop;
 if retry_at is not null then
  return pg_catalog.jsonb_build_object('allowed',false,'replayed',false,
   'retry_after_seconds',greatest(1,pg_catalog.ceil(extract(epoch from retry_at-at_time))::integer));
 end if;
 insert into app_private.abuse_quota_operations(action,namespace_subject,operation_id,fingerprint,cost_units,admitted_at)
  values(target_action,namespace_key,target_operation_id,bound_fingerprint,action_row.cost_units,at_time) returning id into operation_row_id;
 insert into app_private.abuse_quota_events(operation_row_id,action,scope,subject,cost_units,admitted_at)
  select operation_row_id,target_action,key,value,action_row.cost_units,at_time from pg_catalog.jsonb_each_text(subjects);
 return pg_catalog.jsonb_build_object('allowed',true,'replayed',false,'decision_id',operation_row_id);
end;
$$;

-- For a transactional business RPC: throw on a denial, rolling back the entire
-- business transaction. Soft worker deferral instead uses consume_abuse_quota.
create function app_private.ensure_abuse_quota(
 target_action text,target_subjects jsonb,target_operation_id uuid,target_fingerprint text
)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare decision jsonb;
begin
 decision:=app_private.consume_abuse_quota(target_action,target_subjects,target_operation_id,target_fingerprint);
 if not (decision->>'allowed')::boolean then
  raise exception 'abuse_quota_exceeded' using errcode='PT429',
   detail=pg_catalog.jsonb_build_object('retry_after_seconds',(decision->>'retry_after_seconds')::integer)::text;
 end if;
 return decision;
end;
$$;

create function app_private.audit_abuse_quota_policy()
returns trigger language plpgsql security invoker set search_path='' as $$
declare reason text:=pg_catalog.current_setting('myrealhub.quota_change_reason',true);
begin
 perform app_private.require_abuse_operator();
 if reason is null or pg_catalog.length(pg_catalog.btrim(reason)) not between 1 and 300 then
  raise exception 'abuse_quota_change_reason_required' using errcode='22023';
 end if;
 if tg_table_name='abuse_quota_actions' then
  if tg_op='UPDATE' then
   if row(new.action,new.namespace_scope) is distinct from row(old.action,old.namespace_scope) then
    raise exception 'abuse_quota_action_identity_immutable' using errcode='22023';
   end if;
  end if;
 end if;
 insert into app_private.abuse_quota_policy_audit(table_name,previous_value,next_value,reason,changed_by)
  values(tg_table_name,case when tg_op='INSERT' then null else to_jsonb(old) end,
   case when tg_op='DELETE' then null else to_jsonb(new) end,pg_catalog.btrim(reason),session_user);
 return coalesce(new,old);
end;
$$;
create trigger abuse_quota_actions_audit before insert or update or delete on app_private.abuse_quota_actions
 for each row execute function app_private.audit_abuse_quota_policy();
create trigger abuse_quota_scopes_audit before insert or update or delete on app_private.abuse_quota_scopes
 for each row execute function app_private.audit_abuse_quota_policy();
create trigger abuse_quota_rules_audit before insert or update or delete on app_private.abuse_quota_rules
 for each row execute function app_private.audit_abuse_quota_policy();

create function app_private.configure_abuse_quota_allowance(
 target_action text,target_scope text,target_metric text,target_window_seconds integer,
 target_allowance bigint,target_expected_revision bigint,target_reason text
)
returns jsonb language plpgsql security invoker set search_path='' set lock_timeout='2s' as $$
declare rule_row app_private.abuse_quota_rules; action_cost bigint;
begin
 perform app_private.require_abuse_operator();
 if target_reason is null or length(btrim(target_reason)) not between 1 and 300 or target_allowance is null
  or target_allowance not between 1 and 1000000000000 then
  raise exception 'invalid_abuse_quota_configuration' using errcode='22023';
 end if;
 update app_private.abuse_quota_fences set observed_at=pg_catalog.clock_timestamp() where action=target_action;
 select * into rule_row from app_private.abuse_quota_rules where action=target_action and scope=target_scope
  and metric=target_metric and window_seconds=target_window_seconds for update;
 if not found then raise exception 'invalid_abuse_quota_configuration' using errcode='22023';end if;
 if target_expected_revision is distinct from rule_row.revision then
  raise exception 'abuse_quota_policy_changed' using errcode='PT409';
 end if;
 select cost_units into action_cost from app_private.abuse_quota_actions where action=target_action;
 if target_metric='cost' and target_allowance<action_cost then
  raise exception 'invalid_abuse_quota_configuration' using errcode='22023';
 end if;
 perform pg_catalog.set_config('myrealhub.quota_change_reason',pg_catalog.btrim(target_reason),true);
 update app_private.abuse_quota_rules set allowance=target_allowance,revision=revision+1
  where action=target_action and scope=target_scope and metric=target_metric and window_seconds=target_window_seconds;
 return pg_catalog.jsonb_build_object('revision',(rule_row.revision+1)::text,'allowance',target_allowance);
end;
$$;

create function app_private.prune_abuse_quota_usage(target_batch_size integer default 1000)
returns integer language plpgsql security invoker set search_path='' set lock_timeout='2s' as $$
declare removed integer;
begin
 perform app_private.require_abuse_operator();
 if target_batch_size is null or target_batch_size not between 1 and 1000 then
  raise exception 'invalid_abuse_quota_cleanup_batch' using errcode='22023';
 end if;
 with expired as (
  select o.id from app_private.abuse_quota_operations o
  where o.admitted_at<pg_catalog.clock_timestamp()-interval '48 hours'
  order by o.admitted_at,o.id limit target_batch_size for update skip locked
 )
 delete from app_private.abuse_quota_operations o using expired where o.id=expired.id;
 get diagnostics removed=row_count;
 return removed;
end;
$$;

do $$
declare t text; f record;
begin
 foreach t in array array['abuse_quota_actions','abuse_quota_scopes','abuse_quota_rules','abuse_quota_fences',
  'abuse_quota_operations','abuse_quota_events','abuse_quota_policy_audit'] loop
  execute pg_catalog.format('alter table app_private.%I owner to postgres',t);
  execute pg_catalog.format('alter table app_private.%I enable row level security',t);
  execute pg_catalog.format('revoke all on table app_private.%I from public,anon,authenticated,service_role',t);
 end loop;
 for f in select p.oid::regprocedure signature from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='app_private' and p.proname in ('require_abuse_account','require_abuse_server','require_abuse_operator',
   'consume_abuse_quota','ensure_abuse_quota','audit_abuse_quota_policy','configure_abuse_quota_allowance','prune_abuse_quota_usage')
 loop
  execute pg_catalog.format('alter function %s owner to postgres',f.signature);
  execute pg_catalog.format('revoke all on function %s from public,anon,authenticated,service_role',f.signature);
 end loop;
end;
$$;

-- Installed inactive; activation belongs to the reviewed R7 hosted rollout.
select cron.schedule('myrealhub-abuse-quota-cleanup','*/10 * * * *','select app_private.prune_abuse_quota_usage();');
select cron.alter_job((select jobid from cron.job where jobname='myrealhub-abuse-quota-cleanup' and username='postgres'),active:=false);
commit;
