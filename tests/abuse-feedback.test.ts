import assert from "node:assert/strict";
import { test } from "node:test";
import { abuseFeedbackMessage, readAbuseFeedback } from "../lib/abuse/feedback";

test("quota feedback accepts only bounded server wait metadata", () => {
  assert.deepEqual(readAbuseFeedback({ code: "PT429", details: '{"retry_after_seconds":61}' }), { kind: "limited", retryAfterSeconds: 61 });
  for (const details of ["bad", "{}", '{"retry_after_seconds":0}', '{"retry_after_seconds":-1}',
    '{"retry_after_seconds":86401}', '{"retry_after_seconds":1.2}', '{"retry_after_seconds":"60"}', "x".repeat(513)]) {
    assert.deepEqual(readAbuseFeedback({ code: "PT429", details, message: "private@example.invalid SECRET" }), { kind: "limited", retryAfterSeconds: null });
  }
});
test("quota configuration and concurrency failures are unavailable, never allowed", () => {
  for (const code of ["55000", "55P03", "40001"]) assert.deepEqual(readAbuseFeedback({ code }), { kind: "unavailable" });
  for (const value of [null, "PT429", {}, {code:"42501"}, {code:"FETCH_ERROR"}]) assert.equal(readAbuseFeedback(value), null);
});
test("retry guidance rounds safely and never echoes diagnostic strings", () => {
  for (const [seconds, label] of [[1,"1 second"],[59,"59 seconds"],[60,"1 minute"],[61,"2 minutes"]] as const) {
    assert.ok(abuseFeedbackMessage("messages", {kind:"limited",retryAfterSeconds:seconds}).includes(label));
  }
  assert.match(abuseFeedbackMessage("inquiries", {kind:"limited",retryAfterSeconds:null}), /later/);
  assert.match(abuseFeedbackMessage("messages", {kind:"unavailable"}), /Keep your changes/);
});
