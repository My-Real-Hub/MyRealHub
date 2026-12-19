"use server";

import { revalidatePath } from "next/cache";
import { administratorVerified, getCurrentProfile } from "@/lib/auth/session";
import { getInquiryWorkerSecret } from "@/lib/email/inquiry-worker-signature";
import { emailOperationError, type EmailOperationFormState } from "@/lib/inquiries/email-operations";
import { getServerSupabaseClient } from "@/lib/supabase/server";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const revision = /^[1-9][0-9]{0,18}$/;
function field(form: FormData, name: string) {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
}
function validRevision(value: string) {
  return revision.test(value) && BigInt(value) <= BigInt("9223372036854775807");
}
function invalidForm(): EmailOperationFormState {
  return { status: "error", message: "Refresh this page to review the current delivery before continuing.", refreshRequired: true };
}
async function administratorMatches(form: FormData) {
  const profile = await getCurrentProfile();
  return profile?.role === "admin" && profile.id === field(form, "administratorId")
    && await administratorVerified();
}
export async function recoverInquiryEmail(
  _previous: EmailOperationFormState, form: FormData,
): Promise<EmailOperationFormState> {
  if (!await administratorMatches(form)) return emailOperationError("42501", undefined);
  const requestId = field(form, "requestId");
  const jobId = field(form, "jobId");
  const expectedRevision = field(form, "expectedRevision");
  const updatedAt = field(form, "expectedRequestUpdatedAt");
  const operationId = field(form, "operationId");
  if (!uuid.test(requestId) || !uuid.test(operationId) ||
    (jobId ? !uuid.test(jobId) || !validRevision(expectedRevision) :
      expectedRevision !== "" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|[+-]\d\d:\d\d)$/.test(updatedAt) || !Number.isFinite(Date.parse(updatedAt)))) {
    return invalidForm();
  }
  const resolution = field(form, "confirmedNotDelivered") === "on" ? "confirmed_not_delivered" : "definite_failure";
  try {
    const supabase = await getServerSupabaseClient();
    const { data, error } = await supabase.rpc("recover_inquiry_email_notification", {
      target_request_id: requestId, target_expected_job_id: jobId || null,
      target_expected_revision: expectedRevision || null,
      target_expected_request_updated_at: jobId ? null : updatedAt,
      target_operation_id: operationId, target_resolution: resolution,
    });
    if (error) return emailOperationError(error.code, error.message);
    if (!data || data.request_id !== requestId || !uuid.test(data.job_id ?? "")) return emailOperationError(undefined, undefined);
    revalidatePath("/admin/dashboard/email");
    return { status: "success", message: "Notification queued for this inquiry. Its earlier delivery history has been kept." };
  } catch {
    return emailOperationError(undefined, undefined);
  }
}
export async function pauseInquiryEmailDispatch(
  _previous: EmailOperationFormState, form: FormData,
): Promise<EmailOperationFormState> {
  if (!await administratorMatches(form)) return emailOperationError("42501", undefined);
  const expectedRevision = field(form, "expectedRevision");
  if (!validRevision(expectedRevision)) return invalidForm();
  try {
    const supabase = await getServerSupabaseClient();
    const { data, error } = await supabase.rpc("pause_inquiry_email_dispatch", { target_expected_revision: expectedRevision });
    if (error) return emailOperationError(error.code, error.message);
    if (!data || data.enabled !== false) return emailOperationError(undefined, undefined);
    revalidatePath("/admin/dashboard/email");
    return { status: "success", message: "Scheduled delivery is paused. A message already sending may still finish." };
  } catch {
    return emailOperationError(undefined, undefined);
  }
}

export async function resumeInquiryEmailDispatch(
  _previous: EmailOperationFormState, form: FormData,
): Promise<EmailOperationFormState> {
  if (!await administratorMatches(form)) return emailOperationError("42501", undefined);
  const expectedRevision = field(form, "expectedRevision");
  if (!validRevision(expectedRevision)) return invalidForm();
  if (!getInquiryWorkerSecret()) return {
    status: "error",
    message: "Configure and deploy the email worker before resuming scheduled delivery.",
    refreshRequired: true,
  };
  try {
    const supabase = await getServerSupabaseClient();
    const { data, error } = await supabase.rpc("resume_inquiry_email_dispatch", { target_expected_revision: expectedRevision });
    if (error) return emailOperationError(error.code, error.message);
    if (!data || data.enabled !== true) return emailOperationError(undefined, undefined);
    revalidatePath("/admin/dashboard/email");
    return { status: "success", message: "Scheduled delivery resumed. Waiting notifications will be processed on the next scheduled run." };
  } catch {
    return emailOperationError(undefined, undefined);
  }
}
