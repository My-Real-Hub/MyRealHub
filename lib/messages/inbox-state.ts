import type { ConversationMessage } from "@/lib/messages";
import type { InboxThread } from "@/lib/messages/inbox";
import type { MessageCursor } from "./inbox-query";
import { isProviderProfileId } from "@/lib/providers/slug";

// Date.parse alone loses the database's microseconds. Use the remaining
// fraction before the ID tie-break, including for optimistic browser messages.
function microseconds(value: string) {
  return Number((value.match(/\.(\d+)/)?.[1] ?? "").padEnd(6, "0").slice(3, 6));
}

export function compareMessagePositions(a: MessageCursor, b: MessageCursor) {
  return Date.parse(a.createdAt) - Date.parse(b.createdAt) ||
    microseconds(a.createdAt) - microseconds(b.createdAt) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}
export function latestMessageCursor(messages: ConversationMessage[]): MessageCursor | null {
  let latest: MessageCursor | null = null;
  for (const message of messages) {
    if (!isProviderProfileId(message.id)) continue;
    if (!latest || compareMessagePositions(message, latest) > 0) latest = { id: message.id, createdAt: message.createdAt };
  }
  return latest;
}

export function mergeInboxMessages(...pages: ConversationMessage[][]): ConversationMessage[] {
  const messages = new Map<string, ConversationMessage>();
  for (const page of pages) for (const message of page) messages.set(message.id, message);
  return [...messages.values()].sort(compareMessagePositions);
}

export function mergeInboxThread(current: InboxThread | undefined, incoming: InboxThread): InboxThread {
  const ids = new Set(current?.messages.map(message => message.id));
  // Overlapping windows join the known history. Keep its older-page progress;
  // otherwise a write/reopen would offer pages the user already loaded.
  const connected = current && incoming.hasOlder && incoming.messages.some(message => ids.has(message.id));
  return { ...incoming, messages: mergeInboxMessages(current?.messages ?? [], incoming.messages),
    ...(connected ? { hasOlder: current.hasOlder, nextCursor: current.nextCursor } : {}) };
}
