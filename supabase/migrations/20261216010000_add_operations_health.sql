begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

-- One row per fixed failure category. No identities, request data or error text.
create table app_private.runtime_failures (
  kind text primary key check (kind in ('render','route','action','proxy','server','admin_growth','admin_feedback','location')),
  occurrences bigint not null default 1,
  latest timestamptz not null,
  previous timestamptz,
  alert_until timestamptz
);
alter table app_private.runtime_failures owner to postgres;
alter table app_private.runtime_failures enable row level security;
revoke all on table app_private.runtime_failures from public, anon, authenticated, service_role;

create function public.record_runtime_failure(target_kind text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if pg_catalog.current_setting('role',true) is distinct from 'service_role'
    or auth.role() is distinct from 'service_role' then
    raise exception 'operations_server_required' using errcode='42501';
  end if;
  if target_kind is null or target_kind not in ('render','route','action','proxy','server','admin_growth','admin_feedback','location') then
    raise exception 'invalid_failure_category' using errcode='22023';
  end if;
  -- Third occurrence in five minutes holds the alert for at least 15 minutes.
  insert into app_private.runtime_failures as f(kind,latest)
  values (target_kind,pg_catalog.clock_timestamp())
  on conflict(kind) do update set
    occurrences=f.occurrences+1,
    previous=f.latest,
    latest=greatest(f.latest,excluded.latest),
    alert_until=case when f.previous >= excluded.latest-interval '5 minutes'
      then greatest(f.latest,excluded.latest)+interval '15 minutes' else f.alert_until end;
end;
$$;

-- The administrator RPC refreshes state and returns private job details. A monitor
-- must do neither. Read only the R6 dispatch/queue and R7 schedule signals.
create function public.get_operations_health()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  t timestamptz := pg_catalog.statement_timestamp();
  dispatch app_private.inquiry_email_dispatch_control;
  dispatch_active boolean;
  quota_id bigint;
begin
  if pg_catalog.current_setting('role',true) is distinct from 'service_role'
    or auth.role() is distinct from 'service_role' then
    raise exception 'operations_server_required' using errcode='42501';
  end if;
  select * into strict dispatch from app_private.inquiry_email_dispatch_control where singleton;
  select exists(select 1 from cron.job where jobname='myrealhub-inquiry-email-dispatch'
    and username='postgres' and active and schedule='* * * * *') into dispatch_active;
  select jobid into quota_id from cron.job where jobname='myrealhub-abuse-quota-cleanup'
    and username='postgres' and active;
  return pg_catalog.jsonb_build_object(
    'runtime_ok', not exists(select 1 from app_private.runtime_failures where alert_until>t),
    'schedules_off', not dispatch.enabled and not exists(select 1 from cron.job where active),
    'dispatch_ok', coalesce(dispatch.enabled and dispatch_active and dispatch.contract_applied_at is not null
      and dispatch.last_tick_at between t-interval '5 minutes' and t+interval '1 minute'
      and dispatch.last_tick_outcome in ('idle','enqueued','inflight') and dispatch.last_error_code is null
      and not exists (
        select 1 from (select enqueued_at,worker_seen_at,error_code from app_private.inquiry_email_dispatch_events
          where enqueued_at between t-interval '15 minutes' and t-interval '2 minutes'
          order by enqueued_at desc limit 1) last_event
        where worker_seen_at is null or error_code is not null
      ),false),
    'queue_ok', not exists(select 1 from app_private.inquiry_email_jobs
      where state='needs_attention'
        or (state in ('ready','retry_wait') and next_attempt_at<t-interval '5 minutes')
        or (state='processing' and lease_expires_at<t)
        or (state='retry_wait' and last_error_code='notification_quota_wait' and created_at<t-interval '15 minutes')),
    'quota_ok', quota_id is not null and exists(
      select 1 from (select status,end_time from cron.job_run_details where jobid=quota_id
        order by runid desc limit 4) runs where status='succeeded'
        and end_time between t-interval '30 minutes' and t+interval '1 minute')
  );
end;
$$;

alter function public.record_runtime_failure(text) owner to postgres;
alter function public.get_operations_health() owner to postgres;
revoke all on function public.record_runtime_failure(text), public.get_operations_health() from public, anon, authenticated, service_role;
grant execute on function public.record_runtime_failure(text), public.get_operations_health() to service_role;
commit;
