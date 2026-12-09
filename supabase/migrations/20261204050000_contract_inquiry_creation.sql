-- DEFERRED R6 CONTRACT: copy unchanged into supabase/migrations and apply through
-- the migration CLI ONLY AFTER the outbox application is deployed and verified.
-- This file is deliberately outside migrations during the expansion checkpoint.
-- Pause dispatch before rollback; never restore ordinary INSERT permissions.
begin;
revoke insert on table public.contact_requests from public,anon,authenticated;
do $$
declare column_name text;
begin
 for column_name in select attname from pg_catalog.pg_attribute
  where attrelid='public.contact_requests'::regclass and attnum>0 and not attisdropped
 loop
  execute pg_catalog.format('revoke insert (%I) on public.contact_requests from public,anon,authenticated',column_name);
 end loop;
end;
$$;
select app_private.record_inquiry_email_contract();
commit;
