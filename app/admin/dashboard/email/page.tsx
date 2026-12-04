import { randomUUID } from "node:crypto";
import Link from "next/link";
import { DashboardHeader, DashboardSection, DashboardShell, DashboardStatCard } from "@/components/dashboard/dashboard-shell";
import { InquiryEmailDispatchControls, InquiryEmailRecoveryForm } from "@/components/dashboard/inquiry-email-controls";
import { requireProfileRole } from "@/lib/auth/session";
import {
  emailOperationFilterLabels, emailOperationFilters, emailOperationLabel, isEmailOperationFilter,
  type EmailOperations,
} from "@/lib/inquiries/email-operations";
import { getServerSupabaseClient } from "@/lib/supabase/server";

const navItems = [
  { href: "/admin/dashboard", label: "Overview" },
  { href: "#overview", label: "Email delivery", active: true },
];
const dateFormat = new Intl.DateTimeFormat("en-CA", {
  dateStyle: "medium", timeStyle: "short", timeZone: "America/Toronto",
});
function time(value: string | null) {
  return value && Number.isFinite(Date.parse(value)) ? dateFormat.format(new Date(value)) : "Not recorded";
}
function href(filter: string, page = 1) {
  return "/admin/dashboard/email?filter=" + filter + "&page=" + page;
}
async function readOperations(filter: string, page: number): Promise<EmailOperations | null> {
  try {
    const client = await getServerSupabaseClient();
    const { data, error } = await client.rpc("get_admin_inquiry_email_operations", { target_filter: filter, target_page: page });
    if (error || !data?.health || !data?.dispatch || !Array.isArray(data.jobs)) return null;
    return data as EmailOperations;
  } catch {
    return null;
  }
}
export default async function InquiryEmailOperationsPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const profile = await requireProfileRole("admin");
  const params = await searchParams;
  const filter = isEmailOperationFilter(params.filter) ? params.filter : "needs_attention";
  const requestedPage = typeof params.page === "string" && /^[1-9]\d{0,4}$/.test(params.page) ? Number(params.page) : 1;
  const page = Math.min(requestedPage, 10000);
  const operations = await readOperations(filter, page);
  return (
    <DashboardShell navItems={navItems} navLabel="Administrator" signedInValue={profile.email ?? "Administrator"}>
      <DashboardHeader eyebrow="Notification operations" title="Email delivery"
        description="Review delivery status and recover failed notifications while keeping the original customer inquiry."
        actions={<Link href="/admin/dashboard" className="min-h-11 rounded-xl border border-stone-200 bg-white px-4 py-3 text-sm">Back to dashboard</Link>} />
      {!operations ? (
        <div role="alert" className="mt-6 rounded-2xl border border-red-200 bg-red-50 p-5 text-red-800">
          Delivery status could not be loaded. Refresh the page or sign in again. No delivery changes were made.
        </div>
      ) : (
        <div className="mt-7 space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <DashboardStatCard label="Needs attention" value={operations.health.needs_attention} tone="warning" href={href("needs_attention")} />
            <DashboardStatCard label="Waiting or sending" value={operations.health.ready + operations.health.processing + operations.health.retry_wait} href={href("active")} />
            <DashboardStatCard label="Accepted" value={operations.health.sent} description="Accepted by the email service; inbox placement is not guaranteed." href={href("sent")} />
            <DashboardStatCard label="Earlier inquiries" value={operations.health.legacy} description="Earlier delivery outcomes require individual review." href={href("legacy")} />
          </div>
          <DashboardSection id="dispatch" title="Scheduled delivery"
            description="Status is refreshed when you open this page or select Refresh status. Times use Toronto time.">
            <div className="mt-5 grid gap-6 lg:grid-cols-[1fr_auto]">
              <dl className="grid gap-4 text-sm sm:grid-cols-2">
                <div><dt className="text-stone-500">Delivery</dt><dd className="mt-1 font-semibold">{operations.dispatch.enabled ? "Enabled" : "Paused"}</dd></div>
                <div><dt className="text-stone-500">Schedule</dt><dd className="mt-1">{operations.dispatch.scheduler?.active ? "Every minute" : "Paused"}</dd></div>
                <div><dt className="text-stone-500">Last schedule check</dt><dd className="mt-1">{time(operations.dispatch.last_tick_at)} · {emailOperationLabel(operations.dispatch.last_tick_outcome)}</dd></div>
                <div><dt className="text-stone-500">Last worker observed</dt><dd className="mt-1">{time(operations.dispatch.last_worker_seen_at)}</dd></div>
                <div><dt className="text-stone-500">Oldest waiting notification</dt><dd className="mt-1">{time(operations.health.oldest_due_at)}</dd></div>
                <div><dt className="text-stone-500">Latest worker request</dt><dd className="mt-1">{time(operations.dispatch.last_request?.enqueued_at ?? null)}
                  {operations.dispatch.last_request?.http_status ? " · HTTP " + operations.dispatch.last_request.http_status : ""}</dd></div>
              </dl>
              <InquiryEmailDispatchControls key={operations.dispatch.revision} administratorId={profile.id}
                revision={operations.dispatch.revision} enabled={operations.dispatch.enabled} />
            </div>
            {operations.dispatch.last_error_code || operations.dispatch.last_request?.error_code ? (
              <p role="status" className="mt-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
                {emailOperationLabel(operations.dispatch.last_error_code ?? operations.dispatch.last_request?.error_code ?? null)}
              </p>
            ) : null}
            {operations.health.stale_due > 0 ? <p className="mt-4 text-sm text-amber-900">{operations.health.stale_due} notification(s) are overdue or have an expired sending lease.</p> : null}
            {!operations.dispatch.contract_ready || !operations.dispatch.signing_key_configured ? (
              <p className="mt-4 text-sm text-stone-600">Delivery setup is incomplete. Activation is handled during deployment.</p>
            ) : null}
            {operations.health.orphaned_keyed > 0 ? <p role="alert" className="mt-4 text-sm text-red-800">Some saved inquiries are missing notification jobs. Deployment review is required.</p> : null}
          </DashboardSection>
          <DashboardSection id="notifications" title="Notifications"
            description="Recovery adds a new delivery attempt for the same inquiry. It preserves previous attempts and records the administrator's decision.">
            <nav aria-label="Delivery filters" className="mt-5 flex flex-wrap gap-2">
              {emailOperationFilters.map(item => (
                <Link key={item} href={href(item)} aria-current={filter === item ? "page" : undefined}
                  className={"min-h-11 rounded-xl border px-3 py-3 text-sm " + (filter === item ? "border-emerald-700 bg-emerald-700 text-white" : "border-stone-200")}>
                  {emailOperationFilterLabels[item]}
                </Link>
              ))}
            </nav>
            <p className="mt-4 text-sm text-stone-500">{operations.total} notification(s) · Page {page} of {Math.max(1, Math.ceil(operations.total / operations.page_size))}</p>
            <div className="mt-4 space-y-4">
              {operations.jobs.length === 0 ? <p className="py-5 text-sm text-stone-600">No notifications in this view.</p> : null}
              {operations.jobs.map(job => (
                <article key={job.job_id ?? job.request_id} className="rounded-xl border border-stone-200 p-4 sm:p-5">
                  <div className="flex flex-wrap justify-between gap-3">
                    <h3 className="font-semibold text-stone-950">{job.provider_name}</h3>
                    <p className="text-sm font-medium">{emailOperationLabel(job.state)}</p>
                  </div>
                  <p className="mt-2 break-all text-xs text-stone-500">Inquiry {job.request_id}</p>
                  <p className="mt-2 text-sm text-stone-600">Created {time(job.created_at)} · {job.attempt_count} attempt(s) in this delivery · {job.prior_generations} earlier delivery generation(s)</p>
                  {job.state === "retry_wait" ? <p className="mt-2 text-sm">Next retry: {time(job.next_attempt_at)}</p> : null}
                  {job.last_error_code ? <p className="mt-3 text-sm text-amber-900">{emailOperationLabel(job.last_error_code)}</p> : null}
                  {job.attempts.length > 0 ? (
                    <details className="mt-3 text-sm">
                      <summary className="cursor-pointer py-2 font-medium">Recent delivery attempts</summary>
                      <ul className="mt-2 space-y-2">
                        {job.attempts.map(attempt => (
                          <li key={attempt.generation + ":" + attempt.attempt_number} className="rounded-lg bg-stone-50 p-3">
                            Delivery {attempt.generation}, attempt {attempt.attempt_number}: {emailOperationLabel(attempt.outcome)} · {time(attempt.started_at)}
                            {attempt.error_code ? <p className="mt-1 text-stone-600">{emailOperationLabel(attempt.error_code)}</p> : null}
                          </li>
                        ))}
                      </ul>
                    </details>
                  ) : null}
                  {job.blocked_reason === null ? (
                    <InquiryEmailRecoveryForm key={(job.job_id ?? job.request_id) + ":" + (job.revision ?? job.updated_at)}
                      administratorId={profile.id} requestId={job.request_id} jobId={job.job_id} revision={job.revision}
                      updatedAt={job.updated_at} operationId={randomUUID()} needsConfirmation={job.needs_confirmation} />
                  ) : job.state === "needs_attention" || job.state === "legacy_review" ? (
                    <p className="mt-3 text-sm text-stone-600">{emailOperationLabel(job.blocked_reason)}</p>
                  ) : null}
                </article>
              ))}
            </div>
            <nav aria-label="Delivery pages" className="mt-5 flex gap-4 text-sm font-medium">
              {page > 1 ? <Link className="min-h-11 py-3 underline" href={href(filter, page - 1)}>Previous page</Link> : null}
              {page * operations.page_size < operations.total ? <Link className="min-h-11 py-3 underline" href={href(filter, page + 1)}>Next page</Link> : null}
            </nav>
          </DashboardSection>
        </div>
      )}
    </DashboardShell>
  );
}
