import assert from "node:assert/strict";
import { test } from "node:test";
import { assertStagingProject } from "../scripts/check-staging-environment.mjs";

const manifest = { productionSupabaseProjectRef: "eywzwkfeghbhwtsnjuti", stagingSupabaseProjectRef: "ylughhlwfipftnqrwrim" };
test("the staging operator accepts only the registered staging link", () => {
  assert.equal(assertStagingProject(manifest, manifest.stagingSupabaseProjectRef), manifest.stagingSupabaseProjectRef);
});
test("a production or unrelated workdir is rejected before a database command", () => {
  for (const link of [manifest.productionSupabaseProjectRef, "abcdefghijklmnopqrst", ""]) {
    assert.throws(() => assertStagingProject(manifest, link), /Staging target guard failed/);
  }
});
test("a staging manifest accidentally set to production is rejected", () => {
  assert.throws(() => assertStagingProject({ ...manifest, stagingSupabaseProjectRef: manifest.productionSupabaseProjectRef }, manifest.productionSupabaseProjectRef), /Staging target guard failed/);
});
test("an unconfigured or malformed staging identity is rejected", () => {
  for (const stagingSupabaseProjectRef of [null, "invalid", "https://example.test"]) {
    assert.throws(() => assertStagingProject({ ...manifest, stagingSupabaseProjectRef }, stagingSupabaseProjectRef ?? ""), /Staging target guard failed/);
  }
});
