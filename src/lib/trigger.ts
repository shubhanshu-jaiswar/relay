import { after } from "next/server";

const DEFAULT_TRIGGER_BASE_URL = "https://ntfy.sh";
const TRIGGER_TIMEOUT_MS = 5_000;

/**
 * Notify the configured ntfy trigger topic that a pending_summary job is ready.
 * Never throws or blocks the HTTP response, and sends no transcript or personal data.
 */
export function notifySummaryTrigger(): void {
  const topic = process.env.TRIGGER_TOPIC?.trim();
  if (!topic) {
    console.warn("[trigger] TRIGGER_TOPIC not set: MOM worker will only pick jobs up on its safety poll.");
    return;
  }

  const baseUrl = (
    process.env.TRIGGER_BASE_URL?.trim() || DEFAULT_TRIGGER_BASE_URL
  ).replace(/\/+$/, "");

  const sendPing = async () => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), TRIGGER_TIMEOUT_MS);
    try {
      const res = await fetch(`${baseUrl}/${encodeURIComponent(topic)}`, {
        method: "POST",
        body: "new-job",
        signal: controller.signal,
      });
      if (!res.ok) {
        console.error(`[trigger] ${baseUrl} returned HTTP ${res.status}`);
      }
    } catch (err) {
      console.error(
        `[trigger] Failed to notify ${baseUrl}:`,
        err instanceof Error ? err.message : err
      );
    } finally {
      clearTimeout(timeout);
    }
  };

  try {
    after(sendPing);
  } catch {
    // Fallback when invoked outside a Next.js request scope
    void sendPing();
  }
}
