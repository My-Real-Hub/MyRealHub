import "server-only";
import environments from "@/config/deployment-environments.json";

// Never take error text, stack, request metadata, or an SDK object as an event.
const events = [
  "render", "route", "action", "proxy", "server",
  "admin_growth", "admin_feedback", "location",
] as const;
type Failure = typeof events[number];

export function operationsBackend() {
  const environment = process.env.VERCEL_ENV;
  if (environment !== "production" && environment !== "preview") return null;
  const production = environment === "production";
  const ref = production ? environments.productionSupabaseProjectRef : environments.stagingSupabaseProjectRef;
  const origin = `https://${ref}.supabase.co`;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!key || process.env.NEXT_PUBLIC_SUPABASE_URL?.trim().replace(/\/+$/, "") !== origin) return null;
  return { origin, key, production };
}

// Same API key headers as the server SDK. No caller-supplied origin, cookies or redirects.
export function serviceHeaders(key: string) {
  return { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" };
}

export async function recordFailure(kind: Failure) {
  const event = events.includes(kind) ? kind : "server";
  console.error("MyRealHub operational failure", event);
  // Logging is best effort. Never mask the original failure or recursively report an outage.
  try {
    const backend = operationsBackend();
    if (!backend) return;
    const response = await fetch(backend.origin + "/rest/v1/rpc/record_runtime_failure", {
      method: "POST", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(1500),
      headers: serviceHeaders(backend.key), body: JSON.stringify({ target_kind: event }),
    });
    if (response.ok) return;
  } catch {
    // Never log fetch diagnostics, including URLs, rejected input or headers.
  }
  console.error("MyRealHub failure counter unavailable");
}
