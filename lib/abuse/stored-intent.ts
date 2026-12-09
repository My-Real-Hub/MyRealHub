import { isInquiryUuid } from "@/lib/inquiries/submission";

type Intent = { version: 1; operationId: string; fingerprint: string; status: "pending" | "saved" | "rejected" };
export function storedIntent(storage: Pick<Storage, "getItem" | "setItem">, key: string, fingerprint: string) {
  const message = "Your request could not be safely restored. Keep this page open and try again.";
  try {
    if (!/^[0-9a-f]{64}$/.test(fingerprint)) throw Error(message);
    const raw = storage.getItem(key);
    if (raw !== null && raw.length > 1024) throw Error(message);
    const previous: Intent | null = raw === null ? null : JSON.parse(raw);
    if (raw !== null && (!previous || typeof previous !== "object" || Array.isArray(previous))) throw Error(message);
    if (previous && (Object.keys(previous).sort().join(",") !== "fingerprint,operationId,status,version" ||
      previous.version !== 1 || !isInquiryUuid(previous.operationId) || typeof previous.fingerprint !== "string" ||
      !/^[0-9a-f]{64}$/.test(previous.fingerprint) || !["pending","saved","rejected"].includes(previous.status))) throw Error(message);
    const intent: Intent = previous && (previous.status === "pending" || (previous.status === "saved" && previous.fingerprint === fingerprint))
      ? previous : { version: 1, operationId: crypto.randomUUID(), fingerprint, status: "pending" };
    if (!isInquiryUuid(intent.operationId)) throw Error(message);
    function write(value: Intent) {
      storage.setItem(key, JSON.stringify(value));
      if (storage.getItem(key) !== JSON.stringify(value)) throw Error(message);
    }
    write(intent);
    return {
      operationId: intent.operationId, matches: intent.fingerprint === fingerprint,
      finish(status: "saved" | "rejected") {
        if (intent.status === "saved" && status === "rejected") throw Error(message);
        write({ ...intent, status });
      },
    };
  } catch { throw Error(message); }
}
export async function digestBytes(bytes: BufferSource) {
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2,"0")).join("");
}
export function digestText(text: string) { return digestBytes(new TextEncoder().encode(text)); }

