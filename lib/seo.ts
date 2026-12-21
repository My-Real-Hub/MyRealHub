import type { Metadata } from "next";
import { PUBLIC_SITE_URL } from "./public-information";

export const SITE_DESCRIPTION = "Find real estate agents, mortgage brokers, inspectors, lawyers and other property service providers in Canada.";
export const SOCIAL_IMAGE = { url: `${PUBLIC_SITE_URL}/opengraph-image`, width: 1200, height: 630, alt: "MyRealHub — real estate services in Canada" };

export function isProductionIndexing(environment: Record<string, string | undefined> = process.env) {
  return environment.VERCEL_ENV === "production";
}

export function canonicalUrl(path: string) {
  if (!path.startsWith("/") || path.startsWith("//")) throw new Error("Invalid public canonical path");
  const url = new URL(path, PUBLIC_SITE_URL);
  if (url.origin !== PUBLIC_SITE_URL) throw new Error("Invalid public canonical origin");
  url.hash = "";
  return url.href;
}

export function publicPageMetadata({ title, description, path, index = true }: {
  title: string; description: string; path: string; index?: boolean;
}, environment: Record<string, string | undefined> = process.env): Metadata {
  const brandedTitle = `${title} | MyRealHub`;
  const url = canonicalUrl(path);
  return {
    title: brandedTitle, description, alternates: { canonical: url },
    robots: { index: index && isProductionIndexing(environment), follow: true },
    openGraph: { type: "website", siteName: "MyRealHub", locale: "en_CA", title: brandedTitle, description, url, images: [SOCIAL_IMAGE] },
    twitter: { card: "summary_large_image", title: brandedTitle, description, images: [SOCIAL_IMAGE.url] },
  };
}

export function privatePageMetadata(title: string): Metadata {
  return { title: `${title} | MyRealHub`, robots: { index: false, follow: false },
    alternates: { canonical: null }, openGraph: null, twitter: null };
}
