import assert from "node:assert/strict";
import { before, test } from "node:test";
import { createHmac, randomUUID } from "node:crypto";
import { loadServerModule } from "./helpers/server-module";
import type { runInquiryEmailWorker } from "../lib/email/inquiry-worker";
import type { POST } from "../app/api/internal/inquiry-email-worker/route";

const privateEmail = "private-worker@example.invalid";
const id = "a3000000-0000-4000-8000-000000000001";
const lease = "a3000000-0000-4000-8100-000000000001";
const attempt = "a3000000-0000-4000-8200-000000000001";
const secret = "a".repeat(64);
const payload = { version: 1, raw_base64: "immutable-fixture" };
const state = {
  claim: null as unknown, start: null as unknown, prepared: null as unknown,
  calls: [] as { name: string; args: Record<string, unknown>; signal: AbortSignal }[],
  generated: 0, validations: 0, sends: 0, outcome: { outcome: "accepted", errorCode: null } as unknown,
  prepError: "", validationErrorAt: 0, failRpc: "", logs: [] as string[],
  routeCalls: 0, routeThrows: false, routeResult: { status: "processed" },
};
let run: typeof runInquiryEmailWorker;
let post: typeof POST;
const env: Record<string, string> = { INQUIRY_EMAIL_WORKER_ENABLED: "true", INQUIRY_EMAIL_WORKER_SECRET: secret };
const smtpMock = `
 export class InquiryEmailPreparationError extends Error {constructor(code){super(code);this.code=code}}
 export const prepareInquiryEmail=async()=>{state.generated++;if(state.prepError)throw new InquiryEmailPreparationError(state.prepError);return {version:1,raw_base64:'immutable-fixture'}};
 export const validatePreparedInquiryEmail=value=>{state.validations++;if(state.validationErrorAt===state.validations)throw new InquiryEmailPreparationError('sender_configuration_changed');return value};
 export const sendPreparedInquiryEmail=async()=>{state.sends++;return state.outcome};
`;
const dbMock = `
 export const getSupabaseAdminClient=()=>({rpc:(name,args)=>({abortSignal:async signal=>{
  state.calls.push({name,args,signal});
  if(state.failRpc===name)throw Error('SMTP private-worker@example.invalid smtp-secret-canary');
  if(name==='claim_inquiry_email_job')return {data:state.claim,error:null};
  if(name==='prepare_inquiry_email_job'){state.prepared=args.target_payload;return {data:state.prepared,error:null}};
  if(name==='start_inquiry_email_attempt')return {data:state.start||{status:'send',attempt_id:'a3000000-0000-4000-8200-000000000001',lease_expires_at:new Date(Date.now()+120000).toISOString(),payload:state.prepared},error:null};
  if(name==='finish_inquiry_email_attempt')return {data:{status:'recorded',state:'sent'},error:null};
  if(name==='pause_inquiry_email_job')return {data:{status:'handled',state:'needs_attention'},error:null};
  throw Error('Unexpected RPC');
 }})});
`;
before(async () => {
  const loaded = await loadServerModule<{ runInquiryEmailWorker: typeof runInquiryEmailWorker }>("lib/email/inquiry-worker.ts", {
    "@/lib/supabase/admin": dbMock, "./inquiry-worker-smtp": smtpMock,
  }, { state, AbortSignal, console: { error: (message: string) => state.logs.push(message) } });
  run = loaded.runInquiryEmailWorker;
  const route = await loadServerModule<{ POST: typeof POST }>("app/api/internal/inquiry-email-worker/route.ts", {
    "@/lib/email/inquiry-worker": "export const runInquiryEmailWorker=async()=>{state.routeCalls++;if(state.routeThrows)throw Error('private-worker@example.invalid smtp-secret-canary');return state.routeResult;};",
  }, { state, Buffer, Request, Response, setTimeout, clearTimeout, process: { env },
    console: { error: (message: string) => state.logs.push(message) } });
  post = route.POST;
});
function setup() {
  state.claim = { status: "claimed", job: {
    id, contact_request_id: "a3000000-0000-4000-8300-000000000001",
    idempotency_key: "a3000000-0000-4000-8400-000000000001", recipient_email: privateEmail,
    notification_kind: "relay", lease_token: lease, lease_expires_at: new Date(Date.now() + 120000).toISOString(),
    attempt_count: 0, message_snapshot: {}, delivery_payload: null,
  } };
  state.calls = []; state.generated = 0; state.validations = 0; state.sends = 0; state.start = null;
  state.prepared = null; state.prepError = ""; state.validationErrorAt = 0; state.failRpc = ""; state.logs = [];
  state.outcome = { outcome: "accepted", errorCode: null };
}
const dispatch = () => ({ nonce: randomUUID(), signedAt: new Date().toISOString() });
test("one invocation claims, persists payload, starts SMTP and commits its result in that order", async () => {
  setup();
  assert.equal((await run(dispatch(), secret)).status, "processed");
  assert.deepEqual(state.calls.map(call => call.name), [
    "claim_inquiry_email_job", "prepare_inquiry_email_job", "start_inquiry_email_attempt", "finish_inquiry_email_attempt",
  ]);
  assert.equal(state.generated, 1); assert.equal(state.sends, 1);
  const finish = state.calls.at(-1)!.args;
  assert.equal(finish.target_job_id, id); assert.equal(finish.target_lease_token, lease);
  assert.equal(finish.target_attempt_id, attempt); assert.equal(finish.target_outcome, "accepted");
  assert.ok(state.calls.every(call => call.signal instanceof AbortSignal));
});
test("idle, replayed or handled dispatches do not render or send", async () => {
  for (const status of ["idle", "replayed", "handled"]) {
    setup(); state.claim = { status };
    assert.equal((await run(dispatch(), secret)).status, status === "handled" ? "processed" : status);
    assert.equal(state.generated, 0); assert.equal(state.sends, 0); assert.equal(state.calls.length, 1);
  }
});
test("retry reuses a persisted payload rather than rendering another MIME/date/key", async () => {
  setup();
  (state.claim as {job:{delivery_payload: unknown}}).job.delivery_payload = payload;
  state.prepared = payload;
  assert.equal((await run(dispatch(), secret)).status, "processed");
  assert.equal(state.generated, 0); assert.equal(state.sends, 1);
  assert.ok(!state.calls.some(call => call.name === "prepare_inquiry_email_job"));
});
test("invalid preparation/configuration pauses before creating an SMTP attempt", async () => {
  setup(); state.prepError = "worker_configuration_invalid";
  assert.equal((await run(dispatch(), secret)).status, "processed");
  assert.equal(state.sends, 0);
  assert.deepEqual(state.calls.map(call => call.name), ["claim_inquiry_email_job", "pause_inquiry_email_job"]);
  assert.equal(state.calls[1].args.target_error_code, "worker_configuration_invalid");
});
test("a policy change at the final send gate prevents SMTP", async () => {
  setup(); state.start = { status: "handled", state: "cancelled" };
  assert.equal((await run(dispatch(), secret)).status, "processed");
  assert.equal(state.sends, 0);
  assert.ok(!state.calls.some(call => call.name === "finish_inquiry_email_attempt"));
});

test("an SMTP quota wait returns processed without SMTP or a delivery acknowledgement", async () => {
  setup(); state.start = { status: "handled", state: "retry_wait", next_attempt_at: "2026-12-08T20:00:00Z" };
  assert.equal((await run(dispatch(), secret)).status, "processed");
  assert.equal(state.sends, 0);
  assert.ok(!state.calls.some(call => call.name === "finish_inquiry_email_attempt"));
});
test("temporary and uncertain SMTP outcomes are recorded once with their safe classification/delay", async () => {
  for (const outcome of [
    { outcome: "temporary_failure", errorCode: "smtp_temporary_failure", retryAfterSeconds: 180 },
    { outcome: "unknown", errorCode: "smtp_outcome_unknown" },
  ]) {
    setup(); state.outcome = outcome;
    assert.equal((await run(dispatch(), secret)).status, "processed");
    assert.equal(state.sends, 1);
    const args = state.calls.at(-1)!.args;
    assert.equal(args.target_outcome, outcome.outcome); assert.equal(args.target_error_code, outcome.errorCode);
    assert.equal(args.target_retry_after_seconds, "retryAfterSeconds" in outcome ? 180 : null);
  }
});
test("changed configuration after a start is recorded as a definite preparation failure, not sent", async () => {
  setup(); state.validationErrorAt = 2;
  assert.equal((await run(dispatch(), secret)).status, "processed");
  assert.equal(state.sends, 0);
  assert.equal(state.calls.at(-1)!.args.target_outcome, "permanent_failure");
  assert.equal(state.calls.at(-1)!.args.target_error_code, "sender_configuration_changed");
});
test("ambiguous database responses never trigger an extra send or false success acknowledgement", async () => {
  for (const phase of ["prepare_inquiry_email_job", "start_inquiry_email_attempt", "finish_inquiry_email_attempt"]) {
    setup(); state.failRpc = phase;
    assert.equal((await run(dispatch(), secret)).status, "unavailable");
    assert.equal(state.sends, phase === "finish_inquiry_email_attempt" ? 1 : 0);
    assert.deepEqual(state.logs, ["MyRealHub inquiry worker operation failed"]);
    assert.ok(!JSON.stringify(state.logs).includes(privateEmail));
    assert.ok(!JSON.stringify(state.logs).includes("smtp-secret-canary"));
  }
});
test("malformed claim or insufficient remaining lease cannot start sending", async () => {
  setup(); state.claim = { status: "claimed", job: { recipient_email: privateEmail } };
  assert.equal((await run(dispatch(), secret)).status, "unavailable"); assert.equal(state.sends, 0);
  setup(); (state.claim as {job:{lease_expires_at:string}}).job.lease_expires_at = new Date(Date.now() + 1000).toISOString();
  assert.equal((await run(dispatch(), secret)).status, "unavailable"); assert.equal(state.sends, 0);
  assert.ok(!state.calls.some(call => call.name === "start_inquiry_email_attempt"));
});
function request(body = "{}", signed = true) {
  const timestamp = String(Math.floor(Date.now() / 1000)); const nonce = randomUUID();
  const path = "/api/internal/inquiry-email-worker";
  const signature = createHmac("sha256", secret).update(["POST", path, timestamp, nonce, "{}"].join("\n")).digest("hex");
  return new Request("https://myrealhub.ca" + path, { method: "POST", body, headers: {
    "Content-Type": "application/json", ...(signed ? { "x-myrealhub-worker-timestamp": timestamp,
      "x-myrealhub-worker-nonce": nonce, "x-myrealhub-worker-signature": signature } : {}),
  } });
}
test("the route rejects unsigned or altered-body calls before invoking privileged work", async () => {
  state.routeCalls = 0;
  assert.equal((await post(request("{}", false))).status, 403);
  assert.equal((await post(request('{"job":"attacker"}'))).status, 400);
  assert.equal(state.routeCalls, 0);
});
test("the route remains disabled in previews and until activation is explicit", async () => {
  state.routeCalls = 0; env.INQUIRY_EMAIL_WORKER_ENABLED = "false";
  assert.equal((await post(request())).status, 503);
  env.INQUIRY_EMAIL_WORKER_ENABLED = "true"; env.VERCEL_ENV = "preview";
  assert.equal((await post(request())).status, 503);
  delete env.VERCEL_ENV;
  assert.equal(state.routeCalls, 0);
});
test("valid signed route work returns only sanitized, non-cacheable status", async () => {
  state.routeCalls = 0; state.routeResult = { status: "processed" };
  const response = await post(request());
  assert.equal(response.status, 200); assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(await response.json(), { status: "processed" });
  assert.equal(state.routeCalls, 1);
  state.routeResult = { status: "unavailable" };
  assert.equal((await post(request())).status, 503);
});
test("server-client initialization failures return a generic unavailable result without diagnostics", async () => {
  state.routeThrows = true; state.logs = [];
  const response = await post(request());
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { status: "unavailable" });
  assert.deepEqual(state.logs, ["MyRealHub inquiry worker setup failed"]);
  state.routeThrows = false;
});
