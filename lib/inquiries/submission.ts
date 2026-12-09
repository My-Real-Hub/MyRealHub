import { readAbuseFeedback } from "@/lib/abuse/feedback";
import {
  isContactDeliveryMethod,
  CONTACT_EMAIL_DELIVERY_STATUSES,
  type ContactDeliveryMethod,
  type ContactEmailDeliveryStatus,
} from "@/lib/contact-requests";

export type InquirySubmissionFields = {
  name: string;
  email: string;
  phone: string;
  subject: string;
  message: string;
};

export type InquirySubmissionReceipt = {
  contactRequestId: string;
  providerId: string;
  submissionId: string;
  createdAt: string;
  deliveryMethod: ContactDeliveryMethod;
  emailDeliveryStatus: ContactEmailDeliveryStatus;
  created: boolean;
};

// Always use a user-bound client. No service credential, destination resolution,
// SMTP delivery or delivery acknowledgement belongs in this submission API.
export type InquiryRpcClient = {
  rpc(
    name: string,
    args: Record<string, unknown>,
  ): PromiseLike<{ data: unknown; error: { code?: string; details?: string | null } | null }>;
};

export function isInquiryUuid(value: unknown): value is string {
  return typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

export function normalizeInquirySubmission(fields: InquirySubmissionFields): InquirySubmissionFields {
  const text = (value: string) => value.replace(/\r\n?/g, "\n").trim();
  return {
    name: text(fields.name),
    email: text(fields.email).toLowerCase(),
    phone: text(fields.phone),
    subject: text(fields.subject),
    message: text(fields.message),
  };
}

export function parseInquirySubmissionReceipt(value: unknown): InquirySubmissionReceipt | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  if (!isInquiryUuid(row.contact_request_id) || !isInquiryUuid(row.provider_profile_id) ||
    !isInquiryUuid(row.submission_id) || typeof row.created_at !== "string" ||
    !Number.isFinite(Date.parse(row.created_at)) || !isContactDeliveryMethod(row.delivery_method) ||
    !CONTACT_EMAIL_DELIVERY_STATUSES.includes(row.email_delivery_status as ContactEmailDeliveryStatus) ||
    typeof row.created !== "boolean") return null;

  // Copy the receipt whitelist; never forward additional database fields.
  return {
    contactRequestId: row.contact_request_id.toLowerCase(),
    providerId: row.provider_profile_id.toLowerCase(),
    submissionId: row.submission_id.toLowerCase(),
    createdAt: row.created_at,
    deliveryMethod: row.delivery_method,
    emailDeliveryStatus: row.email_delivery_status as ContactEmailDeliveryStatus,
    created: row.created,
  };
}

type Saved = { status: "saved"; receipt: InquirySubmissionReceipt };
export type InquirySubmissionResult = Saved | {
  status: "conflict" | "invalid" | "denied" | "unknown" | "unavailable";
} | { status: "limited"; retryAfterSeconds: number | null };
export type InquiryRecoveryResult = Saved | { status: "not_found" | "denied" | "unknown" };

export async function createInquirySubmission(
  client: InquiryRpcClient,
  input: InquirySubmissionFields & { submissionId: string; providerId: string },
): Promise<InquirySubmissionResult> {
  if (!isInquiryUuid(input.submissionId) || !isInquiryUuid(input.providerId)) {
    return { status: "invalid" };
  }
  const fields = normalizeInquirySubmission(input);
  try {
    const { data, error } = await client.rpc("create_inquiry_submission", {
      target_submission_id: input.submissionId.toLowerCase(),
      target_provider_profile_id: input.providerId.toLowerCase(),
      target_sender_name: fields.name,
      target_sender_email: fields.email,
      target_sender_phone: fields.phone || null,
      target_subject: fields.subject,
      target_message: fields.message,
    });
    if (error) {
      const abuse = readAbuseFeedback(error);
      if (abuse?.kind === "limited") return { status: "limited", retryAfterSeconds: abuse.retryAfterSeconds };
      if (abuse?.kind === "unavailable") return { status: "unavailable" };
      if (error.code === "PT409") return { status: "conflict" };
      if (error.code === "22023") return { status: "invalid" };
      if (error.code === "42501") return { status: "denied" };
      return { status: "unknown" };
    }
    const receipt = parseInquirySubmissionReceipt(data);
    if (!receipt || receipt.submissionId !== input.submissionId.toLowerCase() ||
      receipt.providerId !== input.providerId.toLowerCase()) return { status: "unknown" };
    return { status: "saved", receipt };
  } catch {
    // The database may already have committed. Keep the same intent and recover;
    // never turn an ambiguous transport response into a fresh submission ID.
    return { status: "unknown" };
  }
}

export async function recoverInquirySubmission(
  client: InquiryRpcClient,
  scope: { submissionId: string; providerId: string },
): Promise<InquiryRecoveryResult> {
  if (!isInquiryUuid(scope.submissionId) || !isInquiryUuid(scope.providerId)) {
    return { status: "unknown" };
  }
  try {
    const { data, error } = await client.rpc("get_inquiry_submission_receipt", {
      target_submission_id: scope.submissionId.toLowerCase(),
    });
    if (error) return { status: error.code === "42501" ? "denied" : "unknown" };
    // Not found is a point-in-time lookup, not permission to rotate the key.
    if (data === null) return { status: "not_found" };
    const receipt = parseInquirySubmissionReceipt(data);
    if (!receipt || receipt.submissionId !== scope.submissionId.toLowerCase() ||
      receipt.providerId !== scope.providerId.toLowerCase()) return { status: "unknown" };
    return { status: "saved", receipt };
  } catch {
    return { status: "unknown" };
  }
}
