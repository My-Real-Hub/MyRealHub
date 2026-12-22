import type { MetadataRoute } from "next";
import { isProductionIndexing } from "@/lib/seo";
import { PUBLIC_SITE_URL } from "@/lib/public-information";

export default function robots(): MetadataRoute.Robots {
  if (!isProductionIndexing()) return { rules: { userAgent: "*", disallow: "/" } };
  // HTML pages stay crawlable so crawlers can read their noindex directives.
  return { rules: { userAgent: "*", allow: "/", disallow: ["/api/", "/auth/"] },
    sitemap: `${PUBLIC_SITE_URL}/sitemap.xml`, host: PUBLIC_SITE_URL };
}
