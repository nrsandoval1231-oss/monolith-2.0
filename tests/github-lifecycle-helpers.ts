import { exportPKCS8, generateKeyPair } from "jose";
import { GithubClient } from "../packages/memory/src/github";
import { GithubService } from "../apps/api/src/github-service";
import type { GithubRepository } from "../packages/db/src/github";

export const hex = (n: number, lead = "") =>
  (lead + n.toString(16)).padStart(40, "0");
export const COMMIT = "a".repeat(40);

export interface FakeFile {
  sha: string;
  text: string;
  size?: number;
}
/** Synthetic repository laid out as real nested git trees; extraDirs adds empty directories. */
export function fakeRepo(files: Record<string, FakeFile>, extraDirs = 0) {
  const dirs = new Map<string, Set<string>>([["", new Set()]]);
  const shaToText = new Map<string, string>();
  for (const [path, f] of Object.entries(files)) {
    shaToText.set(f.sha, f.text);
    const parts = path.split("/");
    for (let i = 0; i < parts.length; i++) {
      const dir = parts.slice(0, i).join("/");
      if (!dirs.has(dir)) dirs.set(dir, new Set());
      dirs.get(dir)!.add(parts.slice(0, i + 1).join("/"));
    }
  }
  for (let i = 0; i < extraDirs; i++) {
    const d = "pkg" + String(i).padStart(3, "0");
    dirs.set(d, new Set());
    dirs.get("")!.add(d);
  }
  const dirSha = new Map<string, string>();
  [...dirs.keys()].forEach((d, i) => dirSha.set(d, hex(i + 1, "1")));
  const byDirSha = new Map([...dirSha].map(([d, s]) => [s, d]));
  const tree = (dir: string) =>
    [...dirs.get(dir)!].sort().map((full) =>
      dirs.has(full)
        ? {
            path: full.split("/").pop(),
            type: "tree",
            mode: "040000",
            sha: dirSha.get(full),
          }
        : {
            path: full.split("/").pop(),
            type: "blob",
            mode: "100644",
            sha: files[full].sha,
            size: files[full].size ?? files[full].text.length,
          },
    );
  return {
    respond(pathname: string): unknown {
      const p = pathname.replace(
        /^\/(?:repositories\/\d+|repos\/[^/]+\/[^/]+)/,
        "",
      );
      if (p.startsWith("/commits/"))
        return { sha: COMMIT, commit: { tree: { sha: dirSha.get("") } } };
      const t = p.match(/^\/git\/trees\/([a-f0-9]{40})$/);
      if (t) return { truncated: false, tree: tree(byDirSha.get(t[1])!) };
      const b = p.match(/^\/git\/blobs\/([a-f0-9]{40})$/);
      if (b) return { encoding: "base64", content: btoa(shaToText.get(b[1])!) };
      return {};
    },
  };
}

export const testService = (
  db: GithubRepository,
  repo: ReturnType<typeof fakeRepo>,
) =>
  new GithubService(
    db,
    { mode: "test", approved: true },
    async () =>
      new GithubClient("synthetic", async (input) =>
        Response.json(repo.respond(new URL(String(input)).pathname)),
      ),
  );

export async function drive(
  svc: GithubService,
  owner: string,
  runId: string,
  max = 200,
) {
  for (let i = 0; i < max; i++) {
    const r: any = await svc.sync(owner, runId);
    if (["completed", "partial", "failed", "cancelled"].includes(r.status))
      return r;
  }
  throw new Error("did not finish");
}

export const repoInput = (id = "101") => ({
  id,
  fullName: "synthetic/monolith",
  description: "",
  defaultBranch: "main",
  private: true,
});

/** Non-test (app) mode with a mocked transport: installation check and token mint are real code paths. */
export async function appModeService(
  db: GithubRepository,
  repo: ReturnType<typeof fakeRepo>,
  opts: { accountId?: string; expiresInSeconds?: number } = {},
) {
  const { privateKey } = await generateKeyPair("RS256", { extractable: true });
  const log: Array<{ method: string; path: string; auth: string }> = [];
  const accountId = opts.accountId ?? "7";
  const transport: typeof fetch = async (input, init) => {
    const u = new URL(String(input));
    const method = init?.method ?? "GET";
    log.push({
      method,
      path: u.pathname,
      auth: String((init?.headers as any)?.Authorization ?? "").split(" ")[0],
    });
    if (u.host !== "api.github.com" || init?.redirect !== "manual")
      throw new Error("unexpected_host_or_redirect");
    let m = u.pathname.match(/^\/app\/installations\/(\d+)\/access_tokens$/);
    if (m && method === "POST")
      return Response.json({
        token: "ghs_synthetic_" + m[1],
        permissions: { contents: "read", metadata: "read" },
        repositories: [{ id: 101 }],
        expires_at: new Date(
          Date.now() + (opts.expiresInSeconds ?? 3600) * 1000,
        ).toISOString(),
      });
    m = u.pathname.match(/^\/app\/installations\/(\d+)$/);
    if (m)
      return Response.json({
        id: Number(m[1]),
        app_id: 1,
        account: { id: Number(accountId), type: "User" },
        permissions: { contents: "read", metadata: "read" },
      });
    return Response.json(repo.respond(u.pathname));
  };
  const pem = await exportPKCS8(privateKey);
  /** A new service per call, as the Worker builds one per request (apps/api/src/index.ts). */
  const make = () =>
    new GithubService(
      db,
      { mode: "app", approved: true, appId: "1", privateKey: pem },
      undefined,
      transport,
    );
  return { service: make(), make, log };
}
