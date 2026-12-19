import type { ContextualRecall } from "@monolith/contracts";
import { ApiError } from "./api";

const pollingWindowMs = 105_000;
const retryDelaysMs = [1000, 2000, 3000, 4000, 6000, 7000, 8000, 10000, 12000];

export function scheduleContextualRecall({
  controller,
  initialDelayMs,
  noteVersion,
  isCurrent,
  read,
  onSettled,
}: {
  controller: AbortController;
  initialDelayMs: number;
  noteVersion: number;
  isCurrent: () => boolean;
  read: (signal: AbortSignal) => Promise<ContextualRecall>;
  onSettled: (result?: ContextualRecall) => void;
}) {
  const { signal } = controller;
  let nextRead: ReturnType<typeof setTimeout> | undefined;
  let expiry: ReturnType<typeof setTimeout> | undefined;
  let deadline = 0;
  let retries = 0;
  let retriedTransientFailure = false;
  let settled = false;

  function finish(result?: ContextualRecall) {
    if (settled) return;
    settled = true;
    clearTimeout(nextRead);
    clearTimeout(expiry);
    signal.removeEventListener("abort", finishAborted);
    onSettled(result);
  }

  function finishAborted() {
    finish();
  }

  function scheduleNext(hint?: number) {
    const scheduledDelay =
      retryDelaysMs[Math.min(retries++, retryDelaysMs.length - 1)];
    const delay =
      typeof hint === "number" && Number.isFinite(hint)
        ? Math.max(scheduledDelay, hint)
        : scheduledDelay;
    if (
      signal.aborted ||
      !isCurrent() ||
      performance.now() + delay >= deadline
    ) {
      finish();
      return;
    }
    nextRead = setTimeout(() => void evaluate(), delay);
  }

  async function evaluate() {
    if (signal.aborted || !isCurrent() || performance.now() >= deadline) {
      finish();
      return;
    }
    try {
      const result = await read(signal);
      if (
        signal.aborted ||
        !isCurrent() ||
        result.noteVersion !== noteVersion ||
        performance.now() >= deadline
      ) {
        finish();
        return;
      }
      if (result.state !== "pending") {
        finish(result);
        return;
      }

      scheduleNext(result.retryAfterMs);
    } catch (error) {
      if (
        !retriedTransientFailure &&
        error instanceof ApiError &&
        [0, 502, 503, 504].includes(error.status)
      ) {
        retriedTransientFailure = true;
        scheduleNext();
      } else finish();
    }
  }

  if (signal.aborted) {
    finish();
    return;
  }
  signal.addEventListener("abort", finishAborted, { once: true });
  nextRead = setTimeout(() => {
    deadline = performance.now() + pollingWindowMs;
    expiry = setTimeout(() => {
      finish();
      controller.abort();
    }, pollingWindowMs);
    void evaluate();
  }, initialDelayMs);
}
