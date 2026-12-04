"use server";

import { revalidatePath } from "next/cache";
import { getCurrentProfile } from "@/lib/auth/session";
import { hasProfileCapability } from "@/lib/auth/roles";
import { normalizeEmail } from "@/lib/auth/validation";
import { getSafeRedirectPath } from "@/lib/auth/redirects";
import {
  isContactDeliveryMethod,
  validateContactRequest,
  type ContactProviderFieldErrors,
} from "@/lib/contact-requests";
import { deliverProviderInquiryEmail } from "@/lib/email/inquiry-delivery";
import { isProviderProfileId } from "@/lib/providers/slug";
import { getServerSupabaseClient } from "@/lib/supabase/server";

export type { ContactProviderFieldErrors } from "@/lib/contact-requests";

export type ContactProviderFormState = {
  status: "idle" | "success" | "error";
  message: string;
  fieldErrors: ContactProviderFieldErrors;
};

function getFormString(formData: FormData, key: string) {
  const value = formData.get(key);

  return typeof value === "string" ? value.trim() : "";
}

function getSafeReturnPath(value: string) {
  return getSafeRedirectPath(value) ?? "/search";
}

function getRevalidationPath(returnPath: string) {
  try {
    return new URL(returnPath, "https://myrealhub.local").pathname;
  } catch {
    return "/search";
  }
}

function hasFieldErrors(errors: ContactProviderFieldErrors) {
  return Object.values(errors).some(Boolean);
}

type ActiveProvider = {
  id: string;
  user_id: string;
  business_name: string | null;
  display_name: string | null;
  email: string | null;
  accept_new_inquiries: boolean | null;
};

async function getActiveProvider(providerId: string) {
  const supabase = await getServerSupabaseClient();
  const { data } = await supabase
    .from("provider_profiles")
    .select(
      [
        "id",
        "user_id",
        "business_name",
        "display_name",
        "email",
        "accept_new_inquiries",
      ].join(","),
    )
    .eq("id", providerId)
    .eq("status", "active")
    .maybeSingle();

  return (data ?? null) as ActiveProvider | null;
}

function getProviderName(provider: ActiveProvider) {
  return (
    provider.business_name ??
    provider.display_name ??
    provider.email ??
    "this provider"
  );
}

export async function submitContactRequest(
  _previousState: ContactProviderFormState,
  formData: FormData,
): Promise<ContactProviderFormState> {
  const providerId = getFormString(formData, "providerId");
  const returnPath = getSafeReturnPath(getFormString(formData, "returnPath"));
  const values = {
    name: getFormString(formData, "name"),
    email: normalizeEmail(getFormString(formData, "email")),
    phone: getFormString(formData, "phone"),
    subject: getFormString(formData, "subject"),
    message: getFormString(formData, "message"),
  };
  const fieldErrors = validateContactRequest(values);

  if (hasFieldErrors(fieldErrors)) {
    return {
      status: "error",
      message: "Please fix the highlighted fields.",
      fieldErrors,
    };
  }

  if (!isProviderProfileId(providerId)) {
    return {
      status: "error",
      message: "This provider profile could not be found.",
      fieldErrors: {},
    };
  }

  const [activeProvider, currentProfile] = await Promise.all([
    getActiveProvider(providerId),
    getCurrentProfile(),
  ]);

  if (!currentProfile) {
    return {
      status: "error",
      message: "Log in or create an account to contact this provider.",
      fieldErrors: {},
    };
  }

  if (!activeProvider) {
    return {
      status: "error",
      message: "This provider is not accepting public contact requests.",
      fieldErrors: {},
    };
  }

  if (!activeProvider.accept_new_inquiries) {
    return {
      status: "error",
      message: "This provider is not accepting new inquiries right now.",
      fieldErrors: {},
    };
  }

  if (currentProfile?.id === activeProvider.user_id) {
    return {
      status: "error",
      message: "You cannot contact your own provider profile.",
      fieldErrors: {},
    };
  }

  if (
    currentProfile &&
    !hasProfileCapability(currentProfile.role, "consume_services")
  ) {
    return {
      status: "error",
      message: "This account cannot send provider contact requests.",
      fieldErrors: {},
    };
  }

  const supabase = await getServerSupabaseClient();
  const { data: contactRequest, error } = await supabase
    .from("contact_requests")
    .insert({
      provider_profile_id: providerId,
      sender_email: values.email,
      sender_name: values.name,
      sender_phone: values.phone || null,
      sender_user_id: currentProfile.id,
      subject: values.subject,
      message: values.message,
    })
    .select("id,delivery_method,email_delivery_status")
    .single();

  if (error) {
    return {
      status: "error",
      message: "We could not send your message. Please try again.",
      fieldErrors: {},
    };
  }

  if (!contactRequest || !isProviderProfileId(contactRequest.id)
    || !isContactDeliveryMethod(contactRequest.delivery_method)
    || !["pending", "not_requested"].includes(contactRequest.email_delivery_status)
    || (contactRequest.delivery_method === "email" && contactRequest.email_delivery_status !== "pending")) {
    return { status: "error", message: "Your inquiry was saved, but its delivery status could not be confirmed. Check your dashboard before sending again.", fieldErrors: {} };
  }
  const deliveryMethod = contactRequest.delivery_method;
  const emailResult = contactRequest.email_delivery_status === "pending"
    ? await deliverProviderInquiryEmail({
      requestId: contactRequest.id, providerId, deliveryMethod,
      providerName: getProviderName(activeProvider), senderEmail: values.email,
      senderName: values.name, senderPhone: values.phone || null,
      subject: values.subject, message: values.message,
    }) : null;

  revalidatePath(getRevalidationPath(returnPath));
  revalidatePath("/dashboard");
  revalidatePath("/provider/dashboard");

  if (emailResult === "failed" || emailResult === "unconfirmed") {
    return {
      status: deliveryMethod === "email" ? "error" : "success",
      message: emailResult === "unconfirmed"
        ? "Your inquiry was saved, but its email notification could not be confirmed. Check your dashboard before sending again."
        : "Your inquiry was saved, but the email notification could not be sent. You can view the inquiry in your dashboard.",
      fieldErrors: {},
    };
  }

  return {
    status: "success",
    message:
      deliveryMethod === "email"
        ? "Thanks. Your message was securely relayed to this provider."
        : "Thanks. Your message has been sent to this provider.",
    fieldErrors: {},
  };
}
