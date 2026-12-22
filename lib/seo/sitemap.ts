import "server-only";
import type { MetadataRoute } from "next";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getSupabaseConfig } from "../supabase/client";
import { isProviderProfileId, isProviderProfileSlug } from "../providers/slug";
import { canonicalUrl } from "../seo";

const staticPaths = ["/", "/search", "/support"];
const batchSize = 1000;
const maximumUrls = 50000;

export async function collectPublicSitemap(client: Pick<SupabaseClient, "from">): Promise<MetadataRoute.Sitemap> {
  const entries: MetadataRoute.Sitemap = staticPaths.map(path => ({ url: canonicalUrl(path) }));
  let cursor: string | null = null;
  for (;;) {
    let query = client.from("provider_profiles").select("id,slug").eq("status", "active").order("id").limit(batchSize);
    if (cursor) query = query.gt("id", cursor);
    const { data, error } = await query;
    if (error || !Array.isArray(data) || data.length > batchSize) throw new Error("Public sitemap could not be loaded");
    for (const row of data as { id: string; slug: string | null }[]) {
      if (!isProviderProfileId(row.id) || (cursor && row.id <= cursor)) throw new Error("Invalid public sitemap order");
      const identifier = row.slug && isProviderProfileSlug(row.slug) ? row.slug : row.id;
      entries.push({ url: canonicalUrl(`/providers/${identifier}`) });
      cursor = row.id;
      if (entries.length > maximumUrls) throw new Error("Public sitemap requires partitioning before exceeding 50000 URLs");
    }
    if (data.length < batchSize) return entries;
  }
}

export async function getPublicSitemap() {
  const config = getSupabaseConfig();
  if (!config) throw new Error("Public sitemap configuration unavailable");
  // Always anonymous: no cookies, saved state, administrator or server key.
  const client = createClient(config.supabaseUrl, config.supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(10000) }) },
  });
  return collectPublicSitemap(client);
}
