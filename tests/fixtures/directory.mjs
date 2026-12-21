import { createServer } from "node:http";

// Anonymous server-rendered reads for the CI browser suite. Auth and geocoding
// are intercepted by the browser tests. Real database coverage runs separately.
const rows = new Map([
  ["categories", []],
  ["languages", []],
  ["specialties", []],
  ["provider_profiles", []],
  ["canadian_subdivisions", [{ code: "ON", name: "Ontario", kind: "province" }]],
  ["service_regions", [{
    id: "90000000-0000-4000-8000-000000000001",
    name: "Toronto test service area",
    province_code: "ON",
    slug: "toronto-test",
  }]],
]);

const counters = new Map();
function count(key) { counters.set(key, (counters.get(key) ?? 0) + 1); }

createServer(async (request, response) => {
  if (request.method === "GET" && request.url === "/_fixture/stats") {
    return response.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(Object.fromEntries(counters)));
  }
  if (request.method === "POST" && request.url === "/rest/v1/rpc/search_provider_directory") {
    if (request.headers.apikey !== "audit-public-test-key") return response.writeHead(403).end();
    let body = "";
    for await (const chunk of request) body += chunk;
    const input = JSON.parse(body);
    count("search:" + (input.keyword_filter ?? ""));
    return response.writeHead(200, { "Content-Type": "application/json" }).end("[]");
  }
  if (request.method === "POST" && ["/rest/v1/rpc/get_provider_rating_summary", "/rest/v1/rpc/get_provider_visible_reviews"].includes(request.url)) {
    if (request.headers.apikey !== "audit-public-test-key") return response.writeHead(403).end();
    request.resume();
    return response.writeHead(200, { "Content-Type": "application/json" }).end(request.url.endsWith("get_provider_rating_summary") ? '[{"average_rating":0,"rating_count":0}]' : "[]");
  }
  if (request.method !== "GET") return response.writeHead(405).end();
  if (request.url === "/ready") return response.writeHead(204).end();
  const table = /^\/rest\/v1\/([a-z_]+)(?:\?|$)/.exec(request.url)?.[1];
  if (!rows.has(table)) return response.writeHead(404).end();
  if (request.headers.apikey !== "audit-public-test-key") return response.writeHead(403).end();
  if (table === "provider_profiles") {
    const query = new URL(request.url, "http://127.0.0.1").searchParams;
    const slug = query.get("slug")?.replace(/^eq\./, "");
    if (slug && /^seo-provider-(desktop|mobile)-chromium$/.test(slug)) {
      if (query.get("status") !== "eq.active") return response.writeHead(400).end();
      count("profile:" + slug);
      return response.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify([{
        id: "e1140000-0000-4000-8000-000000000001", user_id: "e1140000-0000-4000-8000-000000000002",
        slug, business_name: "SEO Provider & Co", display_name: "Public listing", category_id: null,
        bio: "Public fixture biography.", city: "Toronto", province_state: "ON", country: "Canada",
        phone: null, website_url: null, service_area: null, profile_image_url: null, accept_new_inquiries: true,
      }]));
    }
  }
  response.writeHead(200, { "Content-Type": "application/json" });
  response.end(JSON.stringify(rows.get(table)));
}).listen(3101, "127.0.0.1");
