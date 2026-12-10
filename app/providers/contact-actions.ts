"use server";

import { revalidatePath } from "next/cache";
import { abuseFeedbackMessage } from "@/lib/abuse/feedback";
import { getCurrentProfile } from "@/lib/auth/session";
import { getDashboardPathForRole, hasProfileCapability } from "@/lib/auth/roles";
import { getSafeRedirectPath } from "@/lib/auth/redirects";
import { validateContactRequest, type ContactProviderFieldErrors } from "@/lib/contact-requests";
import {
  createInquirySubmission,
  isInquiryUuid,
  normalizeInquirySubmission,
  recoverInquirySubmission,
  type InquirySubmissionReceipt,
} from "@/lib/inquiries/submission";
import { getServerSupabaseClient } from "@/lib/supabase/server";

export type { ContactProviderFieldErrors } from "@/lib/contact-requests";

export type ContactProviderFormState = {
  status: "idle" | "success" | "error" | "unknown" | "conflict";
  message: string;
  fieldErrors: ContactProviderFieldErrors;
  submissionId?: string;
  receipt?: InquirySubmissionReceipt;
  conversationPath?: string;
};

export type ContactProviderRecoveryResult =
  | { status: "found"; state: ContactProviderFormState & { receipt: InquirySubmissionReceipt; conversationPath: string } }
  | { status: "not_found" }
  | { status: "error"; message: string };

function formString(form: FormData, name: string) {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
}

function savedState(
  receipt: InquirySubmissionReceipt,
  dashboardPath: string,
): ContactProviderFormState & { receipt: InquirySubmissionReceipt; conversationPath: string } {
  const emailMessage = receipt.emailDeliveryStatus === "pending"
    ? " Its email notification is queued."
    : receipt.emailDeliveryStatus === "failed"
      ? " Its email notification needs attention; you do not need to submit the inquiry again."
      : "";
  return {
    status: "success",
    message: "Your inquiry is saved." + emailMessage,
    fieldErrors: {},
    submissionId: receipt.submissionId,
    receipt,
    conversationPath: dashboardPath + "?inquiry=" + receipt.contactRequestId + "#inquiries",
  };
}

function refreshInquiryViews(returnPath: string) {
  const safePath = getSafeRedirectPath(returnPath) ?? "/search";
  try {
    revalidatePath(new URL(safePath, "https://myrealhub.local").pathname);
    revalidatePath("/dashboard");
    revalidatePath("/provider/dashboard");
  } catch {
    // Saving is already committed. Cache refresh cannot change that outcome.
    console.error("MyRealHub inquiry view refresh failed");
  }
}

export async function submitContactRequest(
  _previousState: ContactProviderFormState,
  formData: FormData,
): Promise<ContactProviderFormState> {
  const providerId = formString(formData, "providerId");
  const expectedUserId = formString(formData, "accountId");
  const submissionId = formString(formData, "submissionId");
  const failure = (status: "error" | "unknown" | "conflict", message: string): ContactProviderFormState => ({
    status, message, fieldErrors: {}, ...(isInquiryUuid(submissionId) ? { submissionId: submissionId.toLowerCase() } : {}),
  });
  if (!isInquiryUuid(providerId) || !isInquiryUuid(expectedUserId) || !isInquiryUuid(submissionId)) {
    return failure("error", "This inquiry could not be safely restored. Reload this page before sending.");
  }
  const values = normalizeInquirySubmission({
    name: formString(formData, "name"), email: formString(formData, "email"),
    phone: formString(formData, "phone"), subject: formString(formData, "subject"),
    message: formString(formData, "message"),
  });
  const fieldErrors = validateContactRequest(values);
  if (Object.values(fieldErrors).some(Boolean)) {
    return { status: "error", message: "Please fix the highlighted fields.", fieldErrors, submissionId: submissionId.toLowerCase() };
  }

  try {
    const profile = await getCurrentProfile();
    if (!profile || !hasProfileCapability(profile.role, "consume_services")) {
      return failure("error", "Log in with a customer or provider account to send an inquiry.");
    }
    // A stale tab must not submit under a different signed-in account. This is
    // an equality check only; the RPC still derives the actual sender from Auth.
    if (profile.id !== expectedUserId.toLowerCase()) {
      return failure("error", "Your account changed. Reload this page before sending an inquiry.");
    }
    const client = await getServerSupabaseClient();
    const result = await createInquirySubmission(client, { ...values, providerId, submissionId });
    if (result.status === "saved") {
      refreshInquiryViews(formString(formData, "returnPath"));
      return savedState(result.receipt, getDashboardPathForRole(profile.role));
    }
    if (result.status === "limited") return failure("error", abuseFeedbackMessage("inquiries",
      { kind: "limited", retryAfterSeconds: result.retryAfterSeconds }));
    if (result.status === "unavailable") return failure("error", abuseFeedbackMessage("inquiries", { kind: "unavailable" }));
    if (result.status === "conflict") {
      return failure("conflict", "This inquiry was already submitted with different details. Check the saved inquiry before starting another.");
    }
    if (result.status === "invalid") return failure("error", "Review the inquiry details before trying again.");
    if (result.status === "denied") {
      return failure("error", "This inquiry cannot be sent with the current account or provider. Refresh the page and check that the provider is accepting inquiries.");
    }
  } catch {
    // An interrupted response can follow a successful commit. Recovery uses the
    // same ID; neither an SMTP send nor a new intent is started here.
  }
  return failure("unknown", "We could not confirm whether your inquiry was saved. Check its status before trying again.");
}

export async function recoverContactRequest(input: {
  userId: string; providerId: string; submissionId: string;
}): Promise<ContactProviderRecoveryResult> {
  const unavailable = { status: "error" as const, message: "We could not check your inquiry. Keep this page open and check its status again." };
  if (!input || typeof input !== "object" || !isInquiryUuid(input.userId) ||
    !isInquiryUuid(input.providerId) || !isInquiryUuid(input.submissionId)) return unavailable;
  try {
    const profile = await getCurrentProfile();
    if (!profile || !hasProfileCapability(profile.role, "consume_services") || profile.id !== input.userId.toLowerCase()) {
      return { status: "error", message: "Your session changed. Log in with the original account and reload this page." };
    }
    const result = await recoverInquirySubmission(await getServerSupabaseClient(), input);
    if (result.status === "saved") return { status: "found", state: savedState(result.receipt, getDashboardPathForRole(profile.role)) };
    if (result.status === "not_found") return { status: "not_found" };
    return unavailable;
  } catch {
    return unavailable;
  }
}
