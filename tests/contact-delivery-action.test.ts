import assert from "node:assert/strict";
import { before, test } from "node:test";
import { loadServerModule } from "./helpers/server-module";
import type { recoverContactRequest, submitContactRequest } from "../app/providers/contact-actions";

const accountId = "97000000-0000-4000-8000-000000000001";
const providerId = "97000000-0000-4000-8100-000000000011";
const submissionId = "97000000-0000-4000-8200-000000000001";
const requestId = "97000000-0000-4000-8300-000000000001";
const state = {
  actor: null as unknown, result: null as unknown, code: "", throws: false, refreshThrows: false,
  calls: [] as { name: string; args: Record<string, unknown> }[], paths: [] as string[], logs: [] as string[],
};
let submit: typeof submitContactRequest;
let recover: typeof recoverContactRequest;
before(async () => {
  const loaded = await loadServerModule<{
    submitContactRequest: typeof submitContactRequest; recoverContactRequest: typeof recoverContactRequest;
  }>("app/providers/contact-actions.ts", {
    "next/cache": "export const revalidatePath=value=>{if(state.refreshThrows)throw Error('refresh failed');state.paths.push(value)};",
    "@/lib/auth/session": "export const getCurrentProfile=async()=>state.actor;",
    "@/lib/email/inquiry-delivery": "throw Error('Submission must not import inline delivery');",
    "@/lib/supabase/admin": "throw Error('Submission must not import privileged credentials');",
    "@/lib/supabase/server": "export const getServerSupabaseClient=async()=>({from:()=>{throw Error('Submission must use the user RPC, not direct table writes/recipient lookups')},rpc:async(name,args)=>{state.calls.push({name,args});if(state.throws)throw Error('private-recipient@example.invalid secret-canary');return {data:state.result,error:state.code?{code:state.code,message:'private-recipient@example.invalid secret-canary'}:null}}});",
  }, { state, console: { error: (message: string) => state.logs.push(message) } });
  submit = loaded.submitContactRequest; recover = loaded.recoverContactRequest;
});
const idle = { status: "idle" as const, message: "", fieldErrors: {} };
function setup(status = "pending", method = "email") {
  state.actor = { id: accountId, role: "user", email: "customer@example.invalid" };
  state.result = {
    contact_request_id: requestId, provider_profile_id: providerId, submission_id: submissionId,
    created_at: "2026-12-04T00:00:00Z", delivery_method: method, email_delivery_status: status, created: true,
  };
  state.code = ""; state.throws = false; state.refreshThrows = false;
  state.calls = []; state.paths = []; state.logs = [];
  const form = new FormData();
  for (const [name, value] of Object.entries({
    accountId, providerId, submissionId, name: "Customer", email: "customer@example.invalid", phone: "",
    subject: "Inquiry", message: "A fixture inquiry", returnPath: "/search?q=fixture",
  })) form.set(name, value);
  return form;
}

test("malformed IDs and invalid inquiry details are rejected before database work", async () => {
  for (const field of ["providerId", "accountId", "submissionId", "email", "message"]) {
    const form = setup(); form.set(field, field === "message" ? "" : "invalid");
    const result = await submit(idle, form);
    assert.equal(result.status, "error"); assert.equal(state.calls.length, 0);
  }
});

test("anonymous, administrator and switched-account forms cannot invoke creation", async () => {
  for (const kind of ["anonymous", "administrator", "switched"]) {
    const form = setup();
    if (kind === "anonymous") state.actor = null;
    if (kind === "administrator") state.actor = { id: accountId, role: "admin" };
    if (kind === "switched") form.set("accountId", requestId);
    assert.equal((await submit(idle, form)).status, "error");
    assert.equal(state.calls.length, 0); assert.equal(state.paths.length, 0);
  }
});

test("form forgeries cannot set sender identity, private recipient or delivery results", async () => {
  const form = setup();
  for (const [key, value] of Object.entries({
    requestId: "other-request", sender_user_id: "other-user", email_delivery_status: "sent",
    email_delivered_at: "forged", notificationEmail: "attacker@example.invalid", delivery_method: "in_app",
  })) form.set(key, value);
  form.set("name", " Customer "); form.set("email", " CUSTOMER@EXAMPLE.INVALID ");
  form.set("message", "  Line one\r\nLine two\rLine three  ");
  const result = await submit(idle, form);
  assert.equal(result.status, "success");
  assert.equal(state.calls.length, 1);
  assert.equal(state.calls[0].name, "create_inquiry_submission");
  assert.deepEqual(JSON.parse(JSON.stringify(state.calls[0].args)), {
    target_submission_id: submissionId, target_provider_profile_id: providerId, target_sender_name: "Customer",
    target_sender_email: "customer@example.invalid", target_sender_phone: null, target_subject: "Inquiry",
    target_message: "Line one\nLine two\nLine three",
  });
  assert.ok(!JSON.stringify(result).includes("attacker@example.invalid"));
});

test("queued relay is saved successfully without claiming SMTP delivery or sending inline", async () => {
  const form = setup();
  const result = await submit(idle, form);
  assert.equal(result.status, "success"); assert.match(result.message, /saved.*queued/);
  assert.ok(!result.message.includes("securely relayed"));
  assert.equal(result.submissionId, submissionId);
  assert.equal(result.receipt?.contactRequestId, requestId);
  assert.equal(result.conversationPath, "/dashboard?inquiry=" + requestId + "#inquiries");
  assert.deepEqual(state.paths, ["/search", "/dashboard", "/provider/dashboard"]);
});

test("a saved inquiry with notification failure remains successful and discourages resubmission", async () => {
  const result = await submit(idle, setup("failed"));
  assert.equal(result.status, "success"); assert.match(result.message, /saved.*needs attention/);
  assert.match(result.message, /do not need to submit/);
  assert.equal(result.receipt?.emailDeliveryStatus, "failed");
});

test("database-derived opt-out, inbox and completed replay receipts are preserved", async () => {
  for (const [status, method] of [["not_requested", "in_app"], ["pending", "in_app"], ["sent", "email"]]) {
    const form = setup(status, method);
    state.result = { ...(state.result as object), created: false };
    const result = await submit(idle, form);
    assert.equal(result.status, "success");
    assert.equal(result.receipt?.created, false);
    assert.equal(result.receipt?.emailDeliveryStatus, status);
  }
});

test("self/unavailable/provider authorization errors remain database-authoritative without direct fallback", async () => {
  const form = setup(); state.code = "42501";
  const result = await submit(idle, form);
  assert.equal(result.status, "error"); assert.match(result.message, /account or provider/);
  assert.equal(state.calls.length, 1); assert.equal(state.paths.length, 0);
});

test("changed content conflicts retain the original submission key for recovery", async () => {
  const form = setup(); state.code = "PT409";
  const result = await submit(idle, form);
  assert.equal(result.status, "conflict"); assert.equal(result.submissionId, submissionId);
  assert.equal(state.calls.length, 1); assert.equal(state.paths.length, 0);
});

test("lost transport, malformed receipts and unknown database failures retain an unknown outcome", async () => {
  for (const kind of ["transport", "receipt", "database"]) {
    const form = setup();
    if (kind === "transport") state.throws = true;
    if (kind === "receipt") state.result = { ...(state.result as object), submission_id: requestId };
    if (kind === "database") state.code = "57014";
    const result = await submit(idle, form);
    assert.equal(result.status, "unknown"); assert.equal(result.submissionId, submissionId);
    assert.equal(state.calls.length, 1);
    assert.ok(!JSON.stringify(result).includes("secret-canary"));
    assert.equal(state.paths.length, 0);
  }
});

test("view refresh failure cannot turn a committed inquiry into another submission", async () => {
  const form = setup(); state.refreshThrows = true;
  assert.equal((await submit(idle, form)).status, "success");
  assert.deepEqual(state.logs, ["MyRealHub inquiry view refresh failed"]);
});

test("receipt recovery uses only the same opaque ID and computes the correct role dashboard", async () => {
  setup(); state.actor = { id: accountId, role: "provider" };
  const result = await recover({ userId: accountId, providerId, submissionId });
  assert.equal(result.status, "found");
  if (result.status === "found") {
    assert.equal(result.state.conversationPath, "/provider/dashboard?inquiry=" + requestId + "#inquiries");
    assert.equal(result.state.receipt.contactRequestId, requestId);
  }
  assert.deepEqual(JSON.parse(JSON.stringify(state.calls)), [{ name: "get_inquiry_submission_receipt", args: { target_submission_id: submissionId } }]);
});

test("recovery requires the original authenticated account and denies malformed caller data", async () => {
  for (const kind of ["anonymous", "administrator", "switched", "malformed"]) {
    setup();
    if (kind === "anonymous") state.actor = null;
    if (kind === "administrator") state.actor = { id: accountId, role: "admin" };
    const result = await recover({ userId: kind === "switched" ? requestId : accountId,
      providerId, submissionId: kind === "malformed" ? "bad" : submissionId });
    assert.equal(result.status, "error"); assert.equal(state.calls.length, 0);
  }
});

test("recovery distinguishes not found from network/authorization failures without exposing diagnostics", async () => {
  setup(); state.result = null;
  assert.deepEqual(JSON.parse(JSON.stringify(await recover({ userId: accountId, providerId, submissionId }))), { status: "not_found" });
  for (const kind of ["network", "denied"]) {
    setup(); state.throws = kind === "network"; state.code = kind === "denied" ? "42501" : "";
    const result = await recover({ userId: accountId, providerId, submissionId });
    assert.equal(result.status, "error");
    assert.ok(!JSON.stringify(result).includes("secret-canary"));
  }
});
