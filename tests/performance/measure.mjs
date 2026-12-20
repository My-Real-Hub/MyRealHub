import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { fixtureKey, limit, openFixture } from "./fixture.mjs";

const base = "http://127.0.0.1:3190";
assert.equal(process.env.NEXT_PUBLIC_SUPABASE_URL, "http://127.0.0.1:3191");
assert.equal(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, "directory-fixture-only");
assert.equal(process.env.INQUIRY_EMAIL_WORKER_ENABLED, "false");

// Independent, uncapped predicates. These do not reuse the adapter's filters.
const cases = [
  ["browse", "", "true"],
  ["category", "?category=lawyers", "category_id=pg_temp.fixture_id('category4')"],
  ["keyword", "?q=Lakeside", "bio ilike '%Lakeside%'"],
  ["selective", "?q=Cedargrove", "bio ilike '%Cedargrove%'"],
  ["empty", "?q=NoMatchesHere", "false"],
  ["language", "?language=punjabi", "substring(slug from 8)::int % 79 = 0"],
  ["region", "?region=toronto", "city='Toronto'"],
  ["combined", "?language=english&specialty=commercial", "substring(slug from 8)::int % 23 = 1"],
];
const { db, server, calls, profileQuery, rows } = await openFixture();
let child;
const median = numbers => [...numbers].sort((a,b) => a-b)[Math.floor(numbers.length / 2)];

async function sample(query, expected) {
  calls.length = 0;
  const start = performance.now();
  const response = await fetch(base + "/search" + query, {
    headers: { "x-vercel-forwarded-for": "127.0.0.1", "accept-encoding": "identity" },
    redirect: "error", signal: AbortSignal.timeout(30000),
  });
  const body = await response.text();
  const ms = Math.round(performance.now() - start);
  assert.equal(response.status, 200);
  assert.ok(calls.length > 0 && calls.every(c => !c.failed), "Missing or unsupported local backend request");
  assert.doesNotMatch(body, /could not be loaded|temporarily paused|could not be applied|NEXT_HTTP_ERROR_FALLBACK/);
  const cards = Array.from(body.matchAll(/<a\b[^>]*href="\/providers\/(sample-\d+)"[^>]*>View profile<\/a>/g), m => m[1]);
  const articles = body.match(/<article\b[^>]*>[\s\S]*?<\/article>/g) ?? [];
  assert.equal(cards.length, articles.length);
  assert.equal(cards.length, new Set(cards).size, "Duplicate providers");
  assert.ok(cards.every(slug => expected.has(slug)), "Unexpected or inactive provider");
  // A card shows at most two languages. Check counts, not the order of tags.
  const incompleteCards = articles.filter((article, i) => {
    const displayed = article.match(/>(English|French|Punjabi)<\/span>/g) ?? [];
    return displayed.length < expected.get(cards[i]);
  }).length;
  if (expected.size === 0) assert.match(body, /No providers found/);
  else assert.ok(cards.length > 0, "Missing card markup");
  return { ms, shown: cards.length, incompleteCards, htmlKiB: Math.round(Buffer.byteLength(body)/1024),
    calls: calls.length, maxUrlBytes: Math.max(...calls.map(c => c.bytes)),
    cappedReads: calls.filter(c => c.rows === limit).length };
}

async function explain() {
  const { sql, args } = profileQuery();
  const result = await rows("explain (analyze, format json) " + sql, args);
  const nodes = [];
  function walk(node) {
    nodes.push([node["Node Type"], node["Index Name"], node["Actual Rows"]].filter(v => v != null).join(" "));
    for (const next of node.Plans ?? []) walk(next);
  }
  walk(result[0]["QUERY PLAN"][0].Plan);
  return nodes.join(" -> ");
}

try {
  server.listen(3191, "127.0.0.1");
  await once(server, "listening");
  child = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", "3190"], {
    env: { ...process.env, VERCEL: "1", SUPABASE_SERVICE_ROLE_KEY: fixtureKey }, stdio: ["ignore", "pipe", "inherit"],
  });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("App startup timed out")), 30000);
    child.once("error", reject);
    child.once("exit", () => { clearTimeout(timer); reject(new Error("App exited")); });
    child.stdout.on("data", chunk => {
      if (/ready in/i.test(chunk.toString())) { clearTimeout(timer); resolve(); }
    });
  });
  const count = await rows("select count(*)::int total, count(*) filter (where status='active')::int active from provider_profiles");
  assert.deepEqual(count[0], { total: 10000, active: 9500 });
  console.log("Synthetic directory, one warm-up then five sequential requests per case");
  for (const [name, query, predicate] of cases) {
    const truth = await rows(`select slug, least(count(*),2)::integer as tags
      from provider_profiles join provider_languages on provider_profile_id=id
      where status='active' and ${predicate} group by slug`);
    const expected = new Map(truth.map(row => [row.slug, row.tags]));
    await sample(query, expected);
    const results = [];
    for (let i = 0; i < 5; i++) results.push(await sample(query, expected));
    const { shown, htmlKiB, calls, maxUrlBytes, cappedReads, incompleteCards } = results[0];
    assert.ok(results.every(row => row.shown === shown && row.calls === calls && row.incompleteCards === incompleteCards));
    if (name === "selective") {
      assert.equal(shown, 20);
      assert.equal(incompleteCards, 0);
    }
    console.log(JSON.stringify({ name, expected: expected.size, shown, missing: expected.size - shown,
      incompleteCards, htmlKiB, calls, maxUrlBytes, cappedReads, medianMs: median(results.map(r => r.ms)),
      timesMs: results.map(r => r.ms), plan: await explain() }));
  }
} finally {
  if (child?.pid && child.exitCode === null && child.signalCode === null) {
    const exited = once(child, "exit");
    child.kill();
    await exited;
  }
  server.close();
  await db.close();
}
