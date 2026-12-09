import "server-only";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { isInquiryUuid } from "@/lib/inquiries/submission";
import {
  InquiryEmailPreparationError,
  prepareInquiryEmail,
  sendPreparedInquiryEmail,
  validatePreparedInquiryEmail,
  type InquiryEmailJob,
  type InquirySmtpResult,
} from "./inquiry-worker-smtp";

export type InquiryWorkerClient = {
  rpc(name: string, args: Record<string, unknown>): {
    abortSignal(signal: AbortSignal): PromiseLike<{ data: unknown; error: unknown }>;
  };
};
export type InquiryWorkerResult = { status: "idle" | "replayed" | "processed" | "unavailable" };
const isObject = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

function isJob(value: unknown): value is InquiryEmailJob {
  if (!isObject(value)) return false;
  return ["id", "contact_request_id", "idempotency_key", "lease_token"].every(key => isInquiryUuid(value[key])) &&
    (value.notification_kind === "relay" || value.notification_kind === "inbox_alert") &&
    typeof value.recipient_email === "string" && typeof value.lease_expires_at === "string" &&
    Number.isFinite(Date.parse(value.lease_expires_at)) && Number.isInteger(value.attempt_count) &&
    Number(value.attempt_count) >= 0 && Number(value.attempt_count) < 6 && isObject(value.message_snapshot);
}

// One bounded job per invocation. Waiting/retry decisions live in Postgres, not
// process memory or detached promises. Caller-controlled job/recipient data is
// never accepted by the HTTP endpoint.
export async function runInquiryEmailWorker(
  dispatch: { nonce: string; signedAt: string },
  secret: string,
  client: InquiryWorkerClient | null = getSupabaseAdminClient(),
): Promise<InquiryWorkerResult> {
  if (!client) return { status: "unavailable" };
  async function rpc(name: string, args: Record<string, unknown>) {
    const result = await client!.rpc(name, args).abortSignal(AbortSignal.timeout(7_000));
    if (result.error) throw new Error("Inquiry worker database operation failed");
    return result.data;
  }
  try {
    const claimed = await rpc("claim_inquiry_email_job", {
      target_nonce: dispatch.nonce, target_signed_at: dispatch.signedAt,
    });
    if (!isObject(claimed)) throw new Error("Invalid claim");
    if (claimed.status === "idle" || claimed.status === "replayed") return { status: claimed.status };
    if (claimed.status === "handled") return { status: "processed" };
    if (claimed.status !== "claimed" || !isJob(claimed.job)) throw new Error("Invalid claimed job");
    const job = claimed.job;
    const lease = { target_job_id: job.id, target_lease_token: job.lease_token };
    try {
      if (job.delivery_payload === null) {
        const generated = await prepareInquiryEmail(job, secret);
        job.delivery_payload = await rpc("prepare_inquiry_email_job", { ...lease, target_payload: generated });
      }
      validatePreparedInquiryEmail(job.delivery_payload, job, secret);
    } catch (error) {
      // Unknown database responses may follow a commit. Leave the lease for
      // recovery, rather than replacing an immutable payload or inventing a send.
      if (!(error instanceof InquiryEmailPreparationError)) throw error;
      await rpc("pause_inquiry_email_job", { ...lease, target_error_code: error.code });
      return { status: "processed" };
    }
    if (Date.parse(job.lease_expires_at) - Date.now() < 30_000) throw new Error("Insufficient lease");
    const started = await rpc("start_inquiry_email_attempt", lease);
    if (!isObject(started)) throw new Error("Invalid attempt");
    if (started.status === "handled") return { status: "processed" };
    if (started.status !== "send" || !isInquiryUuid(started.attempt_id) ||
      typeof started.lease_expires_at !== "string" || Date.parse(started.lease_expires_at) - Date.now() < 25_000) {
      throw new Error("Invalid send permit");
    }
    let outcome: InquirySmtpResult;
    try {
      const payload = validatePreparedInquiryEmail(started.payload, job, secret);
      outcome = await sendPreparedInquiryEmail(payload, job, secret);
    } catch (error) {
      outcome = error instanceof InquiryEmailPreparationError
        ? { outcome: "permanent_failure", errorCode: error.code }
        : { outcome: "unknown", errorCode: "smtp_outcome_unknown" };
    }
    const finished = await rpc("finish_inquiry_email_attempt", {
      ...lease, target_attempt_id: started.attempt_id, target_outcome: outcome.outcome,
      target_error_code: outcome.errorCode,
      target_retry_after_seconds: "retryAfterSeconds" in outcome ? outcome.retryAfterSeconds ?? null : null,
    });
    if (!isObject(finished) || !["recorded", "already_recorded"].includes(String(finished.status))) {
      throw new Error("Unconfirmed attempt result");
    }
    return { status: "processed" };
  } catch {
    // Transport/SQL diagnostics may include private recipients and credentials.
    console.error("MyRealHub inquiry worker operation failed");
    return { status: "unavailable" };
  }
}
