import "server-only";
import { getInboxPage, getInboxThread } from "@/lib/messages/inbox";
import { hasRefreshGap, MAX_REFRESH_PAGES, type InboxRefreshQuery, type InboxRefreshSnapshot } from "./refresh-contract";

export async function getInboxRefresh(query: InboxRefreshQuery): Promise<InboxRefreshSnapshot | { status: "error" | "not_found" }> {
  const [page, first] = await Promise.all([
    getInboxPage(query), query.conversationId ? getInboxThread({ mode: query.mode, conversationId: query.conversationId, before: query.before }) : null,
  ]);
  if (page.status !== "success") return { status: "error" };
  if (first && first.status !== "success") return { status: first.status };
  const threads = first?.status === "success" ? [first.thread] : [];
  while (query.conversationId && threads.length < MAX_REFRESH_PAGES && hasRefreshGap(threads[threads.length - 1], query.after)) {
    const next = await getInboxThread({ mode: query.mode, conversationId: query.conversationId, before: threads[threads.length - 1].nextCursor });
    if (next.status !== "success" || next.thread.summary.threadKey !== threads[0].summary.threadKey) return { status: "error" };
    threads.push(next.thread);
  }
  return { status: "success", page: page.page, threads,
    hasGap: threads.length ? hasRefreshGap(threads[threads.length - 1], query.after) : false };
}
