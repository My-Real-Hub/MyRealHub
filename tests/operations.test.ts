import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import environments from "../config/deployment-environments.json";
import { getAuthErrorMessage } from "../lib/auth/feedback";
import { ACCOUNT_PROFILE_ERROR } from "../lib/auth/account";
import { loadServerModule } from "./helpers/server-module";

const sensitive = "person@example.invalid password=synthetic token_hash=secret authorization=private";
const staging = "https://" + environments.stagingSupabaseProjectRef + ".supabase.co";
const production = "https://" + environments.productionSupabaseProjectRef + ".supabase.co";
const database = { runtime_ok: true, dispatch_ok: true, queue_ok: true, quota_ok: true, schedules_off: false };
const serverKey = "synthetic-service-only";
const eventPath = "/rest/v1/rpc/record_runtime_failure";
const statePath = "/rest/v1/rpc/get_operations_health";
const authPath = "/auth/v1/health";

function fixture(preview = false) {
  const env: Record<string, string> = {
    VERCEL_ENV: preview ? "preview" : "production",
    NEXT_PUBLIC_SUPABASE_URL: preview ? staging : production,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: "synthetic-public",
    SUPABASE_SERVICE_ROLE_KEY: serverKey,
    ...(preview ? {} : {
      INQUIRY_EMAIL_WORKER_ENABLED: "true", INQUIRY_EMAIL_WORKER_SECRET: "1".repeat(64),
      SMTP_HOST: "smtp.test.invalid", SMTP_USER: "synthetic", SMTP_PASSWORD: sensitive, SMTP_FROM: "app@test.invalid",
    }),
  };
  const calls: { url: string; init: RequestInit }[] = [];
  const logs: unknown[][] = [];
  const replies = new Map<string, unknown>([
    [authPath, { name: "GoTrue", version: sensitive }],
    [statePath, preview ? { ...database, dispatch_ok: false, quota_ok: false, schedules_off: true } : database],
    ["/storage/v1/bucket/provider-profile-images", { id: "provider-profile-images", public: true }],
    ["/storage/v1/bucket/feedback-screenshots", { id: "feedback-screenshots", public: false }],
    [eventPath, null],
  ]);
  let now = 100_000;
  const context = {
    process: { env }, console: { error: (...args: unknown[]) => logs.push(args) },
    Response, TextDecoder, AbortSignal, Date: { now: () => now },
    fetch: async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      const reply = replies.get(new URL(url).pathname);
      if (reply instanceof Error) throw reply;
      return reply instanceof Response ? reply : Response.json(reply);
    },
  };
  return { env, calls, logs, replies, context, advance: () => { now += 21_000; } };
}

async function health(preview = false) {
  const f = fixture(preview);
  const route = await loadServerModule<{ GET(): Promise<Response> }>("app/api/health/route.ts", {}, f.context);
  return { ...f, get: route.GET };
}

async function expectStatus(response: Response, ok: boolean) {
  assert.equal(response.status, ok ? 200 : 503);
  assert.deepEqual(await response.json(), { ok });
  assert.equal(response.headers.get("cache-control"), "no-store");
}

test("production health is anonymous, bounded and shared, with only fixed outbound destinations", async () => {
  const f = await health();
  await Promise.all(Array.from({ length: 8 }, async () => expectStatus(await f.get(), true)));
  assert.equal(f.calls.length, 4);
  for (const { url, init } of f.calls) {
    const target = new URL(url);
    assert.equal(target.origin, production);
    assert.equal(target.search, "");
    assert.equal(init.redirect, "error");
    assert.equal(init.cache, "no-store");
    assert.ok(init.signal instanceof AbortSignal);
    const headers = new Headers(init.headers);
    assert.equal(headers.get("apikey"), target.pathname === authPath ? "synthetic-public" : serverKey);
    assert.equal(headers.has("cookie"), false);
    assert.equal(init.body, target.pathname === statePath ? "{}" : undefined);
  }
  assert.deepEqual(f.logs, []);
});

test("a failing dependency degrades health, then recovers, without logging provider responses", async () => {
  const f = await health();
  for (const [path, failure] of [
    [authPath, new Error(sensitive)], [authPath, { version: sensitive }],
    [statePath, Response.json({ error: sensitive }, { status: 500 })],
    [statePath, { extra: sensitive }], [statePath, { ...database, runtime_ok: false }],
    [statePath, { ...database, dispatch_ok: false }], [statePath, { ...database, queue_ok: false }],
    [statePath, { ...database, quota_ok: false }],
    ["/storage/v1/bucket/feedback-screenshots", { id: "feedback-screenshots", public: true }],
    ["/storage/v1/bucket/provider-profile-images", new Error(sensitive)],
  ] as const) {
    const good = f.replies.get(path);
    f.replies.set(path, failure);
    await expectStatus(await f.get(), false);
    f.replies.set(path, good);
    f.advance();
    await expectStatus(await f.get(), true);
    f.advance();
  }
  assert.ok(f.logs.length >= 10);
  assert.doesNotMatch(JSON.stringify(f.logs), /person@|synthetic|private|secret|password|token_hash/);
});

test("Preview checks staging with schedules off. Production requires the live worker and SMTP", async () => {
  const f = await health(true);
  await expectStatus(await f.get(), true);
  assert.ok(f.calls.every(c => new URL(c.url).origin === staging));
  f.advance();
  f.replies.set(statePath, database);
  await expectStatus(await f.get(), false);
  for (const key of ["INQUIRY_EMAIL_WORKER_SECRET", "SMTP_PASSWORD", "SUPABASE_SERVICE_ROLE_KEY"]) {
    const prod = await health();
    delete prod.env[key];
    await expectStatus(await prod.get(), false);
  }
});

test("no service key is sent to a misbound project, local app or caller-controlled host", async () => {
  for (const url of [production, staging + "/other", "https://untrusted.invalid", staging + "?secret=test"]) {
    const f = await health(true);
    f.env.NEXT_PUBLIC_SUPABASE_URL = url;
    await expectStatus(await f.get(), false);
    assert.equal(f.calls.length, 0);
  }
  const f = await health();
  delete f.env.VERCEL_ENV;
  await expectStatus(await f.get(), false);
  assert.equal(f.calls.length, 0);
});

test("Auth diagnostics keep the public project identity only on success and suppress raw errors", async () => {
  const f = fixture();
  const route = await loadServerModule<{ GET(): Promise<Response> }>("app/api/supabase/health/route.ts", {}, f.context);
  assert.deepEqual(await (await route.GET()).json(), { ok: true, supabaseUrl: production });
  f.replies.set(authPath, new Error(sensitive));
  await expectStatus(await route.GET(), false);
  delete f.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  await expectStatus(await route.GET(), false);
  assert.equal(getAuthErrorMessage(new Error(sensitive), "safe fallback"), "safe fallback");
  assert.equal(getAuthErrorMessage(new Error(ACCOUNT_PROFILE_ERROR), "fallback"), ACCOUNT_PROFILE_ERROR);
});

test("Next instrumentation records only a fixed event even on telemetry failure", async () => {
  const f = fixture();
  const { onRequestError } = await loadServerModule<{ onRequestError(error: unknown, req: unknown, ctx: unknown): Promise<void> }>(
    "instrumentation.ts", {}, f.context);
  for (const kind of ["render", "route", "action", "proxy", sensitive]) {
    if (kind === sensitive) f.replies.set(eventPath, new Error(sensitive));
    await onRequestError(new Error(sensitive), { path: sensitive, headers: { cookie: sensitive } }, { routeType: kind });
  }
  assert.equal(f.calls.length, 5);
  for (const call of f.calls) assert.equal(call.url, production + eventPath);
  assert.deepEqual(f.calls.map(c => JSON.parse(String(c.init.body)).target_kind), ["render","route","action","proxy","server"]);
  assert.doesNotMatch(JSON.stringify(f.logs), /person@|example|authorization|password|token_hash|synthetic/);
  assert.deepEqual(f.logs.at(-1), ["MyRealHub failure counter unavailable"]);
});

test("admin loaders use only fixed labels for SDK failures", () => {
  const src = readFileSync("app/admin/dashboard/page.tsx", "utf8");
  assert.doesNotMatch(src, /console\./);
  assert.match(src, /recordFailure\("admin_growth"\)/);
  assert.match(src, /recordFailure\("admin_feedback"\)/);
});
