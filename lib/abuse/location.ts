import "server-only";

import { headers } from "next/headers";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { networkQuotaSubject } from "./network";
import { readAbuseFeedback } from "./feedback";

export class LocationAdmissionError extends Error {
  constructor(public readonly retryAfterSeconds: number | null = null) {
    super(retryAfterSeconds === null
      ? "Location search is temporarily unavailable. Please try again later."
      : "Location search is busy. Try again in " + (retryAfterSeconds < 60
        ? retryAfterSeconds + (retryAfterSeconds === 1 ? " second." : " seconds.")
        : Math.ceil(retryAfterSeconds/60) + (Math.ceil(retryAfterSeconds/60) === 1 ? " minute." : " minutes.")));
  }
}
function requireDecision(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new LocationAdmissionError();
  const row = value as Record<string,unknown>;
  // A replayed engine admission is never permission for a second external call.
  if (row.allowed === true && row.replayed === false) return;
  if (row.allowed === false && Number.isInteger(row.retry_after_seconds) &&
    Number(row.retry_after_seconds) >= 1 && Number(row.retry_after_seconds) <= 86400) {
    throw new LocationAdmissionError(Number(row.retry_after_seconds));
  }
  throw new LocationAdmissionError();
}
async function admit(name: string, args: Record<string,unknown>) {
  const admin = getSupabaseAdminClient();
  if (!admin) throw new LocationAdmissionError();
  try {
    const {data,error} = await admin.rpc(name,args);
    if (error) {
      const feedback = readAbuseFeedback(error);
      throw new LocationAdmissionError(feedback?.kind === "limited" ? feedback.retryAfterSeconds : null);
    }
    requireDecision(data);
  } catch (error) {
    if (error instanceof LocationAdmissionError) throw error;
    throw new LocationAdmissionError();
  }
}
export async function admitLocationRequest(incoming: Headers, accountId: string | null) {
  let subject: string;
  try { subject = networkQuotaSubject(incoming); } catch { throw new LocationAdmissionError(); }
  await admit("admit_location_request",{target_network_hash:subject,target_account_id:accountId});
}
export async function admitLocationSearch() {
  let subject: string;
  try { subject = networkQuotaSubject(await headers()); } catch { throw new LocationAdmissionError(); }
  await admit("admit_location_search",{target_network_hash:subject});
}
export async function admitGeocoderCall() {
  await admit("admit_geocoder_call",{});
}

