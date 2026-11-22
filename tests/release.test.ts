import { expect, test } from "vitest";
import { withReleaseRevision } from "../apps/api/src/release";

const request = new Request("https://memory.example/api/session");
const sha = "0123456789abcdef0123456789abcdef01234567";

test("adds a configured full revision to authenticated API responses unchanged", async () => {
  const original = new Response(JSON.stringify({ mode: "access" }), {
    status: 200,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
  const result = withReleaseRevision(original, request, sha);

  expect(result.headers.get("X-Monolith-Revision")).toBe(sha);
  expect(result.headers.get("Content-Type")).toBe("application/json");
  expect(result.headers.get("Cache-Control")).toBe("no-store");
  expect(await result.text()).toBe('{"mode":"access"}');
});

test.each([
  undefined,
  "",
  "abc",
  "g".repeat(40),
  "a".repeat(39),
  "a".repeat(41),
])("omits missing or invalid revision configuration (%s)", async (revision) => {
  const result = withReleaseRevision(new Response("same"), request, revision);
  expect(result.headers.has("X-Monolith-Revision")).toBe(false);
  expect(await result.text()).toBe("same");
});

test("does not expose the revision on unauthenticated or non-API responses", () => {
  const unauthorized = withReleaseRevision(
    new Response("unauthorized", { status: 401 }),
    request,
    sha,
  );
  const outsideApi = withReleaseRevision(
    new Response("not found", { status: 404 }),
    new Request("https://memory.example/"),
    sha,
  );

  expect(unauthorized.headers.has("X-Monolith-Revision")).toBe(false);
  expect(outsideApi.headers.has("X-Monolith-Revision")).toBe(false);
});
