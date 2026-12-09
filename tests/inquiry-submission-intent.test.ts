import assert from "node:assert/strict";
import { test } from "node:test";
import { inquiryIntentStore, InquiryIntentError } from "../lib/inquiries/submission-intent";
import { type InquirySubmissionReceipt } from "../lib/inquiries/submission";

const userId = "98000000-0000-4000-8000-000000000001";
const providerId = "98000000-0000-4000-8100-000000000011";
const submissionId = "98000000-0000-4000-8200-000000000001";
const nextId = "98000000-0000-4000-8200-000000000002";
const contactRequestId = "98000000-0000-4000-8300-000000000001";
const scope = { userId, providerId };
const receipt: InquirySubmissionReceipt = {
  submissionId, providerId, contactRequestId, createdAt: "2026-12-04T00:00:00Z",
  created: true, deliveryMethod: "email", emailDeliveryStatus: "pending",
};
function memory() {
  const values = new Map<string, string>();
  return { values, getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); } };
}

test("repeated attempts and page reloads reuse the persisted pending inquiry identifier", () => {
  const storage = memory();
  let generated = 0;
  const intents = inquiryIntentStore(storage, () => { generated++; return submissionId; });
  const initial = intents.getOrCreate(scope);
  assert.deepEqual(intents.getOrCreate(scope), initial);
  const reloaded = inquiryIntentStore(storage, () => { throw new Error("must not generate again"); });
  assert.deepEqual(reloaded.getOrCreate(scope), initial);
  assert.equal(generated, 1);
  assert.equal(initial.status, "pending");
});

test("account and provider scoping keeps other inquiry intents independent", () => {
  const storage = memory();
  const ids = [submissionId, nextId, contactRequestId];
  const intents = inquiryIntentStore(storage, () => ids.shift()!);
  assert.equal(intents.getOrCreate(scope).submissionId, submissionId);
  assert.equal(intents.getOrCreate({ ...scope, userId: nextId }).submissionId, nextId);
  assert.equal(intents.getOrCreate({ ...scope, providerId: nextId }).submissionId, contactRequestId);
  assert.equal(intents.getOrCreate(scope).submissionId, submissionId);
});

test("saved receipts survive reloads until the user explicitly begins another inquiry", () => {
  const storage = memory();
  const intents = inquiryIntentStore(storage, () => submissionId);
  intents.getOrCreate(scope);
  const saved = intents.markSaved(scope, receipt);
  assert.equal(saved.status, "saved");
  const reloaded = inquiryIntentStore(storage, () => nextId);
  assert.deepEqual(reloaded.getOrCreate(scope), saved);
  assert.equal(reloaded.beginAnother(scope, submissionId).submissionId, nextId);
  assert.equal(reloaded.read(scope)?.status, "pending");
});

test("uncertain pending requests cannot rotate their identifier", () => {
  const storage = memory();
  const intents = inquiryIntentStore(storage, () => submissionId);
  intents.getOrCreate(scope);
  assert.throws(() => intents.beginAnother(scope, submissionId), InquiryIntentError);
  assert.equal(intents.read(scope)?.submissionId, submissionId);
});

test("late receipts cannot overwrite a newer intent or a different conversation", () => {
  const storage = memory();
  const ids = [submissionId, nextId];
  const intents = inquiryIntentStore(storage, () => ids.shift()!);
  intents.getOrCreate(scope);
  intents.markSaved(scope, receipt);
  assert.throws(() => intents.markSaved(scope, { ...receipt, contactRequestId: nextId }), InquiryIntentError);
  intents.beginAnother(scope, submissionId);
  assert.throws(() => intents.markSaved(scope, receipt), InquiryIntentError);
  assert.throws(() => intents.beginAnother(scope, submissionId), InquiryIntentError);
  assert.equal(intents.read(scope)?.submissionId, nextId);
});

test("a receipt for another provider cannot settle the current intent", () => {
  const storage = memory();
  const intents = inquiryIntentStore(storage, () => submissionId);
  intents.getOrCreate(scope);
  assert.throws(() => intents.markSaved(scope, { ...receipt, providerId: nextId }), InquiryIntentError);
  assert.equal(intents.read(scope)?.status, "pending");
});

test("blocked or silently failing storage never enables a fresh unstored inquiry", () => {
  const unavailable = inquiryIntentStore({
    getItem: () => { throw new Error("blocked"); }, setItem: () => {},
  }, () => submissionId);
  assert.throws(() => unavailable.getOrCreate(scope), InquiryIntentError);
  const unwritable = inquiryIntentStore({
    getItem: () => null, setItem: () => { throw new Error("quota"); },
  }, () => submissionId);
  assert.throws(() => unwritable.getOrCreate(scope), InquiryIntentError);
  const silent = inquiryIntentStore({ getItem: () => null, setItem: () => {} }, () => submissionId);
  assert.throws(() => silent.getOrCreate(scope), InquiryIntentError);
});

test("corrupt or unrecognized persisted data fails closed without discarding a possible committed key", () => {
  for (const value of ["bad json", "null", "[]", "{}", JSON.stringify({
    version: 2, status: "pending", submissionId,
  }), JSON.stringify({ version: 1, status: "saved", submissionId }), JSON.stringify({
    version: 1, status: "pending", submissionId, message: "Do not retain message text",
  })]) {
    const intents = inquiryIntentStore({
      getItem: () => value, setItem: () => { throw new Error("must not overwrite"); },
    }, () => { throw new Error("must not regenerate"); });
    assert.throws(() => intents.getOrCreate(scope), InquiryIntentError);
  }
});

test("storage contains only opaque IDs and state, including after a successful receipt", () => {
  const storage = memory();
  const intents = inquiryIntentStore(storage, () => submissionId);
  intents.getOrCreate(scope);
  intents.markSaved(scope, receipt);
  assert.deepEqual(JSON.parse([...storage.values.values()][0]), {
    version: 1, status: "saved", submissionId, contactRequestId,
  });
});

test("invalid scopes or generated identifiers fail safely", () => {
  const storage = memory();
  assert.throws(() => inquiryIntentStore(storage, () => "bad").getOrCreate(scope), InquiryIntentError);
  assert.throws(() => inquiryIntentStore(storage, () => submissionId).getOrCreate({
    ...scope, userId: "bad",
  }), InquiryIntentError);
  const intents = inquiryIntentStore(storage, () => submissionId);
  intents.getOrCreate(scope);
  intents.markSaved(scope, receipt);
  assert.throws(() => intents.beginAnother(scope, submissionId), InquiryIntentError, "new inquiry must have a new ID");
  assert.equal(intents.read(scope)?.status, "saved");
});
