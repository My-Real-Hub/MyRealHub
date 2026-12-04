import "server-only";

import { isIP } from "node:net";
import { validateEmail } from "@/lib/auth/validation";

type SmtpConfig = {
  auth?: { user: string; pass: string };
  from: string;
  host: string;
  port: number;
  secure: boolean;
  requireTLS: boolean;
};

function isProduction() {
  return process.env.NODE_ENV === "production"
    || ["production", "preview"].includes(process.env.VERCEL_ENV ?? "");
}

function isLoopback(host: string) {
  const value = host.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  return value === "localhost" || value.endsWith(".localhost") || value === "::1"
    || (isIP(value) === 4 && value.startsWith("127."))
    || value.startsWith("::ffff:127.") || /^::ffff:7f[\da-f]{2}:/.test(value);
}

// No request Host/Origin or user-supplied URL can become an outgoing link.
export function getEmailAppBaseUrl() {
  const raw = process.env.APP_BASE_URL?.trim() || process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (!raw && !isProduction()) return "http://localhost:3000";
  try {
    if (!raw || /[\s\\]/.test(raw)) throw new Error();
    const url = new URL(raw);
    if (url.username || url.password || url.search || url.hash || url.pathname !== "/") throw new Error();
    const localDevelopment = !isProduction() && isLoopback(url.hostname);
    if (url.protocol !== "https:" && !(localDevelopment && url.protocol === "http:")) throw new Error();
    if (isProduction() && isLoopback(url.hostname)) throw new Error();
    return url.origin;
  } catch {
    // A malformed URL may itself contain a credential. Never include it.
    throw new Error("The email website URL is missing or invalid.");
  }
}

export function getSmtpConfig(): SmtpConfig | null {
  const host = process.env.SMTP_HOST?.trim() ?? "";
  const portValue = process.env.SMTP_PORT?.trim() || "587";
  const user = process.env.SMTP_USER?.trim() ?? "";
  const pass = process.env.SMTP_PASSWORD?.trim() ?? "";
  const from = process.env.SMTP_FROM?.trim() ?? "";
  const secureValue = process.env.SMTP_SECURE?.trim().toLowerCase() ?? "";
  const port = Number(portValue);
  const sender = /^(?:[^<>\r\n;,]+<([^<>\r\n;,]+)>|([^<>\r\n;,]+))$/.exec(from);
  const address = (sender?.[1] ?? sender?.[2] ?? "").trim();
  const validHost = Boolean(isIP(host)) || /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(host);
  if (!validHost || /your-|example|placeholder/i.test(host) || validateEmail(address)
    || /your-|placeholder/i.test(from) || !/^\d+$/.test(portValue) || !Number.isInteger(port) || port < 1 || port > 65535
    || !["", "true", "false", "1", "0"].includes(secureValue)) return null;

  const localDevelopment = !isProduction() && isLoopback(host);
  // Incomplete credentials must never turn into unauthenticated remote sending.
  if (Boolean(user) !== Boolean(pass) || (!localDevelopment && (!user || !pass))) return null;
  const secure = secureValue ? ["true", "1"].includes(secureValue) : port === 465;
  if (port === 465 && !secure) return null;
  return {
    ...(user && pass ? { auth: { user, pass } } : {}),
    from, host, port, secure,
    requireTLS: !secure && !localDevelopment,
  };
}
