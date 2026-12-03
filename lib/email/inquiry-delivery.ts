import "server-only";

import { normalizeEmail, validateEmail } from "@/lib/auth/validation";
import type { ContactDeliveryMethod } from "@/lib/contact-requests";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import {
  getProviderConversationUrl,
  sendProviderInquiryNotificationEmail,
  sendProviderInquiryRelayEmail,
} from "./provider-inquiries";

type InquiryEmailInput = {
  requestId: string;
  providerId: string;
  deliveryMethod: ContactDeliveryMethod;
  providerName: string;
  senderEmail: string;
  senderName: string;
  senderPhone: string | null;
  subject: string;
  message: string;
};

export type InquiryEmailResult = "sent" | "failed" | "unconfirmed";

// This helper is not a public Server Action. Call it only after the caller's
// inquiry INSERT succeeds through RLS; recipients and results stay server-side.
export async function deliverProviderInquiryEmail(input: InquiryEmailInput): Promise<InquiryEmailResult> {
  const admin = getSupabaseAdminClient();
  if (!admin) return "unconfirmed";

  async function record(status: "sent" | "failed"): Promise<InquiryEmailResult> {
    try {
      const result = await admin!.rpc("record_contact_request_email_delivery", {
        target_contact_request_id: input.requestId,
        target_email_delivery_status: status,
        target_email_delivery_error: status === "failed" ? "Email delivery failed." : null,
      });
      if (!result.error) return status;
    } catch {
      // The query error can contain private data. Log the operation only.
    }
    console.error("MyRealHub inquiry email acknowledgement failed");
    return "unconfirmed";
  }

  let sent = false;
  try {
    const { data, error } = await admin
      .from("provider_notification_preferences")
      .select("notification_email")
      .eq("provider_profile_id", input.providerId)
      .maybeSingle();
    const recipientEmail = normalizeEmail(data?.notification_email ?? "");
    if (error || validateEmail(recipientEmail)) {
      console.error("MyRealHub inquiry email recipient unavailable");
    } else {
      const emailInput = {
        recipientEmail, conversationUrl: getProviderConversationUrl(input.requestId),
        providerName: input.providerName, senderEmail: input.senderEmail,
        senderName: input.senderName, senderPhone: input.senderPhone,
        subject: input.subject, message: input.message,
      };
      const result = input.deliveryMethod === "email"
        ? await sendProviderInquiryRelayEmail(emailInput)
        : await sendProviderInquiryNotificationEmail(emailInput);
      sent = result.ok;
    }
  } catch {
    console.error("MyRealHub inquiry email could not be sent");
  }
  return record(sent ? "sent" : "failed");
}
