import assert from "node:assert/strict";
import { test } from "node:test";
import environments from "../config/deployment-environments.json";
import { assertEnvironmentIsolation, getEnvironmentIsolationProblems } from "../lib/deployment/environment";

const productionUrl = `https://${environments.productionSupabaseProjectRef}.supabase.co`;
const jwt = (ref: string) => `header.${Buffer.from(JSON.stringify({ ref, role: "service_role" })).toString("base64url")}.fixture-signature`;

test("a production deployment accepts its backend and production URLs", () => {
  assertEnvironmentIsolation({ VERCEL_ENV: "production", NEXT_PUBLIC_SUPABASE_URL: productionUrl,
    APP_BASE_URL: "https://myrealhub.ca", NEXT_PUBLIC_SITE_URL: "https://myrealhub.ca",
    SUPABASE_SERVICE_ROLE_KEY: jwt(environments.productionSupabaseProjectRef), INQUIRY_EMAIL_WORKER_ENABLED: "true" });
});

test("local development and Preview cannot use the production backend, including on CI", () => {
  for (const extra of [{}, { VERCEL_ENV: "preview" }, { CI: "true" }]) {
    assert.ok(getEnvironmentIsolationProblems({ ...extra, NEXT_PUBLIC_SUPABASE_URL: productionUrl })
      .includes("production_backend_outside_production"));
  }
});

test("production rejects a local or unrelated backend", () => {
  for (const url of ["http://127.0.0.1:54321", "https://unrelated.supabase.co", undefined]) {
    assert.ok(getEnvironmentIsolationProblems({ VERCEL_ENV: "production", NEXT_PUBLIC_SUPABASE_URL: url })
      .includes("production_backend_mismatch"));
  }
});

test("Preview fails closed until its exact staging backend is configured", () => {
  assert.ok(getEnvironmentIsolationProblems({ VERCEL_ENV: "preview", NEXT_PUBLIC_SUPABASE_URL: "https://unrelated.supabase.co" })
    .includes("preview_backend_mismatch"));
  if (environments.stagingSupabaseProjectRef) {
    assertEnvironmentIsolation({ VERCEL_ENV: "preview", NEXT_PUBLIC_SUPABASE_URL: `https://${environments.stagingSupabaseProjectRef}.supabase.co`,
      APP_BASE_URL: "https://staging-fixture.vercel.app", INQUIRY_EMAIL_WORKER_ENABLED: "false" });
  }
});

test("a production legacy service key is rejected on a different nonproduction backend", () => {
  assert.ok(getEnvironmentIsolationProblems({ CI: "true", NEXT_PUBLIC_SUPABASE_URL: "https://fixture.supabase.co",
    SUPABASE_SERVICE_ROLE_KEY: jwt(environments.productionSupabaseProjectRef) })
    .includes("supabase_service_role_key_project_mismatch"));
});

test("production rejects keys belonging to a different backend", () => {
  assert.ok(getEnvironmentIsolationProblems({ VERCEL_ENV: "production", NEXT_PUBLIC_SUPABASE_URL: productionUrl,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: jwt("unrelated") }).includes("next_public_supabase_anon_key_project_mismatch"));
});

test("nonproduction rejects production links and outbound email configuration", () => {
  const problems = getEnvironmentIsolationProblems({ CI: "true", NEXT_PUBLIC_SUPABASE_URL: "https://fixture.supabase.co",
    APP_BASE_URL: "https://myrealhub.ca", NEXT_PUBLIC_SITE_URL: "https://www.myrealhub.ca",
    SMTP_HOST: "smtp.resend.com", SMTP_PASSWORD: "private-canary", INQUIRY_EMAIL_WORKER_ENABLED: "true",
    INQUIRY_EMAIL_WORKER_SECRET: "private-signing-canary" });
  for (const code of ["app_base_url_production_origin", "next_public_site_url_production_origin", "nonproduction_smtp_must_be_absent",
    "nonproduction_worker_must_be_disabled", "nonproduction_worker_secret_must_be_absent"]) assert.ok(problems.includes(code), code);
});

test("loopback mail-capture testing and offline CI fixtures remain usable", () => {
  for (const url of ["http://127.0.0.1:54321", "http://localhost:55821", "http://[::1]:54321"]) {
    assertEnvironmentIsolation({ NEXT_PUBLIC_SUPABASE_URL: url, SMTP_HOST: "127.0.0.1", APP_BASE_URL: "http://localhost:3000" });
  }
  assertEnvironmentIsolation({ CI: "true", NEXT_PUBLIC_SUPABASE_URL: "https://fixture.supabase.co" });
  assertEnvironmentIsolation({});
  assert.ok(getEnvironmentIsolationProblems({ NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321", SMTP_HOST: "smtp.resend.com" })
    .includes("local_smtp_must_use_mail_capture"));
});

test("malformed configuration errors contain diagnostic codes without secret values", () => {
  assert.throws(() => assertEnvironmentIsolation({ NEXT_PUBLIC_SUPABASE_URL: "https://secret-user:secret-password@invalid.test" }),
    error => error instanceof Error && error.message.includes("supabase_url_invalid") && !error.message.includes("secret-user")
      && !error.message.includes("secret-password"));
});
