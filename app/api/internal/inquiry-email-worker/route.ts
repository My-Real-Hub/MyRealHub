import {
  getInquiryWorkerSecret,
  hasInquiryWorkerBody,
  verifyInquiryWorkerSignature,
} from "@/lib/email/inquiry-worker-signature";
import { runInquiryEmailWorker } from "@/lib/email/inquiry-worker";

export const maxDuration = 60;

export async function POST(request: Request) {
  const headers = { "Cache-Control": "no-store" };
  const secret = getInquiryWorkerSecret();
  if (!secret) return Response.json({ error: "worker_disabled" }, { status: 503, headers });
  const dispatch = verifyInquiryWorkerSignature(request, secret);
  if (!dispatch) return Response.json({ error: "invalid_dispatch" }, { status: 403, headers });
  if (!await hasInquiryWorkerBody(request)) {
    return Response.json({ error: "invalid_dispatch" }, { status: 400, headers });
  }
  try {
    const result = await runInquiryEmailWorker(dispatch, secret);
    return Response.json(result, { status: result.status === "unavailable" ? 503 : 200, headers });
  } catch {
    // Includes invalid server-client configuration before the worker starts.
    console.error("MyRealHub inquiry worker setup failed");
    return Response.json({ status: "unavailable" }, { status: 503, headers });
  }
}
