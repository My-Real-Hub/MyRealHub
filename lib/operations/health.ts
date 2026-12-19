import "server-only";
import { getSmtpConfig } from "@/lib/email/config";
import { getInquiryWorkerSecret } from "@/lib/email/inquiry-worker-signature";
import { FEEDBACK_SCREENSHOTS_BUCKET } from "@/lib/feedback";
import { readLimitedJson } from "@/lib/http/json";
import { PROVIDER_PROFILE_IMAGES_BUCKET } from "@/lib/providers/profile-image";
import { checkAuthHealth } from "./auth-health";
import { operationsBackend, serviceHeaders } from "./events";

type Backend = NonNullable<ReturnType<typeof operationsBackend>>;

async function query(backend: Backend, path: string, post = false) {
  try {
    const response = await fetch(backend.origin + path, {
      method: post ? "POST" : "GET", headers: serviceHeaders(backend.key),
      body: post ? "{}" : undefined, signal: AbortSignal.timeout(6000),
      redirect: "error", cache: "no-store",
    });
    if (!response.ok) return null;
    const row = await readLimitedJson(response, 8192);
    return row && typeof row === "object" && !Array.isArray(row) ? row as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

async function probe() {
  const backend = operationsBackend();
  if (!backend) {
    console.error("MyRealHub health configuration unavailable");
    return false;
  }
  const [auth, state, images, feedback] = await Promise.all([
    checkAuthHealth(),
    query(backend, "/rest/v1/rpc/get_operations_health", true),
    query(backend, "/storage/v1/bucket/" + PROVIDER_PROFILE_IMAGES_BUCKET),
    query(backend, "/storage/v1/bucket/" + FEEDBACK_SCREENSHOTS_BUCKET),
  ]);
  // Only fixed failure categories reach internal logs. Health checks themselves
  // never enqueue work, exercise SMTP or count towards an application error burst.
  const failed: string[] = [];
  if (auth !== backend.origin) failed.push("auth");
  if (images?.id !== PROVIDER_PROFILE_IMAGES_BUCKET || images.public !== true ||
    feedback?.id !== FEEDBACK_SCREENSHOTS_BUCKET || feedback.public !== false) failed.push("storage");
  if (!state) failed.push("database");
  else {
    if (state.runtime_ok !== true) failed.push("runtime");
    if (backend.production) {
      if (state.dispatch_ok !== true) failed.push("dispatch");
      if (state.queue_ok !== true) failed.push("queue");
      if (state.quota_ok !== true) failed.push("quota");
    } else if (state.schedules_off !== true) failed.push("staging");
  }
  if (backend.production && (!getInquiryWorkerSecret() || !getSmtpConfig())) failed.push("mail_config");
  if (failed.length) console.error("MyRealHub health check failed", failed.join(","));
  return failed.length === 0;
}

// Share one bounded probe per warm instance, even under concurrent requests.
// No requester data, cookies or query parameters are inputs to this result.
let snapshot: { expires: number; result: Promise<boolean> } | undefined;
export function operationsHealthy() {
  if (!snapshot || Date.now() >= snapshot.expires) {
    snapshot = { expires: Date.now() + 20_000, result: probe().catch(() => {
      console.error("MyRealHub health check unavailable");
      return false;
    }) };
  }
  return snapshot.result;
}
