-- R7 rollout operation; run only after the seven reviewed migrations on the
-- verified MyRealHub target. It changes only this job's active flag and checks
-- one bounded expired-usage cleanup. Business records are never pruned here.
begin;
set local role postgres;
set local lock_timeout='3s';
set local statement_timeout='15s';

do $$
declare job_row record;
begin
 perform app_private.require_abuse_operator();
 if current_database()<>'postgres'
  or (select count(*) from supabase_migrations.schema_migrations)<>54
  or (select max(version) from supabase_migrations.schema_migrations)<>'20261209040000'
  or (select count(*) from supabase_migrations.schema_migrations where version in
   ('20261208020000','20261208030000','20261208040000','20261209010000','20261209020000','20261209030000','20261209040000'))<>7 then
  raise exception 'unexpected_r7_migration_history';
 end if;
 if (select count(*) from app_private.abuse_quota_actions)<>9
  or exists(select 1 from app_private.abuse_quota_actions where not enabled)
  or (select count(*) from app_private.abuse_quota_fences)<>9 then
  raise exception 'unexpected_r7_quota_configuration';
 end if;
 if (select count(*) from cron.job where jobname='myrealhub-abuse-quota-cleanup')<>1 then
  raise exception 'unexpected_r7_cleanup_job';
 end if;
 select * into strict job_row from cron.job where jobname='myrealhub-abuse-quota-cleanup';
 if job_row.username<>'postgres' or job_row.database<>current_database()
  or job_row.schedule<>'*/10 * * * *'
  or job_row.command<>'select app_private.prune_abuse_quota_usage();' then
  raise exception 'unexpected_r7_cleanup_job_definition';
 end if;
 perform cron.alter_job(job_row.jobid,active:=true);
end;
$$;

select app_private.prune_abuse_quota_usage(1) as expired_usage_rows_removed_during_check;
select json_build_object('job',jobname,'schedule',schedule,'database',database,
 'username',username,'active',active) as cleanup
 from cron.job where jobname='myrealhub-abuse-quota-cleanup';
commit;

