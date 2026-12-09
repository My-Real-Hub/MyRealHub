import assert from "node:assert/strict";
import { before, test } from "node:test";
import { loadServerModule } from "./helpers/server-module";
import type * as WorkerSmtp from "../lib/email/inquiry-worker-smtp";

const secret = "a".repeat(64);
const privateRecipient = "private-worker@example.invalid";
const smtpSecret = "smtp-test-secret-canary";
const state = {
  compiled: [] as Record<string, unknown>[], sent: [] as Record<string, unknown>[],
  options: [] as Record<string, unknown>[], reply: null as unknown, thrown: null as unknown, hold: false,
};
const env: Record<string, string> = {
  NODE_ENV: "test", SMTP_HOST: "smtp.resend.com", SMTP_PORT: "465", SMTP_SECURE: "true",
  SMTP_USER: "resend", SMTP_PASSWORD: smtpSecret, SMTP_FROM: "MyRealHub <no-reply@myrealhub.ca>",
  APP_BASE_URL: "https://myrealhub.ca",
};
let api: typeof WorkerSmtp;
before(async () => {
  api = await loadServerModule<typeof WorkerSmtp>("lib/email/inquiry-worker-smtp.ts", {
    nodemailer: `export default {createTransport:options=>{
      state.options.push(options);
      return {close(){},async sendMail(message){
        if(options.streamTransport){
          state.compiled.push(message);
          const raw=['From: '+message.from,'To: '+message.to,'Date: '+message.date.toUTCString(),
            'Message-ID: '+message.messageId,'Resend-Idempotency-Key: '+message.headers['Resend-Idempotency-Key'],'',message.text].join('\\r\\n')+'\\r\\n';
          return {message:Buffer.from(raw)};
        }
        state.sent.push(message);
        if(state.hold)return new Promise(()=>{});
        if(state.thrown)throw state.thrown;
        return state.reply;
      }};
    }};`,
  }, { state, process: { env }, Buffer, setTimeout, clearTimeout });
});
const job: WorkerSmtp.InquiryEmailJob = {
  id: "a2000000-0000-4000-8000-000000000001", contact_request_id: "a2000000-0000-4000-8100-000000000001",
  idempotency_key: "a2000000-0000-4000-8200-000000000001", lease_token: "a2000000-0000-4000-8300-000000000001",
  lease_expires_at: "2099-01-01T00:00:00Z", attempt_count: 0, notification_kind: "relay",
  recipient_email: privateRecipient, delivery_payload: null,
  message_snapshot: { provider_name: "<Provider>", sender_name: "Customer", sender_email: "reply@example.invalid",
    sender_phone: null, subject: "An inquiry", message: "<script>unsafe</script>\nInquiry body" },
};
function reset() {
  state.compiled = []; state.sent = []; state.options = []; state.thrown = null; state.hold = false;
  state.reply = { accepted: [privateRecipient], rejected: [] };
  env.SMTP_HOST = "smtp.resend.com"; env.SMTP_PASSWORD = smtpSecret; env.APP_BASE_URL = "https://myrealhub.ca"; env.NODE_ENV = "test";
}
test("preparation saves complete MIME, stable headers, private envelope and a non-reusable credential binding", async () => {
  reset();
  const payload = await api.prepareInquiryEmail(job, secret);
  assert.equal(payload.recipient, privateRecipient);
  assert.equal(payload.message_id, "<inquiry-" + job.idempotency_key + "@myrealhub.ca>");
  assert.match(payload.transport_binding, /^[a-f0-9]{64}$/);
  const raw = Buffer.from(payload.raw_base64, "base64").toString();
  assert.match(raw, /Resend-Idempotency-Key:/); assert.match(raw, /Message-ID:/); assert.match(raw, /Date:/);
  assert.ok(!raw.includes(secret)); assert.ok(!raw.includes(smtpSecret));
  assert.ok(!JSON.stringify(payload).includes(smtpSecret));
  assert.match(String(state.compiled[0].html), /&lt;script&gt;/);
  assert.ok(!String(state.compiled[0].html).includes("<script>"));
  assert.equal(state.compiled[0].replyTo, "reply@example.invalid");
  assert.equal(state.sent.length, 0);
});
test("retry sends the persisted raw bytes without regenerating dates, MIME or template links", async () => {
  reset();
  const payload = await api.prepareInquiryEmail(job, secret);
  const original = payload.raw_base64;
  env.APP_BASE_URL = "https://changed.myrealhub.ca";
  assert.equal((await api.sendPreparedInquiryEmail(payload, job, secret)).outcome, "accepted");
  assert.equal((await api.sendPreparedInquiryEmail(payload, job, secret)).outcome, "accepted");
  assert.equal(state.compiled.length, 1);
  for (const sent of state.sent) {
    assert.equal((sent.raw as Buffer).toString("base64"), original);
    assert.deepEqual(JSON.parse(JSON.stringify(sent.envelope)), { from: "no-reply@myrealhub.ca", to: [privateRecipient] });
  }
  const transport = state.options.find(value => value.socket)!;
  assert.equal(transport.logger, false); assert.equal(transport.debug, false);
  assert.equal(transport.disableFileAccess, true); assert.equal(transport.disableUrlAccess, true);
});
test("unsupported remote SMTP and changed credentials stop rather than weaken provider deduplication", async () => {
  reset(); env.SMTP_HOST = "smtp.other-service.invalid";
  await assert.rejects(api.prepareInquiryEmail(job, secret), (error: unknown) => (error as {code:string}).code === "worker_configuration_invalid");
  reset(); const payload = await api.prepareInquiryEmail(job, secret);
  env.SMTP_PASSWORD = "rotated-server-only-key";
  await assert.rejects(api.sendPreparedInquiryEmail(payload, job, secret), (error: unknown) => (error as {code:string}).code === "sender_configuration_changed");
  assert.equal(state.sent.length, 0);
});
test("malformed payload, recipient or provider key cannot be sent", async () => {
  reset(); const payload = await api.prepareInquiryEmail(job, secret);
  for (const change of [
    { recipient: "attacker@example.invalid" }, { raw_base64: "invalid" },
    { version: 2 }, { message_id: "<changed@example.invalid>" },
  ]) assert.throws(() => api.validatePreparedInquiryEmail({ ...payload, ...change }, job, secret));
  assert.equal(state.sent.length, 0);
});
test("SMTP classification distinguishes explicit rejection from uncertain network outcomes without diagnostics", () => {
  reset();
  for (const [error, outcome, code] of [
    [{ responseCode: 450, response: "450 retry after 180 seconds private-worker@example.invalid" }, "temporary_failure", "smtp_temporary_failure"],
    [{ responseCode: 550, message: smtpSecret }, "permanent_failure", "smtp_permanent_rejection"],
    [{ code: "EAUTH", responseCode: 535, message: smtpSecret }, "permanent_failure", "smtp_authentication_failed"],
    [{ code: "ETIMEDOUT", message: smtpSecret }, "unknown", "smtp_outcome_unknown"],
    [{ code: "ECONNRESET", message: smtpSecret }, "unknown", "smtp_outcome_unknown"],
  ] as const) {
    const result = api.classifyInquirySmtpError(error);
    assert.equal(result.outcome, outcome); assert.equal(result.errorCode, code);
    assert.ok(!JSON.stringify(result).includes(smtpSecret)); assert.ok(!JSON.stringify(result).includes(privateRecipient));
  }
  const delayed = api.classifyInquirySmtpError({ responseCode: 450, response: "try again in 180 seconds" });
  assert.equal("retryAfterSeconds" in delayed && delayed.retryAfterSeconds, 180);
});
test("only confirmed acceptance of the exact single recipient reports accepted", async () => {
  reset(); const payload = await api.prepareInquiryEmail(job, secret);
  for (const reply of [{ accepted: [], rejected: [] }, { accepted: ["other@example.invalid"], rejected: [] },
    { accepted: [privateRecipient], rejected: [privateRecipient] }, { messageId: "alone-is-not-proof" }]) {
    state.reply = reply;
    assert.equal((await api.sendPreparedInquiryEmail(payload, job, secret)).outcome, "unknown");
  }
});
test("internationalized recipient domains match their canonical SMTP acceptance", async () => {
  reset();
  const international = { ...job, recipient_email: "private@bücher.example" };
  const payload = await api.prepareInquiryEmail(international, secret);
  state.reply = { accepted: ["private@xn--bcher-kva.example"], rejected: [] };
  assert.equal((await api.sendPreparedInquiryEmail(payload, international, secret)).outcome, "accepted");
});
test("total SMTP deadline destroys the owned socket and retains uncertainty", async () => {
  reset(); const payload = await api.prepareInquiryEmail(job, secret);
  state.hold = true;
  assert.equal((await api.sendPreparedInquiryEmail(payload, job, secret, 10)).outcome, "unknown");
  const socket = state.options.find(value => value.socket)!.socket as { destroyed: boolean };
  assert.equal(socket.destroyed, true);
});
