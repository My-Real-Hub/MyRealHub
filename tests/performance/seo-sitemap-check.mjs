import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { getPublicSitemap } from "../../lib/seo/sitemap.ts";

const project = process.env.R11_LOAD_PROJECT;
assert.match(project ?? "", /^myrealhub-r11-load-\d+-\d+$/);
const config = readFileSync("supabase/config.toml", "utf8");
assert.ok(config.includes('project_id = "' + project + '"'));
const apiPort = config.match(/\[api\][\s\S]*?\nport = (\d+)/)?.[1];
assert.equal(process.env.NEXT_PUBLIC_SUPABASE_URL, "http://127.0.0.1:" + apiPort);
assert.ok(!config.includes('project_id = "MyRealHub"'));
const truth = execFileSync("docker", ["exec", "-i", "supabase_db_" + project, "psql", "-X", "-v", "ON_ERROR_STOP=1", "-U", "postgres", "-d", "postgres", "-At"], {
  input: "begin;set local role anon;select jsonb_agg('https://myrealhub.ca/providers/'||slug order by id) from public.provider_profiles where status='active';rollback;",
  encoding: "utf8", stdio: ["pipe", "pipe", "pipe"], maxBuffer: 8*1024*1024,
});
const expected = JSON.parse(truth.split("\n").find(line => line.startsWith("[")));
assert.equal(expected.length, 9500);
const entries = await getPublicSitemap();
assert.equal(entries.length, 9503);
assert.equal(new Set(entries.map(entry => entry.url)).size, 9503);
assert.deepEqual(entries.map(entry => entry.url), ["https://myrealhub.ca/", "https://myrealhub.ca/search", "https://myrealhub.ca/support", ...expected]);
assert.ok(entries.every(entry => Object.keys(entry).join() === "url"));
const report = { project, checkedAt: new Date().toISOString(), totalUrls: entries.length, activeProviders: expected.length,
  includesBeyondApiCap: true, matchesUncappedAnonymousSql: true, privateFieldsReturned: false, fixturesHosted: false, passed: true };
writeFileSync(join(process.env.R11_LOAD_REPORT_DIRECTORY, "seo-sitemap.json"), JSON.stringify(report, null, 2) + "\n");
console.log(JSON.stringify(report));
