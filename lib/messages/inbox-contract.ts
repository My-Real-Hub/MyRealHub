import { isProviderProfileId } from "@/lib/providers/slug";
import type { ConversationMessage, ConversationSummary } from "@/lib/messages";
import { INBOX_PAGE_SIZE, MESSAGE_PAGE_SIZE, isInboxDate, isRecord,
  type InboxMode, type MessageCursor, type InboxQuery, type InboxThreadQuery } from "./inbox-query";

export type InboxSummary = Omit<ConversationSummary, "requestIds"> & { threadKey: string };
export type InboxPage = { mode: InboxMode; items: InboxSummary[]; page: number; pageSize: number;
  totalCount: number; totalConversations: number; unreadCount: number };
export type InboxThread = { summary: InboxSummary; messages: ConversationMessage[]; pageSize: number;
  hasOlder: boolean; nextCursor: MessageCursor | null };

const text = (value: unknown, max: number): value is string => typeof value === "string" && value.length <= max;
const nullableText = (value: unknown, max: number): value is string | null => value === null || text(value, max);
const integer = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const uuid = (value: unknown): value is string => typeof value === "string" && isProviderProfileId(value);
const nullableUuid = (value: unknown): value is string | null => value === null || uuid(value);
const nullableDate = (value: unknown): value is string | null => value === null || isInboxDate(value);
const choice = (value: unknown, allowed: string[]): value is string => typeof value === "string" && allowed.includes(value);
function imageUrl(value: string | null) {
  if (!value) return null;
  if (value.startsWith("/") && !value.startsWith("//") && !value.includes("\\")) return value;
  try { const u = new URL(value); return u.protocol === "https:" ? u.href : null; } catch { return null; }
}
function summary(value: unknown, mode: InboxMode): InboxSummary | null {
  if (!isRecord(value) || !uuid(value.id) || !uuid(value.providerProfileId) ||
    !text(value.threadKey, 70) || !(mode === "consumer" ? value.threadKey === "c:" + value.id : /^p:[0-9a-f]{64}$/.test(value.threadKey)) ||
    !integer(value.requestCount) || value.requestCount < 1 || !text(value.subject, 220) ||
    !choice(value.status, ["new", "read", "responded", "rejected", "archived"]) ||
    !choice(value.deliveryMethod, ["in_app", "email"]) ||
    !choice(value.emailDeliveryStatus, ["not_requested", "pending", "sent", "failed"]) ||
    !nullableText(value.emailDeliveryError, 1000) || !isInboxDate(value.createdAt) ||
    !isInboxDate(value.updatedAt) || !isInboxDate(value.lastMessageAt) ||
    !nullableDate(value.providerLastReadAt) || !nullableDate(value.senderLastReadAt) ||
    !text(value.preview, 2000) || typeof value.unread !== "boolean" || !nullableUuid(value.lastSenderUserId) ||
    !isRecord(value.participant) || !text(value.participant.name, 256) ||
    !nullableText(value.participant.subtitle, 512) || !nullableText(value.participant.avatarUrl, 2048) ||
    !nullableText(value.participant.href, 180)) return null;
  let senderContact: InboxSummary["senderContact"] = null;
  if (mode === "provider") {
    if (!isRecord(value.senderContact) || !text(value.senderContact.email, 254) ||
      !nullableText(value.senderContact.phone, 64)) return null;
    senderContact = { email: value.senderContact.email, phone: value.senderContact.phone };
  } else if (value.senderContact !== null) return null;
  const href = value.participant.href;
  return {
    id: value.id, threadKey: value.threadKey, providerProfileId: value.providerProfileId, requestCount: value.requestCount,
    subject: value.subject, status: value.status as InboxSummary["status"], deliveryMethod: value.deliveryMethod as InboxSummary["deliveryMethod"],
    emailDeliveryStatus: value.emailDeliveryStatus as InboxSummary["emailDeliveryStatus"], emailDeliveryError: value.emailDeliveryError,
    createdAt: value.createdAt, updatedAt: value.updatedAt, lastMessageAt: value.lastMessageAt,
    providerLastReadAt: value.providerLastReadAt, senderLastReadAt: value.senderLastReadAt, preview: value.preview,
    unread: value.unread, lastSenderUserId: value.lastSenderUserId,
    participant: { name: value.participant.name, subtitle: value.participant.subtitle,
      avatarUrl: imageUrl(value.participant.avatarUrl), href: href && /^\/providers\/[a-z0-9-]{1,160}$/.test(href) ? href : null },
    senderContact,
  };
}
function message(value: unknown): ConversationMessage | null {
  if (!isRecord(value) || !uuid(value.id) || !uuid(value.contactRequestId) || !nullableUuid(value.senderUserId) ||
    !text(value.senderName, 160) || !nullableText(value.senderEmail, 254) || !nullableText(value.senderAvatarUrl, 2048) ||
    !text(value.body, 2000) || !value.body.trim() || !isInboxDate(value.createdAt) || typeof value.isOwn !== "boolean") return null;
  return { id: value.id, contactRequestId: value.contactRequestId, senderUserId: value.senderUserId,
    senderName: value.senderName, senderEmail: value.senderEmail, senderAvatarUrl: imageUrl(value.senderAvatarUrl),
    body: value.body, createdAt: value.createdAt, isOwn: value.isOwn };
}
export function parseInboxPage(data: unknown, query: InboxQuery): InboxPage | null {
  if (!isRecord(data) || data.mode !== query.mode || !integer(data.page) || data.page < 1 ||
    data.pageSize !== INBOX_PAGE_SIZE || !integer(data.totalCount) || !integer(data.totalConversations) ||
    !integer(data.unreadCount) || data.totalCount > data.totalConversations || data.unreadCount > data.totalConversations ||
    !Array.isArray(data.items) || data.items.length > INBOX_PAGE_SIZE) return null;
  const items: InboxSummary[] = [];
  for (const value of data.items) { const row = summary(value, query.mode); if (!row) return null; items.push(row); }
  if (new Set(items.map(i => i.threadKey)).size !== items.length || data.page > query.page ||
    data.page > Math.max(1, Math.ceil(data.totalCount / INBOX_PAGE_SIZE)) ||
    items.length !== Math.min(INBOX_PAGE_SIZE, data.totalCount - (data.page - 1) * INBOX_PAGE_SIZE)) return null;
  return { mode: query.mode, page: data.page, pageSize: data.pageSize,
    totalCount: data.totalCount, totalConversations: data.totalConversations, unreadCount: data.unreadCount, items };
}

export function parseInboxThread(data: unknown, query: InboxThreadQuery): InboxThread | null {
  if (!isRecord(data) || data.pageSize !== MESSAGE_PAGE_SIZE || typeof data.hasOlder !== "boolean" ||
    !Array.isArray(data.messages) || data.messages.length > MESSAGE_PAGE_SIZE) return null;
  const row = summary(data.summary, query.mode);
  if (!row || (query.mode === "consumer" && row.id !== query.conversationId)) return null;
  let cursor: MessageCursor | null = null;
  if (data.hasOlder) {
    if (!isRecord(data.nextCursor) || !isInboxDate(data.nextCursor.createdAt) || !uuid(data.nextCursor.id) ||
      data.messages.length !== MESSAGE_PAGE_SIZE) return null;
    cursor = { createdAt: data.nextCursor.createdAt, id: data.nextCursor.id };
  } else if (data.nextCursor !== null) return null;
  const messages: ConversationMessage[] = [];
  for (const value of data.messages) { const m = message(value); if (!m) return null; messages.push(m); }
  if (new Set(messages.map(m => m.id)).size !== messages.length ||
    (cursor && (cursor.id !== messages[0]?.id || cursor.createdAt !== messages[0]?.createdAt))) return null;
  return { summary: row, pageSize: MESSAGE_PAGE_SIZE, hasOlder: data.hasOlder, nextCursor: cursor, messages };
}
