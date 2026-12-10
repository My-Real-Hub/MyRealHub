import Link from "next/link";
import { notFound } from "next/navigation";
import { requireProfileCapability } from "@/lib/auth/session";
import { getMyFeedbackEntry } from "@/lib/feedback/history";
import { feedbackTypeLabels } from "@/lib/feedback";
import { feedbackSecondaryButton } from "@/components/feedback/feedback-ui";
import { FeedbackRefresh, FeedbackReportedPage, FeedbackStatusBadge, formatFeedbackDate } from "@/components/feedback/feedback-history-ui";

export const metadata = { title: "Your feedback", robots: { index: false, follow: false } };

export default async function SentFeedbackPage({ params }: { params: Promise<{ feedbackId: string }> }) {
  const profile = await requireProfileCapability("view_own_feedback");
  const { feedbackId } = await params;
  const result = await getMyFeedbackEntry(feedbackId, profile.id);
  if (result.status === "not_found") notFound();
  const entry = result.status === "success" ? result.entry : null;
  return <div className="min-h-screen border-t border-stone-200 bg-[#f6f7f5] px-4 py-8 sm:px-6">
    <section className="mx-auto max-w-4xl space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <Link href="/feedback/history" className={feedbackSecondaryButton}>Back to My feedback</Link>
        {entry ? <FeedbackRefresh path={`/feedback/history/${entry.id}`} /> : null}
      </header>
      {!entry ? (
        <div className="rounded-2xl border border-red-200 bg-white p-6">
          <h1 className="text-2xl font-semibold">Your feedback</h1>
          <p role="alert" className="mt-3 text-red-800">This report could not be loaded. Refresh the page to try again.</p>
        </div>
      ) : (
        <article className="space-y-6 rounded-2xl border border-stone-200 bg-white p-5 sm:p-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-stone-500">{feedbackTypeLabels[entry.type]}</p>
            <FeedbackStatusBadge status={entry.status} />
          </div>
          <h1 className="break-words text-2xl font-semibold tracking-tight text-stone-950">{entry.title}</h1>
          <p className="whitespace-pre-wrap break-words text-sm leading-7 text-stone-700">{entry.description}</p>
          <dl className="grid gap-5 border-t border-stone-100 pt-6 sm:grid-cols-2">
            <div><dt className="text-xs font-semibold uppercase tracking-wide text-stone-500">Reported page</dt>
              <dd><FeedbackReportedPage value={entry.pageUrl} /></dd></div>
            <div><dt className="text-xs font-semibold uppercase tracking-wide text-stone-500">Screenshot</dt>
              <dd className="mt-1 text-sm">
                {entry.screenshotUrl ? <a href={entry.screenshotUrl} target="_blank" rel="noreferrer"
                  className="font-semibold text-emerald-800 underline underline-offset-4">View screenshot</a>
                  : entry.hasScreenshot ? "Screenshot unavailable. Refresh the page to try again." : "No screenshot attached"}
              </dd></div>
            <div><dt className="text-xs font-semibold uppercase tracking-wide text-stone-500">Submitted</dt>
              <dd className="mt-1 text-sm text-stone-700">{formatFeedbackDate(entry.createdAt)}</dd></div>
            <div><dt className="text-xs font-semibold uppercase tracking-wide text-stone-500">Last updated</dt>
              <dd className="mt-1 text-sm text-stone-700">{formatFeedbackDate(entry.updatedAt)}</dd></div>
          </dl>
          <section aria-labelledby="feedback-reply-heading" className="rounded-xl border border-emerald-200 bg-emerald-50 p-5">
            <h2 id="feedback-reply-heading" className="text-lg font-semibold text-stone-950">Reply from MyRealHub</h2>
            {entry.userReply ? <>
              <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-7 text-stone-800">{entry.userReply}</p>
              <p className="mt-3 text-xs text-stone-500">Reply updated {formatFeedbackDate(entry.replyUpdatedAt!)}</p>
            </> : <p className="mt-3 text-sm text-stone-600">No reply yet.</p>}
          </section>
          <p className="text-xs text-stone-500">Times shown in Toronto time.</p>
        </article>
      )}
    </section>
  </div>;
}
