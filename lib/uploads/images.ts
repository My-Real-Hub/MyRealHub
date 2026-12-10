import { isInquiryUuid } from "@/lib/inquiries/submission";

export const IMAGE_UPLOAD_MAX_SIZE = 5 * 1024 * 1024;
export type ImagePurpose = "account_avatar" | "listing_image" | "feedback_screenshot";
export function isImagePurpose(value: unknown): value is ImagePurpose {
  return typeof value === "string" && ["account_avatar", "listing_image", "feedback_screenshot"].includes(value);
}
export function validImageRequest(input: { accountId: string; operationId: string; purpose: ImagePurpose; mimeType: string; size: number; contentHash: string }) {
  return isInquiryUuid(input.accountId) && isInquiryUuid(input.operationId) && isImagePurpose(input.purpose) &&
    ["image/jpeg", "image/png", "image/webp"].includes(input.mimeType) &&
    Number.isInteger(input.size) && input.size > 0 && input.size <= IMAGE_UPLOAD_MAX_SIZE && /^[0-9a-f]{64}$/.test(input.contentHash);
}
export type ImageUploadRequest = Parameters<typeof validImageRequest>[0];
export type ImageUploadResult =
  | { status: "ready"; path: string; bucket: string; token: string }
  | { status: "uploaded"; path: string; bucket: string }
  | { status: "error"; message: string; expired?: boolean };
export function readImageReservation(value: unknown, input: ImageUploadRequest) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  const bucket = input.purpose === "feedback_screenshot" ? "feedback-screenshots" : "provider-profile-images";
  if (row.actor_id !== input.accountId || row.operation_id !== input.operationId || row.purpose !== input.purpose ||
    row.bucket_id !== bucket || row.mime_type !== input.mimeType || typeof row.object_path !== "string" ||
    !new RegExp("^" + input.accountId + "/_r7/[0-9a-f-]{36}\\.(jpg|png|webp)$").test(row.object_path) ||
    typeof row.uploaded !== "boolean" || typeof row.sign_until !== "string" || !Number.isFinite(Date.parse(row.sign_until))) return null;
  return { path: row.object_path, bucket, uploaded: row.uploaded, signUntil: Date.parse(row.sign_until) };
}

