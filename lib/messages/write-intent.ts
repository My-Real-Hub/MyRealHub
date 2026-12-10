import { isInquiryUuid } from "@/lib/inquiries/submission";

export type ConversationWriteKind = "message" | "status";
export type ConversationWriteReceipt = {
  operationId: string; conversationId: string; kind: ConversationWriteKind;
  messageId: string | null; replayed: boolean;
};
export function parseConversationWriteReceipt(value: unknown): ConversationWriteReceipt | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  if (!isInquiryUuid(row.operation_id) || !isInquiryUuid(row.contact_request_id) ||
    (row.kind !== "message" && row.kind !== "status") || typeof row.replayed !== "boolean" ||
    !["new", "read", "responded", "rejected", "archived"].includes(String(row.status)) ||
    (row.kind === "message" ? !isInquiryUuid(row.message_id) : row.message_id !== null)) return null;
  return { operationId: row.operation_id.toLowerCase(), conversationId: row.contact_request_id.toLowerCase(),
    kind: row.kind, messageId: row.kind === "message" ? String(row.message_id).toLowerCase() : null, replayed: row.replayed };
}
export type ConversationWriteIntent = {
  version: 1; status: "pending" | "saved" | "rejected"; operationId: string; fingerprint: string;
};
type Scope = { accountId: string; conversationId: string; kind: ConversationWriteKind };
type IntentStorage = Pick<Storage, "getItem" | "setItem">;
export class ConversationIntentError extends Error {
  constructor() { super("This message could not be safely restored. Keep this page open and try again."); }
}
export async function conversationWriteFingerprint(input: {
  kind: ConversationWriteKind; conversationId: string; text: string; status?: string;
}) {
  const bytes = new TextEncoder().encode(JSON.stringify([input.kind, input.conversationId.toLowerCase(), input.text.trim(), input.status ?? null]));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}
// Tab storage contains only opaque IDs, state and a digest; never message text.
export function conversationIntentStore(storage: IntentStorage, randomUuid: () => string) {
  function key(scope: Scope) {
    if (!isInquiryUuid(scope.accountId) || !isInquiryUuid(scope.conversationId) || !["message", "status"].includes(scope.kind)) {
      throw new ConversationIntentError();
    }
    return "myrealhub:conversation-intent:v1:" + scope.accountId.toLowerCase() + ":" + scope.conversationId.toLowerCase() + ":" + scope.kind;
  }
  function read(scope: Scope): ConversationWriteIntent | null {
    try {
      const raw = storage.getItem(key(scope));
      if (raw === null) return null;
      const row = JSON.parse(raw);
      if (!row || Object.keys(row).sort().join(",") !== "fingerprint,operationId,status,version" || row.version !== 1 ||
        !["pending", "saved", "rejected"].includes(row.status) || !isInquiryUuid(row.operationId) ||
        typeof row.fingerprint !== "string" || !/^[0-9a-f]{64}$/.test(row.fingerprint)) throw new ConversationIntentError();
      return { version: 1, status: row.status, operationId: row.operationId.toLowerCase(), fingerprint: row.fingerprint };
    } catch { throw new ConversationIntentError(); }
  }
  function write(scope: Scope, intent: ConversationWriteIntent) {
    try {
      storage.setItem(key(scope), JSON.stringify(intent));
      if (JSON.stringify(read(scope)) !== JSON.stringify(intent)) throw new ConversationIntentError();
      return intent;
    } catch { throw new ConversationIntentError(); }
  }
  return {
    read,
    begin(scope: Scope, fingerprint: string) {
      if (!/^[0-9a-f]{64}$/.test(fingerprint)) throw new ConversationIntentError();
      const previous = read(scope);
      if (previous?.status === "pending") return { intent: previous, matches: previous.fingerprint === fingerprint };
      let operationId: string;
      try {
        const value = randomUuid();
        if (!isInquiryUuid(value)) throw new ConversationIntentError();
        operationId = value.toLowerCase();
      } catch { throw new ConversationIntentError(); }
      if (!isInquiryUuid(operationId) || operationId === previous?.operationId) throw new ConversationIntentError();
      return { intent: write(scope, { version: 1, status: "pending", operationId, fingerprint }), matches: true };
    },
    finish(scope: Scope, operationId: string, status: "saved" | "rejected") {
      const current = read(scope);
      if (!current || current.operationId !== operationId || (current.status === "saved" && status !== "saved")) throw new ConversationIntentError();
      return write(scope, { ...current, status });
    },
  };
}
