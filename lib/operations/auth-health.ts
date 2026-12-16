import "server-only";
import { getSupabaseAuthHealthUrl, getSupabaseConfig } from "@/lib/supabase/client";
import { readLimitedJson } from "@/lib/http/json";

export async function checkAuthHealth() {
  const config = getSupabaseConfig();
  if (!config) return null;
  try {
    const response = await fetch(getSupabaseAuthHealthUrl(config)!, {
      headers: { apikey: config.supabaseAnonKey },
      cache: "no-store", redirect: "error", signal: AbortSignal.timeout(6000),
    });
    if (!response.ok) return null;
    const result = await readLimitedJson(response, 4096);
    if (!result || typeof result !== "object" || !("name" in result) ||
      typeof result.name !== "string" || !result.name.trim()) return null;
    // Preserve the public project origin for the environment separation checks.
    return new URL(config.supabaseUrl).origin;
  } catch {
    return null;
  }
}
