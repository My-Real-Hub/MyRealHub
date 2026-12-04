import assert from "node:assert/strict";
import { before, test } from "node:test";
import { loadServerModule } from "./helpers/server-module";
import type { sendEmail } from "../lib/email/delivery";

const recipient = "private-notifications@example.invalid";
const secret = "smtp-password-test-canary";
const state = { reply: {} as unknown, thrown: null as Error | null, calls: [] as unknown[], logs: [] as unknown[][] };
let send: typeof sendEmail;
const env: Record<string, string> = { SMTP_HOST: "smtp.fixture.invalid", SMTP_PORT: "465", SMTP_SECURE: "true", SMTP_USER: "fixture-user", SMTP_PASSWORD: secret, SMTP_FROM: "MyRealHub <sender@fixture.invalid>" };
before(async () => {
  const loaded = await loadServerModule<{ sendEmail: typeof sendEmail }>("lib/email/delivery.ts", {
    nodemailer: "export default {createTransport:()=>({sendMail:async message=>{state.calls.push(message);if(state.thrown)throw state.thrown;return state.reply;}})};",
  }, { state, process: { env }, console: { error: (...args: unknown[]) => state.logs.push(args) } });
  send = loaded.sendEmail;
});
const message = { to: recipient, subject: "Fixture inquiry", html: "<p>Fixture message</p>", text: "Fixture message" };
function reset(reply: unknown) { state.reply = reply; state.thrown = null; state.calls = []; state.logs = []; }

test("email success requires acceptance of the actual single recipient", async () => {
  for (const accepted of [[recipient.toUpperCase()], [{ address: recipient }]]) {
    reset({ accepted, rejected: [] });
    assert.deepEqual(JSON.parse(JSON.stringify(await send(message))), { ok: true });
    assert.equal(state.calls.length, 1);
  }
});
test("empty, wrong, partial or malformed SMTP acceptance cannot be reported as success", async () => {
  for (const reply of [
    { accepted: [], rejected: [] },
    { accepted: ["unrelated@example.invalid"], rejected: [] },
    { accepted: [recipient], rejected: [recipient] },
    { accepted: [recipient, "extra@example.invalid"], rejected: [] },
    { messageId: "transport-returned-without-confirmed-recipient" },
  ]) {
    reset(reply);
    assert.equal((await send(message)).ok, false);
  }
});
test("SMTP errors do not disclose private recipients or credentials in results/logs", async () => {
  reset({});
  state.thrown = new Error(`535 AUTH failed for ${recipient} with ${secret}`);
  const result = await send(message);
  assert.equal(result.ok, false);
  const output = JSON.stringify({ result, logs: state.logs });
  assert.ok(!output.includes(recipient));
  assert.ok(!output.includes(secret));
});
test("invalid recipient or reply-to data is rejected before any transport call", async () => {
  reset({ accepted: [recipient], rejected: [] });
  assert.equal((await send({ ...message, to: "bad\r\nBcc: victim@example.invalid" })).ok, false);
  assert.equal((await send({ ...message, replyTo: "not-an-address" })).ok, false);
  assert.equal(state.calls.length, 0);
});
