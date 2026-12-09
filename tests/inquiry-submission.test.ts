import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createInquirySubmission,
  normalizeInquirySubmission,
  parseInquirySubmissionReceipt,
  recoverInquirySubmission,
  type InquiryRpcClient,
} from "../lib/inquiries/submission";

const submissionId = "98000000-0000-4000-8200-000000000001";
const providerId = "98000000-0000-4000-8100-000000000011";
const contactId = "98000000-0000-4000-8300-000000000001";
const fields = { name: "Customer", email: "reply@example.test", phone: "", subject: "Inquiry", message: "Hello" };
const wireReceipt = {
  submission_id: submissionId, provider_profile_id: providerId, contact_request_id: contactId,
  created_at: "2026-12-04T00:00:00.000Z", delivery_method: "email", email_delivery_status: "pending", created: true,
};
const client = (data: unknown, code?: string): InquiryRpcClient => ({
  rpc: async () => ({ data, error: code ? { code } : null }),
});

test("inquiry text normalization preserves content while normalizing whitespace, email case and line endings", () => {
  assert.deepEqual(normalizeInquirySubmission({
    name: "\u00a0Customer\ufeff", email: "\tREPLY@EXAMPLE.TEST\n", phone: " \t ",
    subject: "\r\nInquiry\r", message: " \tLine one\r\nLine two\rLine three  ",
  }), { ...fields, message: "Line one\nLine two\nLine three" });
});

test("creation sends only the original submission fields and key through a user-bound RPC", async () => {
  let calls = 0;
  const api: InquiryRpcClient = { rpc: async (name, args) => {
    calls++;
    assert.equal(name, "create_inquiry_submission");
    assert.deepEqual(args, {
      target_submission_id: submissionId, target_provider_profile_id: providerId,
      target_sender_name: "Customer", target_sender_email: "reply@example.test", target_sender_phone: null,
      target_subject: "Inquiry", target_message: "Hello",
    });
    return { data: wireReceipt, error: null };
  } };
  const result = await createInquirySubmission(api, { ...fields, submissionId, providerId });
  assert.equal(result.status, "saved");
  if (result.status === "saved") assert.equal(result.receipt.contactRequestId, contactId);
  assert.equal(calls, 1);
});

test("receipt parsing whitelists response data instead of forwarding private database fields", () => {
  const receipt = parseInquirySubmissionReceipt({ ...wireReceipt, notification_email: "private@example.invalid", message: "private text" });
  assert.equal(receipt?.submissionId, submissionId);
  assert.ok(!JSON.stringify(receipt).includes("private"));
  assert.deepEqual(Object.keys(receipt!).sort(), [
    "contactRequestId", "created", "createdAt", "deliveryMethod", "emailDeliveryStatus", "providerId", "submissionId",
  ]);
});

test("invalid or incomplete receipts are never presented as successful creation", async () => {
  for (const change of [
    { contact_request_id: "invalid" }, { submission_id: "invalid" }, { provider_profile_id: "invalid" },
    { created_at: "invalid" }, { created: "true" }, { delivery_method: "unknown" }, { email_delivery_status: "delivered" },
    { submission_id: contactId }, { provider_profile_id: contactId },
  ]) {
    assert.equal((await createInquirySubmission(client({ ...wireReceipt, ...change }), {
      ...fields, submissionId, providerId,
    })).status, "unknown");
  }
  for (const data of [undefined, null, [], {}, "ok"]) assert.equal(parseInquirySubmissionReceipt(data), null);
});

test("database conflicts, validation and authorization failures remain distinct", async () => {
  for (const [code, status] of [["PT409", "conflict"], ["22023", "invalid"], ["42501", "denied"]] as const) {
    assert.deepEqual(await createInquirySubmission(client(null, code), { ...fields, submissionId, providerId }), { status });
  }
});

test("inquiry quota denial carries a safe wait and store failures remain unavailable", async () => {
  const limited: InquiryRpcClient = { rpc: async () => ({ data: null,
    error: { code: "PT429", details: '{"retry_after_seconds":120}' } }) };
  assert.deepEqual(await createInquirySubmission(limited, { ...fields, submissionId, providerId }), { status: "limited", retryAfterSeconds: 120 });
  assert.deepEqual(await createInquirySubmission(client(null, "55000"), { ...fields, submissionId, providerId }), { status: "unavailable" });
});

test("transport exceptions, timeouts and malformed success responses retain an unknown outcome", async () => {
  for (const api of [
    client(null, "57014"), client(null, "FETCH_ERROR"), client(undefined),
    { rpc: async () => { throw new Error("connection lost after commit"); } },
  ]) {
    assert.deepEqual(await createInquirySubmission(api, { ...fields, submissionId, providerId }), { status: "unknown" });
  }
});

test("lost creation response can be recovered without a second create call or content", async () => {
  let calls = 0;
  const result = await recoverInquirySubmission({ rpc: async (name, args) => {
    calls++;
    assert.equal(name, "get_inquiry_submission_receipt");
    assert.deepEqual(args, { target_submission_id: submissionId });
    return { data: { ...wireReceipt, created: false }, error: null };
  } }, { submissionId, providerId });
  assert.equal(result.status, "saved");
  if (result.status === "saved") assert.equal(result.receipt.created, false);
  assert.equal(calls, 1);
});

test("recovery distinguishes a not-yet-saved inquiry from denied or unknown outcomes", async () => {
  assert.deepEqual(await recoverInquirySubmission(client(null), { submissionId, providerId }), { status: "not_found" });
  assert.deepEqual(await recoverInquirySubmission(client(null, "42501"), { submissionId, providerId }), { status: "denied" });
  assert.deepEqual(await recoverInquirySubmission(client(null, "57014"), { submissionId, providerId }), { status: "unknown" });
  assert.deepEqual(await recoverInquirySubmission(client({ ...wireReceipt, provider_profile_id: contactId }),
    { submissionId, providerId }), { status: "unknown" });
  assert.deepEqual(await recoverInquirySubmission({ rpc: async () => { throw new Error("offline"); } },
    { submissionId, providerId }), { status: "unknown" });
});

test("malformed identifiers never invoke the database", async () => {
  const api: InquiryRpcClient = { rpc: () => { throw new Error("must not be called"); } };
  assert.deepEqual(await createInquirySubmission(api, { ...fields, submissionId: "bad", providerId }), { status: "invalid" });
  assert.deepEqual(await recoverInquirySubmission(api, { submissionId, providerId: "bad" }), { status: "unknown" });
});
