"use server";

import { getCurrentProfile } from "@/lib/auth/session";
import { getServerSupabaseClient } from "@/lib/supabase/server";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { abuseFeedbackMessage, readAbuseFeedback } from "@/lib/abuse/feedback";
import { readImageReservation, validImageRequest, type ImageUploadRequest, type ImageUploadResult } from "@/lib/uploads/images";

export async function requestImageUpload(input: ImageUploadRequest): Promise<ImageUploadResult> {
  const failed: ImageUploadResult = { status: "error", message: "The upload could not be completed. Select the same file to safely retry." };
  if (!input || !validImageRequest(input)) return { status: "error", message: "Choose a JPG, PNG, or WebP image between 1 byte and 5 MB." };
  try {
    const profile = await getCurrentProfile();
    if (!profile || profile.id !== input.accountId || (input.purpose === "listing_image" && profile.role !== "provider")) {
      return { status: "error", message: "Your account changed. Reload and log in before uploading." };
    }
    const admin = getSupabaseAdminClient();
    if (!admin) return { status: "error", message: "Uploads are temporarily unavailable. Keep your changes and try again." };
    const supabase = await getServerSupabaseClient();
    const { data, error } = await supabase.rpc("reserve_image_upload", {
      target_operation_id: input.operationId, target_purpose: input.purpose,
      target_mime_type: input.mimeType, target_size: input.size, target_content_hash: input.contentHash,
    });
    if (error) {
      const feedback = readAbuseFeedback(error);
      return feedback ? { status: "error", message: abuseFeedbackMessage("uploads", feedback) } : failed;
    }
    const reservation = readImageReservation(data, input);
    if (!reservation) return failed;
    if (reservation.uploaded) return { status: "uploaded", path: reservation.path, bucket: reservation.bucket };
    // URLs expire two hours after signing. Re-signing is confined to the original
    // ten-minute window; paths are never overwritten or deleted by clients.
    if (reservation.signUntil <= Date.now()) return {
      status: "error", expired: true, message: "This upload reservation expired. Select the file again to start a new upload.",
    };
    const signed = await admin.storage.from(reservation.bucket).createSignedUploadUrl(reservation.path, { upsert: false });
    if (signed.error || !signed.data?.token || signed.data.path !== reservation.path) return failed;
    // Record issuance after minting, under the canonical account lock. Closure
    // can refuse this handoff; a token is never returned after that refusal.
    const confirmation = await supabase.rpc("confirm_image_upload_signing", {
      target_operation_id: input.operationId,
    });
    if (confirmation.error || confirmation.data !== true) return failed;
    return { status: "ready", path: reservation.path, bucket: reservation.bucket, token: signed.data.token };
  } catch { return failed; }
}

