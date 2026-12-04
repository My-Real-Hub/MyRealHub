import { isInquiryUuid, type InquirySubmissionReceipt } from "@/lib/inquiries/submission";

type Storage = Pick<globalThis.Storage, "getItem" | "setItem">;
type Scope = { userId: string; providerId: string };
export type InquiryIntent =
  | { version: 1; status: "pending"; submissionId: string }
  | { version: 1; status: "saved"; submissionId: string; contactRequestId: string };

export class InquiryIntentError extends Error {
  constructor() {
    super("The inquiry submission could not be safely restored. Keep this page open and try again.");
    this.name = "InquiryIntentError";
  }
}

// Inject tab sessionStorage and crypto.randomUUID at the component boundary.
// Only opaque identifiers/state are stored, never names, contact data or text.
export function inquiryIntentStore(storage: Storage, randomUuid: () => string) {
  function key(scope: Scope) {
    if (!isInquiryUuid(scope.userId) || !isInquiryUuid(scope.providerId)) throw new InquiryIntentError();
    return "myrealhub:inquiry-intent:v1:" + scope.userId.toLowerCase() + ":" + scope.providerId.toLowerCase();
  }
  function read(scope: Scope): InquiryIntent | null {
    try {
      const raw = storage.getItem(key(scope));
      if (raw === null) return null;
      const value: unknown = JSON.parse(raw);
      if (!value || typeof value !== "object" || Array.isArray(value)) throw new InquiryIntentError();
      const intent = value as Record<string, unknown>;
      const keys = Object.keys(intent).sort().join(",");
      if (intent.version !== 1 || !isInquiryUuid(intent.submissionId)) throw new InquiryIntentError();
      if (intent.status === "pending" && keys === "status,submissionId,version") {
        return { version: 1, status: "pending", submissionId: intent.submissionId.toLowerCase() };
      }
      if (intent.status === "saved" && isInquiryUuid(intent.contactRequestId) &&
        keys === "contactRequestId,status,submissionId,version") {
        return {
          version: 1, status: "saved", submissionId: intent.submissionId.toLowerCase(),
          contactRequestId: intent.contactRequestId.toLowerCase(),
        };
      }
      throw new InquiryIntentError();
    } catch {
      // Corrupt/blocked storage must not silently replace a possibly committed ID.
      throw new InquiryIntentError();
    }
  }
  function write(scope: Scope, intent: InquiryIntent): InquiryIntent {
    try {
      storage.setItem(key(scope), JSON.stringify(intent));
      const restored = read(scope);
      if (JSON.stringify(restored) !== JSON.stringify(intent)) throw new InquiryIntentError();
      return intent;
    } catch {
      throw new InquiryIntentError();
    }
  }
  function fresh(previous?: string): InquiryIntent {
    try {
      const id = randomUuid();
      if (!isInquiryUuid(id) || id.toLowerCase() === previous) throw new InquiryIntentError();
      return { version: 1, status: "pending", submissionId: id.toLowerCase() };
    } catch {
      throw new InquiryIntentError();
    }
  }
  return {
    read,
    getOrCreate(scope: Scope) {
      return read(scope) ?? write(scope, fresh());
    },
    markSaved(scope: Scope, receipt: InquirySubmissionReceipt) {
      const current = read(scope);
      if (!current || current.submissionId !== receipt.submissionId ||
        scope.providerId.toLowerCase() !== receipt.providerId ||
        !isInquiryUuid(receipt.contactRequestId) ||
        (current.status === "saved" && current.contactRequestId !== receipt.contactRequestId)) {
        throw new InquiryIntentError();
      }
      return write(scope, {
        version: 1, status: "saved", submissionId: current.submissionId,
        contactRequestId: receipt.contactRequestId,
      });
    },
    beginAnother(scope: Scope, expectedSavedSubmissionId: string) {
      const current = read(scope);
      if (current?.status !== "saved" || current.submissionId !== expectedSavedSubmissionId) {
        throw new InquiryIntentError();
      }
      return write(scope, fresh(current.submissionId));
    },
  };
}
