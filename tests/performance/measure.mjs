import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { fixtureKey, openFixture } from "./fixture.mjs";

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
  ["province", "?province=ON", "province_state='ON'"],
  ["category alias", "?service=lawyers", "category_id=pg_temp.fixture_id('category4')"],
  ["keyword category", "?q=Lawyers", "category_id=pg_temp.fixture_id('category4')"],
  ["keyword specialty", "?q=Commercial", "substring(slug from 8)::int % 23 = 1"],
  ["combined", "?language=english&specialty=commercial", "substring(slug from 8)::int % 23 = 1"],
];
const { db, server, calls, profileQuery, readPage, rows } = await openFixture();
let child;
const median = numbers => [...numbers].sort((a,b) => a-b)[Math.floor(numbers.length / 2)];

async function sample(query, expected, page = 1) {
  calls.length = 0;
  const path = query + (page > 1 ? (query ? "&" : "?") + "page=" + page : "");
  const start = performance.now();
  const response = await fetch(base + "/search" + path, {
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
  assert.deepEqual(cards, [...expected.keys()].slice((page - 1) * 20, page * 20));
  assert.ok(body.includes(expected.size + " provider" + (expected.size === 1 ? "" : "s") + " available"));
  assert.equal(body.includes('aria-label="Provider results pages"'), expected.size > 20);
  assert.equal(body.includes('aria-label="Next page,'), page * 20 < expected.size);
  assert.equal(body.includes('aria-label="Previous page,'), page > 1);
  assert.equal(calls.filter(c => c.route === "rpc/search_provider_directory").length, 1);
  // A card shows at most two languages. Check counts, not the order of tags.
  const incompleteCards = articles.filter((article, i) => {
    const displayed = article.match(/>(English|French|Punjabi)<\/span>/g) ?? [];
    return displayed.length < expected.get(cards[i]);
  }).length;
  if (expected.size === 0) assert.match(body, /No providers found/);
  else assert.ok(cards.length > 0, "Missing card markup");
  assert.equal(incompleteCards, 0, "Missing language tags");
  return { ms, shown: cards.length, incompleteCards, htmlKiB: Math.round(Buffer.byteLength(body)/1024),
    calls: calls.length, maxUrlBytes: Math.max(...calls.map(c => c.bytes)),
  };
}

async function explain() {
  const { sql, args } = profileQuery();
  const result = await rows("explain (analyze, format json) " + sql, args);
  const nodes = [];
  function walk(node) {
    if (node["Index Name"]) nodes.push(node["Index Name"]);
    for (const next of node.Plans ?? []) walk(next);
  }
  walk(result[0]["QUERY PLAN"][0].Plan);
  return [...new Set(nodes)];
}

try {
  // The full SQL traversal can leave HTTP sockets idle between samples.
  server.keepAliveTimeout = 120000;
  server.listen(3191, "127.0.0.1");
  await once(server, "listening");
  child = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1",
    "-p", "3190", "--keepAliveTimeout", "120000"], {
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
    console.log("Checking", name);
    const truth = await rows(`select slug, least(count(*),2)::integer as tags
      from provider_profiles join provider_languages on provider_profile_id=id
      where status='active' and ${predicate} group by id, slug, business_name order by business_name nulls last, id`);
    const expected = new Map(truth.map(row => [row.slug, row.tags]));
    await sample(query, expected);
    const results = [];
    for (let i = 0; i < 5; i++) results.push(await sample(query, expected));
    const { shown, htmlKiB, calls, maxUrlBytes } = results[0];
    const pages = Math.ceil(truth.length / 20);
    const indexes = await explain();
    // Every SQL page must match its exact slice, including ties and the last page.
    for (let page = 1; page <= pages; page++) {
      const batch = await readPage(page);
      assert.deepEqual(batch.map(p => p.slug), truth.slice((page-1)*20, page*20).map(p => p.slug));
      assert.ok(batch.every(p => Number(p.total_count) === truth.length && p.language_ids.length > 0));
    }
    assert.deepEqual(await readPage(pages + 1), []);
    for (const page of new Set([Math.ceil(pages / 2), pages])) {
      if (page > 1) await sample(query, expected, page);
    }
    console.log(JSON.stringify({ name, expected: expected.size, shown, pages, htmlKiB, calls,
      maxUrlBytes, medianMs: median(results.map(r => r.ms)), indexes }));
  }
  if (process.argv.includes("--browser")) await verifyNavigation();
} finally {
  if (child?.pid && child.exitCode === null && child.signalCode === null) {
    const exited = once(child, "exit");
    child.kill();
    await exited;
  }
  server.close();
  await db.close();
}

async function verifyNavigation() {
  const { chromium, expect } = await import("@playwright/test");
  const browser = await chromium.launch();
  try {
    for (const width of [390, 1366]) {
      const page = await browser.newPage({ viewport: { width, height: 844 } });
      await page.route("**/*", route => new URL(route.request().url()).origin === base
        ? route.continue() : route.abort());
      const query = "/search?language=english&specialty=commercial";
      await page.goto(base + query);
      const first = page.getByRole("link", { name: "View profile" }).first();
      const initial = await first.getAttribute("href");
      await page.getByRole("link", { name: /Next page/ }).click();
      await expect(page.getByText("Page 2 of 21", { exact: true })).toBeVisible();
      await expect(first).not.toHaveAttribute("href", initial);
      assert.ok(page.url().endsWith(query + "&page=2#search-results-heading"));
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
      await page.getByRole("link", { name: /Previous page/ }).click();
      await expect(first).toHaveAttribute("href", initial);
      await page.goto(base + query + "&page=21");
      await expect(page.getByRole("article")).toHaveCount(13);
      await page.getByRole("button", { name: "Search providers", exact: true }).last().click();
      await expect(page.getByText("Page 1 of 21", { exact: true })).toBeVisible();
      await page.goto(base + query + "&page=22");
      await page.getByRole("link", { name: "Return to first page" }).click();
      await expect(first).toHaveAttribute("href", initial);
      await page.close();
      console.log("Directory navigation passed at width", width);
    }
  } finally {
    await browser.close();
  }
}
