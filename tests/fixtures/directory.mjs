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

createServer((request, response) => {
  if (request.method === "POST" && request.url === "/rest/v1/rpc/search_provider_directory") {
    if (request.headers.apikey !== "audit-public-test-key") return response.writeHead(403).end();
    request.resume();
    return response.writeHead(200, { "Content-Type": "application/json" }).end("[]");
  }
  if (request.method !== "GET") return response.writeHead(405).end();
  if (request.url === "/ready") return response.writeHead(204).end();
  const table = /^\/rest\/v1\/([a-z_]+)(?:\?|$)/.exec(request.url)?.[1];
  if (!rows.has(table)) return response.writeHead(404).end();
  if (request.headers.apikey !== "audit-public-test-key") return response.writeHead(403).end();
  response.writeHead(200, { "Content-Type": "application/json" });
  response.end(JSON.stringify(rows.get(table)));
}).listen(3101, "127.0.0.1");
