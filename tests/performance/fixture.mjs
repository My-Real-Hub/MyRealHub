import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { PGlite } from "@electric-sql/pglite";

// Deliberately narrow adapter for the existing anonymous /search requests.
// Only fixed identifiers from this file enter SQL. All request values are parameters.
const relations = new Map([
  ["provider_languages", "language_id"],
  ["provider_service_regions", "service_region_id"],
  ["provider_specialties", "specialty_id"],
]);
export const limit = 1000;
export const fixtureKey = "local-directory-only-fictitious-service-key";
function ids(value) {
  assert.match(value, /^in\.\([0-9a-f,-]+\)$/);
  return value.slice(4, -1).split(",");
}
function predicates(params) {
  for (const key of params.keys()) {
    assert.ok(["select", "status", "order", "id", "category_id", "or"].includes(key),
      "New query parameter needs explicit fixture support");
  }
  const args = [];
  const where = ["status = 'active'"];
  assert.equal(params.get("status"), "eq.active");
  assert.equal(params.get("order"), "business_name.asc.nullslast");
  if (params.has("id")) where.push("id = any($" + args.push(ids(params.get("id"))) + "::uuid[])");
  if (params.has("category_id")) {
    assert.match(params.get("category_id"), /^eq\./);
    where.push("category_id = $" + args.push(params.get("category_id").slice(3)));
  }
  if (params.has("or")) {
    const columns = ["business_name", "display_name", "bio", "service_area"];
    const pattern = params.get("or").match(/^\(business_name\.ilike\.(%[a-z]+%),/i)?.[1];
    assert.ok(pattern);
    assert.equal(params.get("or"), "(" + columns.map(c => c + ".ilike." + pattern).join(",") + ")");
    const position = args.push(pattern);
    where.push("(" + columns.map(c => c + " ilike $" + position).join(" or ") + ")");
  }
  return { where: where.join(" and "), args };
}

export async function openFixture() {
  const db = new PGlite();
  await db.exec(readFileSync(new URL("directory.sql", import.meta.url), "utf8"));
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
  async function answer(req, route, params) {
    if (route === "rpc/admit_location_search" && req.method === "POST") {
      assert.equal(req.headers.apikey, fixtureKey);
      req.resume();
      return { allowed: true, replayed: false };
    }
    assert.equal(req.headers.apikey, "directory-fixture-only");
    if (route === "rpc/get_provider_rating_summaries" && req.method === "POST") {
      let body = "";
      for await (const chunk of req) body += chunk;
      const targets = JSON.parse(body).target_provider_profile_ids;
      return rows(`select p.id as provider_profile_id, coalesce(round(avg(r.rating),1),0) as average_rating,
          count(r.rating)::int as rating_count from provider_profiles p
          left join provider_ratings r on r.provider_profile_id=p.id and r.moderation_status='visible'
          where p.status='active' and p.id=any($1::uuid[]) group by p.id limit ${limit}`, [targets]);
    }
    assert.equal(req.method, "GET");
    if (options.has(route)) return options.get(route);
    if (route === "provider_profiles") {
      const { where, args } = predicates(params);
      const sql = `select id, slug, category_id, business_name, display_name, bio, phone, city, province_state,
        country, service_area, profile_image_url, accept_new_inquiries
        from provider_profiles where ${where} order by business_name asc nulls last limit ${limit}`;
      lastQuery = { sql, args };
      return rows(sql, args);
    }
    const key = relations.get(route);
    assert.ok(key, "Unexpected fixture route");
    if (params.has("provider_profile_id")) {
      return rows(`select provider_profile_id, ${key} from ${route} where provider_profile_id=any($1::uuid[])
        ${route === "provider_service_regions" ? "order by created_at" : ""} limit ${limit}`,
      [ids(params.get("provider_profile_id"))]);
    }
    const filter = params.get(key);
    assert.ok(filter?.startsWith("eq."));
    return rows(`select provider_profile_id from ${route} join provider_profiles on id=provider_profile_id
      where ${key}=$1 and status='active' limit ${limit}`, [filter.slice(3)]);
  }

  // Accept long URLs to measure them, without pretending a hosted gateway accepts them.
  const server = createServer({ maxHeaderSize: 128 * 1024 }, async (req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    const call = { bytes: Buffer.byteLength(req.url), route: url.pathname.slice("/rest/v1/".length) };
    calls.push(call);
    try {
      assert.ok(url.pathname.startsWith("/rest/v1/"));
      const data = await answer(req, call.route, url.searchParams);
      call.rows = data.length;
      res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(data));
    } catch (error) {
      call.failed = true;
      console.error("Unsupported fixture request", call.route, error.code ?? error.name);
      res.writeHead(400).end();
    }
  });
  return { db, server, calls, rows, profileQuery: () => lastQuery };
}
