import assert from "node:assert/strict";
import { test } from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ACCOUNT_SETTINGS_CONFLICT_MESSAGE, getAccountSettingsRevision, saveAccountProfile } from "../lib/settings/account-save";

test("account versions preserve bigint precision and reject missing or invalid versions", () => {
  assert.equal(getAccountSettingsRevision("9223372036854775807"), "9223372036854775807");
  for (const value of [null, undefined, "", "0", "-1", "01", "1.5", "9223372036854775808", Number.MAX_SAFE_INTEGER + 1]) {
    assert.equal(getAccountSettingsRevision(value), null);
  }
});

test("an account save sends the loaded version and accepts the returned exact version", async () => {
  const fields = { full_name: "Customer", bio: "Biography" };
  const client = { rpc: async (name: string, args: unknown) => {
    assert.equal(name, "save_account_profile");
    assert.deepEqual(args, { expected_revision: "9007199254740993", profile_fields: fields });
    return { data: { settings_revision: "9007199254740994" }, error: null };
  } } as unknown as SupabaseClient;
  assert.deepEqual(await saveAccountProfile(client, "9007199254740993", fields), { revision: "9007199254740994", error: null });
});

test("a database conflict produces the reload warning without adopting a newer version", async () => {
  const client = { rpc: async () => ({ data: null, error: { code: "PT409" } }) } as unknown as SupabaseClient;
  assert.deepEqual(await saveAccountProfile(client, "1", {}), { revision: null, error: ACCOUNT_SETTINGS_CONFLICT_MESSAGE });
});

test("failed or ambiguous saves never report success or advance the account version", async () => {
  for (const reply of [
    { data: { settings_revision: "2" }, error: { code: "42501" } },
    { data: null, error: null },
    { data: { settings_revision: "0" }, error: null },
    { data: { settings_revision: 9007199254740992 }, error: null },
  ]) {
    const client = { rpc: async () => reply } as unknown as SupabaseClient;
    const result = await saveAccountProfile(client, "1", {});
    assert.equal(result.revision, null);
    assert.match(result.error!, /reload/);
  }
  const client = { rpc: async () => { throw new Error("offline"); } } as unknown as SupabaseClient;
  assert.equal((await saveAccountProfile(client, "1", {})).revision, null);
});
