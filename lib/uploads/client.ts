"use client";

import { requestImageUpload } from "@/app/uploads/actions";
import { getSupabaseClient } from "@/lib/supabase/client";
import { digestBytes, storedIntent } from "@/lib/abuse/stored-intent";
import { IMAGE_UPLOAD_MAX_SIZE, type ImagePurpose } from "./images";

// Store only opaque operation IDs, state and file digests in tab storage.
// Neither image bytes, filenames nor signed upload tokens are persisted.
export async function uploadControlledImage(file: File, accountId: string, purpose: ImagePurpose):
  Promise<{ status: "success"; path: string; publicUrl: string } | { status: "error"; message: string }> {
  const failed = { status: "error" as const, message: "The upload could not be completed. Select the same file to safely retry." };
  try {
    if (!["image/jpeg","image/png","image/webp"].includes(file.type) || file.size < 1 || file.size > IMAGE_UPLOAD_MAX_SIZE) {
      return { status: "error", message: "Choose a JPG, PNG, or WebP image between 1 byte and 5 MB." };
    }
    const contentHash = await digestBytes(await file.arrayBuffer());
    const key = "myrealhub:image-intent:v1:" + accountId + ":" + purpose + ":" + contentHash;
    const intent = storedIntent(sessionStorage, key, contentHash);
    const request = { accountId, purpose, operationId: intent.operationId, mimeType: file.type, size: file.size, contentHash };
    let result = await requestImageUpload(request);
    if (result.status === "error") {
      if (result.expired) intent.finish("rejected");
      return result;
    }
    const supabase = getSupabaseClient();
    if (result.status === "ready") {
      try {
        await supabase.storage.from(result.bucket).uploadToSignedUrl(result.path, result.token, file, {
          contentType: file.type, cacheControl: "3600",
        });
      } catch { /* A lost response may still mean the immutable object saved. */ }
      result = await requestImageUpload(request);
      if (result.status !== "uploaded") return failed;
    }
    try { intent.finish("saved"); } catch { /* A confirmed object remains saved even if tab storage fills. */ }
    const publicUrl = purpose === "feedback_screenshot" ? "" :
      supabase.storage.from(result.bucket).getPublicUrl(result.path).data.publicUrl;
    return { status: "success", path: result.path, publicUrl };
  } catch { return failed; }
}

