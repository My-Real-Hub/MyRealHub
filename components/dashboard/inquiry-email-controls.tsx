"use client";

import { useActionState, useEffect, useId, useRef, useState, type RefObject } from "react";
import { useRouter } from "next/navigation";
import { pauseInquiryEmailDispatch, recoverInquiryEmail, resumeInquiryEmailDispatch } from "@/app/admin/dashboard/email/actions";
import { idleEmailOperationState, type EmailOperationFormState } from "@/lib/inquiries/email-operations";

const buttonClass = "min-h-11 rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:bg-stone-200 disabled:text-stone-500";

function useOperationFeedback(
  state: EmailOperationFormState,
  form: RefObject<HTMLFormElement | null>,
  feedback: RefObject<HTMLDivElement | null>,
) {
  const router = useRouter();
  useEffect(() => {
    // React resets a successful action's DOM before refreshed server props arrive.
    // Preserve the administrator's review checkbox and stable operation ID.
    const element = form.current;
    const preserve = (event: Event) => event.preventDefault();
    element?.addEventListener("reset", preserve);
    return () => element?.removeEventListener("reset", preserve);
  }, [form]);
  useEffect(() => {
    if (state.status === "success") router.refresh();
    if (state.status === "error") feedback.current?.focus();
  }, [state, router, feedback]);
  return () => router.refresh();
}
function OperationFeedback({ state, feedback, refresh }: {
  state: EmailOperationFormState; feedback: RefObject<HTMLDivElement | null>; refresh: () => void;
}) {
  return state.message ? (
    <div ref={feedback} tabIndex={-1} role={state.status === "error" ? "alert" : "status"}
      className={"mt-3 rounded-xl border p-3 text-sm " + (state.status === "error" ? "border-red-200 bg-red-50 text-red-800" : "border-emerald-200 bg-emerald-50 text-emerald-900")}>
      <p>{state.message}</p>
      {state.refreshRequired ? <button type="button" className="mt-2 min-h-11 font-semibold underline" onClick={refresh}>Refresh status</button> : null}
    </div>
  ) : null;
}
export function InquiryEmailRecoveryForm({ administratorId, requestId, jobId, revision, updatedAt, operationId, needsConfirmation }: {
  administratorId: string; requestId: string; jobId: string | null; revision: string | null;
  updatedAt: string; operationId: string; needsConfirmation: boolean;
}) {
  const [state, action, pending] = useActionState(recoverInquiryEmail, idleEmailOperationState);
  // A refresh of the same row must not replace a retry's idempotency key.
  const [stableOperationId] = useState(operationId);
  const [confirmed, setConfirmed] = useState(false);
  const confirmationId = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const feedbackRef = useRef<HTMLDivElement>(null);
  const refresh = useOperationFeedback(state, formRef, feedbackRef);
  return (
    <form ref={formRef} action={action} className="mt-4">
      <input type="hidden" name="administratorId" value={administratorId} />
      <input type="hidden" name="requestId" value={requestId} />
      <input type="hidden" name="jobId" value={jobId ?? ""} />
      <input type="hidden" name="expectedRevision" value={revision ?? ""} />
      <input type="hidden" name="expectedRequestUpdatedAt" value={updatedAt} />
      <input type="hidden" name="operationId" value={stableOperationId} />
      {needsConfirmation ? (
        <label htmlFor={confirmationId} className="mb-3 flex max-w-2xl items-start gap-3 text-sm leading-6 text-stone-700">
          <input id={confirmationId} type="checkbox" name="confirmedNotDelivered" required
            checked={confirmed} onChange={event => setConfirmed(event.target.checked)}
            disabled={pending || state.status === "success"} className="mt-1 size-4 shrink-0 accent-emerald-700" />
          I checked the email provider and confirmed this notification was not delivered.
        </label>
      ) : null}
      <button className={buttonClass} disabled={pending || state.status === "success" || state.refreshRequired || (needsConfirmation && !confirmed)}>
        {pending ? "Queuing…" : state.status === "success" ? "Queued" : "Queue notification again"}
      </button>
      <OperationFeedback state={state} feedback={feedbackRef} refresh={refresh} />
    </form>
  );
}
export function InquiryEmailDispatchControls({ administratorId, revision, enabled }: {
  administratorId: string; revision: string; enabled: boolean;
}) {
  const router = useRouter();
  return (
    <div>
      <button type="button" onClick={() => router.refresh()} className="min-h-11 rounded-xl border border-stone-200 bg-white px-4 py-2 text-sm font-semibold">Refresh status</button>
      <InquiryEmailDispatchForm key={(enabled ? "pause:" : "resume:") + revision}
        administratorId={administratorId} revision={revision} enabled={enabled} />
    </div>
  );
}

function InquiryEmailDispatchForm({ administratorId, revision, enabled }: {
  administratorId: string; revision: string; enabled: boolean;
}) {
  const [state, action, pending] = useActionState(
    enabled ? pauseInquiryEmailDispatch : resumeInquiryEmailDispatch, idleEmailOperationState,
  );
  const formRef = useRef<HTMLFormElement>(null);
  const feedbackRef = useRef<HTMLDivElement>(null);
  const refresh = useOperationFeedback(state, formRef, feedbackRef);
  return (
    <form ref={formRef} action={action} className="mt-3">
      <input type="hidden" name="administratorId" value={administratorId} />
      <input type="hidden" name="expectedRevision" value={revision} />
      {!enabled ? <p className="mb-3 max-w-xs text-sm leading-6 text-stone-600">Delivery stays paused until resumed. Resuming starts processing queued notifications.</p> : null}
      <button className={buttonClass} disabled={pending || state.status === "success" || state.refreshRequired}>
        {enabled
          ? pending ? "Pausing…" : state.status === "success" ? "Paused" : "Pause scheduled delivery"
          : pending ? "Resuming…" : state.status === "success" ? "Resumed" : "Resume scheduled delivery"}
      </button>
      <OperationFeedback state={state} feedback={feedbackRef} refresh={refresh} />
    </form>
  );
}
