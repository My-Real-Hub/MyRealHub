import { operationsHealthy } from "@/lib/operations/health";

export const dynamic = "force-dynamic";

export async function GET() {
  const ok = await operationsHealthy();
  return Response.json({ ok }, {
    status: ok ? 200 : 503,
    headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" },
  });
}
