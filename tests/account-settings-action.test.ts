import assert from "node:assert/strict";
import { before, test } from "node:test";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import type { AccountSettingsFormState } from "../app/settings/actions";

let save: (previous: AccountSettingsFormState, form: FormData) => Promise<AccountSettingsFormState>;
const idle: AccountSettingsFormState = { status: "idle", message: "", fieldErrors: {} };
before(async () => {
  const root = fileURLToPath(new URL("../", import.meta.url));
  const result = await build({
    entryPoints: [root + "app/settings/actions.ts"], bundle: true, write: false,
    platform: "node", format: "cjs", tsconfig: root + "tsconfig.json",
    plugins: [{ name: "account-action-dependencies", setup(builder) {
      builder.onResolve({ filter: /^(next\/cache|@\/lib\/auth\/session|@\/lib\/supabase\/server)$/ }, args => ({ path: args.path, namespace: "fixture" }));
      builder.onLoad({ filter: /.*/, namespace: "fixture" }, args => ({ loader: "js", contents:
        args.path === "next/cache" ? "export const revalidatePath=(path)=>globalThis.__accountFixture.paths.push(path);"
          : args.path.endsWith("session") ? "export const requireProfileCapability=async()=>({id:'96000000-0000-4000-8000-000000000001',email:'current@example.invalid',role:'user'});"
            : "export const getServerSupabaseClient=async()=>globalThis.__accountFixture.client;" }));
    } }],
  });
  const compiled = { exports: {} as Record<string, unknown> };
  new Function("module", "exports", "require", result.outputFiles[0].text)(compiled, compiled.exports, createRequire(import.meta.url));
  save = compiled.exports.saveAccountSettings as typeof save;
});

function fixture(options: { conflict?: boolean; emailError?: boolean; immediateEmailChange?: boolean } = {}) {
  const calls: string[] = [];
  const paths: string[] = [];
  const client = {
    auth: {
      getUser: async () => ({ data: { user: { email: "current@example.invalid" } } }),
      updateUser: async () => { calls.push("request-email"); return { data: { user: { email: options.immediateEmailChange ? "new@example.invalid" : "current@example.invalid" } }, error: options.emailError ? { message: "Email limit reached" } : null }; },
    },
    rpc: async () => { calls.push("save-profile"); return options.conflict
      ? { data: null, error: { code: "PT409" } }
      : { data: { settings_revision: "3" }, error: null }; },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null }) }) }) }),
  };
  Object.assign(globalThis, { __accountFixture: { client, paths } });
  const form = new FormData();
  for (const [key, value] of Object.entries({ expectedSettingsRevision: "2", displayName: "Updated name", email: "new@example.invalid", phone: "", bio: "Biography", profileImagePath: "" })) form.set(key, value);
  return { form, calls, paths };
}

test("a stale personal form cannot request an email change", async () => {
  const { form, calls } = fixture({ conflict: true });
  const result = await save(idle, form);
  assert.equal(result.status, "error");
  assert.equal(result.reloadRequired, true);
  assert.match(result.message, /changed after/);
  assert.deepEqual(calls, ["save-profile"]);
});
test("a current personal form saves before requesting an email change", async () => {
  const { form, calls, paths } = fixture();
  const result = await save(idle, form);
  assert.equal(result.status, "success");
  assert.equal(result.revision, "3");
  assert.deepEqual(calls, ["save-profile", "request-email"]);
  assert.ok(paths.includes("/settings"));
});
test("an email request failure explains that personal details were saved and retains their version", async () => {
  const { form } = fixture({ emailError: true });
  const result = await save(idle, form);
  assert.equal(result.status, "error");
  assert.equal(result.revision, "3");
  assert.match(result.message, /details were saved/);
  assert.ok(result.fieldErrors.email);
  assert.equal(result.reloadRequired, undefined);
});
test("correctable validation errors retain the submitted version without any write", async () => {
  const { form, calls } = fixture();
  form.set("email", "invalid");
  const result = await save(idle, form);
  assert.equal(result.status, "error");
  assert.equal(result.revision, "2");
  assert.deepEqual(calls, []);
});
test("saving unchanged email does not send any Auth email", async () => {
  const { form, calls } = fixture();
  form.set("email", "current@example.invalid");
  assert.equal((await save(idle, form)).status, "success");
  assert.deepEqual(calls, ["save-profile"]);
});

test("pending email changes keep the current verified address in use and explain the confirmations", async () => {
  const { form } = fixture();
  const result = await save(idle, form);
  assert.equal(result.status, "success");
  assert.match(result.message, /current address stays in use/);
  assert.equal(result.reloadRequired, undefined);
});

test("an immediately completed Auth email change requires a fresh form version", async () => {
  const { form } = fixture({ immediateEmailChange: true });
  const result = await save(idle, form);
  assert.equal(result.status, "success");
  assert.equal(result.reloadRequired, true);
  assert.match(result.message, /email address was updated/);
});
