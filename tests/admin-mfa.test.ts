import assert from "node:assert/strict";
import { test } from "node:test";
import { loadServerModule } from "./helpers/server-module";

async function guard(role: string | null, verified: unknown, error = false) {
  const state = { role, verified, error, calls: [] as string[] };
  const session = await loadServerModule<{
    requireProfileRole(role: string): Promise<{ role: string }>;
    requireProfileCapability(capability: string): Promise<{ role: string }>;
  }>("lib/auth/session.ts", {
    react: "export const cache=fn=>fn;",
    "next/navigation": "export const redirect=path=>{throw Error('redirect:'+path)};",
    "@/lib/supabase/server": `export const getServerSupabaseClient=async()=>({
      auth:{getClaims:async()=>({data:{claims:state.role?{sub:'fixture',user_metadata:{aal:'aal2'}}:{}}})},
      from:()=>({ select:()=>({eq:()=>({maybeSingle:async()=>({data:{role:state.role}})})}) }),
      rpc:async name=>{state.calls.push(name);return {data:state.verified,error:state.error?{}:null}}
    });`,
  }, { state });
  return { session, state };
}

test("administrator pages and actions require positive database assurance", async () => {
  for (const answer of [false, "true", null, undefined, { verified: true }, true]) {
    const { session, state } = await guard("admin", answer, answer === true);
    await assert.rejects(session.requireProfileRole("admin"), /redirect:\/admin\/verify/);
    await assert.rejects(session.requireProfileCapability("administer_platform"), /redirect:\/admin\/verify/);
    assert.deepEqual(state.calls, ["admin_session_verified", "admin_session_verified"]);
  }
  const { session } = await guard("admin", true);
  assert.equal((await session.requireProfileRole("admin")).role, "admin");
});

test("ordinary accounts and anonymous visitors never reach the administrator MFA check", async () => {
  for (const role of ["user", "provider", null]) {
    const { session, state } = await guard(role, true);
    await assert.rejects(session.requireProfileRole("admin"), /redirect:\/(login|dashboard|provider)/);
    if (role) assert.equal((await session.requireProfileRole(role)).role, role);
    assert.deepEqual(state.calls, []);
  }
});
