import { checkAuthHealth } from "@/lib/operations/auth-health";

export async function GET() {
  const supabaseUrl = await checkAuthHealth();
  return Response.json(supabaseUrl ? { ok: true, supabaseUrl } : { ok: false }, {
    status: supabaseUrl ? 200 : 503,
    headers: { "Cache-Control": "no-store" },
  });
}
