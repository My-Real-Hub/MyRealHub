import assert from "node:assert/strict";
import { before, test } from "node:test";
import { loadServerModule } from "./helpers/server-module";
import type { getEmailAppBaseUrl, getSmtpConfig } from "../lib/email/config";

const env: Record<string, string> = {};
let config: { getEmailAppBaseUrl: typeof getEmailAppBaseUrl; getSmtpConfig: typeof getSmtpConfig };
before(async () => {
  config = await loadServerModule("lib/email/config.ts", {}, { process: { env } });
});
function setup(extra: Record<string, string> = {}) {
  for (const key of Object.keys(env)) delete env[key];
  Object.assign(env, { NODE_ENV: "production", APP_BASE_URL: "https://myrealhub.ca", SMTP_HOST: "smtp.resend.com", SMTP_PORT: "465", SMTP_USER: "resend", SMTP_PASSWORD: "test-only-smtp-canary", SMTP_FROM: "MyRealHub <no-reply@myrealhub.ca>" }, extra);
}

test("production inquiry links require the configured HTTPS website origin", () => {
  setup({ APP_BASE_URL: "https://MYREALHUB.ca/" });
  assert.equal(config.getEmailAppBaseUrl(), "https://myrealhub.ca");
  setup({ APP_BASE_URL: "", NEXT_PUBLIC_SITE_URL: "https://myrealhub.ca/" });
  assert.equal(config.getEmailAppBaseUrl(), "https://myrealhub.ca");
});

test("production cannot silently send localhost, malformed, credential-bearing or unrelated-path links", () => {
  for (const value of ["", "http://myrealhub.ca", "https://localhost", "https://localhost.", "https://127.1", "https://[::1]", "https://[::ffff:127.0.0.1]", "https://user:private-url-canary@myrealhub.ca", "https://myrealhub.ca/other", "https://myrealhub.ca?x=secret", "https://myrealhub.ca/#fragment", "javascript:alert(1)", "https://myrealhub.ca\\untrusted"]) {
    setup({ APP_BASE_URL: value });
    assert.throws(config.getEmailAppBaseUrl, error => {
      assert.match(String(error), /missing or invalid/);
      assert.ok(!String(error).includes("private-url-canary"));
      return true;
    });
  }
  setup({ APP_BASE_URL: "invalid", NEXT_PUBLIC_SITE_URL: "https://myrealhub.ca" });
  assert.throws(config.getEmailAppBaseUrl, /missing or invalid/);
});

test("local HTTP defaults are limited to development and deployed previews require HTTPS", () => {
  setup({ NODE_ENV: "development", APP_BASE_URL: "" });
  assert.equal(config.getEmailAppBaseUrl(), "http://localhost:3000");
  setup({ NODE_ENV: "development", APP_BASE_URL: "http://127.0.0.1:3001" });
  assert.equal(config.getEmailAppBaseUrl(), "http://127.0.0.1:3001");
  setup({ NODE_ENV: "development", VERCEL_ENV: "preview", APP_BASE_URL: "http://localhost:3000" });
  assert.throws(config.getEmailAppBaseUrl, /missing or invalid/);
});

test("Resend defaults select authenticated implicit TLS on port 465", () => {
  setup();
  const smtp = config.getSmtpConfig();
  assert.ok(smtp?.auth);
  assert.equal(smtp.host, "smtp.resend.com"); assert.equal(smtp.port, 465);
  assert.equal(smtp.secure, true); assert.equal(smtp.requireTLS, false);
});

test("STARTTLS is mandatory for remote SMTP that does not use implicit TLS", () => {
  setup({ SMTP_PORT: "587", SMTP_SECURE: "false" });
  assert.equal(config.getSmtpConfig()?.secure, false);
  assert.equal(config.getSmtpConfig()?.requireTLS, true);
});

test("missing or partial remote SMTP credentials fail configuration rather than anonymous sending", () => {
  const cases: Record<string, string>[] = [{ SMTP_USER: "" }, { SMTP_PASSWORD: "" }, { SMTP_USER: "", SMTP_PASSWORD: "" }];
  for (const extra of cases) {
    setup(extra); assert.equal(config.getSmtpConfig(), null);
  }
});

test("malformed SMTP settings cannot reach a transport", () => {
  const cases: Record<string, string>[] = [
    { SMTP_PORT: "465suffix" }, { SMTP_PORT: "0" }, { SMTP_PORT: "65536" }, { SMTP_PORT: "1.5" },
    { SMTP_SECURE: "off" }, { SMTP_SECURE: "false" }, { SMTP_HOST: "smtp.resend.com:465" },
    { SMTP_HOST: "smtp://smtp.resend.com" }, { SMTP_FROM: "bad\r\nBcc: private@example.invalid" },
    { SMTP_HOST: "smtp..resend.com" },
    { SMTP_FROM: "a@example.invalid,b@example.invalid" }, { SMTP_FROM: "invalid sender" },
  ];
  for (const extra of cases) { setup(extra); assert.equal(config.getSmtpConfig(), null); }
});

test("an unauthenticated loopback mail catcher is development-only", () => {
  setup({ NODE_ENV: "test", SMTP_HOST: "127.0.0.1", SMTP_PORT: "1025", SMTP_USER: "", SMTP_PASSWORD: "" });
  assert.ok(config.getSmtpConfig());
  assert.equal(config.getSmtpConfig()?.requireTLS, false);
  env.NODE_ENV = "production";
  assert.equal(config.getSmtpConfig(), null);
});

test("the actual delivery transport requires STARTTLS and preserves certificate validation", async () => {
  const state = { transport: {} as Record<string, unknown> };
  const loaded = await loadServerModule<{ sendEmail: (message: { to: string; subject: string; html: string; text: string }) => Promise<{ ok: boolean }> }>("lib/email/delivery.ts", {
    nodemailer: "export default {createTransport:options=>{state.transport=options;return {sendMail:async()=>({accepted:['recipient@fixture.invalid'],rejected:[]})}}};",
  }, { state, process: { env: { NODE_ENV: "production", SMTP_HOST: "smtp.resend.com", SMTP_PORT: "587", SMTP_USER: "resend", SMTP_PASSWORD: "test-only-canary", SMTP_FROM: "sender@myrealhub.ca" } } });
  assert.equal((await loaded.sendEmail({ to: "recipient@fixture.invalid", subject: "Fixture", text: "Fixture", html: "<p>Fixture</p>" })).ok, true);
  assert.equal(state.transport.secure, false);
  assert.equal(state.transport.requireTLS, true);
  assert.equal((state.transport.tls as { minVersion: string }).minVersion, "TLSv1.2");
  assert.equal(Object.hasOwn(state.transport.tls as object, "rejectUnauthorized"), false);
  assert.equal(state.transport.disableFileAccess, true);
  assert.equal(state.transport.disableUrlAccess, true);
});
