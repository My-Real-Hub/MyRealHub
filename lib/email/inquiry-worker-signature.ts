import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

export const INQUIRY_WORKER_PATH = "/api/internal/inquiry-email-worker";
export const INQUIRY_WORKER_BODY = "{}";

export function getInquiryWorkerSecret() {
  if (process.env.INQUIRY_EMAIL_WORKER_ENABLED !== "true" ||
    (process.env.VERCEL_ENV && process.env.VERCEL_ENV !== "production")) return null;
  const value = process.env.INQUIRY_EMAIL_WORKER_SECRET?.trim();
  return value && /^[0-9a-f]{64}$/i.test(value) ? value : null;
}

export function verifyInquiryWorkerSignature(request: Request, secret: string, now = Date.now()) {
  const url = new URL(request.url);
  const timestamp = request.headers.get("x-myrealhub-worker-timestamp") ?? "";
  const nonce = request.headers.get("x-myrealhub-worker-nonce") ?? "";
  const signature = request.headers.get("x-myrealhub-worker-signature") ?? "";
  if (request.method !== "POST" || url.pathname !== INQUIRY_WORKER_PATH || url.search ||
    !/^\d{10}$/.test(timestamp) ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(nonce) ||
    !/^[0-9a-f]{64}$/.test(signature)) return null;
  const signedAt = Number(timestamp) * 1000;
  if (signedAt < now - 120_000 || signedAt > now + 10_000) return null;
  const canonical = ["POST", INQUIRY_WORKER_PATH, timestamp, nonce, INQUIRY_WORKER_BODY].join("\n");
  const expected = createHmac("sha256", secret).update(canonical).digest();
  if (!timingSafeEqual(expected, Buffer.from(signature, "hex"))) return null;
  return { nonce, signedAt: new Date(signedAt).toISOString() };
}

export async function hasInquiryWorkerBody(request: Request) {
  if (request.headers.get("content-type")?.split(";")[0].trim() !== "application/json" ||
    (request.headers.has("content-length") && request.headers.get("content-length") !== "2")) return false;
  const reader = request.body?.getReader();
  if (!reader) return false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const read = async () => {
      const bytes: number[] = [];
      while (true) {
        const part = await reader.read();
        if (part.done) break;
        if (bytes.length + part.value.length > 2) return false;
        bytes.push(...part.value);
      }
      return bytes.length === 2 && bytes[0] === 123 && bytes[1] === 125;
    };
    return await Promise.race([
      read(),
      new Promise<false>(resolve => { timer = setTimeout(() => resolve(false), 1_000); }),
    ]);
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
    void reader.cancel().catch(() => {});
  }
}
