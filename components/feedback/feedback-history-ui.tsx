import { feedbackStatusLabels, normalizeFeedbackPageUrl, type PlatformFeedbackStatus } from "@/lib/feedback";
import { feedbackSecondaryButton } from "./feedback-ui";

const colors: Record<PlatformFeedbackStatus, string> = {
  new: "bg-amber-50 text-amber-900", reviewing: "bg-sky-50 text-sky-900",
  planned: "bg-violet-50 text-violet-900", resolved: "bg-emerald-50 text-emerald-900",
  closed: "bg-stone-100 text-stone-700",
};
export function FeedbackStatusBadge({ status }: { status: PlatformFeedbackStatus }) {
  return <span className={`inline-flex rounded-full px-3 py-1 text-xs font-semibold ${colors[status]}`}>
    <span className="sr-only">Status: </span>{feedbackStatusLabels[status]}
  </span>;
}
export function formatFeedbackDate(value: string) {
  return new Intl.DateTimeFormat("en-CA", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Toronto" }).format(new Date(value));
}
export function FeedbackReportedPage({ value }: { value: string | null }) {
  const url = normalizeFeedbackPageUrl(value);
  return url ? <a href={url} target="_blank" rel="noreferrer"
    className="mt-1 block break-all font-medium text-emerald-800 underline underline-offset-4">{url}</a>
    : <p className="mt-1 text-stone-500">Not provided</p>;
}
export function FeedbackRefresh({ path, page }: { path: string; page?: number }) {
  return <form action={path} method="get">
    {page ? <input type="hidden" name="page" value={page} /> : null}
    <button type="submit" className={feedbackSecondaryButton}>Refresh status</button>
  </form>;
}
