import { parseInboxRefreshSnapshot, type InboxRefreshQuery } from "./refresh-contract";

export async function fetchInboxRefresh(query: InboxRefreshQuery, signal: AbortSignal) {
  const response = await fetch("/api/messages/inbox/refresh", { method: "POST", credentials: "same-origin",
    cache: "no-store", headers: { "Content-Type": "application/json" }, body: JSON.stringify(query), signal });
  if (!response.ok) {
    return { status: "error" as const, expired: response.status === 401,
      message: response.status === 401 ? "Sign in again to refresh your conversations."
        : response.status === 404 ? "That conversation is unavailable. Choose one from your inbox."
        : "Messages could not be refreshed. Your draft is still here. Try Refresh messages." };
  }
  const result = parseInboxRefreshSnapshot(await response.json(), query);
  return result ?? { status: "error" as const, expired: false,
    message: "Messages could not be refreshed. Your draft is still here. Try Refresh messages." };
}
