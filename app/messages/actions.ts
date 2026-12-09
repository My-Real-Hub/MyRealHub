"use server";

import { revalidatePath } from "next/cache";
import { abuseFeedbackMessage, readAbuseFeedback } from "@/lib/abuse/feedback";
import { isInquiryUuid } from "@/lib/inquiries/submission";
import { parseConversationWriteReceipt, type ConversationWriteReceipt, type ConversationWriteKind } from "@/lib/messages/write-intent";
import { getCurrentProfile } from "@/lib/auth/session";
import { hasProfileCapability } from "@/lib/auth/roles";
import {
  isConversationActionInput,
  isConversationStatusUpdate,
  validateConversationMessageBody,
} from "@/lib/messages-validation";
import {
  getConversationMessages,
  getConversationPatch,
  getConversationRequestIds,
  type ConversationMode,
  type ConversationPatch,
  type ConversationMessage,
} from "@/lib/messages";
import { getServerSupabaseClient } from "@/lib/supabase/server";

type ConversationActionResult = {
  status: "success" | "error";
  message: string;
  messages?: ConversationMessage[];
  patch?: ConversationPatch;
  writeOutcome?: "saved" | "not_saved" | "unknown" | "conflict";
  operationId?: string;
  readWarning?: string;
};

type ConversationActionInput = {
  conversationId: string;
  mode: ConversationMode;
};

type SendConversationMessageInput = ConversationActionInput & {
  body: string;
  accountId: string;
  operationId: string;
};

type UpdateConversationStatusInput = ConversationActionInput & {
  note?: string;
  accountId: string;
  operationId: string;
  status: "rejected" | "archived";
};

async function getMessagingProfile() {
  const profile = await getCurrentProfile();

  if (
    !profile ||
    (!hasProfileCapability(profile.role, "consume_services") &&
      !hasProfileCapability(profile.role, "manage_provider_profile"))
  ) {
    return null;
  }

  return profile;
}

function revalidateMessageSurfaces() {
  revalidatePath("/dashboard");
  revalidatePath("/provider/dashboard");
}

function getGenericMessageError(action: "load" | "read" | "send" | "status") {
  switch (action) {
    case "load":
      return "We could not load that conversation. Please try again.";
    case "read":
      return "We could not update the read status. Please try again.";
    case "send":
      return "We could not send your message. Please try again.";
    case "status":
      return "We could not update that conversation. Please try again.";
  }
}

export async function openConversation(
  input: ConversationActionInput,
): Promise<ConversationActionResult> {
  if (!isConversationActionInput(input)) {
    return {
      status: "error",
      message: getGenericMessageError("load"),
    };
  }

  const profile = await getMessagingProfile();

  if (!profile) {
    return {
      status: "error",
      message: "Sign in to view your conversations.",
    };
  }

  const supabase = await getServerSupabaseClient();
  const requestIds = await getConversationRequestIds({
    conversationId: input.conversationId,
    mode: input.mode,
  });

  if (requestIds.length === 0) {
    return {
      status: "error",
      message: getGenericMessageError("load"),
    };
  }

  const markReadResults = await Promise.all(
    requestIds.map((requestId) =>
      supabase.rpc("mark_contact_request_conversation_read", {
        target_contact_request_id: requestId,
      }),
    ),
  );

  const markReadError = markReadResults.find(result => result.error)?.error;
  const readFeedback = readAbuseFeedback(markReadError);
  if (markReadError && !readFeedback) {
    return {
      status: "error",
      message: getGenericMessageError("read"),
    };
  }

  const [messages, patch] = await Promise.all([
    getConversationMessages(input.conversationId, profile.id, input.mode),
    getConversationPatch({
      conversationId: input.conversationId,
      mode: input.mode,
      viewerId: profile.id,
    }),
  ]);

  if (!patch) {
    return {
      status: "error",
      message: getGenericMessageError("load"),
    };
  }

  revalidateMessageSurfaces();

  return {
    status: "success",
    message: "Conversation loaded.",
    ...(readFeedback ? { readWarning: "Messages are available, but read status could not be updated. " + abuseFeedbackMessage("conversation updates", readFeedback) } : {}),
    messages,
    patch,
  };
}

function writeFailure(error: unknown, feature: "messages" | "conversation updates"): ConversationActionResult {
  const feedback = readAbuseFeedback(error);
  if (feedback) return { status: "error", message: abuseFeedbackMessage(feature, feedback),
    writeOutcome: feedback.kind === "limited" ? "not_saved" : "unknown" };
  const code = error && typeof error === "object" && "code" in error ? error.code : null;
  const message = error && typeof error === "object" && "message" in error ? error.message : null;
  if (code === "PT409") return { status: "error", writeOutcome: "conflict",
    message: "This action was already saved with different details. Review the conversation before starting another." };
  return { status: "error", writeOutcome: "unknown",
    message: message === "contact_request_archived"
      ? "This conversation is deleted and cannot receive new messages."
      : "We could not confirm this action. Keep your draft and retry the same action." };
}
async function savedWriteResult(
  input: ConversationActionInput, viewerId: string, receipt: ConversationWriteReceipt,
): Promise<ConversationActionResult> {
  try {
    const [messages, patch] = await Promise.all([
      getConversationMessages(input.conversationId, viewerId, input.mode),
      getConversationPatch({ conversationId: input.conversationId, mode: input.mode, viewerId }),
    ]);
    if (!patch) throw new Error("Conversation refresh unavailable");
    revalidateMessageSurfaces();
    return { status: "success", writeOutcome: "saved", operationId: receipt.operationId,
      message: receipt.kind === "message" ? "Message saved." : "Conversation updated.", messages, patch };
  } catch {
    // A read/cache failure cannot turn a checked committed write into failure.
    return { status: "success", writeOutcome: "saved", operationId: receipt.operationId,
      message: "Your action is saved. Refresh this conversation to see the latest messages." };
  }
}
function validWriteIdentity(input: { accountId: string; operationId: string }) {
  return isInquiryUuid(input.accountId) && isInquiryUuid(input.operationId);
}
export async function sendConversationMessage(input: SendConversationMessageInput): Promise<ConversationActionResult> {
  if (!isConversationActionInput(input) || !validWriteIdentity(input)) {
    return { status: "error", writeOutcome: "unknown", message: "Reload this conversation before sending." };
  }
  const bodyError = validateConversationMessageBody(input.body);
  if (bodyError) return { status: "error", message: bodyError, writeOutcome: "unknown" };
  try {
    const profile = await getMessagingProfile();
    if (!profile || profile.id !== input.accountId.toLowerCase()) return {
      status: "error", writeOutcome: "unknown", message: "Your session changed. Reload this page before sending." };
    const supabase = await getServerSupabaseClient();
    const { data, error } = await supabase.rpc("send_contact_request_message_once", {
      message_body: input.body.trim(), target_contact_request_id: input.conversationId,
      target_operation_id: input.operationId.toLowerCase(),
    });
    if (error) return writeFailure(error, "messages");
    const receipt = parseConversationWriteReceipt(data);
    if (!receipt || receipt.kind !== "message" || receipt.operationId !== input.operationId.toLowerCase() ||
      receipt.conversationId !== input.conversationId.toLowerCase()) return writeFailure(null, "messages");
    return savedWriteResult(input, profile.id, receipt);
  } catch { return writeFailure(null, "messages"); }
}
export async function updateConversationStatus(input: UpdateConversationStatusInput): Promise<ConversationActionResult> {
  if (!isConversationStatusUpdate(input) || !validWriteIdentity(input)) {
    return { status: "error", writeOutcome: "unknown", message: "Reload this conversation before updating it." };
  }
  const note = input.note?.trim() ?? "";
  if (note.length > 2000) return { status: "error", message: "Notes must be 2,000 characters or fewer.", writeOutcome: "unknown" };
  try {
    const profile = await getMessagingProfile();
    if (!profile || !hasProfileCapability(profile.role, "manage_provider_profile") || profile.id !== input.accountId.toLowerCase()) {
      return { status: "error", writeOutcome: "unknown", message: "Sign in with the original provider account and reload this page." };
    }
    const supabase = await getServerSupabaseClient();
    const { data, error } = await supabase.rpc("update_contact_request_status_once", {
      target_contact_request_id: input.conversationId, target_status: input.status,
      target_provider_note: input.status === "rejected" ? note || null : null,
      target_operation_id: input.operationId.toLowerCase(),
    });
    if (error) return writeFailure(error, "conversation updates");
    const receipt = parseConversationWriteReceipt(data);
    if (!receipt || receipt.kind !== "status" || receipt.operationId !== input.operationId.toLowerCase() ||
      receipt.conversationId !== input.conversationId.toLowerCase()) return writeFailure(null, "conversation updates");
    return savedWriteResult(input, profile.id, receipt);
  } catch { return writeFailure(null, "conversation updates"); }
}
export async function recoverConversationWrite(input: ConversationActionInput & {
  accountId: string; operationId: string; kind: ConversationWriteKind;
}): Promise<ConversationActionResult | { status: "not_found" }> {
  if (!isConversationActionInput(input) || !validWriteIdentity(input) || !["message", "status"].includes(input.kind)) {
    return writeFailure(null, "messages");
  }
  try {
    const profile = await getMessagingProfile();
    if (!profile || profile.id !== input.accountId.toLowerCase()) return writeFailure(null, "messages");
    const client = await getServerSupabaseClient();
    const { data, error } = await client.rpc("get_conversation_write_receipt", { target_operation_id: input.operationId.toLowerCase() });
    if (error) return writeFailure(error, "messages");
    if (data === null) return { status: "not_found" };
    const receipt = parseConversationWriteReceipt(data);
    if (!receipt || receipt.operationId !== input.operationId.toLowerCase() ||
      receipt.conversationId !== input.conversationId.toLowerCase() || receipt.kind !== input.kind) return writeFailure(null, "messages");
    return savedWriteResult(input, profile.id, receipt);
  } catch { return writeFailure(null, "messages"); }
}
