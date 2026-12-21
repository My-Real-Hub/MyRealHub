import { expect, test } from "./fixtures";

const production = "https://myrealhub.ca";
const bot = { "user-agent": "Twitterbot/1.0" };
const isolated = process.env.NEXT_PUBLIC_SUPABASE_URL === "http://127.0.0.1:3101"
  && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY === "audit-public-test-key";

function attributes(tag: string) {
  return Object.fromEntries([...tag.matchAll(/([\w:-]+)="([^"]*)"/g)].map(match => [match[1], match[2].replaceAll("&amp;", "&").replaceAll("&quot;", '"').replaceAll("&#x27;", "'")]));
}
function head(html: string) { return html.match(/<head>([\s\S]*?)<\/head>/)?.[1] ?? ""; }
function meta(html: string, name: string) {
  return [...head(html).matchAll(/<meta\b[^>]*>/g)].map(match => attributes(match[0]))
    .find(tag => tag.name === name || tag.property === name)?.content;
}
function canonical(html: string) {
  return [...head(html).matchAll(/<link\b[^>]*>/g)].map(match => attributes(match[0])).find(tag => tag.rel === "canonical")?.href;
}

test("public metadata has canonical Production links and a working social image", async ({ request }) => {
  const response = await request.get("/support", { headers: bot });
  expect(response.status()).toBe(200);
  const html = await response.text();
  expect(canonical(html)).toBe(production + "/support");
  expect(meta(html, "og:url")).toBe(production + "/support");
  expect(meta(html, "og:title")).toBe("Support | MyRealHub");
  expect(meta(html, "twitter:card")).toBe("summary_large_image");
  const image = new URL(meta(html, "og:image")!);
  expect(image.origin).toBe(production);
  expect(image.pathname).toBe("/opengraph-image");
  const png = await request.get(image.pathname + image.search);
  expect(png.status()).toBe(200);
  expect(png.headers()["content-type"]).toContain("image/png");
  const bytes = await png.body();
  expect(bytes.subarray(1, 4).toString()).toBe("PNG");
  expect(bytes.readUInt32BE(16)).toBe(1200);
  expect(bytes.readUInt32BE(20)).toBe(630);
  expect(bytes.length).toBeLessThan(5 * 1024 * 1024);
});

test("private, draft and nonproduction routes emit noindex controls", async ({ request }) => {
  for (const path of ["/login", "/signup", "/forgot-password", "/privacy", "/terms"]) {
    const response = await request.get(path, { headers: bot });
    expect(response.status()).toBe(200);
    expect(meta(await response.text(), "robots")).toContain("noindex");
  }
  const protectedPage = await request.get("/admin/dashboard", { maxRedirects: 0 });
  expect(protectedPage.status()).toBe(307);
  expect(protectedPage.headers()["x-robots-tag"]).toContain("noindex");
  if (process.env.VERCEL_ENV !== "production") {
    const robots = await request.get("/robots.txt");
    expect(await robots.text()).toContain("Disallow: /");
    expect(await robots.text()).not.toContain("Sitemap:");
    const sitemap = await request.get("/sitemap.xml");
    expect(sitemap.status()).toBe(200);
    expect(await sitemap.text()).not.toContain("<loc>");
  }
});

test("provider and directory metadata reuse the page's request data", async ({ request }, testInfo) => {
  test.skip(!isolated, "Requires the disposable CI directory fixture");
  const stats = async () => await (await request.get("http://127.0.0.1:3101/_fixture/stats")).json() as Record<string, number>;
  const slug = "seo-provider-" + testInfo.project.name;
  const query = "seo-" + testInfo.project.name;
  const before = await stats();
  const profile = await request.get("/providers/" + slug, { headers: bot });
  expect(profile.status()).toBe(200);
  const profileHtml = await profile.text();
  expect(canonical(profileHtml)).toBe(production + "/providers/" + slug);
  expect(meta(profileHtml, "og:title")).toBe("SEO Provider & Co in Toronto, ON | MyRealHub");
  expect(meta(profileHtml, "description")).toBe("Public fixture biography.");
  const search = await request.get("/search?q=" + query + "&page=2", { headers: bot });
  expect(search.status()).toBe(200);
  const html = await search.text();
  expect(meta(html, "robots")).toContain("noindex");
  expect(canonical(html)).toBe(production + "/search?q=" + query + "&page=2");
  const after = await stats();
  expect((after["profile:" + slug] ?? 0) - (before["profile:" + slug] ?? 0)).toBe(1);
  expect((after["search:" + query] ?? 0) - (before["search:" + query] ?? 0)).toBe(1);
  const missing = await request.get("/providers/does-not-exist", { headers: bot });
  expect(missing.status()).toBe(404);
  expect(meta(await missing.text(), "robots")).toContain("noindex");
});
