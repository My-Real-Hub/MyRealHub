import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { before, test } from "node:test";
import { loadServerModule } from "./helpers/server-module";
import type * as Signature from "../lib/email/inquiry-worker-signature";

const secret = "a".repeat(64);
const path = "/api/internal/inquiry-email-worker";
const env: Record<string, string> = { INQUIRY_EMAIL_WORKER_ENABLED: "true", INQUIRY_EMAIL_WORKER_SECRET: secret };
let api: typeof Signature;
before(async () => {
  api = await loadServerModule<typeof Signature>("lib/email/inquiry-worker-signature.ts", {}, {
    process: { env }, Buffer, setTimeout, clearTimeout,
  });
});
function signed(options: { stamp?: number; nonce?: string; signature?: string; path?: string; body?: string; method?: string } = {}) {
  const stamp = String(options.stamp ?? Math.floor(Date.now() / 1000));
  const nonce = options.nonce ?? randomUUID();
  const signature = options.signature ?? createHmac("sha256", secret).update(["POST", path, stamp, nonce, "{}"].join("\n")).digest("hex");
  const method = options.method ?? "POST";
  return new Request("https://myrealhub.ca" + (options.path ?? path), {
    method, headers: { "Content-Type": "application/json", "x-myrealhub-worker-timestamp": stamp,
      "x-myrealhub-worker-nonce": nonce, "x-myrealhub-worker-signature": signature },
    ...(method === "POST" ? { body: options.body ?? "{}" } : {}),
  });
}
test("worker configuration is explicit, server-only and disabled in previews", () => {
  assert.equal(api.getInquiryWorkerSecret(), secret);
  env.VERCEL_ENV = "preview"; assert.equal(api.getInquiryWorkerSecret(), null);
  delete env.VERCEL_ENV; env.INQUIRY_EMAIL_WORKER_ENABLED = "false"; assert.equal(api.getInquiryWorkerSecret(), null);
  env.INQUIRY_EMAIL_WORKER_ENABLED = "true"; env.INQUIRY_EMAIL_WORKER_SECRET = "short"; assert.equal(api.getInquiryWorkerSecret(), null);
  env.INQUIRY_EMAIL_WORKER_SECRET = secret;
});
test("valid signed fixed operation yields only nonce and timestamp", async () => {
  const request = signed();
  const verified = api.verifyInquiryWorkerSignature(request, secret);
  assert.equal(verified?.nonce, request.headers.get("x-myrealhub-worker-nonce"));
  assert.deepEqual(Object.keys(verified!).sort(), ["nonce", "signedAt"]);
  assert.equal(await api.hasInquiryWorkerBody(request), true);
});
test("missing/altered signatures, method, path, nonce and timestamp cannot authorize work", () => {
  for (const options of [
    { signature: "b".repeat(64) }, { signature: "invalid" }, { nonce: "invalid" },
    { path: path + "?job=attacker" }, { path: "/api/other-worker" }, { method: "GET" },
    { stamp: Math.floor(Date.now() / 1000) - 121 }, { stamp: Math.floor(Date.now() / 1000) + 11 },
  ]) assert.equal(api.verifyInquiryWorkerSignature(signed(options), secret), null);
  const missing = signed(); missing.headers.delete("x-myrealhub-worker-signature");
  assert.equal(api.verifyInquiryWorkerSignature(missing, secret), null);
  const altered = signed(); altered.headers.set("x-myrealhub-worker-nonce", randomUUID());
  assert.equal(api.verifyInquiryWorkerSignature(altered, secret), null);
  assert.equal(api.verifyInquiryWorkerSignature(signed(), "c".repeat(64)), null);
});
test("only the exact two-byte body is accepted, without parsing caller-selected jobs", async () => {
  for (const body of ["", "{ }", '{"job":"attacker"}', "{}\n", "x".repeat(10_000)]) {
    assert.equal(await api.hasInquiryWorkerBody(signed({ body })), false);
  }
  const length = signed(); length.headers.set("content-length", "100");
  assert.equal(await api.hasInquiryWorkerBody(length), false);
  const type = signed(); type.headers.set("content-type", "text/plain");
  assert.equal(await api.hasInquiryWorkerBody(type), false);
});
test("an authenticated body stream that never finishes is bounded and cancelled", async () => {
  let cancelled = false;
  const body = new ReadableStream({
    start(controller) { controller.enqueue(new Uint8Array([123, 125])); },
    cancel() { cancelled = true; },
  });
  const request = new Request("https://myrealhub.ca" + path, {
    method: "POST", body, duplex: "half", headers: { "Content-Type": "application/json" },
  } as RequestInit);
  const started = Date.now();
  assert.equal(await api.hasInquiryWorkerBody(request), false);
  assert.ok(Date.now() - started < 3000);
  assert.equal(cancelled, true);
});
