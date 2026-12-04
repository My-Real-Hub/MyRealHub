import assert from "node:assert/strict";
import { before, test } from "node:test";
import { loadServerModule } from "./helpers/server-module";
import type { deliverProviderInquiryEmail } from "../lib/email/inquiry-delivery";

const privateEmail = "private-inquiry@example.invalid";
const state = { admin: null as unknown, mailResult: { ok: true } as unknown, mails: [] as unknown[], records: [] as Record<string, unknown>[], logs: [] as unknown[][] };
let deliver: typeof deliverProviderInquiryEmail;
before(async () => {
  const loaded = await loadServerModule<{ deliverProviderInquiryEmail: typeof deliverProviderInquiryEmail }>("lib/email/inquiry-delivery.ts", {
    "@/lib/supabase/admin": "export const getSupabaseAdminClient=()=>state.admin;",
    "./provider-inquiries": "export const getProviderConversationUrl=id=>'https://fixture.invalid/provider/dashboard?inquiry='+id;export const sendProviderInquiryRelayEmail=async value=>{state.mails.push(value);return state.mailResult};export const sendProviderInquiryNotificationEmail=sendProviderInquiryRelayEmail;",
  }, { state, console: { error: (...args: unknown[]) => state.logs.push(args) } });
  deliver = loaded.deliverProviderInquiryEmail;
});
const input = { requestId: "97000000-0000-4000-8200-000000000001", providerId: "97000000-0000-4000-8100-000000000011", deliveryMethod: "email" as const, providerName: "Fixture business", senderEmail: "customer@example.invalid", senderName: "Customer", senderPhone: null, subject: "Inquiry", message: "Fixture message" };
function setup(options: { missingEmail?: boolean; lookupError?: boolean; ackError?: boolean; throws?: boolean } = {}) {
  state.mails = []; state.records = []; state.logs = []; state.mailResult = { ok: true };
  state.admin = {
    from: (table: string) => {
      assert.equal(table, "provider_notification_preferences");
      return { select: () => ({ eq: (field: string, id: string) => {
        assert.equal(field, "provider_profile_id"); assert.equal(id, input.providerId);
        return { maybeSingle: async () => {
          if (options.throws) throw new Error(`lookup ${privateEmail} password-canary`);
          return { data: { notification_email: options.missingEmail ? "" : privateEmail }, error: options.lookupError ? { message: privateEmail } : null };
        } };
      } }) };
    },
    rpc: async (_name: string, args: Record<string, unknown>) => {
      state.records.push(args);
      return { error: options.ackError ? { message: privateEmail } : null };
    },
  };
}
test("a private recipient is used server-side and only an acknowledged accepted send reports sent", async () => {
  setup();
  assert.equal(await deliver(input), "sent");
  assert.equal((state.mails[0] as { recipientEmail: string }).recipientEmail, privateEmail);
  assert.equal(state.records[0].target_email_delivery_status, "sent");
  assert.equal(state.records[0].target_contact_request_id, input.requestId);
});
test("missing trusted credentials cannot send or claim delivery", async () => {
  setup(); state.admin = null;
  assert.equal(await deliver(input), "unconfirmed");
  assert.equal(state.mails.length, 0); assert.equal(state.records.length, 0);
});
test("SMTP failure records generic failure rather than private diagnostics", async () => {
  setup(); state.mailResult = { ok: false, error: `private transport ${privateEmail} password-canary` };
  assert.equal(await deliver(input), "failed");
  assert.equal(state.records[0].target_email_delivery_error, "Email delivery failed.");
  assert.ok(!JSON.stringify({ records: state.records, logs: state.logs }).includes(privateEmail));
});
test("lookup errors, missing recipients and thrown errors do not disclose private data", async () => {
  for (const options of [{ missingEmail: true }, { lookupError: true }, { throws: true }]) {
    setup(options);
    assert.equal(await deliver(input), "failed");
    assert.equal(state.mails.length, 0);
    assert.ok(!JSON.stringify({ records: state.records, logs: state.logs }).includes(privateEmail));
  }
});
test("a successful send with a failed acknowledgement is reported as unconfirmed", async () => {
  setup({ ackError: true });
  assert.equal(await deliver(input), "unconfirmed");
  assert.equal(state.mails.length, 1);
  assert.ok(!JSON.stringify(state.logs).includes(privateEmail));
});
