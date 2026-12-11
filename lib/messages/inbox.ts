import "server-only";
import { getServerSupabaseClient } from "@/lib/supabase/server";
import { parseInboxQuery, parseInboxThreadQuery } from "./inbox-query";
import { parseInboxPage, parseInboxThread, type InboxPage, type InboxThread } from "./inbox-contract";
export type { InboxSummary, InboxPage, InboxThread } from "./inbox-contract";

type Failure = { status: "error"; message: string };
const failure = (): Failure => ({ status: "error", message: "Your conversations could not be loaded. Try again." });
export async function getInboxPage(input: unknown): Promise<{ status: "success"; page: InboxPage } | Failure> {
  const query = parseInboxQuery(input); if (!query) return failure();
  try {
    const client = await getServerSupabaseClient();
    const { data, error } = await client.rpc("get_my_inbox_page", { target_mode: query.mode, target_page: query.page,
      target_query: query.query, target_unread_only: query.unreadOnly });
    const page = error ? null : parseInboxPage(data, query);
    return page ? { status: "success", page } : failure();
  } catch { return failure(); }
}
export async function getInboxThread(input: unknown): Promise<
  { status: "success"; thread: InboxThread } | { status: "not_found" } | Failure
> {
  const query = parseInboxThreadQuery(input); if (!query) return failure();
  try {
    const client = await getServerSupabaseClient();
    const { data, error } = await client.rpc("get_my_inbox_thread", { target_mode: query.mode,
      target_conversation_id: query.conversationId, target_before_created_at: query.before?.createdAt ?? null,
      target_before_id: query.before?.id ?? null });
    if (error) return failure(); if (data === null) return { status: "not_found" };
    const thread = parseInboxThread(data, query);
    return thread ? { status: "success", thread } : failure();
  } catch { return failure(); }
}
