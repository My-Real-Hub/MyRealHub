"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import {
  recoverContactRequest,
  submitContactRequest,
  type ContactProviderFormState,
} from "@/app/providers/contact-actions";
import { inquiryIntentStore, type InquiryIntent } from "@/lib/inquiries/submission-intent";

type ContactProviderFormProps = {
  defaultEmail?: string;
  defaultName?: string;
  defaultSubject?: string;
  providerId: string;
  userId: string;
  returnPath: string;
};

const inputBaseClassName = "public-profile-input";
const textAreaClassName = "public-profile-textarea";
const errorFieldClassName =
  "border-red-400 focus:border-red-600 focus:ring-red-100";
const initialContactProviderFormState: ContactProviderFormState = {
  status: "idle" as const,
  message: "",
  fieldErrors: {},
};

function inputClassName(hasError: boolean, className = inputBaseClassName) {
  return `${className} ${hasError ? errorFieldClassName : ""}`;
}

function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) {
    return null;
  }

  return (
    <p id={id} className="text-xs leading-5 text-red-700" role="alert">
      {message}
    </p>
  );
}

function StatusMessage({
  status,
  message,
}: {
  status: ContactProviderFormState["status"];
  message: string;
}) {
  if (status === "idle" || !message) {
    return null;
  }

  const className =
    status === "success"
      ? "border-emerald-200 bg-emerald-50 text-emerald-900"
      : "border-red-200 bg-red-50 text-red-800";

  return (
    <p
      className={`rounded-xl border px-4 py-3 text-sm leading-6 ${className}`}
      role={status === "success" ? "status" : "alert"}
      aria-live="polite"
    >
      {message}
    </p>
  );
}

type IntentStore = ReturnType<typeof inquiryIntentStore>;
type Scope = { userId: string; providerId: string };
type View = {
  phase: "loading" | "ready" | "saved" | "blocked";
  intent: InquiryIntent | null;
  recovered?: ContactProviderFormState;
  notice?: string;
  showDraft?: boolean;
};
const storageNotice = "This browser could not safely restore your inquiry. Keep this page open and check its status again.";

function savedView(store: IntentStore, scope: Scope, state: ContactProviderFormState, showDraft = false): View {
  if (!state.receipt || !state.conversationPath) throw new Error("Missing inquiry receipt");
  try {
    return { phase: "saved", intent: store.markSaved(scope, state.receipt), recovered: state, showDraft };
  } catch {
    // A known saved inquiry remains visible even if receipt persistence fails.
    return {
      phase: "blocked", recovered: state, showDraft,
      intent: { version: 1, status: "saved", submissionId: state.receipt.submissionId, contactRequestId: state.receipt.contactRequestId },
      notice: "Your inquiry is saved, but this browser could not retain its receipt. Open the conversation before leaving this page.",
    };
  }
}

async function restoreView(store: IntentStore, scope: Scope, intent: InquiryIntent, showDraft = false): Promise<View> {
  try {
    const result = await recoverContactRequest({ ...scope, submissionId: intent.submissionId });
    if (result.status === "found") return savedView(store, scope, result.state, showDraft);
    if (result.status === "not_found" && intent.status === "pending") return { phase: "ready", intent };
    return {
      phase: "blocked", intent,
      notice: result.status === "error" ? result.message
        : "The saved inquiry is no longer available here. Check your dashboard before starting another inquiry.",
    };
  } catch {
    return { phase: "blocked", intent, notice: "We could not check your inquiry. Keep this page open and check its status again." };
  }
}

// Remount when the account or provider changes; late action results remain tied
// to the original scope rather than settling a different account's form.
export function ContactProviderForm(props: ContactProviderFormProps) {
  return <InquiryForm key={props.userId + ":" + props.providerId} {...props} />;
}

function InquiryForm({
  defaultEmail = "",
  defaultName = "",
  defaultSubject = "",
  providerId,
  userId,
  returnPath,
}: ContactProviderFormProps) {
  const formRef = useRef<HTMLFormElement>(null);
  const storeRef = useRef<IntentStore | null>(null);
  const draftRef = useRef(false);
  const [view, setView] = useState<View>({ phase: "loading", intent: null });
  useEffect(() => {
    const form = formRef.current;
    // React resets forms during commit with synthetic handlers disabled. Keep
    // failed/uncertain edits, and clear only on an explicit new intent below.
    const preserve = (event: Event) => event.preventDefault();
    form?.addEventListener("reset", preserve);
    return () => form?.removeEventListener("reset", preserve);
  }, []);
  useEffect(() => {
    let active = true;
    async function restore() {
      try {
        const store = inquiryIntentStore(window.sessionStorage, () => window.crypto.randomUUID());
        storeRef.current = store;
        const scope = { userId, providerId };
        const intent = store.getOrCreate(scope);
        const restored = await restoreView(store, scope, intent);
        if (active) setView(restored);
      } catch {
        if (active) setView({ phase: "blocked", intent: null, notice: storageNotice });
      }
    }
    void restore();
    return () => { active = false; };
  }, [userId, providerId]);

  const [state, formAction, pending] = useActionState(
    async (previous: ContactProviderFormState, data: FormData): Promise<ContactProviderFormState> => {
      const scope = { userId, providerId };
      const store = storeRef.current;
      let intent: InquiryIntent | null = null;
      try {
        intent = store?.read(scope) ?? null;
        if (store && intent?.status === "saved" && data.get("submissionId") === intent.submissionId &&
          intent.submissionId === view.intent?.submissionId) {
          const restored = await restoreView(store, scope, intent, true);
          setView(restored);
          return restored.recovered ?? {
            status: "unknown", message: restored.notice ?? storageNotice, fieldErrors: {}, submissionId: intent.submissionId,
          };
        }
        if (!store || view.phase !== "ready" || intent?.status !== "pending" ||
          intent.submissionId !== view.intent?.submissionId ||
          data.get("submissionId") !== intent.submissionId) throw new Error("Inquiry intent unavailable");
      } catch {
        setView(current => ({ ...current, phase: "blocked", notice: storageNotice }));
        return { status: "error", message: storageNotice, fieldErrors: {} };
      }
      draftRef.current = true;
      setView(current => ({ ...current, notice: undefined }));
      let result: ContactProviderFormState;
      try {
        result = await submitContactRequest(previous, data);
      } catch {
        result = {
          status: "unknown", message: "We could not confirm whether your inquiry was saved. Check its status before trying again.",
          fieldErrors: {}, submissionId: intent.submissionId,
        };
      }
      if (result.status === "success" && result.receipt && result.conversationPath) {
        setView(savedView(store, scope, result, true));
      } else if (result.status === "unknown" || result.status === "conflict") {
        const restored = await restoreView(store, scope, intent, true);
        if (result.status === "conflict") {
          restored.notice = "Your current edits have not been sent. Copy any text you want to keep before starting another inquiry.";
          if (restored.phase === "ready") restored.phase = "blocked";
        } else if (restored.phase === "ready") {
          restored.notice = "No saved inquiry was found yet. You can retry using this same inquiry.";
        }
        setView(restored);
      }
      return result;
    },
    initialContactProviderFormState,
  );

  async function checkStatus() {
    const scope = { userId, providerId };
    setView(current => ({ ...current, phase: "loading", notice: undefined }));
    try {
      const store = storeRef.current ?? inquiryIntentStore(window.sessionStorage, () => window.crypto.randomUUID());
      storeRef.current = store;
      const persisted = store.read(scope);
      if (view.intent && persisted?.submissionId !== view.intent.submissionId) throw new Error("Missing persisted intent");
      if (view.recovered?.receipt && persisted?.submissionId !== view.recovered.receipt.submissionId) throw new Error("Missing saved intent");
      const intent = persisted ?? store.getOrCreate(scope);
      setView(await restoreView(store, scope, intent, draftRef.current));
    } catch {
      setView(current => ({ ...current, phase: "blocked", notice: storageNotice }));
    }
  }

  function beginAnother() {
    try {
      if (view.phase !== "saved" || !view.intent || !storeRef.current) throw new Error("No saved intent");
      const intent = storeRef.current.beginAnother({ userId, providerId }, view.intent.submissionId);
      draftRef.current = false;
      // The fieldset key changes only here, clearing the previous draft after
      // the user deliberately starts a new inquiry.
      setView({ phase: "ready", intent });
    } catch {
      setView(current => ({ ...current, phase: "blocked", notice: storageNotice }));
    }
  }

  const visibleState = view.recovered ??
    (state.submissionId === view.intent?.submissionId ? state : initialContactProviderFormState);
  const fieldErrors = visibleState.fieldErrors;
  const saved = Boolean(view.recovered?.receipt);
  const readOnlyFields = saved || view.phase === "blocked";
  const disableFields = pending || view.phase === "loading";

  return (
    <form ref={formRef} action={formAction} onChange={() => { draftRef.current = true; }} className="grid min-w-0 gap-4">
      <h3 className="text-sm font-semibold text-stone-950">Send an inquiry</h3>
      <input type="hidden" name="providerId" value={providerId} />
      <input type="hidden" name="accountId" value={userId} />
      <input type="hidden" name="submissionId" value={view.intent?.submissionId ?? ""} />
      <input type="hidden" name="returnPath" value={returnPath} />

      <StatusMessage status={visibleState.status} message={visibleState.message} />
      {view.phase === "loading" ? <p className="text-sm text-stone-600" role="status">Checking inquiry status...</p> : null}
      {view.notice ? <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm" role="alert">{view.notice}</p> : null}
      {view.recovered?.conversationPath ? (
        <a href={view.recovered.conversationPath} className="font-medium text-emerald-800 underline underline-offset-4">
          Open your conversation
        </a>
      ) : null}
      {!saved || view.showDraft ? (
        <fieldset
          key={view.intent?.submissionId ?? "loading"}
          disabled={disableFields}
          className="grid min-w-0 gap-4"
          aria-label="Inquiry details"
        >

          <div className="grid gap-2">
            <label
              htmlFor="contact-name"
              className="text-sm font-medium text-stone-700"
            >
              Name
            </label>
            <input
              id="contact-name"
              name="name"
              readOnly={readOnlyFields}
              type="text"
              defaultValue={defaultName}
              autoComplete="name"
              placeholder="Your name"
              required
              maxLength={120}
              className={inputClassName(Boolean(fieldErrors.name))}
              aria-invalid={Boolean(fieldErrors.name)}
              aria-describedby={fieldErrors.name ? "contact-name-error" : undefined}
            />
            <FieldError id="contact-name-error" message={fieldErrors.name} />
          </div>

          <div className="grid gap-2">
            <label
              htmlFor="contact-email"
              className="text-sm font-medium text-stone-700"
            >
              Email
            </label>
            <input
              id="contact-email"
              name="email"
              readOnly={readOnlyFields}
              type="email"
              defaultValue={defaultEmail}
              autoComplete="email"
              maxLength={254}
              placeholder="you@example.com"
              required
              className={inputClassName(Boolean(fieldErrors.email))}
              aria-invalid={Boolean(fieldErrors.email)}
              aria-describedby={
                fieldErrors.email ? "contact-email-error" : undefined
              }
            />
            <FieldError id="contact-email-error" message={fieldErrors.email} />
          </div>

          <div className="grid gap-2">
            <label
              htmlFor="contact-phone"
              className="flex items-center justify-between text-sm font-medium text-stone-700"
            >
              Phone{" "}
              <span className="text-xs font-normal text-stone-400">Optional</span>
            </label>
            <input
              id="contact-phone"
              name="phone"
              readOnly={readOnlyFields}
              type="tel"
              autoComplete="tel"
              placeholder="Your phone number"
              maxLength={40}
              className={inputClassName(Boolean(fieldErrors.phone))}
              aria-invalid={Boolean(fieldErrors.phone)}
              aria-describedby={
                fieldErrors.phone ? "contact-phone-error" : undefined
              }
            />
            <FieldError id="contact-phone-error" message={fieldErrors.phone} />
          </div>

          <div className="grid gap-2">
            <label
              htmlFor="contact-subject"
              className="text-sm font-medium text-stone-700"
            >
              Subject
            </label>
            <input
              id="contact-subject"
              name="subject"
              readOnly={readOnlyFields}
              type="text"
              defaultValue={defaultSubject}
              required
              maxLength={160}
              className={inputClassName(Boolean(fieldErrors.subject))}
              aria-invalid={Boolean(fieldErrors.subject)}
              aria-describedby={
                fieldErrors.subject ? "contact-subject-error" : undefined
              }
            />
            <FieldError id="contact-subject-error" message={fieldErrors.subject} />
          </div>

          <div className="grid gap-2">
            <label
              htmlFor="contact-message"
              className="text-sm font-medium text-stone-700"
            >
              Message
            </label>
            <textarea
              id="contact-message"
              name="message"
              readOnly={readOnlyFields}
              required
              maxLength={2000}
              placeholder="Tell the provider what you need, where your property is, and your preferred timing."
              aria-invalid={Boolean(fieldErrors.message)}
              aria-describedby={
                fieldErrors.message ? "contact-message-error" : undefined
              }
              className={inputClassName(
                Boolean(fieldErrors.message),
                textAreaClassName,
              )}
            />
            <FieldError id="contact-message-error" message={fieldErrors.message} />
          </div>
        </fieldset>
      ) : null}
      <button
        type="submit"
        disabled={pending || view.phase !== "ready"}
        className="public-profile-primary-button w-full"
      >
        {pending ? "Saving inquiry..." : saved ? "Inquiry saved" : "Send message"}
      </button>
      {view.phase === "saved" ? (
        <button type="button" onClick={beginAnother} className="public-profile-secondary-button w-full">
          Send another inquiry
        </button>
      ) : view.phase === "blocked" ? (
        <button type="button" onClick={() => void checkStatus()} className="public-profile-secondary-button w-full">
          Check inquiry status
        </button>
      ) : null}
      <p className="text-xs leading-5 text-stone-500">
        Your name and contact details are shared with this provider.
      </p>
    </form>
  );
}
