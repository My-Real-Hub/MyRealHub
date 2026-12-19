import assert from "node:assert/strict";
import { before, test } from "node:test";
import { loadServerModule } from "./helpers/server-module";
import { idleEmailOperationState as idle, emailOperationLabel, type EmailOperationFormState } from "../lib/inquiries/email-operations";

type Action = (state: EmailOperationFormState, form: FormData) => Promise<EmailOperationFormState>;
let recover: Action, pause: Action, resume: Action;
const ids = {
  administratorId: "b2000000-0000-4000-8000-000000000091",
  requestId: "b2000000-0000-4000-8000-000000000001",
  jobId: "b2000000-0000-4000-8100-000000000001",
  operationId: "b2000000-0000-4000-8200-000000000001",
};
const fixture = {
  profile: { id: ids.administratorId, role: "admin" } as {id: string; role: string} | null,
  calls: [] as {name: string; args: Record<string, unknown>}[],
  paths: [] as string[],
  error: null as {code: string; message: string} | null,
  throwError: false,
  badReceipt: false,
  workerReady: true,
  verified: true,
};
before(async () => {
  const actions = await loadServerModule<{ recoverInquiryEmail: Action; pauseInquiryEmailDispatch: Action; resumeInquiryEmailDispatch: Action }>(
    "app/admin/dashboard/email/actions.ts", {
      "next/cache": "export const revalidatePath=path=>fixture.paths.push(path);",
      "@/lib/auth/session": "export const getCurrentProfile=async()=>fixture.profile; export const administratorVerified=async()=>fixture.verified;",
      "@/lib/email/inquiry-worker-signature": "export const getInquiryWorkerSecret=()=>fixture.workerReady?'PRIVATE fixture signing key':null;",
      "@/lib/supabase/server": "export const getServerSupabaseClient=async()=>({rpc:async(name,args)=>{fixture.calls.push({name,args});if(fixture.throwError)throw Error('PRIVATE transport');return {error:fixture.error,data:fixture.badReceipt?{}:name==='pause_inquiry_email_dispatch'?{enabled:false}:name==='resume_inquiry_email_dispatch'?{enabled:true}:{request_id:args.target_request_id,job_id:'b2000000-0000-4000-8100-000000000002'}};}});",
    }, { fixture, FormData, BigInt },
  );
  recover = actions.recoverInquiryEmail; pause = actions.pauseInquiryEmailDispatch;
  resume = actions.resumeInquiryEmailDispatch;
});
function form(changes: Record<string, string> = {}) {
  fixture.profile = { id: ids.administratorId, role: "admin" };
  fixture.calls = []; fixture.paths = []; fixture.error = null; fixture.throwError = false; fixture.badReceipt = false; fixture.workerReady = true;
  const data = new FormData();
  for (const [key, value] of Object.entries({ ...ids, expectedRevision: "2", expectedRequestUpdatedAt: "2026-12-04T12:10:00.123456+00:00", ...changes })) data.set(key, value);
  return data;
}
test("password-only admin cannot pause, resume or recover email jobs", async () => {
  fixture.verified = false;
  try {
    for (const operation of [pause, resume, recover]) {
      assert.equal((await operation(idle, form())).status, "error");
      assert.equal(fixture.calls.length, 0);
    }
  } finally {
    fixture.verified = true;
  }
});
test("recovery uses user-bound RPC and revalidates only after a checked receipt", async () => {
  const result = await recover(idle, form());
  assert.equal(result.status, "success");
  assert.deepEqual(fixture.paths, ["/admin/dashboard/email"]);
  assert.equal(fixture.calls.length, 1);
  const call = fixture.calls[0];
  assert.equal(call.name, "recover_inquiry_email_notification");
  assert.equal(call.args.target_operation_id, ids.operationId);
  assert.equal(call.args.target_expected_revision, "2");
  assert.equal(call.args.target_expected_request_updated_at, null);
  assert.equal(call.args.target_resolution, "definite_failure");
  assert.ok(!JSON.stringify(call).includes("recipient"));
});
test("legacy recovery keeps timestamp precision and passes explicit review", async () => {
  const result = await recover(idle, form({ jobId: "", expectedRevision: "", confirmedNotDelivered: "on" }));
  assert.equal(result.status, "success");
  assert.equal(fixture.calls[0].args.target_expected_request_updated_at, "2026-12-04T12:10:00.123456+00:00");
  assert.equal(fixture.calls[0].args.target_expected_job_id, null);
  assert.equal(fixture.calls[0].args.target_resolution, "confirmed_not_delivered");
});
test("missing, switched, customer and provider sessions cannot reach administrator RPCs", async () => {
  for (const profile of [null, {id: ids.administratorId, role: "user"}, {id: ids.administratorId, role: "provider"}, {id: ids.requestId, role: "admin"}]) {
    const data = form(); fixture.profile = profile;
    assert.equal((await recover(idle, data)).status, "error");
    assert.equal((await pause(idle, data)).status, "error");
    assert.equal((await resume(idle, data)).status, "error");
    assert.equal(fixture.calls.length, 0);
  }
});
test("malformed IDs, revisions and legacy snapshots never reach the database", async () => {
  const invalid: Record<string, string>[] = [
    {requestId:"bad"}, {operationId:""}, {jobId:"bad"}, {expectedRevision:"0"},
    {expectedRevision:"9223372036854775808"}, {expectedRevision:"1.2"},
    {jobId:"",expectedRevision:""}, {jobId:"",expectedRevision:"",expectedRequestUpdatedAt:"bad"},
  ];
  for (const changes of invalid) {
    const data = form(changes);
    if (changes.jobId === "" && !changes.expectedRequestUpdatedAt) data.delete("expectedRequestUpdatedAt");
    assert.equal((await recover(idle, data)).status, "error");
    assert.equal(fixture.calls.length, 0);
  }
});
test("stale recovery preserves conflict status without falsely acknowledging success", async () => {
  const data = form(); fixture.error = { code: "PT409", message: "private@example.invalid" };
  const result = await recover(idle, data);
  assert.equal(result.refreshRequired, true); assert.match(result.message, /changed/);
  assert.deepEqual(fixture.paths, []); assert.ok(!result.message.includes("private@"));
});
test("database independently requires review even when the client omits its checkbox", async () => {
  const data = form(); fixture.error = {code:"22023",message:"inquiry_delivery_review_required"};
  const result = await recover(idle, data);
  assert.equal(result.status, "error"); assert.match(result.message, /confirm/);
  assert.equal(fixture.calls[0].args.target_resolution, "definite_failure");
});
test("unknown outcomes and malformed receipts require refresh and never expose raw errors", async () => {
  for (const action of [recover, pause, resume]) for (const mode of ["throw", "bad-receipt", "error"]) {
    const data = form(); fixture.throwError = mode === "throw"; fixture.badReceipt = mode === "bad-receipt";
    if (mode === "error") fixture.error = {code:"XX000",message:"PRIVATE credentials"};
    const result = await action(idle, data);
    assert.equal(result.status, "error"); assert.equal(result.refreshRequired, true);
    assert.ok(!result.message.includes("PRIVATE")); assert.deepEqual(fixture.paths, []);
  }
});

test("resume checks the deployed worker configuration before any database mutation", async () => {
  const data = form(); fixture.workerReady = false;
  const result = await resume(idle, data);
  assert.equal(result.status, "error"); assert.equal(result.refreshRequired, true);
  assert.match(result.message, /Configure and deploy/);
  assert.deepEqual(fixture.calls, []); assert.deepEqual(fixture.paths, []);
});

test("resume uses a fixed user-bound RPC with no signing key or caller-selected destination", async () => {
  const result = await resume(idle, form({ enabled: "true", endpoint: "https://untrusted.invalid" }));
  assert.equal(result.status, "success");
  assert.deepEqual(JSON.parse(JSON.stringify(fixture.calls)), [{ name: "resume_inquiry_email_dispatch", args: { target_expected_revision: "2" } }]);
  assert.deepEqual(fixture.paths, ["/admin/dashboard/email"]);
  assert.ok(!JSON.stringify(result).includes("PRIVATE"));
});

test("resume rejects invalid revisions and stale responses without reporting success", async () => {
  for (const expectedRevision of ["", "0", "-1", "1.2", "9223372036854775808"]) {
    assert.equal((await resume(idle, form({ expectedRevision }))).status, "error");
    assert.deepEqual(fixture.calls, []);
  }
  const data = form(); fixture.error = { code: "PT409", message: "inquiry_dispatch_changed" };
  const result = await resume(idle, data);
  assert.equal(result.status, "error"); assert.equal(result.refreshRequired, true);
  assert.match(result.message, /changed/); assert.deepEqual(fixture.paths, []);
});

test("resume presents safe prerequisite errors without mislabeling a deployment problem as lost admin access", async () => {
  for (const [code, message, label] of [
    ["42501", "inquiry_email_contract_incomplete", /database protection/],
    ["22023", "worker_signing_key_missing", /signing key/],
    ["22023", "inquiry_email_scheduler_missing", /schedule is missing/],
  ] as const) {
    const data = form(); fixture.error = { code, message };
    const result = await resume(idle, data);
    assert.equal(result.status, "error"); assert.equal(result.refreshRequired, true);
    assert.match(result.message, label); assert.deepEqual(fixture.paths, []);
  }
});
test("pause submits an expected revision and has no enable or caller-selected endpoint input", async () => {
  assert.equal((await pause(idle, form())).status, "success");
  assert.deepEqual(fixture.calls.map(call=>call.name), ["pause_inquiry_email_dispatch"]);
  assert.deepEqual(Object.keys(fixture.calls[0].args), ["target_expected_revision"]);
  assert.deepEqual(fixture.paths, ["/admin/dashboard/email"]);
});
test("unknown diagnostic codes are not echoed into administrator output", () => {
  assert.equal(emailOperationLabel("secret@example.invalid"), "Delivery needs review.");
  assert.match(emailOperationLabel("smtp_outcome_unknown"), /without a confirmed/);
});
