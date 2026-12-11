"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { loadInboxPage, loadInboxThread, openInboxThread } from "@/app/messages/inbox-actions";
import { compareMessagePositions, latestMessageCursor, mergeInboxMessages, mergeInboxThread } from "@/lib/messages/inbox-state";
import { fetchInboxRefresh } from "@/lib/messages/refresh-client";
import { createInboxRefreshLoop, type RefreshOutcome } from "@/lib/messages/refresh-loop";
import type { InboxRefreshQuery } from "@/lib/messages/refresh-contract";
import type { MessageCursor } from "@/lib/messages/inbox-query";
import { captureReadingPosition, restoreReadingPosition } from "./reading-position";
import type { ConversationCenterData, ConversationMessage, ConversationPatch } from "@/lib/messages";
import type { InboxSummary, InboxThread } from "@/lib/messages/inbox";

type Draft = { body: string; note: string; messageTarget?: string; statusTarget?: string };
type StoredThread = InboxThread & { refreshAfter?: MessageCursor | null;
  historyBefore?: Pick<InboxThread, "hasOlder" | "nextCursor"> };
const emptyDraft: Draft = { body: "", note: "" };

export function useInbox(data: ConversationCenterData, busy: boolean) {
  const [inbox, setInbox] = useState(data.inbox);
  const [threads, setThreads] = useState<Record<string, StoredThread>>(() => data.selectedThread
    ? { [data.selectedThread.summary.threadKey]: data.selectedThread } : {});
  const [selectedKey, setSelectedKey] = useState(data.selectedThread?.summary.threadKey ?? null);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [searchTerm, setSearchTerm] = useState("");
  const [query, setQuery] = useState("");
  const [showUnreadOnly, setShowUnreadOnly] = useState(false);
  const [loadingPage, setLoadingPage] = useState(false);
  const [loadingConversationId, setLoadingConversationId] = useState<string | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(data.errorMessage);
  const [noticeMessage, setNoticeMessage] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshMessage, setRefreshMessage] = useState("Messages refresh automatically while this tab is open.");
  const [newMessages, setNewMessages] = useState<Record<string, number>>({});
  const pageRequest = useRef(0);
  const selectionRequest = useRef(0);
  const olderRequest = useRef(false);
  const mounted = useRef(true);
  const initialOpen = useRef(false);
  const selectedKeyRef = useRef(selectedKey);
  const messageListRef = useRef<HTMLDivElement>(null);
  const conversationListRef = useRef<HTMLDivElement>(null);
  const refreshEpoch = useRef(0);
  const refreshController = useRef<AbortController | null>(null);
  const refreshLoop = useRef<ReturnType<typeof createInboxRefreshLoop> | null>(null);
  const catchup = useRef<{ key: string; after: MessageCursor; before: MessageCursor; head: InboxThread; messages: ConversationMessage[] } | null>(null);
  const reading = useRef<{ key: string | null; messages: ReturnType<typeof captureReadingPosition>;
    list: ReturnType<typeof captureReadingPosition>; bottom: boolean } | null>(null);
  const snapshot = useRef({ inbox, query, showUnreadOnly, selectedKey, threads, busy, loadingPage, loadingOlder, loadingConversationId });
  useLayoutEffect(() => {
    snapshot.current = { inbox, query, showUnreadOnly, selectedKey, threads, busy, loadingPage, loadingOlder, loadingConversationId };
  });
  useLayoutEffect(() => {
    const plan = reading.current;
    if (!plan || loadingConversationId || plan.key !== selectedKey) return;
    restoreReadingPosition(messageListRef.current, plan.messages, plan.bottom);
    restoreReadingPosition(conversationListRef.current, plan.list, false, "data-thread-key");
    reading.current = null;
  });
  const abortRefresh = useCallback(() => {
    refreshEpoch.current++;
    refreshController.current?.abort();
  }, []);
  const pauseRefresh = useCallback(() => { abortRefresh(); catchup.current = null; }, [abortRefresh]);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const storeThread = useCallback((thread: InboxThread, knownPrevious?: InboxSummary) => {
    const key = thread.summary.threadKey;
    setThreads(current => {
      const previous = current[key];
      const ids = new Set(previous?.messages.map(message => message.id));
      const gap = previous && thread.hasOlder && !thread.messages.some(message => ids.has(message.id));
      return { ...current, [key]: { ...mergeInboxThread(previous, thread),
        refreshAfter: previous?.refreshAfter ?? (gap ? latestMessageCursor(previous.messages) : null),
        historyBefore: previous?.historyBefore ?? (gap ? { hasOlder: previous.hasOlder, nextCursor: previous.nextCursor } : undefined) } };
    });
    setInbox(current => {
      const previous = current.items.find(item => item.threadKey === key) ?? knownPrevious;
      return { ...current, items: current.items.map(item => item.threadKey === key ? thread.summary : item),
        unreadCount: Math.max(0, current.unreadCount + (previous ? Number(thread.summary.unread) - Number(previous.unread) : 0)) };
    });
  }, []);

  const updateMessages = useCallback((key: string, update: (messages: ConversationMessage[]) => ConversationMessage[]) => {
    setThreads(current => current[key] ? { ...current,
      [key]: { ...current[key], messages: update(current[key].messages) } } : current);
  }, []);

  const handleConversationPatch = useCallback((patch: ConversationPatch) => {
    setThreads(current => Object.fromEntries(Object.entries(current).map(([key, thread]) =>
      [key, thread.summary.id === patch.id ? { ...thread, summary: { ...thread.summary, ...patch } } : thread])));
    setInbox(current => ({ ...current, items: current.items.map(item => item.id === patch.id ? { ...item, ...patch } : item) }));
  }, []);

  const requestPage = useCallback(async (page: number, nextQuery: string, unreadOnly: boolean) => {
    pauseRefresh();
    const request = ++pageRequest.current;
    setLoadingPage(true); setErrorMessage(null);
    try {
      const result = await loadInboxPage({ mode: data.mode, page, query: nextQuery, unreadOnly });
      if (!mounted.current || request !== pageRequest.current) return;
      if (result.status !== "success") { setErrorMessage(result.message); return; }
      setInbox(result.page); setQuery(nextQuery); setShowUnreadOnly(unreadOnly);
    } catch {
      if (mounted.current && request === pageRequest.current) setErrorMessage("Your conversations could not be loaded. Try again.");
    } finally {
      if (mounted.current && request === pageRequest.current) setLoadingPage(false);
    }
  }, [data.mode, pauseRefresh]);

  const handleOpenConversation = useCallback(async (summary: InboxSummary, replaceUrl = true, preservePosition = false) => {
    if (busy) return;
    pauseRefresh();
    reading.current = { key: summary.threadKey, list: captureReadingPosition(conversationListRef.current, "data-thread-key"),
      messages: preservePosition ? captureReadingPosition(messageListRef.current) : { top: 0, height: 0, bottom: true, anchor: null, offset: 0 },
      bottom: !preservePosition };
    if (!preservePosition) setNewMessages(current => ({ ...current, [summary.threadKey]: 0 }));
    const request = ++selectionRequest.current;
    selectedKeyRef.current = summary.threadKey;
    setSelectedKey(summary.threadKey); setErrorMessage(null); setNoticeMessage(null);
    setLoadingConversationId(summary.id);
    if (replaceUrl && window.location.protocol !== "about:") {
      const params = new URLSearchParams(window.location.search);
      params.set(data.mode === "provider" ? "inquiry" : "message", summary.id);
      window.history.replaceState(null, "", window.location.pathname + "?" + params.toString() +
        (data.mode === "provider" ? "#inquiries" : "#sent-messages"));
    }
    // Store the summary immediately so the selected panel can show its loading state.
    setThreads(current => current[summary.threadKey] ? current : { ...current,
      [summary.threadKey]: { summary, messages: [], pageSize: 50, hasOlder: false, nextCursor: null } });
    try {
      const result = await openInboxThread({ mode: data.mode, conversationId: summary.id });
      if (!mounted.current || request !== selectionRequest.current) return;
      if (result.status !== "success") {
        setErrorMessage(result.status === "not_found" ? "That conversation is unavailable. Choose one from your inbox." : result.message);
        return;
      }
      if (result.thread.summary.threadKey !== summary.threadKey) {
        setErrorMessage("That conversation changed. Search your inbox and open it again."); return;
      }
      storeThread(result.thread, summary);
      if ("readWarning" in result) setNoticeMessage(result.readWarning ?? null);
    } catch {
      if (mounted.current && request === selectionRequest.current) setErrorMessage("We could not load that conversation. Try selecting it again.");
    } finally {
      if (mounted.current && request === selectionRequest.current) setLoadingConversationId(null);
    }
  }, [busy, data.mode, storeThread, pauseRefresh]);

  useEffect(() => {
    if (initialOpen.current) return;
    initialOpen.current = true;
    const thread = data.selectedThread;
    if (thread) queueMicrotask(() => {
      if (mounted.current) void handleOpenConversation(thread.summary, false);
    });
  }, [data.selectedThread, handleOpenConversation]);

  useEffect(() => {
    async function refresh(): Promise<RefreshOutcome> {
      const state = snapshot.current;
      const key = state.selectedKey, current = key ? state.threads[key] : null;
      const pending = key && catchup.current?.key === key ? catchup.current : null;
      const input: InboxRefreshQuery = { mode: data.mode, page: state.inbox.page, query: state.query,
        unreadOnly: state.showUnreadOnly, conversationId: current?.summary.id ?? null,
        after: pending?.after ?? current?.refreshAfter ?? (current ? latestMessageCursor(current.messages) : null),
        before: pending?.before ?? null };
      const epoch = refreshEpoch.current, controller = new AbortController();
      refreshController.current = controller;
      const timeout = window.setTimeout(() => controller.abort(), 20_000);
      setRefreshing(true);
      try {
        const result = await fetchInboxRefresh(input, controller.signal);
        if (!mounted.current || epoch !== refreshEpoch.current) return "idle";
        if (result.status !== "success") { setRefreshMessage(result.message); return result.expired ? "expired" : "error"; }
        if (key && result.threads.some(thread => thread.summary.threadKey !== key)) {
          setRefreshMessage("That conversation changed. Select it again to refresh."); return "error";
        }
        const pages = result.threads, tail = pages[pages.length - 1];
        const messages = mergeInboxMessages(pending?.messages ?? [], ...pages.map(page => page.messages));
        if (result.hasGap && key && input.after && tail?.nextCursor) {
          catchup.current = { key, after: input.after, before: tail.nextCursor,
            head: pending?.head ?? pages[0], messages };
          setRefreshMessage("Catching up on replies. Your draft stays in place."); return "more";
        }
        const incoming = pages[0] ? { ...(pending?.head ?? pages[0]), messages,
          hasOlder: tail.hasOlder, nextCursor: tail.nextCursor } : null;
        const position = captureReadingPosition(messageListRef.current);
        reading.current = { key, messages: position,
          list: captureReadingPosition(conversationListRef.current, "data-thread-key"), bottom: position?.bottom ?? false };
        setInbox(result.page);
        if (key && incoming && current) {
          const known = new Set(current.messages.map(message => message.id));
          const head = latestMessageCursor(current.messages);
          const count = incoming.messages.filter(message => !known.has(message.id) && (!head || compareMessagePositions(message, head) > 0)).length;
          setThreads(existing => {
            const previous = existing[key], progress = previous?.historyBefore;
            return { ...existing, [key]: { ...mergeInboxThread(previous, incoming),
              ...(progress && incoming.hasOlder ? progress : {}), refreshAfter: null, historyBefore: undefined } };
          });
          setNewMessages(existing => ({ ...existing, [key]: position?.bottom ? 0 : (existing[key] ?? 0) + count }));
        }
        catchup.current = null;
        setRefreshMessage("Last checked " + new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) + ".");
        return "success";
      } catch {
        if (!mounted.current || epoch !== refreshEpoch.current) return "idle";
        setRefreshMessage("Messages could not be refreshed. Your draft is still here. Try Refresh messages."); return "error";
      } finally {
        window.clearTimeout(timeout);
        if (refreshController.current === controller) {
          refreshController.current = null;
          if (mounted.current) setRefreshing(false);
        }
      }
    }
    const loop = createInboxRefreshLoop({ run: refresh,
      available: () => document.visibilityState === "visible" && navigator.onLine,
      ready: () => {
        const state = snapshot.current;
        return !state.busy && !state.loadingPage && !state.loadingOlder && !state.loadingConversationId;
      }, cancel: abortRefresh, setTimer: (callback, delay) => setTimeout(callback, delay), clearTimer: timer => window.clearTimeout(timer) });
    refreshLoop.current = loop;
    function wake() {
      if (document.visibilityState !== "visible" || !navigator.onLine) {
        loop.pause();
        setRefreshMessage(navigator.onLine ? "Automatic refresh is paused while this tab is hidden." : "You are offline. Messages will refresh when you reconnect.");
      } else loop.wake();
    }
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("focus", wake); window.addEventListener("online", wake); window.addEventListener("offline", wake);
    return () => {
      loop.stop(); refreshLoop.current = null;
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("focus", wake); window.removeEventListener("online", wake); window.removeEventListener("offline", wake);
    };
  }, [data.mode, abortRefresh]);

  const selectedThread = selectedKey ? threads[selectedKey] ?? null : null;
  const draft = selectedKey ? drafts[selectedKey] ?? emptyDraft : emptyDraft;
  function setDraftField(field: "body" | "note", value: string) {
    if (!selectedKey || !selectedThread) return;
    const key = selectedKey, target = field === "body" ? "messageTarget" : "statusTarget";
    setDrafts(current => ({ ...current, [key]: { ...(current[key] ?? emptyDraft), [field]: value,
      // An uncertain write must keep its original inquiry target when a provider
      // group gains a newer inquiry. Its R7 operation identity then remains valid.
      [target]: current[key]?.[target] ?? selectedThread.summary.id } }));
  }
  function clearDraft(key: string, field: "body" | "note") {
    setDrafts(current => ({ ...current, [key]: { ...(current[key] ?? emptyDraft), [field]: "",
      [field === "body" ? "messageTarget" : "statusTarget"]: undefined } }));
  }
  async function loadOlder() {
    if (!selectedThread?.nextCursor || !selectedKey || olderRequest.current || busy) return;
    const key = selectedKey, thread = selectedThread, cursor = thread.nextCursor;
    pauseRefresh();
    olderRequest.current = true; setLoadingOlder(true); setErrorMessage(null);
    try {
      const result = await loadInboxThread({ mode: data.mode, conversationId: thread.summary.id, before: cursor });
      if (!mounted.current) return;
      if (result.status !== "success") {
        if (selectedKeyRef.current === key) setErrorMessage(result.status === "not_found"
          ? "That conversation is unavailable." : result.message);
        return;
      }
      if (result.thread.summary.threadKey !== key) return;
      if (selectedKeyRef.current === key) reading.current = { key, bottom: false,
        messages: captureReadingPosition(messageListRef.current), list: null };
      setThreads(current => current[key] ? { ...current, [key]: { ...current[key],
        messages: mergeInboxMessages(result.thread.messages, current[key].messages),
        hasOlder: result.thread.hasOlder, nextCursor: result.thread.nextCursor } } : current);
    } catch {
      if (mounted.current && selectedKeyRef.current === key) setErrorMessage("Older messages could not be loaded. Try again; your draft is still here.");
    } finally {
      olderRequest.current = false;
      if (mounted.current) setLoadingOlder(false);
    }
  }

  return {
    inbox, selectedConversation: selectedThread?.summary ?? null, selectedKey,
    selectedMessages: selectedThread?.messages ?? [], hasOlder: selectedThread?.hasOlder ?? false,
    messageListRef, conversationListRef, loadingPage, loadingOlder, loadingConversationId,
    refreshing, refreshMessage, newMessageCount: selectedKey ? newMessages[selectedKey] ?? 0 : 0,
    pauseRefresh,
    refreshMessages: () => {
      if (!navigator.onLine) setRefreshMessage("You are offline. Messages will refresh when you reconnect.");
      else void refreshLoop.current?.now();
    },
    showLatest: () => {
      if (messageListRef.current) messageListRef.current.scrollTop = messageListRef.current.scrollHeight;
      if (selectedKey) setNewMessages(current => ({ ...current, [selectedKey]: 0 }));
    },
    markSelectedRead: () => { if (selectedThread) void handleOpenConversation(selectedThread.summary, false, true); },
    searchTerm, setSearchTerm, query, showUnreadOnly, errorMessage, setErrorMessage, noticeMessage, setNoticeMessage,
    messageBody: draft.body, setMessageBody: (value: string) => setDraftField("body", value),
    rejectionNote: draft.note, setRejectionNote: (value: string) => setDraftField("note", value),
    messageTarget: draft.messageTarget, statusTarget: draft.statusTarget, clearDraft,
    handleOpenConversation, loadOlder, storeThread, updateMessages, handleConversationPatch,
    search: () => { if (!busy) void requestPage(1, searchTerm.trim(), showUnreadOnly); },
    toggleUnread: () => { if (!busy) void requestPage(1, query, !showUnreadOnly); },
    goToPage: (page: number) => { if (!busy) void requestPage(page, query, showUnreadOnly); },
    refreshPage: () => requestPage(inbox.page, query, showUnreadOnly),
  };
}
