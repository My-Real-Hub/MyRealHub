"use server";

import { revalidatePath } from "next/cache";
import { abuseFeedbackMessage, readAbuseFeedback } from "@/lib/abuse/feedback";
import { isInquiryUuid } from "@/lib/inquiries/submission";
import { getCurrentProfile } from "@/lib/auth/session";
import {
  validateFeedbackValues,
  normalizeFeedbackPageUrl,
  type FeedbackFormFieldErrors,
  type PlatformFeedbackType,
} from "@/lib/feedback";
import { getServerSupabaseClient } from "@/lib/supabase/server";

export type { FeedbackFormFieldErrors } from "@/lib/feedback";

export type FeedbackFormState = {
  status: "idle" | "success" | "error";
  message: string;
  fieldErrors: FeedbackFormFieldErrors;
  writeOutcome?: "saved" | "not_saved" | "unknown";
  feedbackId?: string;
};

function getFormString(formData: FormData, key: string) {
  const value = formData.get(key);

  return typeof value === "string" ? value.trim() : "";
}

function getBaseErrorState(message: string): FeedbackFormState {
  return {
    status: "error",
    message,
    fieldErrors: {},
    writeOutcome: "not_saved",
  };
}

function hasFieldErrors(fieldErrors: FeedbackFormFieldErrors) {
  return Object.values(fieldErrors).some(Boolean);
}

export async function submitPlatformFeedback(
  _previousState: FeedbackFormState,
  formData: FormData,
): Promise<FeedbackFormState> {
  const profile = await getCurrentProfile();

  if (!profile) {
    return getBaseErrorState("Log in to send feedback.");
  }

  const operationId = getFormString(formData, "operationId");
  if (!isInquiryUuid(operationId) || getFormString(formData, "accountId") !== profile.id) {
    return getBaseErrorState("Your account changed. Reload and log in before sending feedback.");
  }
  const type = getFormString(formData, "type");
  const title = getFormString(formData, "title");
  const description = getFormString(formData, "description");
  const pageUrlValue = formData.get("currentPageUrl");
  const currentPageUrl = typeof pageUrlValue === "string" ? pageUrlValue : "";
  const screenshotPath = getFormString(formData, "screenshotPath");
  const fieldErrors = validateFeedbackValues({
    accountId: profile.id,
    currentPageUrl,
    description,
    screenshotPath,
    title,
    type,
  });

  if (hasFieldErrors(fieldErrors)) {
    return {
      status: "error",
      message: "Please fix the highlighted fields.",
      fieldErrors,
      writeOutcome: "not_saved",
    };
  }

  try {
    const supabase = await getServerSupabaseClient();
    const { data, error } = await supabase.rpc("submit_platform_feedback_once", {
      target_operation_id: operationId,
      target_current_page_url: normalizeFeedbackPageUrl(currentPageUrl), target_description: description,
      target_screenshot_path: screenshotPath || null, target_title: title, target_type: type as PlatformFeedbackType,
    });
    if (error) {
      const feedback = readAbuseFeedback(error);
      if (feedback) return { ...getBaseErrorState(abuseFeedbackMessage("feedback submissions", feedback)),
        writeOutcome: feedback.kind === "limited" ? "not_saved" : "unknown" };
      if (["22000","22023","23514","42501"].includes(error.code)) return getBaseErrorState("Your feedback could not be submitted. Review your details and try again.");
      return { ...getBaseErrorState("The result could not be confirmed. Retry the same feedback to safely check it."), writeOutcome: "unknown" };
    }
    if (!data || data.operation_id !== operationId || !isInquiryUuid(data.id) || typeof data.replayed !== "boolean") {
      return { ...getBaseErrorState("The result could not be confirmed. Retry the same feedback to safely check it."), writeOutcome: "unknown" };
    }
    try {
      revalidatePath("/admin/dashboard");
      revalidatePath("/feedback/history");
    } catch { /* The feedback is already committed. */ }
    return {
      status: "success",
      message: data.replayed
        ? "This feedback was already sent. You can view it in My feedback."
        : "Thanks — your feedback has been sent to the MyRealHub admin team.",
      fieldErrors: {}, writeOutcome: "saved", feedbackId: data.id,
    };
  } catch {
    return { ...getBaseErrorState("The result could not be confirmed. Retry the same feedback to safely check it."), writeOutcome: "unknown" };
  }
}

export async function recoverPlatformFeedback(accountId: string, operationId: string): Promise<"saved" | "not_found" | "unknown"> {
  try {
    const profile = await getCurrentProfile();
    if (!profile || profile.id !== accountId || !isInquiryUuid(operationId)) return "unknown";
    const supabase = await getServerSupabaseClient();
    const { data, error } = await supabase.rpc("get_feedback_submission_receipt", { target_operation_id: operationId });
    if (error) return "unknown";
    if (data === null) return "not_found";
    return data.operation_id === operationId && isInquiryUuid(data.id) && data.replayed === true ? "saved" : "unknown";
  } catch { return "unknown"; }
}
