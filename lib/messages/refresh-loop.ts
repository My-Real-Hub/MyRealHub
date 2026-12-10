export const INBOX_REFRESH_INTERVAL = 15_000;
export type RefreshOutcome = "success" | "more" | "error" | "idle" | "expired";
type Options = {
  run: () => Promise<RefreshOutcome>;
  available: () => boolean;
  ready: () => boolean;
  cancel: () => void;
  setTimer: (callback: () => void, delay: number) => ReturnType<typeof setTimeout>;
  clearTimer: (timer: ReturnType<typeof setTimeout>) => void;
};

export function createInboxRefreshLoop(options: Options) {
  let disposed = false, running = false, wakePending = false, expired = false;
  let failures = 0, bursts = 0, timer: ReturnType<typeof setTimeout> | undefined;
  function clear() { if (timer !== undefined) options.clearTimer(timer); timer = undefined; }
  function schedule(delay: number) {
    clear();
    if (!disposed && !expired && options.available()) timer = options.setTimer(() => { void run(); }, delay);
  }
  async function run() {
    clear();
    if (disposed || !options.available()) return;
    if (running) { wakePending = true; return; }
    if (!options.ready()) { schedule(INBOX_REFRESH_INTERVAL); return; }
    running = true;
    let outcome: RefreshOutcome;
    try { outcome = await options.run(); } catch { outcome = "error"; }
    running = false;
    if (disposed) return;
    if (outcome === "expired") { expired = true; wakePending = false; return; }
    failures = outcome === "error" ? failures + 1 : 0;
    bursts = outcome === "more" ? bursts + 1 : 0;
    const delay = outcome === "error" ? Math.min(120_000, INBOX_REFRESH_INTERVAL * 2 ** Math.min(failures, 3))
      : outcome === "more" && bursts < 10 ? 250 : INBOX_REFRESH_INTERVAL;
    if (bursts >= 10) bursts = 0;
    if (wakePending) { wakePending = false; schedule(0); } else schedule(delay);
  }
  schedule(INBOX_REFRESH_INTERVAL);
  return {
    now() { expired = false; return run(); },
    wake() { expired = false; if (running) wakePending = true; else schedule(0); },
    pause() { clear(); options.cancel(); },
    stop() { disposed = true; clear(); options.cancel(); },
  };
}
