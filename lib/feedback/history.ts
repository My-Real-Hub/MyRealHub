import "server-only";
import { getServerSupabaseClient } from "@/lib/supabase/server";
import { isInquiryUuid } from "@/lib/inquiries/submission";
import {
  FEEDBACK_SCREENSHOTS_BUCKET, isPlatformFeedbackStatus, isPlatformFeedbackType,
  normalizeFeedbackPageUrl, validateFeedbackScreenshotPath,
  type PlatformFeedbackStatus, type PlatformFeedbackType,
} from "@/lib/feedback";

export type FeedbackSummary = {
  id: string; type: PlatformFeedbackType; title: string; preview: string;
  status: PlatformFeedbackStatus; createdAt: string; updatedAt: string;
  hasReply: boolean; replyUpdatedAt: string | null;
};
export type FeedbackEntry = Omit<FeedbackSummary, "preview"> & {
  description: string; pageUrl: string | null;
  hasScreenshot: boolean; screenshotUrl: string | null;
  userReply: string | null;
};
type RecordValue = Record<string, unknown>;
function record(value: unknown): value is RecordValue {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}
function date(value: unknown): value is string {
  return typeof value === "string" && Number.isFinite(Date.parse(value));
}
function summary(value: unknown): Omit<FeedbackSummary, "preview"> | null {
  if (!record(value) || !isInquiryUuid(value.id) || !isPlatformFeedbackType(value.type) ||
    !isPlatformFeedbackStatus(value.status) || typeof value.title !== "string" ||
    !value.title.trim() || value.title.length > 160 || !date(value.created_at) || !date(value.updated_at) ||
    typeof value.has_reply !== "boolean" ||
    !(value.has_reply ? date(value.user_reply_updated_at) : value.user_reply_updated_at === null)) return null;
  return { id: value.id, type: value.type, title: value.title, status: value.status,
    createdAt: value.created_at, updatedAt: value.updated_at,
    hasReply: value.has_reply, replyUpdatedAt: value.user_reply_updated_at as string | null };
}
export function parseFeedbackHistoryPage(value: string | string[] | undefined) {
  const text = Array.isArray(value) ? value[0] : value;
  if (!text || !/^[1-9]\d{0,6}$/.test(text)) return 1;
  const page = Number(text);
  return page <= 1000000 ? page : 1;
}

export async function getMyFeedbackHistory(page: number): Promise<
  { status: "success"; items: FeedbackSummary[]; page: number; totalCount: number; pageSize: number } |
  { status: "error" }
> {
  try {
    const supabase = await getServerSupabaseClient();
    const { data, error } = await supabase.rpc("get_my_platform_feedback", { target_page: page });
    if (error || !record(data) || !Number.isSafeInteger(data.page) || Number(data.page) < 1 ||
      !Number.isSafeInteger(data.total_count) || Number(data.total_count) < 0 ||
      data.page_size !== 20 || !Array.isArray(data.items) || data.items.length > 20) return { status: "error" };
    const items: FeedbackSummary[] = [];
    for (const value of data.items) {
      const row = summary(value);
      if (!row || !record(value) || typeof value.preview !== "string" || value.preview.length > 180) return { status: "error" };
      items.push({ ...row, preview: value.preview });
    }
    return { status: "success", items, page: Number(data.page), totalCount: Number(data.total_count), pageSize: 20 };
  } catch { return { status: "error" }; }
}

export async function getMyFeedbackEntry(id: string, viewerId: string): Promise<
  { status: "success"; entry: FeedbackEntry } | { status: "not_found" | "error" }
> {
  if (!isInquiryUuid(id)) return { status: "not_found" };
  try {
    const supabase = await getServerSupabaseClient();
    const { data, error } = await supabase.rpc("get_my_platform_feedback_entry", { target_feedback_id: id });
    if (error) return { status: "error" };
    if (data === null) return { status: "not_found" };
    const row = summary(data);
    if (!row || row.id !== id || !record(data) || typeof data.description !== "string" ||
      data.description.length > 3000 || !data.description.trim() ||
      !(data.current_page_url === null || typeof data.current_page_url === "string") ||
      !(data.screenshot_path === null || typeof data.screenshot_path === "string") ||
      !(row.hasReply ? typeof data.user_reply === "string" && Boolean(data.user_reply.trim()) &&
        data.user_reply.length <= 3000 : data.user_reply === null)) return { status: "error" };
    const screenshotPath = typeof data.screenshot_path === "string" ? data.screenshot_path : "";
    let screenshotUrl: string | null = null;
    if (screenshotPath && validateFeedbackScreenshotPath(screenshotPath, viewerId)) {
      try {
        // Use the viewer's authenticated client: Storage RLS still controls access.
        const signed = await supabase.storage.from(FEEDBACK_SCREENSHOTS_BUCKET).createSignedUrl(screenshotPath, 600);
        if (!signed.error && typeof signed.data?.signedUrl === "string") {
          const url = new URL(signed.data.signedUrl);
          if (url.protocol === "https:" || (process.env.NODE_ENV === "development" &&
            url.protocol === "http:" && ["127.0.0.1", "localhost"].includes(url.hostname))) screenshotUrl = url.href;
        }
      } catch { /* The report remains readable while the attachment is unavailable. */ }
    }
    return { status: "success", entry: { ...row, description: data.description,
      pageUrl: normalizeFeedbackPageUrl(data.current_page_url), hasScreenshot: Boolean(screenshotPath), screenshotUrl,
      userReply: data.user_reply as string | null } };
  } catch { return { status: "error" }; }
}
