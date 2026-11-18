import { afterEach, expect, test, vi } from "vitest";
import { api, ApiError } from "../apps/web/src/api";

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
  expect(fetchMock).toHaveBeenCalledTimes(2);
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
