import type { NextConfig } from "next";
import { assertEnvironmentIsolation } from "./lib/deployment/environment";

assertEnvironmentIsolation(process.env);

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Development defaults can print callback URLs, action arguments and browser errors.
  logging: { incomingRequests: false, serverFunctions: false, browserToTerminal: false },
  async headers() {
    const authHeaders = [{ key: "Referrer-Policy", value: "no-referrer" }];
    const noindexHeaders = [{ key: "X-Robots-Tag", value: "noindex, nofollow" }];
    return [{
      source: "/:path*",
      headers: [
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(self)" },
        { key: "Content-Security-Policy", value: "frame-ancestors 'none'; object-src 'none'; base-uri 'self'" },
        ...(process.env.VERCEL_ENV === "production" ? [] : noindexHeaders),
      ],
    },
    { source: "/auth/:path*", headers: authHeaders },
    ...["/login", "/signup", "/forgot-password", "/reset-password"].map((source) => ({ source, headers: authHeaders })),
    ...["admin", "dashboard", "provider", "settings", "feedback", "become-provider", "login", "signup", "forgot-password", "reset-password", "auth", "api"]
      .map(path => ({ source: `/${path}/:path*`, headers: noindexHeaders })),
    ...["code", "token_hash", "error", "access_token"].map((key) => ({
      source: "/",
      has: [{ type: "query" as const, key }],
      headers: authHeaders,
    })),
    ];
  },
};

export default nextConfig;
