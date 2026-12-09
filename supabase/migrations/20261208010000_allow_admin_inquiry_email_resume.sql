begin;

-- Explicit administrator resume, with the same canonical role and revision
-- checks as Pause. This migration never changes the current delivery state.
create function public.resume_inquiry_email_dispatch(target_expected_revision bigint)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_inquiry_email_administrator();
 control app_private.inquiry_email_dispatch_control;
begin
 select * into strict control from app_private.inquiry_email_dispatch_control where singleton for update;
 if target_expected_revision is null or target_expected_revision<>control.revision or control.enabled then
  raise exception 'inquiry_dispatch_changed' using errcode='PT409';
 end if;
 -- Requires the recorded insertion contract, a valid private signing key and
 -- the named scheduler. Control + Cron update atomically, or both roll back.
 perform app_private.set_inquiry_email_dispatch_enabled(true);
 return pg_catalog.jsonb_build_object('enabled',true,'revision',(control.revision+1)::text);
end;
$$;

alter function public.resume_inquiry_email_dispatch(bigint) owner to postgres;
revoke all on function public.resume_inquiry_email_dispatch(bigint) from public,anon,authenticated,service_role;
grant execute on function public.resume_inquiry_email_dispatch(bigint) to authenticated;
commit;
