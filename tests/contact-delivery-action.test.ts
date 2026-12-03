import assert from "node:assert/strict";
import { before, test } from "node:test";
import { loadServerModule } from "./helpers/server-module";
import type { submitContactRequest } from "../app/providers/contact-actions";

const accountId = "97000000-0000-4000-8000-000000000001";
const providerId = "97000000-0000-4000-8100-000000000011";
const requestId = "97000000-0000-4000-8200-000000000001";
const state = { actor: null as unknown, provider: null as unknown, inserted: null as unknown, insertError: false, writes: [] as Record<string, unknown>[], sends: [] as Record<string, unknown>[], deliveryResult: "sent", paths: [] as string[] };
let submit: typeof submitContactRequest;
before(async () => {
  const loaded = await loadServerModule<{ submitContactRequest: typeof submitContactRequest }>("app/providers/contact-actions.ts", {
    "next/cache": "export const revalidatePath=value=>state.paths.push(value);",
    "@/lib/auth/session": "export const getCurrentProfile=async()=>state.actor;",
    "@/lib/email/inquiry-delivery": "export const deliverProviderInquiryEmail=async value=>{state.sends.push(value);return state.deliveryResult};",
    "@/lib/supabase/server": `export const getServerSupabaseClient=async()=>({from:table=>table==='provider_profiles'
      ? {select:()=>({eq:()=>({eq:()=>({maybeSingle:async()=>({data:state.provider})})})})}
      : {insert:values=>{state.writes.push(values);return {select:()=>({single:async()=>({data:state.inserted,error:state.insertError?{message:'denied'}:null})})}}}});`,
  }, { state });
  submit = loaded.submitContactRequest;
});
const idle = { status: "idle" as const, message: "", fieldErrors: {} };
function setup(method = "email", initial = "pending") {
  state.actor = { id: accountId, role: "user", email: "customer@example.invalid" };
  state.provider = { id: providerId, user_id: "97000000-0000-4000-8000-000000000011", display_name: "Fixture business", accept_new_inquiries: true };
  state.inserted = { id: requestId, delivery_method: method, email_delivery_status: initial };
  state.insertError = false; state.writes = []; state.sends = []; state.paths = []; state.deliveryResult = "sent";
  const form = new FormData();
  for (const [name, value] of Object.entries({ providerId, name: "Customer", email: "customer@example.invalid", phone: "", subject: "Inquiry", message: "A fixture inquiry", returnPath: "/search" })) form.set(name, value);
  return form;
}
test("inquiry action rejects unauthenticated, administrator, self and unavailable-provider sends before privileged delivery", async () => {
  for (const kind of ["anonymous", "administrator", "self", "unavailable"]) {
    const form = setup();
    if (kind === "anonymous") state.actor = null;
    if (kind === "administrator") state.actor = { id: accountId, role: "admin" };
    if (kind === "self") state.provider = { ...(state.provider as object), user_id: accountId };
    if (kind === "unavailable") state.provider = null;
    assert.equal((await submit(idle, form)).status, "error");
    assert.equal(state.writes.length, 0); assert.equal(state.sends.length, 0);
  }
});
test("forged request IDs, delivery results and private recipients in form data are ignored", async () => {
  const form = setup();
  for (const [key, value] of Object.entries({ requestId: "other-request", sender_user_id: "other-user", email_delivery_status: "sent", email_delivered_at: "forged-time", notificationEmail: "attacker@example.invalid" })) form.set(key, value);
  assert.equal((await submit(idle, form)).status, "success");
  const written = state.writes[0];
  assert.equal(written.sender_user_id, accountId);
  for (const key of ["email_delivery_status", "email_delivered_at", "delivery_method", "notificationEmail"]) assert.ok(!(key in written));
  assert.equal(state.sends[0].requestId, requestId);
  assert.equal(state.sends[0].providerId, providerId);
  assert.ok(!JSON.stringify(state.sends).includes("attacker@example.invalid"));
});
test("no privileged email lookup or send occurs after a denied insert or malformed saved result", async () => {
  for (const failure of ["insert", "result"]) {
    const form = setup();
    if (failure === "insert") state.insertError = true;
    else state.inserted = { id: requestId, delivery_method: "email", email_delivery_status: "sent" };
    assert.equal((await submit(idle, form)).status, "error");
    assert.equal(state.sends.length, 0);
  }
});
test("database-derived preferences control sending and no-notification inquiries remain usable", async () => {
  const form = setup("in_app", "not_requested");
  form.set("email_delivery_status", "pending");
  assert.equal((await submit(idle, form)).status, "success");
  assert.equal(state.sends.length, 0);
});
test("relay failure or uncertain acknowledgement never claims successful relay", async () => {
  for (const result of ["failed", "unconfirmed"]) {
    const form = setup(); state.deliveryResult = result;
    const response = await submit(idle, form);
    assert.equal(response.status, "error");
    assert.match(response.message, /saved/);
    assert.ok(!response.message.includes("securely relayed"));
    assert.ok(state.paths.includes("/dashboard"));
  }
});
test("an optional notification failure preserves the saved in-app inquiry with accurate feedback", async () => {
  const form = setup("in_app"); state.deliveryResult = "failed";
  const result = await submit(idle, form);
  assert.equal(result.status, "success");
  assert.match(result.message, /saved.*notification could not be sent/);
});
