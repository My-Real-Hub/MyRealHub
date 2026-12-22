import type { MetadataRoute } from "next";
import { isProductionIndexing } from "@/lib/seo";
import { getPublicSitemap } from "@/lib/seo/sitemap";

export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  return isProductionIndexing() ? getPublicSitemap() : [];
}
