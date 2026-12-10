"use client";

import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import Link from "next/link";
import { conversationIntentStore, conversationWriteFingerprint, type ConversationWriteKind } from "@/lib/messages/write-intent";
import {
  sendConversationMessage,
  updateConversationStatus,
  recoverConversationWrite,
} from "@/app/messages/actions";
import {
  contactDeliveryMethodLabels,
  contactEmailDeliveryStatusClassNames,
  contactEmailDeliveryStatusLabels,
  contactRequestStatusClassNames,
  contactRequestStatusLabels,
  type ContactRequestStatus,
} from "@/lib/contact-requests";
import type {
  ConversationCenterData,
  ConversationMessage,
  ConversationMode,
} from "@/lib/messages";
import type { InboxSummary } from "@/lib/messages/inbox";
import { mergeInboxMessages } from "@/lib/messages/inbox-state";
import { useInbox } from "./use-inbox";

type ConversationCenterCopy = {
  description: string;
  emptyDescription: string;
  emptyTitle: string;
  eyebrow: string;
  title: string;
};

type ConversationCenterProps = {
  appearance?: "default" | "workspace";
  copy?: Partial<ConversationCenterCopy>;
  data: ConversationCenterData;
};

const defaultCopy = {
  consumer: {
    description:
      "A clean message history for every provider you have contacted.",
    emptyDescription:
      "Messages you send from provider profiles will appear here.",
    emptyTitle: "No provider conversations yet",
    eyebrow: "Sent messages",
    title: "Provider conversations",
  },
  provider: {
    description:
      "Review inquiries, reply from one thread, and keep read status tidy.",
    emptyDescription:
      "New inquiries from users and providers will appear here.",
    emptyTitle: "No inquiries yet",
    eyebrow: "Inquiries",
    title: "Provider inbox",
  },
} satisfies Record<ConversationMode, ConversationCenterCopy>;

const dateTimeFormatter = new Intl.DateTimeFormat("en-US", {
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
  month: "short",
});

const fullDateTimeFormatter = new Intl.DateTimeFormat("en-US", {
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
  month: "short",
  year: "numeric",
});

function formatDateTime(value: string) {
  const date = new Date(value);

  return Number.isNaN(date.getTime())
    ? "Not recorded"
    : dateTimeFormatter.format(date);
}

function formatFullDateTime(value: string) {
  const date = new Date(value);

  return Number.isNaN(date.getTime())
    ? "Not recorded"
    : fullDateTimeFormatter.format(date);
}

function getInitials(name: string) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();

  return initials || "MR";
}

function getMessagePreview(value: string) {
  return value.replace(/\s+/g, " ").trim();
}

function Avatar({
  avatarUrl,
  name,
  own = false,
}: {
  avatarUrl: string | null;
  name: string;
  own?: boolean;
}) {
  if (avatarUrl) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={avatarUrl}
        alt=""
        className="size-11 shrink-0 rounded-full object-cover ring-1 ring-stone-200"
      />
    );
  }

  return (
    <span
      className={`flex size-11 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${
        own
          ? "bg-emerald-700 text-white"
          : "bg-stone-100 text-stone-700 ring-1 ring-stone-200"
      }`}
      aria-hidden="true"
    >
      {getInitials(name)}
    </span>
  );
}

function StatusBadge({ status }: { status: ContactRequestStatus }) {
  return (
    <span
      className={`w-fit rounded-md border px-2.5 py-1 text-xs font-semibold ${contactRequestStatusClassNames[status]}`}
    >
      {contactRequestStatusLabels[status]}
    </span>
  );
}

function EmailDeliveryBadge({
  conversation,
}: {
  conversation: InboxSummary;
}) {
  if (conversation.emailDeliveryStatus !== "failed") {
    return null;
  }

  return (
    <span
      className={`w-fit rounded-md border px-2.5 py-1 text-xs font-semibold ${contactEmailDeliveryStatusClassNames.failed}`}
    >
      Email {contactEmailDeliveryStatusLabels.failed}
    </span>
  );
}

function EmptyState({
  description,
  title,
}: {
  description: string;
  title: string;
}) {
  return (
    <div className="rounded-md border border-dashed border-stone-300 px-4 py-10 text-center">
      <p className="text-sm font-semibold text-stone-950">{title}</p>
      <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-stone-600">
        {description}
      </p>
    </div>
  );
}

function ConversationListItem({
  conversation,
  isSelected,
  onSelect,
  workspace = false,
  disabled = false,
}: {
  conversation: InboxSummary;
  isSelected: boolean;
  onSelect: (conversation: InboxSummary) => void;
  disabled?: boolean;
  workspace?: boolean;
}) {
  return (
    <button
      type="button"
      data-thread-key={conversation.threadKey}
      onClick={() => onSelect(conversation)}
      disabled={disabled}
      aria-current={isSelected ? "true" : undefined}
      className={`w-full border px-4 py-3 text-left transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 ${workspace ? "rounded-xl" : "rounded-md"} ${
        isSelected
          ? workspace
            ? "border-emerald-700 bg-emerald-50/40"
            : "border-stone-950 bg-stone-50"
          : conversation.unread
            ? "border-emerald-200 bg-emerald-50/60 hover:border-emerald-600"
            : "border-stone-200 bg-white hover:border-stone-400"
      }`}
    >
      <div className="flex items-start gap-3">
        <Avatar
          avatarUrl={conversation.participant.avatarUrl}
          name={conversation.participant.name}
        />
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p
                className={`truncate text-sm ${
                  conversation.unread
                    ? "font-bold text-stone-950"
                    : "font-semibold text-stone-900"
                }`}
              >
                {conversation.participant.name}
              </p>
              {conversation.participant.subtitle ? (
                <p className="mt-0.5 truncate text-xs text-stone-500">
                  {conversation.participant.subtitle}
                </p>
              ) : null}
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {conversation.unread ? (
                <span
                  className="size-2.5 rounded-full bg-emerald-600"
                  aria-label="Unread"
                />
              ) : null}
              <span className="text-xs font-medium text-stone-500">
                {formatDateTime(conversation.lastMessageAt)}
              </span>
            </div>
          </div>
          <p className="mt-2 truncate text-sm font-semibold text-stone-950">
            {conversation.subject}
          </p>
          {conversation.requestCount > 1 ? (
            <p className="mt-1 text-xs font-semibold uppercase tracking-wide text-emerald-700">
              {conversation.requestCount} inquiries merged
            </p>
          ) : null}
          <p className="mt-1 line-clamp-2 text-sm leading-5 text-stone-600">
            {getMessagePreview(conversation.preview)}
          </p>
        </div>
      </div>
    </button>
  );
}

function MessageBubble({ message }: { message: ConversationMessage }) {
  return (
    <div
      data-message-id={message.id}
      className={`flex gap-3 ${
        message.isOwn ? "justify-end" : "justify-start"
      }`}
    >
      {!message.isOwn ? (
        <Avatar avatarUrl={message.senderAvatarUrl} name={message.senderName} />
      ) : null}
      <div
        className={`max-w-[min(100%,42rem)] rounded-2xl px-4 py-3 ${
          message.isOwn
            ? "rounded-br-md bg-emerald-700 text-white"
            : "rounded-bl-md border border-stone-200 bg-white text-stone-800"
        }`}
      >
        <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
          <p
            className={`text-xs font-semibold ${
              message.isOwn ? "text-emerald-50" : "text-stone-600"
            }`}
          >
            {message.senderName}
          </p>
          <p
            className={`text-xs ${
              message.isOwn ? "text-emerald-50/80" : "text-stone-500"
            }`}
          >
            {formatFullDateTime(message.createdAt)}
          </p>
        </div>
        <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-6">
          {message.body}
        </p>
      </div>
    </div>
  );
}

export function ConversationCenter({
  appearance = "default",
  copy,
  data,
}: ConversationCenterProps) {
  const isWorkspace = appearance === "workspace";
  const isConsumerWorkspace = isWorkspace && data.mode === "consumer";
  const text = { ...defaultCopy[data.mode], ...copy };
  const sectionId = data.mode === "provider" ? "inquiries" : "sent-messages";
  const optimisticMessageCounter = useRef(0);
  const writeBusy = useRef(false);
  const errorRef = useRef<HTMLParagraphElement>(null);
  const [pendingSend, setPendingSend] = useState(false);
  const [pendingStatus, setPendingStatus] = useState<"rejected" | "archived" | null>(null);
  const {
    inbox, selectedConversation, selectedKey, selectedMessages, hasOlder, messageListRef, conversationListRef,
    loadingPage, loadingOlder, loadingConversationId, searchTerm, setSearchTerm, query,
    showUnreadOnly, messageBody, setMessageBody, rejectionNote, setRejectionNote,
    messageTarget, statusTarget, clearDraft, errorMessage, setErrorMessage,
    noticeMessage, setNoticeMessage, handleOpenConversation, loadOlder, storeThread,
    updateMessages, handleConversationPatch, search, toggleUnread, goToPage, refreshPage,
    refreshing, refreshMessage, refreshMessages, newMessageCount, showLatest, pauseRefresh, markSelectedRead,
  } = useInbox(data, pendingSend || Boolean(pendingStatus));
  const conversations = inbox.items;
  const totalPages = Math.max(1, Math.ceil(inbox.totalCount / inbox.pageSize));

  useEffect(() => { if (errorMessage) errorRef.current?.focus(); }, [errorMessage]);

  async function beginWrite(kind: ConversationWriteKind, conversationId: string, text: string, status?: string) {
    const scope = { kind, conversationId, accountId: data.viewer.id };
    const store = conversationIntentStore(window.sessionStorage, () => crypto.randomUUID());
    const fingerprint = await conversationWriteFingerprint({ kind, conversationId, text, status });
    const { intent, matches } = store.begin(scope, fingerprint);
    if (!matches) {
      const recovered = await recoverConversationWrite({ ...scope, mode: data.mode, operationId: intent.operationId });
      if (recovered.status === "success" && recovered.writeOutcome === "saved") {
        store.finish(scope, intent.operationId, "saved");
        if (recovered.thread) storeThread(recovered.thread);
        else if (recovered.messages && selectedKey) updateMessages(selectedKey, current => mergeInboxMessages(current, recovered.messages!));
        if (recovered.patch) handleConversationPatch(recovered.patch);
        setNoticeMessage("Your earlier action was saved. Review the conversation before sending your new changes.");
      } else {
        setErrorMessage(recovered.status === "not_found"
          ? "An earlier action is still unconfirmed. Retry the original message or note before starting another."
          : recovered.message);
      }
      return null;
    }
    return { scope, store, intent };
  }

  async function handleSendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedConversation || writeBusy.current || loadingConversationId) return;
    const conversation = { ...selectedConversation, id: messageTarget ?? selectedConversation.id };
    const threadKey = selectedConversation.threadKey;
    const body = messageBody.trim();
    if (!body || body.length > 2000) {
      setErrorMessage(!body ? "Write a message before sending." : "Messages must be 2,000 characters or fewer.");
      return;
    }
    pauseRefresh();
    writeBusy.current = true;
    setPendingSend(true); setErrorMessage(null); setNoticeMessage(null);
    let optimisticId: string | null = null;
    const removeOptimistic = () => {
      if (optimisticId) updateMessages(threadKey, current => current.filter(message => message.id !== optimisticId));
    };
    try {
      const write = await beginWrite("message", conversation.id, body);
      if (!write) return;
      optimisticMessageCounter.current += 1;
      optimisticId = "pending-" + optimisticMessageCounter.current;
      const optimistic: ConversationMessage = {
        id: optimisticId, body, contactRequestId: conversation.id, createdAt: new Date().toISOString(),
        isOwn: true, senderAvatarUrl: data.viewer.avatarUrl, senderEmail: data.viewer.email,
        senderName: data.viewer.name, senderUserId: data.viewer.id,
      };
      updateMessages(threadKey, current => [...current, optimistic]);
      const result = await sendConversationMessage({
        body, conversationId: conversation.id, mode: data.mode,
        accountId: data.viewer.id, operationId: write.intent.operationId,
      });
      if (result.status === "error" || result.writeOutcome !== "saved") {
        removeOptimistic();
        setErrorMessage(result.message);
        if (result.writeOutcome === "not_saved") write.store.finish(write.scope, write.intent.operationId, "rejected");
        return;
      }
      clearDraft(threadKey, "body");
      removeOptimistic();
      try { write.store.finish(write.scope, write.intent.operationId, "saved"); }
      catch { setNoticeMessage("Your message is saved. Refresh the conversation before starting another."); }
      if (result.thread) storeThread(result.thread);
      else if (result.messages) updateMessages(threadKey, current => mergeInboxMessages(current, result.messages!));
      if (result.patch) handleConversationPatch(result.patch);
      else if (!result.thread) setNoticeMessage(result.message);
      await refreshPage();
    } catch {
      removeOptimistic();
      setErrorMessage("We could not confirm this message. Keep your draft and retry the same message.");
    } finally {
      writeBusy.current = false; setPendingSend(false);
    }
  }

  async function handleStatusUpdate(status: "rejected" | "archived") {
    if (!selectedConversation || writeBusy.current || loadingConversationId) return;
    if (status === "archived" && !window.confirm("Move this conversation to Deleted?")) return;
    const conversation = { ...selectedConversation, id: statusTarget ?? selectedConversation.id };
    const threadKey = selectedConversation.threadKey;
    const note = status === "rejected" ? rejectionNote.trim() : "";
    pauseRefresh();
    writeBusy.current = true;
    setPendingStatus(status); setErrorMessage(null); setNoticeMessage(null);
    try {
      const write = await beginWrite("status", conversation.id, note, status);
      if (!write) return;
      const result = await updateConversationStatus({
        conversationId: conversation.id, mode: data.mode, note, status,
        accountId: data.viewer.id, operationId: write.intent.operationId,
      });
      if (result.status === "error" || result.writeOutcome !== "saved") {
        setErrorMessage(result.message);
        if (result.writeOutcome === "not_saved") write.store.finish(write.scope, write.intent.operationId, "rejected");
        return;
      }
      clearDraft(threadKey, "note");
      try { write.store.finish(write.scope, write.intent.operationId, "saved"); }
      catch { setNoticeMessage("Your action is saved. Refresh the conversation before starting another."); }
      if (result.thread) storeThread(result.thread);
      else if (result.messages) updateMessages(threadKey, current => mergeInboxMessages(current, result.messages!));
      if (result.patch) handleConversationPatch(result.patch);
      else if (!result.thread) setNoticeMessage(result.message);
      await refreshPage();
    } catch {
      setErrorMessage("We could not confirm this update. Keep your note and retry the same action.");
    } finally {
      writeBusy.current = false; setPendingStatus(null);
    }
  }

  return (
    <article
      id={sectionId}
      className={
        isWorkspace
          ? `${data.mode === "consumer" ? "consumer-dashboard-section" : "provider-dashboard-section"} min-w-0`
          : "scroll-mt-28 rounded-lg border border-stone-200 bg-white p-6 shadow-sm"
      }
    >
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          {text.eyebrow ? (
            <p className="text-sm font-semibold uppercase tracking-wide text-emerald-700">
              {text.eyebrow}
            </p>
          ) : null}
          <h2
            className={`${text.eyebrow ? "mt-2 " : ""}text-xl font-semibold tracking-tight text-stone-950`}
          >
            {text.title}
          </h2>
          <p
            className={
              isWorkspace
                ? "mt-1 max-w-2xl text-sm leading-6 text-stone-500"
                : "mt-2 max-w-2xl text-sm leading-6 text-stone-600"
            }
          >
            {text.description}
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <button type="button" onClick={refreshMessages}
            disabled={refreshing || loadingPage || loadingOlder || Boolean(loadingConversationId) || pendingSend || Boolean(pendingStatus)}
            className="inline-flex min-h-11 items-center justify-center rounded-xl border border-stone-200 bg-white px-4 text-sm font-semibold text-stone-700 hover:border-stone-400 disabled:opacity-50">
            {refreshing ? "Refreshing messages…" : "Refresh messages"}
          </button>
          <span className="inline-flex min-h-8 w-fit items-center justify-center rounded-full bg-stone-50 px-3 py-1 text-xs font-semibold text-stone-600 ring-1 ring-inset ring-stone-200">
            {conversations.length} of {inbox.totalCount} shown
          </span>
          <span className="inline-flex min-h-8 w-fit items-center justify-center rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-800 ring-1 ring-inset ring-emerald-100">
            {inbox.unreadCount} unread
          </span>
        </div>
      </div>
      <p aria-live="polite" className="mt-2 text-xs text-stone-500">{refreshMessage}</p>

      {errorMessage ? (
        <p
          className="mt-4 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm leading-6 text-red-800"
          role="alert"
          ref={errorRef}
          tabIndex={-1}
        >
          {errorMessage}
        </p>
      ) : null}
      {noticeMessage ? <p role="status" className="mt-4 rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">{noticeMessage}</p> : null}

      <div
        className={
          isWorkspace
            ? "mt-5 overflow-hidden rounded-2xl border border-stone-200 bg-white"
            : "mt-6 rounded-xl border border-stone-200 bg-stone-50/60"
        }
      >
        <form onSubmit={event => { event.preventDefault(); search(); }}
          className="flex flex-wrap items-center gap-3 border-b border-stone-200 p-4">
            <label className="sr-only" htmlFor={`${sectionId}-search`}>
              Search conversations
            </label>
            <input
              id={`${sectionId}-search`}
              type="search"
              maxLength={200}
              value={searchTerm}
              onChange={(event) => setSearchTerm(event.target.value)}
              placeholder="Search by name, subject, or message"
              className="h-11 min-w-0 w-full flex-1 basis-48 rounded-xl border border-stone-200 bg-white px-3 text-sm text-stone-950 outline-none transition placeholder:text-stone-400 focus:border-emerald-700 focus:ring-4 focus:ring-emerald-100"
            />
            <button type="submit" disabled={pendingSend || Boolean(pendingStatus) || Boolean(loadingConversationId)}
              className="inline-flex min-h-11 items-center justify-center rounded-xl border border-stone-300 px-4 text-sm font-semibold text-stone-800 disabled:opacity-60">
              Search inbox
            </button>
            <button
              type="button"
              disabled={loadingPage || pendingSend || Boolean(pendingStatus)}
              onClick={toggleUnread}
              aria-pressed={showUnreadOnly}
              className={`inline-flex h-11 items-center justify-center rounded-xl border px-4 text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 ${
                showUnreadOnly
                  ? "border-emerald-700 bg-emerald-700 text-white"
                  : "border-stone-300 bg-white text-stone-800 hover:border-stone-950"
              }`}
            >
              {showUnreadOnly ? "Showing unread" : "Unread only"}
            </button>
        </form>
        {query ? <p className="border-b border-stone-200 px-4 py-2 text-sm text-stone-600">
          Search results for “{query}” across your full inbox.
        </p> : null}

        {inbox.totalConversations === 0 && !selectedConversation ? (
          <div
            className={isWorkspace ? "px-5 py-12 text-center sm:px-8" : "p-4"}
          >
            {isWorkspace ? (
              <>
                <span
                  aria-hidden="true"
                  className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700"
                >
                  <svg
                    width="24"
                    height="24"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M4 4h16v12h-5l-3 4-3-4H4V4Z M8 8h8 M8 12h5" />
                  </svg>
                </span>
                <h3 className="mt-4 text-base font-semibold text-stone-950">
                  {text.emptyTitle}
                </h3>
                <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-stone-500">
                  {text.emptyDescription}
                </p>
              </>
            ) : (
              <EmptyState
                description={text.emptyDescription}
                title={text.emptyTitle}
              />
            )}
          </div>
        ) : (
          <div
            className={`grid gap-0 ${isConsumerWorkspace ? "min-[1200px]:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]" : isWorkspace ? "xl:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]" : "xl:grid-cols-[minmax(18rem,0.8fr)_minmax(0,1.2fr)]"}`}
          >
            <aside
              aria-label="Conversation list"
              aria-busy={loadingPage}
              className={`min-w-0 border-b border-stone-200 bg-white p-4 ${isConsumerWorkspace ? "min-[1200px]:border-b-0 min-[1200px]:border-r" : "xl:border-b-0 xl:border-r"}`}
            >
              <div
                ref={conversationListRef}
                className={`max-h-[28rem] space-y-3 overflow-y-auto pr-1 ${isConsumerWorkspace ? "min-[1200px]:max-h-[44rem]" : "xl:max-h-[44rem]"}`}
              >
                {conversations.length > 0 ? (
                  conversations.map((conversation) => (
                    <ConversationListItem
                      key={conversation.threadKey}
                      conversation={conversation}
                      isSelected={conversation.threadKey === selectedKey}
                      onSelect={handleOpenConversation}
                      workspace={isWorkspace}
                      disabled={pendingSend || Boolean(pendingStatus)}
                    />
                  ))
                ) : (
                  <EmptyState
                    description="Try a different search term or turn off the unread filter."
                    title="No conversations match"
                  />
                )}
              </div>
              <nav aria-label="Inbox pages" className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-stone-200 pt-4">
                <button type="button" onClick={() => goToPage(inbox.page - 1)}
                  disabled={inbox.page <= 1 || loadingPage || pendingSend || Boolean(pendingStatus)}
                  className="min-h-11 rounded-xl border border-stone-200 px-3 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50">
                  Previous page
                </button>
                <p aria-live="polite" className="text-xs text-stone-600">
                  {loadingPage ? "Loading conversations…" : `Page ${inbox.page} of ${totalPages}`}
                </p>
                <button type="button" onClick={() => goToPage(inbox.page + 1)}
                  disabled={inbox.page >= totalPages || loadingPage || pendingSend || Boolean(pendingStatus)}
                  className="min-h-11 rounded-xl border border-stone-200 px-3 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50">
                  Next page
                </button>
              </nav>
            </aside>

            <section className="min-w-0 bg-white p-4">
              {selectedConversation ? (
                <div className="flex min-h-[32rem] flex-col">
                  <div
                    className={`flex flex-col gap-4 border-b border-stone-200 pb-4 ${isWorkspace ? "" : "lg:flex-row lg:items-start lg:justify-between"}`}
                  >
                    <div className="flex min-w-0 items-start gap-3">
                      <Avatar
                        avatarUrl={selectedConversation.participant.avatarUrl}
                        name={selectedConversation.participant.name}
                      />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="truncate text-lg font-semibold text-stone-950">
                            {selectedConversation.participant.name}
                          </h3>
                          {selectedConversation.unread ? (
                            <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800">
                              Unread
                            </span>
                          ) : null}
                        </div>
                        {selectedConversation.participant.subtitle ? (
                          <p className="mt-1 break-words text-sm text-stone-600">
                            {selectedConversation.participant.subtitle}
                          </p>
                        ) : null}
                        <p className="mt-2 break-words text-base font-semibold text-stone-950">
                          {selectedConversation.subject}
                        </p>
                        {selectedConversation.requestCount > 1 ? (
                          <p className="mt-1 w-fit rounded-md bg-emerald-50 px-2 py-1 text-xs font-semibold text-emerald-800 ring-1 ring-inset ring-emerald-100">
                            {selectedConversation.requestCount} inquiries merged
                            into this board
                          </p>
                        ) : null}
                        <p className="mt-1 text-xs font-semibold uppercase tracking-wide text-stone-500">
                          Last activity{" "}
                          {formatFullDateTime(
                            selectedConversation.lastMessageAt,
                          )}
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 lg:justify-end">
                      {selectedConversation.unread ? <button type="button" onClick={markSelectedRead}
                        disabled={Boolean(loadingConversationId) || pendingSend || Boolean(pendingStatus)}
                        className="min-h-11 rounded-xl border border-stone-200 px-3 text-sm font-semibold disabled:opacity-50">
                        Mark as read
                      </button> : null}
                      <StatusBadge status={selectedConversation.status} />
                      <EmailDeliveryBadge conversation={selectedConversation} />
                      <span className="w-fit rounded-md border border-stone-200 bg-stone-50 px-2.5 py-1 text-xs font-semibold text-stone-700">
                        {
                          contactDeliveryMethodLabels[
                            selectedConversation.deliveryMethod
                          ]
                        }
                      </span>
                    </div>
                  </div>

                  {selectedConversation.emailDeliveryStatus === "failed" ? (
                    <p
                      className="mt-4 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm leading-6 text-red-800"
                      role="status"
                    >
                      {selectedConversation.emailDeliveryError ??
                        "Email delivery failed. The conversation is still saved in MyRealHub."}
                    </p>
                  ) : null}

                  {data.mode === "provider" &&
                  selectedConversation.senderContact ? (
                    <dl className="mt-4 grid gap-3 rounded-md border border-stone-200 bg-stone-50 px-4 py-3 text-sm sm:grid-cols-2">
                      <div>
                        <dt className="text-xs font-semibold uppercase tracking-wide text-stone-500">
                          Sender email
                        </dt>
                        <dd className="mt-1 break-words font-medium text-stone-900">
                          {selectedConversation.senderContact.email}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs font-semibold uppercase tracking-wide text-stone-500">
                          Phone
                        </dt>
                        <dd className="mt-1 break-words font-medium text-stone-900">
                          {selectedConversation.senderContact.phone ??
                            "Not provided"}
                        </dd>
                      </div>
                    </dl>
                  ) : null}

                  {selectedConversation.participant.href ? (
                    <Link
                      href={selectedConversation.participant.href}
                      className="mt-4 inline-flex min-h-11 w-fit items-center justify-center rounded-xl border border-stone-200 px-4 py-2.5 text-sm font-semibold text-stone-700 transition hover:border-stone-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
                    >
                      View provider profile
                    </Link>
                  ) : null}

                  <div className="mt-5 min-h-0 flex-1 rounded-lg border border-stone-200 bg-stone-50 p-4">
                    {newMessageCount > 0 ? <button type="button" onClick={showLatest}
                      className="mb-3 min-h-11 rounded-xl bg-emerald-700 px-4 text-sm font-semibold text-white">
                      {newMessageCount} new {newMessageCount === 1 ? "message" : "messages"} · Show latest
                    </button> : null}
                    {hasOlder ? <button type="button" onClick={() => void loadOlder()}
                      disabled={loadingOlder || Boolean(loadingConversationId) || pendingSend || Boolean(pendingStatus)}
                      className="mb-4 min-h-11 rounded-xl border border-stone-300 bg-white px-4 text-sm font-semibold disabled:opacity-50">
                      {loadingOlder ? "Loading older messages…" : "Load older messages"}
                    </button> : null}
                    {loadingConversationId ? (
                      <div className="flex min-h-64 items-center justify-center text-sm font-medium text-stone-600">
                        Loading conversation...
                      </div>
                    ) : selectedMessages.length > 0 ? (
                      <div ref={messageListRef} role="log" aria-label="Conversation messages" aria-live="off" className="max-h-[34rem] space-y-4 overflow-y-auto pr-1">
                        {selectedMessages.map((message) => (
                          <MessageBubble key={message.id} message={message} />
                        ))}
                      </div>
                    ) : (
                      <EmptyState
                        description="This thread is ready, but no messages were found."
                        title="No messages in this conversation"
                      />
                    )}
                  </div>

                  {selectedConversation.status === "archived" ? (
                    <div className="mt-4 space-y-3 rounded-md border border-stone-200 bg-stone-50 px-4 py-3 text-sm leading-6 text-stone-600">
                      <p>
                      This conversation is in Deleted and cannot receive new
                      messages.
                      </p>
                      {messageBody ? <label className="block">Unsent reply draft
                        <textarea value={messageBody} readOnly className="mt-2 min-h-24 w-full rounded-xl border border-stone-200 bg-white p-3" />
                      </label> : null}
                      {rejectionNote ? <label className="block">Unsent rejection note
                        <textarea value={rejectionNote} readOnly className="mt-2 min-h-24 w-full rounded-xl border border-stone-200 bg-white p-3" />
                      </label> : null}
                    </div>
                  ) : (
                    <form
                      onSubmit={handleSendMessage}
                      className="mt-4 grid gap-3"
                    >
                      <label
                        htmlFor={`${sectionId}-reply`}
                        className="text-sm font-semibold text-stone-950"
                      >
                        Reply
                      </label>
                      <textarea
                        id={`${sectionId}-reply`}
                        value={messageBody}
                        readOnly={pendingSend || Boolean(pendingStatus) || Boolean(loadingConversationId)}
                        onChange={(event) =>
                          setMessageBody(event.target.value.slice(0, 2000))
                        }
                        maxLength={2000}
                        placeholder="Write a clear, helpful reply..."
                        className="min-h-28 w-full resize-y rounded-xl border border-stone-200 bg-white px-3 py-3 text-sm leading-6 text-stone-950 outline-none transition placeholder:text-stone-400 focus:border-emerald-700 focus:ring-4 focus:ring-emerald-100"
                      />
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                        <p className="text-xs font-medium text-stone-500">
                          {messageBody.length}/2,000 characters
                        </p>
                        <button
                          type="submit"
                          disabled={pendingSend || Boolean(pendingStatus) || Boolean(loadingConversationId)}
                          className="inline-flex min-h-11 items-center justify-center rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          {pendingSend ? "Sending..." : "Send message"}
                        </button>
                      </div>
                    </form>
                  )}

                  {data.mode === "provider" &&
                  selectedConversation.status !== "archived" ? (
                    <details className="mt-5 rounded-md border border-stone-200 bg-stone-50 px-4 py-3">
                      <summary className="cursor-pointer text-sm font-semibold text-stone-900">
                        More inquiry actions
                      </summary>
                      <div className="mt-4 grid gap-3">
                        <label
                          htmlFor={`${sectionId}-reject-note`}
                          className="text-sm font-semibold text-stone-950"
                        >
                          Optional rejection note
                        </label>
                        <textarea
                          id={`${sectionId}-reject-note`}
                          value={rejectionNote}
                          readOnly={pendingSend || Boolean(pendingStatus) || Boolean(loadingConversationId)}
                          onChange={(event) =>
                            setRejectionNote(event.target.value.slice(0, 2000))
                          }
                          maxLength={2000}
                          placeholder="Add a short note if you are declining this inquiry."
                          className="min-h-24 w-full resize-y rounded-md border border-stone-300 bg-white px-3 py-3 text-sm leading-6 text-stone-950 outline-none transition placeholder:text-stone-400 focus:border-red-600 focus:ring-4 focus:ring-red-100"
                        />
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => void handleStatusUpdate("rejected")}
                            disabled={pendingSend || Boolean(pendingStatus) || Boolean(loadingConversationId)}
                            className="inline-flex h-10 items-center justify-center rounded-md border border-red-300 px-4 text-sm font-semibold text-red-700 transition hover:border-red-700 hover:text-red-800 disabled:cursor-not-allowed disabled:opacity-60"
                          >
                            {pendingStatus === "rejected"
                              ? "Rejecting..."
                              : "Reject inquiry"}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleStatusUpdate("archived")}
                            disabled={pendingSend || Boolean(pendingStatus) || Boolean(loadingConversationId)}
                            className="inline-flex h-10 items-center justify-center rounded-md border border-stone-300 px-4 text-sm font-semibold text-stone-700 transition hover:border-stone-950 hover:text-stone-950 disabled:cursor-not-allowed disabled:opacity-60"
                          >
                            {pendingStatus === "archived"
                              ? "Deleting..."
                              : "Delete conversation"}
                          </button>
                        </div>
                      </div>
                    </details>
                  ) : null}
                </div>
              ) : (
                <EmptyState
                  description="Choose a conversation from the list to read messages and reply."
                  title="Select a conversation"
                />
              )}
            </section>
          </div>
        )}
      </div>
    </article>
  );
}
