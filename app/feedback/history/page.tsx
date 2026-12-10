import Link from "next/link";
import { requireProfileCapability } from "@/lib/auth/session";
import { getMyFeedbackHistory, parseFeedbackHistoryPage } from "@/lib/feedback/history";
import { feedbackTypeLabels } from "@/lib/feedback";
import { feedbackPrimaryButton, feedbackSecondaryButton } from "@/components/feedback/feedback-ui";
import { FeedbackRefresh, FeedbackStatusBadge, formatFeedbackDate } from "@/components/feedback/feedback-history-ui";

export const metadata = { title: "My feedback", robots: { index: false, follow: false } };

export default async function FeedbackHistoryPage({
  searchParams,
}: { searchParams: Promise<{ page?: string | string[] }> }) {
  await requireProfileCapability("view_own_feedback");
  const requestedPage = parseFeedbackHistoryPage((await searchParams).page);
  const result = await getMyFeedbackHistory(requestedPage);
  const page = result.status === "success" ? result.page : requestedPage;
  const pages = result.status === "success" ? Math.max(1, Math.ceil(result.totalCount / result.pageSize)) : 1;
  return <div className="min-h-screen border-t border-stone-200 bg-[#f6f7f5] px-4 py-8 sm:px-6">
    <section className="mx-auto max-w-4xl space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div><h1 className="text-3xl font-semibold tracking-tight text-stone-950">My feedback</h1>
          <p className="mt-3 text-sm leading-6 text-stone-600">Reopen your reports and follow their current status.</p></div>
        <div className="flex flex-wrap gap-3">
          <FeedbackRefresh path="/feedback/history" page={page} />
          <Link href="/feedback" className={feedbackPrimaryButton}>Send feedback</Link>
        </div>
      </header>
      {result.status === "error" ? (
        <p role="alert" className="rounded-2xl border border-red-200 bg-white p-6 text-red-800">
          Your feedback could not be loaded. Try Refresh status again.
        </p>
      ) : result.items.length === 0 ? (
        <p className="rounded-2xl border border-stone-200 bg-white p-6 text-stone-600">You haven’t sent any feedback yet.</p>
      ) : (
        <>
          <ul className="space-y-4">
            {result.items.map(item => <li key={item.id} className="rounded-2xl border border-stone-200 bg-white p-5 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="text-xs font-medium text-stone-500">{feedbackTypeLabels[item.type]}</span>
                <FeedbackStatusBadge status={item.status} />
              </div>
              <h2 className="mt-3 text-lg font-semibold"><Link href={`/feedback/history/${item.id}`}
                className="break-words text-emerald-800 underline-offset-4 hover:underline focus-visible:underline">{item.title}</Link></h2>
              <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-6 text-stone-600">{item.preview}</p>
              {item.hasReply ? <p className="mt-3 text-sm font-semibold text-emerald-800">Reply received</p> : null}
              <p className="mt-4 text-xs text-stone-500">Sent {formatFeedbackDate(item.createdAt)} · Updated {formatFeedbackDate(item.updatedAt)}</p>
            </li>)}
          </ul>
          <nav aria-label="Feedback pages" className="flex flex-wrap items-center justify-between gap-4">
            <p className="text-sm text-stone-600">Page {page} of {pages} · {result.totalCount} {result.totalCount === 1 ? "report" : "reports"}</p>
            <div className="flex gap-3">
              {page > 1 ? <Link href={`/feedback/history?page=${page - 1}`} className={feedbackSecondaryButton}>Previous</Link> : null}
              {page < pages ? <Link href={`/feedback/history?page=${page + 1}`} className={feedbackSecondaryButton}>Next</Link> : null}
            </div>
          </nav>
        </>
      )}
      <p className="text-xs text-stone-500">Times shown in Toronto time. Only feedback sent from your account appears here.</p>
    </section>
  </div>;
}
