import { afterEach, expect, test, vi } from "vitest";
import { api, ApiError, readContextualRecall } from "../apps/web/src/api";

afterEach(() => vi.restoreAllMocks());
const ok = () => new Response(JSON.stringify({ ok: true }));
const timeoutError = () =>
  Object.assign(new Error("timed out"), { name: "TimeoutError" });

test("an idempotent GET is retried once after a network failure", async () => {
  const fetchMock = vi
    .spyOn(globalThis, "fetch")
    .mockRejectedValueOnce(new TypeError("Failed to fetch"))
    .mockResolvedValueOnce(ok());
  await expect(api("/api/captures/x")).resolves.toEqual({ ok: true });
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

test("aborting contextual recall cancels the read without retrying or probing the session", async () => {
  const controller = new AbortController();
  const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(
    (_path, options) =>
      new Promise((_resolve, reject) => {
        const signal = options!.signal!;
        signal.addEventListener("abort", () => reject(signal.reason), {
          once: true,
        });
      }),
  );
  const request = readContextualRecall("note", 2, 13, controller.signal);
  controller.abort();
  await expect(request).rejects.toMatchObject({ name: "AbortError" });
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(fetchMock.mock.calls[0][0]).toBe(
    "/api/captures/note/contextual-recall?version=2&offset=13",
  );
});

test("an idempotent GET is retried once after a 503 and then reports it", async () => {
  const body = () =>
    new Response(JSON.stringify({ error: { message: "busy" } }), {
      status: 503,
    });
  const fetchMock = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(body())
    .mockResolvedValueOnce(body());
  await expect(api("/api/captures/x")).rejects.toMatchObject({
    status: 503,
    message: "busy",
  });
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

test("writes and recall are never retried automatically", async () => {
  const fetchMock = vi
    .spyOn(globalThis, "fetch")
    .mockRejectedValue(new TypeError("Failed to fetch"));
  await expect(
    api("/api/captures", { method: "POST", body: "{}" }),
  ).rejects.toBeInstanceOf(ApiError);
  await expect(
    api("/api/recall", { method: "POST", body: "{}" }),
  ).rejects.toBeInstanceOf(ApiError);
  // Two requests plus one session probe each; the requests themselves are not repeated.
  expect(
    fetchMock.mock.calls.filter(([url]) => String(url) !== "/api/session"),
  ).toHaveLength(2);
});

test("timeout and network failure have distinct messages", async () => {
  vi.spyOn(globalThis, "fetch").mockRejectedValue(timeoutError());
  const timeout = (await api("/api/captures/x").catch((e) => e)) as ApiError;
  vi.restoreAllMocks();
  vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("offline"));
  const network = (await api("/api/captures/x").catch((e) => e)) as ApiError;
  expect(timeout.message).toMatch(/taking too long/i);
  expect(network.message).toBe("Could not reach the server. Please try again.");
  expect(timeout.message).not.toBe(network.message);
});

const expiredProbe = () =>
  ({ type: "opaqueredirect", status: 0, ok: false }) as unknown as Response;

test("a failed request whose session probe is redirected reports the session has ended", async () => {
  const target = new EventTarget();
  vi.stubGlobal("window", target);
  const events: string[] = [];
  target.addEventListener("monolith:session-ended", () => events.push("ended"));
  const fetchMock = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async (input, init) => {
      // The cross-origin Access redirect is blocked by connect-src, so a followed fetch fails...
      if (String(input) === "/api/session") {
        expect(init?.redirect).toBe("manual");
        return expiredProbe();
      }
      throw new TypeError("Failed to fetch");
    });
  const error = (await api("/api/captures/x").catch((e) => e)) as ApiError;
  expect(error.status).toBe(401);
  expect(error.message).toBe(
    "Your session has ended. Sign in again to continue.",
  );
  expect(events).toEqual(["ended"]);
  // ...and the same holds for a write, which must not claim the save was merely unconfirmed.
  const write = (await api("/api/captures", {
    method: "POST",
    body: "{}",
  }).catch((e) => e)) as ApiError;
  expect(write.status).toBe(401);
  expect(fetchMock).toHaveBeenCalled();
  vi.unstubAllGlobals();
});

test("a failed request with a healthy session probe keeps the network message", async () => {
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    if (String(input) === "/api/session") return ok();
    throw new TypeError("Failed to fetch");
  });
  const error = (await api("/api/captures/x").catch((e) => e)) as ApiError;
  expect(error.status).toBe(0);
  expect(error.message).toBe("Could not reach the server. Please try again.");
});
