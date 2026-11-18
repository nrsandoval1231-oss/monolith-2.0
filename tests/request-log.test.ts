import { expect, test } from "vitest";
import { requestLog } from "../apps/api/src/request-log";

test("request log keeps method, masked route, status and duration only", () => {
  const id = crypto.randomUUID();
  const line = requestLog(
    new Request(
      `https://x.test/api/captures/${id}/intelligence?q=secret+words`,
      {
        method: "GET",
        headers: { "Cf-Access-Jwt-Assertion": "token-value", Cookie: "c=1" },
      },
    ),
    503,
    Date.now() - 12,
    new Error("password=hunter2 in message"),
  );
  const parsed = JSON.parse(line);
  expect(parsed).toMatchObject({
    event: "api_request",
    method: "GET",
    path: "/api/captures/:id/intelligence",
    status: 503,
    error: "Error",
  });
  expect(parsed.ms).toBeGreaterThanOrEqual(12);
  for (const forbidden of [id, "secret", "token-value", "hunter2", "c=1"])
    expect(line).not.toContain(forbidden);
});
