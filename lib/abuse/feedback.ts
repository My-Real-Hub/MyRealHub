export type AbuseFeedback =
  | { kind: "limited"; retryAfterSeconds: number | null }
  | { kind: "unavailable" };

export function readAbuseFeedback(error: unknown): AbuseFeedback | null {
  if (!error || typeof error !== "object") return null;
  const row = error as Record<string, unknown>;
  if (row.code === "PT429") {
    let retryAfterSeconds: number | null = null;
    if (typeof row.details === "string" && row.details.length <= 512) {
      try {
        const details = JSON.parse(row.details);
        const seconds = details?.retry_after_seconds;
        if (Number.isInteger(seconds) && seconds >= 1 && seconds <= 86400) retryAfterSeconds = seconds;
      } catch { /* Never display raw database diagnostics. */ }
    }
    return { kind: "limited", retryAfterSeconds };
  }
  return ["55000", "55P03", "40001"].includes(String(row.code)) ? { kind: "unavailable" } : null;
}

export function abuseFeedbackMessage(feature: "inquiries" | "messages" | "conversation updates" | "uploads" | "feedback submissions", feedback: AbuseFeedback) {
  if (feedback.kind === "unavailable") return "This action is temporarily unavailable. Keep your changes and try again.";
  const seconds = feedback.retryAfterSeconds;
  const wait = seconds === null ? "later"
    : seconds < 60 ? "in " + seconds + (seconds === 1 ? " second" : " seconds")
      : "in " + Math.ceil(seconds / 60) + (Math.ceil(seconds / 60) === 1 ? " minute" : " minutes");
  return "You have made several " + feature + ". Try again " + wait + ".";
}
