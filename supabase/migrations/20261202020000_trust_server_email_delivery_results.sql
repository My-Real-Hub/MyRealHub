begin;

-- The browser may create an inquiry, but cannot supply a completed delivery
-- result. Derive its delivery channel and initial state from current preferences.
-- Legacy clients may still supply pending/not_requested; those are normalized.
create function public.guard_contact_request_email_delivery()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare selected_method public.contact_delivery_method; notify_by_email boolean;
begin
  if current_user in ('postgres','service_role') then return new; end if;
  if tg_op = 'UPDATE' then
    if row(new.delivery_method,new.email_delivery_status,new.email_delivery_error,new.email_delivered_at)
      is distinct from row(old.delivery_method,old.email_delivery_status,old.email_delivery_error,old.email_delivered_at) then
      raise exception 'email_delivery_fields_server_only' using errcode='42501';
    end if;
    return new;
  end if;
  if new.email_delivery_status not in ('not_requested','pending')
    or new.email_delivery_error is not null or new.email_delivered_at is not null then
    raise exception 'email_delivery_fields_server_only' using errcode='42501';
  end if;
  select p.contact_delivery_method,p.new_message_email_enabled
    into selected_method,notify_by_email
  from public.provider_profiles p
  where p.id=new.provider_profile_id and p.status='active' and p.accept_new_inquiries;
  if not found then
    raise exception 'provider_not_available' using errcode='42501';
  end if;
  new.delivery_method:=selected_method;
  new.email_delivery_status:=case
    when selected_method='email' or notify_by_email then 'pending'::public.contact_email_delivery_status
    else 'not_requested'::public.contact_email_delivery_status end;
  return new;
end;
$$;

create trigger contact_requests_guard_email_delivery before insert or update
on public.contact_requests for each row execute function public.guard_contact_request_email_delivery();

-- The service role already has the necessary table privileges; this function
-- deliberately does not elevate its caller or accept a user identity.
create or replace function public.record_contact_request_email_delivery(
  target_contact_request_id uuid,
  target_email_delivery_status public.contact_email_delivery_status,
  target_email_delivery_error text default null
)
returns void language plpgsql security invoker set search_path = '' as $$
declare previous_status public.contact_email_delivery_status;
begin
  if current_user <> 'service_role' then
    raise exception 'trusted_email_delivery_required' using errcode='42501';
  end if;
  if target_email_delivery_status is null or target_email_delivery_status not in ('sent','failed') then
    raise exception 'invalid_email_delivery_status' using errcode='22023';
  end if;
  select r.email_delivery_status into previous_status
  from public.contact_requests r where r.id=target_contact_request_id for update;
  if not found then
    raise exception 'contact_request_not_found' using errcode='22023';
  end if;
  -- A repeated acknowledgement is read-only; a conflicting terminal result
  -- cannot silently overwrite a previous accepted result.
  if previous_status=target_email_delivery_status then return; end if;
  if previous_status in ('sent','failed') then
    raise exception 'email_delivery_already_recorded' using errcode='PT409';
  end if;
  if previous_status <> 'pending' then
    raise exception 'email_delivery_not_requested' using errcode='22023';
  end if;
  update public.contact_requests set
    email_delivery_status=target_email_delivery_status,
    -- SMTP errors may contain private recipients, headers or credentials.
    -- Never copy arbitrary transport diagnostics into participant-readable data.
    email_delivery_error=case when target_email_delivery_status='failed' then 'Email delivery failed.' else null end,
    email_delivered_at=case when target_email_delivery_status='sent' then pg_catalog.now() else null end
  where id=target_contact_request_id;
end;
$$;

alter function public.guard_contact_request_email_delivery() owner to postgres;
alter function public.record_contact_request_email_delivery(uuid,public.contact_email_delivery_status,text) owner to postgres;
revoke all on function public.guard_contact_request_email_delivery() from public,anon,authenticated,service_role;
revoke all on function public.record_contact_request_email_delivery(uuid,public.contact_email_delivery_status,text) from public,anon,authenticated,service_role;
grant execute on function public.record_contact_request_email_delivery(uuid,public.contact_email_delivery_status,text) to service_role;

comment on column public.contact_requests.email_delivered_at is
  'Time the trusted sending server recorded SMTP acceptance; does not prove inbox receipt.';

commit;
