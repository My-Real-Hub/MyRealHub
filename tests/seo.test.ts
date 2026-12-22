import assert from "node:assert/strict";
import { test } from "node:test";
import { canonicalUrl, privatePageMetadata, publicPageMetadata } from "../lib/seo";
import { loadServerModule } from "./helpers/server-module";
import type * as Sitemap from "../lib/seo/sitemap";
import type * as Robots from "../app/robots";
import type * as SitemapRoute from "../app/sitemap";
import type * as Provider from "../app/providers/[providerSlug]/page";
import type * as Configuration from "../next.config";

test("public metadata uses the fixed Production origin and consistent social previews", () => {
  const result = publicPageMetadata({ title: "A provider", description: "Public business details", path: "/providers/a-provider" }, { VERCEL_ENV: "production" });
  assert.equal(result.title, "A provider | MyRealHub");
  assert.equal(result.alternates?.canonical, "https://myrealhub.ca/providers/a-provider");
  assert.deepEqual(result.robots, { index: true, follow: true });
  assert.equal((result.openGraph as { url: string }).url, result.alternates?.canonical);
  assert.match(JSON.stringify(result.twitter), /summary_large_image/);
  assert.doesNotMatch(JSON.stringify(result), /localhost|vercel\.app|supabase\.co/);
});

test("nonproduction and draft policies stay noindex; private metadata carries no canonical or social details", () => {
  for (const env of [{}, { VERCEL_ENV: "preview" }, { VERCEL_ENV: "development" }]) {
    assert.deepEqual(publicPageMetadata({ title: "Public", description: "Public", path: "/" }, env).robots, { index: false, follow: true });
  }
  assert.deepEqual(publicPageMetadata({ title: "Privacy Policy", description: "Draft", path: "/privacy", index: false }, { VERCEL_ENV: "production" }).robots, { index: false, follow: true });
  const result = privatePageMetadata("Account settings");
  assert.deepEqual(result.robots, { index: false, follow: false });
  assert.equal(result.alternates?.canonical, null);
  assert.equal(result.openGraph, null);
  assert.equal(result.twitter, null);
});

test("canonical construction rejects external origins and strips fragments", () => {
  for (const path of ["https://evil.invalid", "//evil.invalid/path", "/\\evil.invalid"]) assert.throws(() => canonicalUrl(path));
  assert.equal(canonicalUrl("/search?page=2#results"), "https://myrealhub.ca/search?page=2");
});

test("Production private-route HTTP directives do not depend on the Preview-wide noindex rule", async () => {
  for (const deployment of ["production", "preview"]) {
    const config = await loadServerModule<typeof Configuration>("next.config.ts", {}, { process: { env: {
      VERCEL_ENV: deployment,
      NEXT_PUBLIC_SUPABASE_URL: deployment === "production" ? "https://eywzwkfeghbhwtsnjuti.supabase.co" : "https://ylughhlwfipftnqrwrim.supabase.co",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "fixture-public-only",
    } } });
    const rules = await config.default.headers!();
    const root = rules.find(rule => rule.source === "/:path*")!;
    assert.equal(root.headers.some(header => header.key === "X-Robots-Tag"), deployment !== "production");
    for (const prefix of ["admin", "dashboard", "provider", "settings", "feedback", "become-provider", "login", "signup", "forgot-password", "reset-password", "auth", "api"]) {
      assert.ok(rules.some(rule => rule.source === `/${prefix}/:path*` && rule.headers.some(header => header.key === "X-Robots-Tag" && header.value === "noindex, nofollow")));
    }
  }
});

type Row = { id: string; slug: string; status: string };
function rows(count: number): Row[] {
  return Array.from({ length: count }, (_, index) => ({ id: "e1140000-0000-4000-8000-" + String(index + 1).padStart(12, "0"), slug: "seo-" + (index + 1), status: "active" }));
}
async function sitemapFixture(data: Row[], failAt = 0) {
  const state = { rows: data, calls: [] as { table: string; columns?: string; status?: string; cursor?: string; limit?: number }[], failAt, factory: null as null | { key: string; options: unknown } };
  const loaded = await loadServerModule<typeof Sitemap>("lib/seo/sitemap.ts", {
    "../supabase/client": "export function getSupabaseConfig(){return {supabaseUrl:'http://127.0.0.1:1',supabaseAnonKey:'fixture-public-only'}}",
    "@supabase/supabase-js": `export function createClient(url,key,options){state.factory={key,options};return {
      from(table){const call={table};state.calls.push(call);return {
        select(columns){call.columns=columns;return this},eq(key,value){if(key!=='status')throw Error();call.status=value;return this},
        order(key){if(key!=='id')throw Error();return this},limit(limit){call.limit=limit;return this},gt(key,value){if(key!=='id')throw Error();call.cursor=value;return this},
        then(resolve){resolve(state.failAt===state.calls.length?{data:null,error:{message:'PRIVATE BACKEND DETAIL'}}:
          {data:state.rows.filter(r=>r.status===call.status&&(!call.cursor||r.id>call.cursor)).slice(0,call.limit).map(({id,slug})=>({id,slug})),error:null})}
      }}
    }}`,
  }, { state, process: { env: {} } });
  return { loaded, state };
}

test("sitemap crosses the API cap with active-only anonymous cursor reads and no private fields", async () => {
  const data = rows(1002); data[0].status = "inactive";
  const { loaded, state } = await sitemapFixture(data);
  const result = await loaded.getPublicSitemap();
  assert.equal(result.length, 1004);
  assert.equal(new Set(result.map(row => row.url)).size, 1004);
  assert.ok(result.some(row => row.url.endsWith("/providers/seo-1002")));
  assert.ok(!result.some(row => row.url.endsWith("/providers/seo-1")));
  assert.ok(result.every(row => Object.keys(row).join() === "url"));
  assert.ok(result.every(row => row.url.startsWith("https://myrealhub.ca/")));
  assert.equal(state.calls.length, 2);
  assert.ok(state.calls.every(call => call.table === "provider_profiles" && call.columns === "id,slug" && call.status === "active" && call.limit === 1000));
  assert.equal(state.calls[1].cursor, data[1000].id);
  assert.equal(state.factory?.key, "fixture-public-only");
  assert.doesNotMatch(JSON.stringify(result), /privacy|terms|settings|feedback|dashboard|email|notification/);
});

test("a failed later sitemap batch cannot return a silently incomplete sitemap", async () => {
  const { loaded } = await sitemapFixture(rows(1001), 2);
  await assert.rejects(loaded.getPublicSitemap(), error => String(error).includes("Public sitemap could not be loaded") && !String(error).includes("PRIVATE BACKEND"));
});

test("sitemap rejects an oversized single file instead of truncating it", async () => {
  const { loaded } = await sitemapFixture(rows(49998));
  await assert.rejects(loaded.getPublicSitemap(), /requires partitioning/);
});

test("robots and sitemap exclude nonproduction without querying the backend", async () => {
  for (const env of [{}, { VERCEL_ENV: "preview" }, { VERCEL_ENV: "production" }]) {
    const state = { calls: 0 };
    const robot = await loadServerModule<typeof Robots>("app/robots.ts", {}, { process: { env } });
    const site = await loadServerModule<typeof SitemapRoute>("app/sitemap.ts", {
      "@/lib/seo/sitemap": "export async function getPublicSitemap(){state.calls++;return [{url:'https://myrealhub.ca/'}]}",
    }, { state, process: { env } });
    if (env.VERCEL_ENV === "production") {
      assert.equal(robot.default().sitemap, "https://myrealhub.ca/sitemap.xml");
      assert.equal((await site.default()).length, 1);
      assert.equal(state.calls, 1);
    } else {
      assert.match(JSON.stringify(robot.default().rules), /"disallow":"\/"/);
      assert.equal(robot.default().sitemap, undefined);
      assert.equal((await site.default()).length, 0);
      assert.equal(state.calls, 0);
    }
  }
});

test("provider metadata uses only an active public listing and canonicalizes UUID access to its slug", async () => {
  const state = { visible: true, filters: [] as [string, string][], columns: "", record: {
    id: "e1140000-0000-4000-8000-000000000001", user_id: "PRIVATE-OWNER-ID", slug: "public-provider", business_name: "Public Business",
    category_id: null, display_name: null, bio: "A public business biography.", city: "Toronto", province_state: "ON",
    notification_email: "PRIVATE-NOTIFICATION@example.invalid",
  } };
  const loaded = await loadServerModule<typeof Provider>("app/providers/[providerSlug]/page.tsx", {
    "next/link": "export default function Link(){return null}",
    "next/navigation": "export function notFound(){throw Error('not found')}",
    "@/components/providers/contact-provider-form": "export function ContactProviderForm(){}",
    "@/components/providers/provider-rating-form": "export function ProviderRatingForm(){}",
    "@/components/providers/save-provider-button": "export function SaveProviderButton(){}",
    "@/lib/auth/session": "export async function getCurrentProfile(){return null}",
    "@/lib/saved-providers": "export async function getIsProviderSaved(){return false}",
    "./profile-image": "export function ProfileImage(){}",
    "@/lib/supabase/server": `export async function getServerSupabaseClient(){return {from(table){return {
      select(columns){if(table==='provider_profiles')state.columns=columns;return this},eq(k,v){if(table==='provider_profiles')state.filters.push([k,v]);return this},
      in(){return this},order(){return this},maybeSingle(){return Promise.resolve({data:table==='provider_profiles'&&state.visible?state.record:null,error:null})},
      then(resolve){resolve({data:[],error:null})}
    }}}}`,
  }, { state, process: { env: { VERCEL_ENV: "production" } } });
  const result = await loaded.generateMetadata({ params: Promise.resolve({ providerSlug: state.record.id }) });
  assert.equal(result.alternates?.canonical, "https://myrealhub.ca/providers/public-provider");
  assert.equal(result.title, "Public Business in Toronto, ON | MyRealHub");
  assert.ok(state.filters.some(([k,v]) => k === "status" && v === "active"));
  assert.doesNotMatch(state.columns, /email|notification/);
  assert.doesNotMatch(JSON.stringify(result), /PRIVATE|OWNER-ID/);
  state.visible = false;
  const missing = await loaded.generateMetadata({ params: Promise.resolve({ providerSlug: "hidden-provider" }) });
  assert.equal((missing.robots as { index: boolean }).index, false);
  assert.doesNotMatch(JSON.stringify(missing), /Public Business|PRIVATE/);
});
