import { getCurrentProfile } from "@/lib/auth/session";
import { hasProfileCapability } from "@/lib/auth/roles";
import { readLimitedJson, RequestBodyTooLargeError } from "@/lib/http/json";
import { parseInboxRefreshQuery } from "@/lib/messages/refresh-contract";
import { getInboxRefresh } from "@/lib/messages/inbox-refresh";

function response(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store", Vary: "Cookie" } });
}
export async function POST(request: Request) {
  const unavailable = (status: number, message = "Messages could not be refreshed. Try again.") => response({ status: "error", message }, status);
  const origin = request.headers.get("origin");
  if (request.headers.get("sec-fetch-site") === "cross-site" || (origin && origin !== new URL(request.url).origin)) return unavailable(403);
  if (request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase() !== "application/json") return unavailable(415);
  let input: unknown;
  try { input = await readLimitedJson(request, 2048); }
  catch (error) { return unavailable(error instanceof RequestBodyTooLargeError ? 413 : 400); }
  const query = parseInboxRefreshQuery(input);
  if (!query) return unavailable(400);
  try {
    const profile = await getCurrentProfile();
    if (!profile) return unavailable(401, "Sign in again to refresh your conversations.");
    if (!hasProfileCapability(profile.role, query.mode === "provider" ? "manage_provider_profile" : "consume_services")) return unavailable(403);
    const result = await getInboxRefresh(query);
    if (result.status === "not_found") return unavailable(404, "That conversation is unavailable. Choose one from your inbox.");
    return result.status === "success" ? response(result) : unavailable(503);
  } catch { return unavailable(503); }
}
