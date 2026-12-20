import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { PGlite } from "@electric-sql/pglite";

export const fixtureKey = "local-directory-only-fictitious-service-key";
const parameters = ["page_number", "category_filter", "language_filter", "specialty_filter",
  "region_filters", "keyword_filter", "keyword_categories", "keyword_specialties"];
const rpc = "select * from public.search_provider_directory($1,$2,$3,$4,$5,$6,$7,$8)";

export async function openFixture() {
  const db = new PGlite();
  // Only in this throwaway memory database, put fixture tables in the same
  // schema as the real migration. Run the exact migration, including grants.
  const model = readFileSync(new URL("directory.sql", import.meta.url), "utf8");
  const migration = readFileSync(new URL("../../supabase/migrations/20261220010000_paginate_provider_directory.sql", import.meta.url), "utf8");
  await db.exec("create role anon; create role authenticated; create role service_role;");
  await db.exec(model.replaceAll("create temp table ", "create table public."));
  await db.exec(migration);
  await db.exec("analyze public.provider_profiles");
  const rows = async (sql, args = []) => (await db.query(sql, args)).rows;
  const lookup = async (prefix, names) => {
    const data = await rows("select pg_temp.fixture_id($1 || i) as id from generate_series(1,$2::integer) g(i)", [prefix, names.length]);
    return names.map((name, i) => ({ id: data[i].id, name, slug: name.toLowerCase() }));
  };
  const regions = await rows("select distinct pg_temp.fixture_id(city) id, city as name, lower(city) as slug, province_state as province_code from provider_profiles order by name");
  const options = new Map([
    ["categories", await lookup("category", ["Agents", "Brokers", "Inspectors", "Lawyers"])],
    ["languages", await lookup("language", ["English", "French", "Punjabi"])],
    ["specialties", await lookup("specialty", ["Commercial"])],
    ["service_regions", regions],
    ["canadian_subdivisions", [["ON","Ontario"],["QC","Quebec"],["AB","Alberta"]].map(([code, name]) => ({ code, name, kind: "province" }))],
  ]);
  const calls = [];
  let lastQuery;
  async function answer(req, route) {
    if (route === "rpc/admit_location_search" && req.method === "POST") {
      assert.equal(req.headers.apikey, fixtureKey);
      req.resume();
      return { allowed: true, replayed: false };
    }
    assert.equal(req.headers.apikey, "directory-fixture-only");
    if (route === "rpc/search_provider_directory" && req.method === "POST") {
      let body = "";
      for await (const chunk of req) body += chunk;
      const input = JSON.parse(body);
      assert.deepEqual(Object.keys(input).sort(), [...parameters].sort());
      lastQuery = parameters.map(name => input[name]);
      return rows(rpc, lastQuery);
    }
    if (route === "rpc/get_provider_rating_summaries" && req.method === "POST") {
      let body = "";
      for await (const chunk of req) body += chunk;
      const targets = JSON.parse(body).target_provider_profile_ids;
      assert.ok(targets.length <= 20);
      return rows(`select p.id as provider_profile_id, coalesce(round(avg(r.rating),1),0) as average_rating,
          count(r.rating)::int as rating_count from provider_profiles p
          left join provider_ratings r on r.provider_profile_id=p.id and r.moderation_status='visible'
          where p.status='active' and p.id=any($1::uuid[]) group by p.id`, [targets]);
    }
    assert.equal(req.method, "GET");
    if (options.has(route)) return options.get(route);
    throw new Error("Unexpected fixture route");
  }

  // Replay the last search with only the page number changed. Plan the
  // inner query separately since EXPLAIN on PL/pgSQL shows a Function Scan.
  const readPage = page => rows(rpc, [page, ...lastQuery.slice(1)]);
  function profileQuery() {
    const body = migration.split("return query")[1].split(";")[0];
    const types = ["integer", "uuid", "uuid", "uuid", "uuid[]", "text", "uuid[]", "uuid[]"];
    const sql = parameters.reduce((text, name, i) =>
      text.replaceAll(name, () => "$" + (i + 1) + "::" + types[i]), body);
    return { sql, args: lastQuery };
  }

  const server = createServer(async (req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    const call = { bytes: Buffer.byteLength(req.url), route: url.pathname.slice("/rest/v1/".length) };
    calls.push(call);
    try {
      assert.ok(url.pathname.startsWith("/rest/v1/"));
      const data = await answer(req, call.route);
      call.rows = data.length;
      res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(data));
    } catch (error) {
      call.failed = true;
      console.error("Unsupported fixture request", call.route, error.code ?? error.name);
      res.writeHead(400).end();
    }
  });
  return { db, server, calls, rows, profileQuery, readPage };
}
