import { isProviderProfileId } from "@/lib/providers/slug";
export type InboxMode = "consumer" | "provider";
export type InboxQuery = { mode: InboxMode; page: number; query: string; unreadOnly: boolean };
export type MessageCursor = { createdAt: string; id: string };
export type InboxThreadQuery = { mode: InboxMode; conversationId: string; before: MessageCursor | null };
export const INBOX_PAGE_SIZE = 25;
export const MESSAGE_PAGE_SIZE = 50;
export function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}
export function isInboxMode(value: unknown): value is InboxMode { return value === "consumer" || value === "provider"; }
export function isInboxDate(value: unknown): value is string {
  return typeof value === "string" && value.length <= 64 && Number.isFinite(Date.parse(value));
}
export function parseInboxQuery(value: unknown): InboxQuery | null {
  if (!isRecord(value) || !isInboxMode(value.mode)) return null;
  const { mode, page = 1, query = "", unreadOnly = false } = value;
  if (typeof page !== "number" || !Number.isSafeInteger(page) || page < 1 || page > 1000000 ||
    typeof query !== "string" || query.length > 200 || /[\u0000-\u001f\u007f]/.test(query) ||
    typeof unreadOnly !== "boolean") return null;
  return { mode, page, query: query.trim(), unreadOnly };
}
export function parseInboxThreadQuery(value: unknown): InboxThreadQuery | null {
  if (!isRecord(value) || !isInboxMode(value.mode) || typeof value.conversationId !== "string" ||
    !isProviderProfileId(value.conversationId)) return null;
  const before = value.before ?? null;
  if (before !== null && (!isRecord(before) || !isInboxDate(before.createdAt) ||
    typeof before.id !== "string" || !isProviderProfileId(before.id))) return null;
  return { mode: value.mode, conversationId: value.conversationId,
    before: before === null ? null : { createdAt: before.createdAt as string, id: before.id as string } };
}
