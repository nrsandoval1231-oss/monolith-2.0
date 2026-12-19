import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { ContextualRecall } from "@monolith/contracts";
import { ApiError, readContextualRecall } from "../apps/web/src/api";
import { scheduleContextualRecall } from "../apps/web/src/contextual-recall-poll";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const pending: ContextualRecall = {
  noteVersion: 2,
  state: "pending",
  suggestions: [],
  contextKey: "context",
};
const ready: ContextualRecall = { ...pending, state: "ready" };
const silent: ContextualRecall = { ...pending, state: "silent" };

function setup(read: (signal: AbortSignal) => Promise<ContextualRecall>) {
  const controller = new AbortController();
  const onSettled = vi.fn();
  const recordedRead = vi.fn(read);
  scheduleContextualRecall({
    controller,
    initialDelayMs: 1500,
    noteVersion: 2,
    isCurrent: () => true,
    read: recordedRead,
    onSettled,
  });
  return { controller, onSettled, recordedRead };
}

test.each([
  [5000, 6000, 4],
  [15000, 16000, 6],
  [30000, 31000, 8],
])(
  "reads a publication at %d ms on the %d ms retry",
  async (publication, retry, count) => {
    const reads: number[] = [];
    const session = setup(async () => {
      const elapsed = performance.now() - 1500;
      reads.push(elapsed);
      return elapsed >= publication ? ready : pending;
    });
    await vi.advanceTimersByTimeAsync(1499);
    expect(session.recordedRead).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(retry + 1);
    expect(reads[0]).toBe(0);
    expect(reads.at(-1)).toBe(retry);
    expect(session.recordedRead).toHaveBeenCalledTimes(count);
    expect(session.onSettled).toHaveBeenCalledExactlyOnceWith(ready);
    expect(vi.getTimerCount()).toBe(0);
  },
);

test("honors deferred availability and stops if it exceeds the polling horizon", async () => {
  const reads: number[] = [];
  const session = setup(async () => {
    reads.push(performance.now());
    return {
      ...pending,
      retryAfterMs: reads.length === 1 ? 37000 : 90_000,
    };
  });
  await vi.advanceTimersByTimeAsync(38_499);
  expect(reads).toEqual([1500]);
  await vi.advanceTimersByTimeAsync(1);
  expect(reads).toEqual([1500, 38_500]);
  expect(session.onSettled).toHaveBeenCalledExactlyOnceWith(undefined);
  expect(vi.getTimerCount()).toBe(0);
});

test("a permanently pending revision has a finite request budget", async () => {
  const session = setup(async () => pending);
  await vi.advanceTimersByTimeAsync(120_000);
  expect(session.recordedRead).toHaveBeenCalledTimes(14);
  expect(session.onSettled).toHaveBeenCalledExactlyOnceWith(undefined);
  expect(vi.getTimerCount()).toBe(0);
});

test("the horizon aborts an in-flight read", async () => {
  const session = setup(() => new Promise(() => {}));
  await vi.advanceTimersByTimeAsync(106_499);
  expect(session.controller.signal.aborted).toBe(false);
  await vi.advanceTimersByTimeAsync(1);
  expect(session.controller.signal.aborted).toBe(true);
  expect(session.recordedRead).toHaveBeenCalledTimes(1);
  expect(session.onSettled).toHaveBeenCalledExactlyOnceWith(undefined);
  expect(vi.getTimerCount()).toBe(0);
});

test("context invalidation clears a scheduled retry immediately", async () => {
  const session = setup(async () => pending);
  await vi.advanceTimersByTimeAsync(1500);
  session.controller.abort();
  expect(vi.getTimerCount()).toBe(0);
  await vi.advanceTimersByTimeAsync(120_000);
  expect(session.recordedRead).toHaveBeenCalledTimes(1);
  expect(session.onSettled).toHaveBeenCalledExactlyOnceWith(undefined);
});

test("a cancelled request resolving late cannot publish or schedule another read", async () => {
  let resolve!: (result: ContextualRecall) => void;
  const session = setup(
    () =>
      new Promise((done) => {
        resolve = done;
      }),
  );
  await vi.advanceTimersByTimeAsync(1500);
  session.controller.abort();
  resolve(ready);
  await vi.advanceTimersByTimeAsync(120_000);
  expect(session.recordedRead).toHaveBeenCalledTimes(1);
  expect(session.onSettled).toHaveBeenCalledExactlyOnceWith(undefined);
  expect(vi.getTimerCount()).toBe(0);
});

test("a terminal silent result stops the countdown", async () => {
  const read = vi
    .fn()
    .mockResolvedValueOnce(pending)
    .mockResolvedValueOnce(silent);
  const session = setup(read);
  await vi.advanceTimersByTimeAsync(120_000);
  expect(session.recordedRead).toHaveBeenCalledTimes(2);
  expect(session.onSettled).toHaveBeenCalledExactlyOnceWith(silent);
  expect(vi.getTimerCount()).toBe(0);
});

test("one transient failure uses the same bounded cadence before a second failure stops", async () => {
  const read = vi
    .fn()
    .mockRejectedValueOnce(new ApiError("busy", 503))
    .mockResolvedValueOnce(pending)
    .mockRejectedValueOnce(new ApiError("offline", 0));
  const session = setup(read);
  await vi.advanceTimersByTimeAsync(2499);
  expect(session.recordedRead).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  expect(session.recordedRead).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(2000);
  expect(session.recordedRead).toHaveBeenCalledTimes(3);
  await vi.advanceTimersByTimeAsync(120_000);
  expect(session.recordedRead).toHaveBeenCalledTimes(3);
  expect(session.onSettled).toHaveBeenCalledExactlyOnceWith(undefined);
  expect(vi.getTimerCount()).toBe(0);
});

test("contextual recall does not retry between scheduled reads on a busy transport", async () => {
  const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
    new Response(JSON.stringify({ error: { message: "busy" } }), {
      status: 503,
    }),
  );
  const controller = new AbortController();
  await expect(
    readContextualRecall("note", 2, 13, controller.signal),
  ).rejects.toMatchObject({ status: 503 });
  expect(fetchMock).toHaveBeenCalledTimes(1);
});
