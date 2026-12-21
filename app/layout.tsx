import type { Metadata } from "next";
import localFont from "next/font/local";
import { SiteFooter } from "@/components/layout/site-footer";
import { SiteHeader } from "@/components/layout/site-header";
import { isProductionIndexing, SITE_DESCRIPTION, SOCIAL_IMAGE } from "@/lib/seo";
import { PUBLIC_SITE_URL } from "@/lib/public-information";
import "leaflet/dist/leaflet.css";
import "./globals.css";

const geistSans = localFont({
  src: "./fonts/geist-latin.woff2",
  variable: "--font-geist-sans",
  display: "swap",
});

const geistMono = localFont({
  src: "./fonts/geist-mono-latin.woff2",
  variable: "--font-geist-mono",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(PUBLIC_SITE_URL),
  title: "MyRealHub",
  description: SITE_DESCRIPTION,
  robots: { index: isProductionIndexing(), follow: true },
  openGraph: { type: "website", siteName: "MyRealHub", locale: "en_CA", title: "MyRealHub", description: SITE_DESCRIPTION, images: [SOCIAL_IMAGE] },
  twitter: { card: "summary_large_image", title: "MyRealHub", description: SITE_DESCRIPTION, images: [SOCIAL_IMAGE.url] },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full">
        <a href="#main-content" className="sr-only z-[1000] rounded bg-white p-3 text-emerald-900 focus:not-sr-only focus:fixed focus:left-4 focus:top-4">
          Skip to main content
        </a>
        <div className="flex min-h-screen flex-col bg-stone-50 text-stone-950">
          <SiteHeader />
          <main id="main-content" className="flex-1">{children}</main>
          <SiteFooter />
        </div>
      </body>
    </html>
  );
}
