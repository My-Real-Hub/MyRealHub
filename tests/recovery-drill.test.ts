import assert from "node:assert/strict";
import { once } from "node:events";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname } from "node:path";
import { test } from "node:test";
import { createClient } from "@supabase/supabase-js";
import { assertDisposable, buckets, checkFixture, drillRequestOptions, part, withDrillArchive } from "../scripts/lib/recovery-drill.mjs";

const local = {
  runner: "github-hosted", ci: "true", linked: false, project: "MyRealHub",
  url: "http://127.0.0.1:54321", db: "postgresql://postgres:fixture@127.0.0.1:54322/postgres",
  dockerHost: undefined, dockerContext: undefined,
};
test("the recovery drill rejects linked, remote and non-disposable targets", () => {
  assertDisposable(local);
  for (const change of [
    { linked: true }, { ci: "false" }, { runner: "self-hosted" }, { project: "other" },
    { url: "https://example.invalid" }, { url: local.url + "@example.invalid" },
    { db: local.db + "?host=example.invalid" }, { db: local.db.replace("54322", "5432") },
    { dockerContext: "remote" }, { dockerHost: "tcp://example.invalid" },
  ]) {
    assert.throws(() => assertDisposable({ ...local, ...change }), /disposable/);
  }
});

test("Storage sends the first restore upload over a fresh connection to the same origin", async () => {
  const requests: string[] = [];
  const server = createServer((req, res) => {
    requests.push(req.method + " " + req.headers.connection);
    req.resume();
    if (req.headers.apikey !== "fixture") {
      res.writeHead(403).end();
    } else if (req.method === "POST") {
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ Id: "fixture", Key: "images/test.png" }));
    } else {
      res.setHeader("Content-Type", "image/png");
      res.end("synthetic");
    }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const address = server.address();
    assert.ok(address && typeof address === "object");
    const storage = () => createClient("http://127.0.0.1:" + address.port, "fixture", {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { fetch: (url, init) => fetch(url, drillRequestOptions(init)) },
    }).storage.from("images");
    const upload = (client: ReturnType<typeof storage>) =>
      client.upload("test.png", Buffer.from("synthetic"), { contentType: "image/png", upsert: false });
    const source = storage();
    assert.equal((await upload(source)).error, null);
    const file = await source.download("test.png");
    assert.equal(await file.data?.text(), "synthetic");
    server.closeAllConnections();
    const restored = await upload(storage());
    assert.equal(restored.error, null);
    assert.equal(restored.data?.path, "test.png");
    assert.deepEqual(requests, ["POST close", "GET close", "POST close"]);
  } finally {
    server.closeAllConnections();
    server.close();
  }
});

function fixture() {
  const objects = ["avatar.png", "held.png", "removed.png"].map((path, i) => ({
    path, bucket: buckets[i === 1 ? 1 : 0], type: "image/png", data: part(Buffer.from("fixture-" + i)),
  }));
  const refs = objects.map(item => item.bucket + "/" + item.path);
  const snapshot = { sourceId: "first", format: "myrealhub-synthetic-1", objects,
    database: part(Buffer.from("synthetic database")) };
  return { snapshot, refs, ledger: { held: [refs[1]], excluded: [refs[2]] } };
}

test("a newer disposition excludes file bytes while preserving a held file", () => {
  const { snapshot, refs, ledger } = fixture();
  const restored = checkFixture(snapshot, "first", refs, ledger);
  assert.equal(restored.database.toString(), "synthetic database");
  assert.deepEqual(restored.objects.map(item => item.bytes.toString()), ["fixture-0", "fixture-1"]);
  assert.throws(() => checkFixture(snapshot, "other", refs, ledger), /mismatched/);
  assert.throws(() => checkFixture(snapshot, "first", refs, undefined), /mismatched/);
  assert.throws(() => checkFixture(snapshot, "first", refs, { ...ledger, excluded: ledger.held }), /conflict/);
  assert.throws(() => checkFixture(snapshot, "first", refs, { ...ledger, held: ["unknown"] }), /inventory/);
});

test("corrupt or incomplete archives fail before any replay", () => {
  for (const damage of [
    (s: ReturnType<typeof fixture>["snapshot"]) => { s.database.length++; },
    (s: ReturnType<typeof fixture>["snapshot"]) => { s.objects[2].data.sha256 = ""; },
    (s: ReturnType<typeof fixture>["snapshot"]) => { s.objects[0].type = "text/html"; },
    (s: ReturnType<typeof fixture>["snapshot"]) => { s.objects[1] = s.objects[0]; },
    (s: ReturnType<typeof fixture>["snapshot"]) => { s.objects.pop(); },
  ]) {
    const { snapshot, refs, ledger } = fixture();
    damage(snapshot);
    assert.throws(() => checkFixture(snapshot, "first", refs, ledger));
  }
  assert.throws(() => part(Buffer.alloc(0)), /Empty/);
});

test("the encrypted archive round-trips, detects tampering and removes the temporary key on failure", async () => {
  const { snapshot } = fixture();
  let folder = "";
  await assert.rejects(withDrillArchive(snapshot, async (read: () => unknown, file: string) => {
    folder = dirname(file);
    const bytes = readFileSync(file);
    assert.equal(bytes.includes(snapshot.database.content), false);
    assert.deepEqual(read(), snapshot);
    bytes[bytes.length - 1] ^= 1;
    writeFileSync(file, bytes);
    read();
  }), /Archive changed/);
  assert.ok(folder && !existsSync(folder));
});
