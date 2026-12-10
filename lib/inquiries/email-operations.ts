export const emailOperationFilters = ["needs_attention", "active", "all", "sent", "legacy"] as const;
export type EmailOperationFilter = typeof emailOperationFilters[number];
export function isEmailOperationFilter(value: unknown): value is EmailOperationFilter {
  return typeof value === "string" && emailOperationFilters.some(item => item === value);
}
export const emailOperationFilterLabels: Record<EmailOperationFilter, string> = {
  needs_attention: "Needs attention", active: "In progress", all: "All queued", sent: "Accepted", legacy: "Earlier inquiries",
};
export type EmailOperationFormState = {
  status: "idle" | "success" | "error";
  message: string;
  refreshRequired?: boolean;
};
export const idleEmailOperationState: EmailOperationFormState = { status: "idle", message: "" };
export type EmailOperationJob = {
  request_id: string;
  job_id: string | null;
  revision: string | null;
  generation: number;
  state: string;
  provider_id: string;
  provider_name: string;
  created_at: string;
  updated_at: string;
  attempt_count: number;
  last_error_code: string | null;
  next_attempt_at: string | null;
  needs_confirmation: boolean;
  blocked_reason: string | null;
  prior_generations: number;
  attempts: {
    attempt_number: number; outcome: string; error_code: string | null;
    started_at: string; finished_at: string | null; generation: number;
  }[];
};
export type EmailOperations = {
  health: {
    needs_attention: number; ready: number; processing: number; retry_wait: number;
    sent: number; cancelled: number; stale_due: number; oldest_due_at: string | null;
    legacy: number; orphaned_keyed: number;
  };
  jobs: EmailOperationJob[];
  total: number; page: number; page_size: number;
  dispatch: {
    enabled: boolean; revision: string; signing_key_configured: boolean; contract_ready: boolean;
    last_tick_at: string | null; last_tick_outcome: string | null;
    last_enqueue_at: string | null; last_error_code: string | null; last_worker_seen_at: string | null;
    scheduler: { active: boolean; schedule: string; last_status: string | null } | null;
    last_request: {
      enqueued_at: string; response_at: string | null; http_status: number | null;
      worker_seen_at: string | null; error_code: string | null;
    } | null;
  };
};

const labels: Record<string, string> = {
  ready: "Waiting", processing: "Sending", retry_wait: "Retry scheduled",
  needs_attention: "Needs attention", sent: "Accepted by email provider", cancelled: "Stopped",
  legacy_review: "Earlier delivery needs review", started: "Started", accepted: "Accepted",
  temporary_failure: "Temporary failure", permanent_failure: "Permanent failure", unknown: "Outcome unknown",
  smtp_temporary_rejection: "Email provider temporarily rejected the message.",
  smtp_temporary_failure: "Email provider temporarily rejected the message.",
  smtp_permanent_rejection: "Email provider rejected the message.",
  smtp_authentication_failed: "Email service credentials need review.",
  smtp_connection_unknown: "The connection ended without a confirmed delivery result.",
  smtp_outcome_unknown: "The connection ended without a confirmed delivery result.",
  worker_interrupted: "The worker stopped before it recorded a result.",
  attempt_limit_reached: "Automatic retry limit reached.",
  retry_window_expired: "The safe automatic retry window has ended.",
  idempotency_window_expired: "The safe automatic retry window has ended.",
  retry_outside_safe_window: "The next retry would fall outside the safe window.",
  recipient_changed: "The provider's notification destination has changed.",
  notification_destination_changed: "The provider's notification destination has changed.",
  recipient_unavailable: "The provider needs a valid private notification address.",
  provider_owner_unavailable: "The provider account is unavailable for delivery.",
  provider_owner_changed: "The listing's owner has changed. Recovery is blocked.",
  notification_disabled: "The provider has disabled these optional alerts.",
  notification_quota_wait: "Waiting for the next email-sending allowance.",
  notification_disabled_uncertain: "Optional alerts are disabled, but an earlier send has an uncertain outcome.",
  provider_notifications_disabled: "The provider has disabled these optional alerts.",
  transport_binding_changed: "The email service configuration changed. Review the earlier attempt.",
  sender_configuration_changed: "The email service configuration changed. Review the earlier attempt.",
  payload_invalid: "The prepared message needs review.",
  smtp_not_configured: "Email service settings are incomplete.",
  worker_configuration_invalid: "Email service settings are incomplete.",
  delivery_state_inconsistent: "The inquiry's delivery state needs review.",
  legacy_outcome_unconfirmed: "Earlier delivery did not record a reliable outcome.",
  legacy_delivery_not_quiescent: "Recovery is available after rollout is complete and earlier sends have settled.",
  already_accepted: "A successful delivery result already exists.",
  notification_cancelled: "This notification has been stopped.",
  delivery_in_progress: "Delivery is waiting or in progress.",
  job_unavailable: "This notification is unavailable.",
  inquiry_email_contract_incomplete: "The rollout's database protection step is incomplete.",
  worker_signing_key_missing: "The worker signing key is not configured.",
  inquiry_email_scheduler_missing: "The delivery schedule is missing. Deployment setup needs review.",
  dispatch_enqueue_failed: "The database could not schedule a worker request.",
  dispatch_transport_failed: "The worker request failed to connect or timed out.",
  dispatch_http_failed: "The worker endpoint returned an error.",
  dispatch_response_missing: "No worker HTTP response was recorded.",
  worker_not_observed: "The HTTP request completed without a recorded worker invocation.",
  disabled: "Paused", idle: "No due work", enqueued: "Worker requested",
  blocked: "Blocked", failed: "Failed", inflight: "Request in progress", busy: "Another dispatch is running",
};
// Unknown diagnostic codes are deliberately not echoed into rendered errors.
export function emailOperationLabel(code: string | null) {
  return code ? labels[code] ?? "Delivery needs review." : "—";
}
export function emailOperationError(code: string | undefined, detail: string | undefined): EmailOperationFormState {
  if (code === "PT409") return {
    status: "error", message: "This delivery changed after you opened the page. Refresh and review its latest status.",
    refreshRequired: true,
  };
  if (code === "42501" && detail === "inquiry_email_contract_incomplete") return {
    status: "error", message: labels.inquiry_email_contract_incomplete, refreshRequired: true,
  };
  if (code === "42501") return {
    status: "error", message: "Administrator access is required. Sign in again and refresh this page.", refreshRequired: true,
  };
  if (code === "22023" && detail === "inquiry_delivery_review_required") return {
    status: "error", message: "Check the email provider and confirm that the earlier notification was not delivered.",
  };
  if (code === "22023" && detail && Object.hasOwn(labels, detail)) return {
    status: "error", message: labels[detail], refreshRequired: true,
  };
  return {
    status: "error",
    message: "The result could not be confirmed. Refresh to check the latest status before trying again.",
    refreshRequired: true,
  };
}
