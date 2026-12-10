"use server";
import { revalidatePath } from "next/cache";
import { getCurrentProfile } from "@/lib/auth/session";
import { hasProfileCapability } from "@/lib/auth/roles";
import { getInboxPage, getInboxThread } from "@/lib/messages/inbox";
import { parseInboxQuery, parseInboxThreadQuery, type InboxMode } from "@/lib/messages/inbox-query";
import { getServerSupabaseClient } from "@/lib/supabase/server";
import { abuseFeedbackMessage, readAbuseFeedback } from "@/lib/abuse/feedback";
async function permitted(mode: InboxMode) {
  const profile = await getCurrentProfile();
  return Boolean(profile && hasProfileCapability(profile.role,
    mode === "provider" ? "manage_provider_profile" : "consume_services"));
}
export async function loadInboxPage(input: unknown) {
  const query = parseInboxQuery(input);
  if (!query || !await permitted(query.mode)) return { status: "error" as const, message: "Sign in to view your conversations." };
  return getInboxPage(query);
}
export async function loadInboxThread(input: unknown) {
  const query = parseInboxThreadQuery(input);
  if (!query || !await permitted(query.mode)) return { status: "error" as const, message: "Sign in to view your conversations." };
  return getInboxThread(query);
}

// Explicit selection marks only the snapshot just loaded as read. Paging,
// searching, older-message loading and later polling stay read-only.
export async function openInboxThread(input: unknown) {
  const query = parseInboxThreadQuery(input);
  if (!query || query.before || !await permitted(query.mode)) {
    return { status: "error" as const, message: "Sign in to view your conversations." };
  }
  const result = await getInboxThread(query);
  if (result.status !== "success" || !result.thread.summary.unread) return result;
  try {
    const client = await getServerSupabaseClient();
    const { data, error } = await client.rpc("mark_my_inbox_thread_read", {
      target_mode: query.mode, target_conversation_id: query.conversationId,
      target_seen_at: result.thread.summary.lastMessageAt,
    });
    if (error || data !== true) {
      const feedback = readAbuseFeedback(error);
      return { ...result, readWarning: "Messages are available, but read status could not be updated. " +
        (feedback ? abuseFeedbackMessage("conversation updates", feedback) : "Try opening this conversation again.") };
    }
    // Keep dashboard overview counts current after an explicit read mutation.
    // Revalidation failure does not undo a confirmed database marker.
    try { revalidatePath("/dashboard"); revalidatePath("/provider/dashboard"); } catch { /* Saved marker remains valid. */ }
    return { ...result, thread: { ...result.thread, summary: { ...result.thread.summary,
      unread: false, status: query.mode === "provider" && result.thread.summary.status === "new"
        ? "read" as const : result.thread.summary.status } } };
  } catch {
    return { ...result, readWarning: "Messages are available, but read status could not be updated. Try opening this conversation again." };
  }
}
