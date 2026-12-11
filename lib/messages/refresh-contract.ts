import { parseInboxPage, parseInboxThread, type InboxPage, type InboxThread } from "./inbox-contract";
import { isRecord, parseInboxQuery, parseInboxThreadQuery, type InboxQuery, type MessageCursor } from "./inbox-query";
import { compareMessagePositions } from "./inbox-state";

export const MAX_REFRESH_PAGES = 3;
export type InboxRefreshQuery = InboxQuery & { conversationId: string | null; after: MessageCursor | null; before: MessageCursor | null };
export type InboxRefreshSnapshot = { status: "success"; page: InboxPage; threads: InboxThread[]; hasGap: boolean };

export function parseInboxRefreshQuery(input: unknown): InboxRefreshQuery | null {
  const page = parseInboxQuery(input);
  if (!page || !isRecord(input)) return null;
  const { conversationId = null, after = null, before = null } = input;
  if (conversationId === null) return after === null && before === null
    ? { ...page, conversationId: null, after: null, before: null } : null;
  const thread = parseInboxThreadQuery({ mode: page.mode, conversationId, before });
  const anchor = after === null ? null : parseInboxThreadQuery({ mode: page.mode, conversationId, before: after });
  if (!thread || (after !== null && !anchor) || (before !== null && after === null) ||
    (thread.before && anchor?.before && compareMessagePositions(thread.before, anchor.before) <= 0)) return null;
  return { ...page, conversationId: thread.conversationId, after: anchor?.before ?? null, before: thread.before };
}
export function hasRefreshGap(thread: InboxThread, after: MessageCursor | null) {
  return Boolean(after && thread.hasOlder && thread.messages[0] && compareMessagePositions(thread.messages[0], after) > 0);
}
export function parseInboxRefreshSnapshot(value: unknown, query: InboxRefreshQuery): InboxRefreshSnapshot | null {
  if (!isRecord(value) || value.status !== "success" || !Array.isArray(value.threads) ||
    value.threads.length > MAX_REFRESH_PAGES || typeof value.hasGap !== "boolean") return null;
  const page = parseInboxPage(value.page, query);
  if (!page || (query.conversationId === null ? value.threads.length !== 0 : value.threads.length < 1)) return null;
  const threads: InboxThread[] = [], ids = new Set<string>();
  let before = query.before;
  for (const raw of value.threads) {
    if (!query.conversationId) return null;
    const thread = parseInboxThread(raw, { mode: query.mode, conversationId: query.conversationId, before });
    if (!thread || (threads[0] && thread.summary.threadKey !== threads[0].summary.threadKey)) return null;
    for (let i = 0; i < thread.messages.length; i++) {
      const message = thread.messages[i];
      if (ids.has(message.id) || (before && compareMessagePositions(message, before) >= 0) ||
        (i && compareMessagePositions(thread.messages[i - 1], message) >= 0)) return null;
      ids.add(message.id);
    }
    threads.push(thread); before = thread.nextCursor;
    if (threads.length < value.threads.length && !hasRefreshGap(thread, query.after)) return null;
  }
  if (value.hasGap !== (threads.length ? hasRefreshGap(threads[threads.length - 1], query.after) : false)) return null;
  return { status: "success", page, threads, hasGap: value.hasGap };
}
