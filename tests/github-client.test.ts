import { expect, test, vi } from "vitest";
import {
  selectGithubFile,
  GithubClient,
  GithubError,
  checkPermissions,
} from "../packages/memory/src/github";

test("selects knowledge in priority order, rejects secrets, generated and large content", () => {
  expect(selectGithubFile("README.md", 100)).toEqual({
    type: "overview",
    priority: 0,
  });
  expect(selectGithubFile("docs/PRD.md", 100)?.type).toBe("requirements");
  expect(selectGithubFile("docs/adr/001-storage.md", 100)?.type).toBe(
    "decision",
  );
  expect(selectGithubFile("package.json", 100)?.type).toBe("manifest");
  for (const p of [
    ".env",
    ".env.example",
    "docs/credentials.md",
    "node_modules/README.md",
    "dist/README.md",
    "data/README.md",
    "docs/private-key.md",
    "src/main.ts",
    "README.png",
    "docs/../README.md",
    "docs/token.json",
  ])
    expect(selectGithubFile(p, 100), p).toBeNull();
  expect(selectGithubFile("README.md", 32769)).toBeNull();
});
test("permissions fail closed on any write or unrelated permission", () => {
  expect(() =>
    checkPermissions({ metadata: "read", contents: "read" }),
  ).not.toThrow();
  for (const p of [
    { contents: "write" },
    { contents: "read", issues: "read" },
    {},
  ])
    expect(() => checkPermissions(p as Record<string, string>)).toThrow(
      "github_permissions",
    );
});
test("client GET is bounded, never follows redirects, never sends credentials to foreign URLs", async () => {
  const request = vi.fn(
    async (_url: unknown, _init?: RequestInit) => new Response('{"ok":true}'),
  );
  const client = new GithubClient("secret", request as typeof fetch);
  expect(await client.get("/installation/repositories")).toEqual({ ok: true });
  expect(request.mock.calls[0][1]).toMatchObject({
    method: "GET",
    redirect: "manual",
  });
  for (const p of [
    "https://evil.test/",
    "//evil.test/",
    "/repos/a/b/../..",
    "/repos/a/b?token=secret",
  ])
    await expect(client.get(p)).rejects.toThrow("github_path");
  expect(request).toHaveBeenCalledTimes(1);
  await expect(
    new GithubClient(
      "secret",
      async () => new Response("x", { status: 302 }),
    ).get("/user"),
  ).rejects.toThrow("github_http");
  await expect(
    new GithubClient("secret", async () => new Response("x".repeat(100))).get(
      "/user",
      20,
    ),
  ).rejects.toThrow("github_response_limit");
});
test("rate limits expose only retry time and generic code", async () => {
  const client = new GithubClient(
    "secret",
    async () =>
      new Response("PRIVATE", {
        status: 403,
        headers: { "retry-after": "25" },
      }),
  );
  try {
    await client.get("/user");
    throw new Error("missing failure");
  } catch (e) {
    expect(e).toBeInstanceOf(GithubError);
    expect(e).toMatchObject({ message: "github_rate_limit", retryAfter: 25 });
    expect(JSON.stringify(e)).not.toContain("PRIVATE");
  }
});
