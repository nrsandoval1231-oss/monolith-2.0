import { SignJWT, importPKCS8 } from "jose";
import { GithubRepository } from "../../../packages/db/src/github";
import {
  GithubClient,
  GithubError,
  boundedGithubJson,
  checkPermissions,
  githubLimits,
  githubText,
  selectGithubFile,
} from "../../../packages/memory/src/github";
export interface GithubSettings {
  mode: "app" | "test";
  approved: boolean;
  appId?: string;
  clientId?: string;
  clientSecret?: string;
  privateKey?: string;
  slug?: string;
  origin?: string;
}
const numeric = (n: unknown) =>
  typeof n === "number" && Number.isSafeInteger(n) && n > 0
    ? String(n)
    : typeof n === "string" && /^\d{1,20}$/.test(n)
      ? n
      : null;
const sha = (s: unknown): s is string =>
  typeof s === "string" && /^[a-f0-9]{40}$/.test(s);
interface Checkpoint {
  commit?: string;
  queue?: Array<{ sha: string; prefix: string }>;
  files?: Array<{
    path: string;
    sha: string;
    size: number;
    type: any;
    priority: number;
  }>;
  index?: number;
  listingComplete?: boolean;
  partial?: boolean;
  skipped?: Array<{ path: string; reason: string }>;
  seen?: string[];
}
export class GithubService {
  constructor(
    readonly db: GithubRepository,
    readonly settings: GithubSettings,
    private readonly clientFactory?: (
      installation: string,
      repo?: string,
    ) => Promise<GithubClient>,
    private readonly request: typeof fetch = fetch,
  ) {}
  async createState(owner: string) {
    return this.db.transaction(owner, async (c) => {
      await c.query("INSERT INTO users(id) VALUES($1) ON CONFLICT DO NOTHING", [
        owner,
      ]);
      await c.query(
        "DELETE FROM github_auth_states WHERE owner_id=$1 OR expires_at<now()",
        [owner],
      );
      const id = crypto.randomUUID();
      await c.query(
        "INSERT INTO github_auth_states(id,owner_id) VALUES($1,$2)",
        [id, owner],
      );
      return id;
    });
  }
  async consumeState(owner: string, state: string) {
    return this.db.transaction(owner, async (c) => {
      const found = await c.query(
        "UPDATE github_auth_states SET claimed=true WHERE owner_id=$1 AND id=$2 AND NOT claimed AND expires_at>now() RETURNING id",
        [owner, state],
      );
      if (!found.rowCount) throw new Error("github_auth_state");
    });
  }
  async startConnection(owner: string) {
    const state = await this.createState(owner);
    const url = new URL("https://github.com/login/oauth/authorize");
    url.search = new URLSearchParams({
      client_id: this.settings.clientId!,
      redirect_uri: this.settings.origin + "/api/github/callback",
      state,
    }).toString();
    return url.href;
  }
  private async appJwt() {
    const key = await importPKCS8(
      this.settings.privateKey!.replace(/\\n/g, "\n"),
      "RS256",
    );
    return new SignJWT({})
      .setProtectedHeader({ alg: "RS256" })
      .setIssuer(this.settings.appId!)
      .setIssuedAt(Math.floor(Date.now() / 1000) - 30)
      .setExpirationTime(Math.floor(Date.now() / 1000) + 300)
      .sign(key);
  }
  private async post(url: string, body: unknown, token?: string) {
    const r = await this.request(url, {
      method: "POST",
      redirect: "manual",
      signal: AbortSignal.timeout(15000),
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        "User-Agent": "Monolith-Project-Intelligence",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body),
    });
    if (!r.ok) {
      if (
        r.status === 429 ||
        (r.status === 403 &&
          (r.headers.has("retry-after") ||
            r.headers.get("x-ratelimit-remaining") === "0"))
      ) {
        const raw = r.headers.get("retry-after"),
          reset = r.headers.get("x-ratelimit-reset");
        const wait = raw ? Number(raw) : Number(reset) - Date.now() / 1000;
        throw new GithubError(
          "github_rate_limit",
          Math.max(
            1,
            Math.min(86400, Number.isFinite(wait) ? Math.ceil(wait) : 60),
          ),
          r.status,
        );
      }
      throw new GithubError("github_auth_http", 0, r.status);
    }
    return boundedGithubJson(r, 65536);
  }
  /** Mints a fresh client. No cross-request cache: each sync() invocation mints once and reuses it for its steps. */
  async client(
    installation: string,
    repo?: string,
    accountId?: string,
    /** Called immediately before the network calls that validate the installation and mint a token. */
    beforeMint?: () => Promise<void>,
  ) {
    if (this.clientFactory) return this.clientFactory(installation, repo);
    if (!numeric(installation) || (repo && !numeric(repo)))
      throw new GithubError("github_identity");
    await beforeMint?.();
    const jwt = await this.appJwt();
    const app = new GithubClient(jwt, this.request);
    const i = await app.get(`/app/installations/${installation}`, 65536);
    if (
      !accountId ||
      String(i.account?.id) !== accountId ||
      i.account?.type !== "User" ||
      String(i.app_id) !== this.settings.appId ||
      i.suspended_at
    )
      throw new GithubError("github_installation");
    checkPermissions(i.permissions ?? {});
    const token = await this.post(
      `https://api.github.com/app/installations/${installation}/access_tokens`,
      {
        permissions: { contents: "read", metadata: "read" },
        ...(repo ? { repository_ids: [Number(repo)] } : {}),
      },
      jwt,
    );
    checkPermissions(token.permissions ?? {});
    if (
      typeof token.token !== "string" ||
      !token.token ||
      (repo &&
        Array.isArray(token.repositories) &&
        !token.repositories.some((r: any) => String(r.id) === repo))
    )
      throw new GithubError("github_installation");
    return new GithubClient(token.token, this.request);
  }
  async callback(owner: string, state: string, code: string) {
    await this.consumeState(owner, state);
    const result = await this.post(
      "https://github.com/login/oauth/access_token",
      {
        client_id: this.settings.clientId,
        client_secret: this.settings.clientSecret,
        code,
        redirect_uri: this.settings.origin + "/api/github/callback",
      },
    );
    if (typeof result.access_token !== "string" || result.error)
      throw new GithubError("github_auth");
    const user = new GithubClient(result.access_token, this.request);
    const identity = await user.get("/user", 65536);
    if (!numeric(identity.id) || identity.type !== "User")
      throw new GithubError("github_identity");
    const installations = await user.get(
      "/user/installations?per_page=100&page=1",
    );
    if (
      !Array.isArray(installations.installations) ||
      installations.total_count > 100
    )
      throw new GithubError("github_installation_limit");
    const accepted = installations.installations.filter(
      (i: any) =>
        String(i.app_id) === this.settings.appId &&
        !i.suspended_at &&
        i.account?.type === "User" &&
        String(i.account.id) === String(identity.id),
    );
    if (!accepted.length || accepted.length > 10)
      throw new GithubError("github_installation_missing");
    // Validate every installation before persisting any association. Never trust callback installation_id.
    for (const i of accepted) {
      if (!numeric(i.id)) throw new GithubError("github_identity");
      checkPermissions(i.permissions ?? {});
      await this.client(String(i.id), undefined, String(identity.id));
    }
    await this.db.finalizeConnection(
      owner,
      state,
      accepted.map((i: any) => ({
        id: String(i.id),
        account: String(i.account.login),
        accountId: String(identity.id),
      })),
    );
  }
  async discover(owner: string, installation: string, page: number) {
    if (
      !(await this.db.connections(owner)).some(
        (c) => c.installation_id === installation,
      )
    )
      throw new GithubError("github_connection_inactive");
    if (!Number.isInteger(page) || page < 1 || page > 50)
      throw new GithubError("github_page");
    const connection = (await this.db.connections(owner)).find(
      (c) => c.installation_id === installation,
    );
    const client = await this.client(
      installation,
      undefined,
      connection?.account_id,
    );
    const response = await client.get(
      `/installation/repositories?per_page=100&page=${page}`,
    );
    if (
      !Array.isArray(response.repositories) ||
      response.repositories.length > 100
    )
      throw new GithubError("github_response");
    return {
      repositories: response.repositories.map((r: any) => this.repo(r)),
      nextPage:
        response.repositories.length === 100 && page < 50 ? page + 1 : null,
    };
  }
  private repo(r: any) {
    if (
      !numeric(r.id) ||
      typeof r.full_name !== "string" ||
      !/^[\w.-]+\/[\w.-]+$/.test(r.full_name) ||
      typeof r.default_branch !== "string"
    )
      throw new GithubError("github_repository");
    return {
      id: String(r.id),
      fullName: r.full_name,
      description: String(r.description ?? "").slice(0, 2000),
      defaultBranch: r.default_branch,
      private: r.private === true,
    };
  }
  async select(owner: string, installation: string, id: string) {
    if (
      !(await this.db.connections(owner)).some(
        (c) => c.installation_id === installation,
      )
    )
      throw new GithubError("github_connection_inactive");
    const connection = (await this.db.connections(owner)).find(
      (c) => c.installation_id === installation,
    );
    const client = await this.client(installation, id, connection?.account_id);
    const r = await client.get(`/repositories/${id}`, 65536);
    if (String(r.id) !== id) throw new GithubError("github_repository");
    await this.db.select(owner, installation, this.repo(r));
  }
  async retry(owner: string, id: string) {
    return this.db.transaction(owner, async (c) => {
      const run = (
        await c.query(
          "SELECT * FROM github_sync_runs WHERE owner_id=$1 AND id=$2",
          [owner, id],
        )
      ).rows[0];
      if (
        !run ||
        run.status !== "failed" ||
        run.calls >= githubLimits.calls ||
        run.entries >= githubLimits.entries
      )
        throw new GithubError("github_retry_unavailable");
      await c.query(
        "UPDATE github_sync_runs SET status='pending',attempts=0,available_at=now(),error_code=NULL WHERE owner_id=$1 AND id=$2",
        [owner, id],
      );
      await this.db.activeRun(c, owner, id);
    });
  }
  async status(owner: string, id: string) {
    const r = (
      await this.db.pool.query(
        "SELECT id,repository_id,status,calls,entries,imported,bytes,attempts,available_at,error_code,checkpoint FROM github_sync_runs WHERE owner_id=$1 AND id=$2",
        [owner, id],
      )
    ).rows[0];
    if (!r) throw new GithubError("github_run_inactive");
    return {
      ...r,
      checkpoint: undefined,
      skipped: r.checkpoint.skipped ?? [],
      commitSha: r.checkpoint.commit ?? null,
    };
  }
  async sync(owner: string, id: string, processingVersion?: string) {
    if (!this.settings.approved) throw new GithubError("github_import_gate");
    const lease = crypto.randomUUID();
    const run = await this.db.transaction(owner, async (c) => {
      const existing = (
        await c.query(
          "SELECT * FROM github_sync_runs WHERE owner_id=$1 AND id=$2",
          [owner, id],
        )
      ).rows[0];
      if (!existing) throw new GithubError("github_run_inactive");
      if (
        ["completed", "partial", "failed", "cancelled"].includes(
          existing.status,
        )
      )
        return null;
      const r = await this.db.activeRun(c, owner, id);
      if (
        new Date(r.available_at).getTime() > Date.now() ||
        (r.lease_token && new Date(r.lease_expires_at).getTime() > Date.now())
      )
        return null;
      await c.query(
        "UPDATE github_sync_runs SET status='running',lease_token=$3,lease_expires_at=now()+interval '90 seconds' WHERE owner_id=$1 AND id=$2",
        [owner, id, lease],
      );
      return r;
    });
    if (!run) return this.status(owner, id);
    let cp: Checkpoint = run.checkpoint;
    let calls = run.calls,
      entries = run.entries,
      imported = run.imported,
      bytes = run.bytes;
    const retireChanged = async (
      changes: Array<{ path: string; sha: string }>,
    ) => {
      if (!changes.length) return;
      await this.db.transaction(owner, async (c) => {
        await this.db.activeRun(c, owner, id);
        // Lock the run row under the live lease for the duration of this transaction.
        if (
          !(
            await c.query(
              "SELECT 1 FROM github_sync_runs WHERE owner_id=$1 AND id=$2 AND lease_token=$3 AND lease_expires_at>now() FOR UPDATE",
              [owner, id, lease],
            )
          ).rowCount
        )
          throw new GithubError("github_lease");
        await c.query(
          `UPDATE github_documents d SET current_observation_id=NULL WHERE d.owner_id=$1 AND d.repository_id=$2 AND EXISTS(SELECT 1 FROM jsonb_to_recordset($3::jsonb) AS changed(path text,sha text) JOIN github_observations o ON o.owner_id=d.owner_id AND o.id=d.current_observation_id WHERE changed.path=d.path AND o.blob_sha<>changed.sha)`,
          [owner, run.repository_id, JSON.stringify(changes)],
        );
      });
    };
    const reserve = async (n = 1) => {
      if (calls + n > githubLimits.calls)
        throw new GithubError("github_call_budget");
      await this.db.transaction(owner, async (c) => {
        await this.db.activeRun(c, owner, id);
        const q = await c.query(
          "UPDATE github_sync_runs SET calls=calls+$4 WHERE owner_id=$1 AND id=$2 AND lease_token=$3 AND lease_expires_at>now() RETURNING calls",
          [owner, id, lease, n],
        );
        if (!q.rowCount) throw new GithubError("github_lease");
        calls = q.rows[0].calls;
      });
    };
    const persist = async (
      status = "running",
      error: string | null = null,
      delay = 0,
      keepLease = false,
    ) =>
      this.db.transaction(owner, async (c) => {
        const current = await this.db.activeRun(c, owner, id);
        if (
          current.lease_token !== lease ||
          new Date(current.lease_expires_at).getTime() <= Date.now()
        )
          throw new GithubError("github_lease");
        // Unseen paths were deleted upstream. Valid once the whole listing finished, including partial runs
        // (size/sensitive/document_budget skips); skipped-but-listed paths remain in `seen`, so they are not retired.
        if (
          (status === "completed" || status === "partial") &&
          cp.listingComplete
        )
          await c.query(
            "UPDATE github_documents SET current_observation_id=NULL WHERE owner_id=$1 AND repository_id=$2 AND NOT(path=ANY($3::text[]))",
            [owner, run.repository_id, cp.seen],
          );
        const updated = await c.query(
          "UPDATE github_sync_runs SET checkpoint=$4,entries=$5,imported=$6,bytes=$7,status=$8,error_code=$9,available_at=now()+$10*interval '1 second',lease_token=CASE WHEN $11::boolean THEN lease_token ELSE NULL END,lease_expires_at=CASE WHEN $11::boolean THEN now()+interval '90 seconds' ELSE NULL END WHERE owner_id=$1 AND id=$2 AND lease_token=$3",
          [
            owner,
            id,
            lease,
            JSON.stringify(cp),
            entries,
            imported,
            bytes,
            status,
            error,
            delay,
            keepLease,
          ],
        );
        if (!updated.rowCount) throw new GithubError("github_lease");
      });
    try {
      // Installation validation and token mint cost 2 persisted calls, charged only when a token is actually minted.
      const client = await this.client(
        run.installation_id,
        run.repository_id,
        run.account_id,
        () => reserve(2),
      );
      const get = async (path: string, max?: number) => {
        await reserve();
        return client.get(path, max);
      };
      cp.skipped ??= [];
      cp.files ??= [];
      cp.seen ??= [];
      // One invocation runs several one-request steps with the single client minted above, bounded by wall clock
      // and step count (and, as ever, the persisted call/entry/byte budgets). The checkpoint is persisted after
      // every step, so a cut-off request loses nothing; the lease is kept until the last step.
      const deadline = Date.now() + 10000;
      for (let step = 0; ; step++) {
        if (!cp.commit) {
          const head = await get(
            `/repositories/${run.repository_id}/commits/${encodeURIComponent(run.default_branch)}`,
            262144,
          );
          if (!sha(head.sha) || !sha(head.commit?.tree?.sha))
            throw new GithubError("github_revision");
          cp.commit = head.sha;
          cp.queue = [{ sha: head.commit.tree.sha, prefix: "" }];
        }
        // One tree or one file per request keeps edge execution and retries small and observable.
        if (!cp.listingComplete) {
          const next = cp.queue?.[0];
          if (next) {
            const tree = await get(
              `/repositories/${run.repository_id}/git/trees/${next.sha}`,
            );
            if (!Array.isArray(tree.tree) || tree.truncated)
              throw new GithubError("github_incomplete_tree");
            if (entries + tree.tree.length > githubLimits.entries)
              throw new GithubError("github_entry_budget");
            entries += tree.tree.length;
            cp.queue!.shift();
            const skippedChanges: Array<{ path: string; sha: string }> = [];
            for (const item of tree.tree) {
              if (
                typeof item.path !== "string" ||
                item.path.includes("/") ||
                item.path === "." ||
                item.path === ".." ||
                !sha(item.sha)
              )
                continue;
              const path = next.prefix + item.path;
              if (path.length > 500) continue;
              if (item.type === "tree" && item.mode === "040000") {
                if (selectGithubFile(path + "/README.md", 0))
                  cp.queue!.push({ sha: item.sha, prefix: path + "/" });
              } else if (
                item.type === "blob" &&
                ["100644", "100755"].includes(item.mode)
              ) {
                const safe = selectGithubFile(path, 0);
                if (!safe) continue;
                cp.seen.push(path);
                const selection = selectGithubFile(path, item.size);
                if (selection)
                  cp.files.push({
                    path,
                    sha: item.sha,
                    size: item.size,
                    ...selection,
                  });
                else if (selectGithubFile(path, 0)) {
                  cp.skipped.push({ path, reason: "file_size_limit" });
                  cp.partial = true;
                  skippedChanges.push({ path, sha: item.sha });
                }
              }
            }
            await retireChanged(skippedChanges);
          }
          if (!cp.queue?.length) {
            cp.listingComplete = true;
            cp.files.sort(
              (a, b) => a.priority - b.priority || a.path.localeCompare(b.path),
            );
            if (cp.files.length > githubLimits.files) {
              cp.partial = true;
              const cut = cp.files.slice(githubLimits.files);
              for (const f of cut)
                cp.skipped.push({ path: f.path, reason: "document_budget" });
              cp.files = cp.files.slice(0, githubLimits.files);
              // A cut file that changed upstream must not keep serving its old version as current.
              await retireChanged(
                cut.map((f) => ({ path: f.path, sha: f.sha })),
              );
            }
            cp.index = 0;
          }
        } else if ((cp.index ?? 0) < cp.files.length) {
          const file = cp.files[cp.index ?? 0];
          if (imported >= githubLimits.files)
            throw new GithubError("github_document_budget");
          try {
            const blob = await get(
              `/repositories/${run.repository_id}/git/blobs/${file.sha}`,
              50000,
            );
            if (blob.encoding !== "base64")
              throw new GithubError("github_content");
            const text = githubText(blob.content);
            const size = new TextEncoder().encode(text).length;
            if (bytes + size > githubLimits.bytes)
              throw new GithubError("github_byte_budget");
            await this.db.importDocument(
              owner,
              id,
              {
                path: file.path,
                type: file.type,
                commitSha: cp.commit!,
                blobSha: file.sha,
                text,
              },
              processingVersion,
              lease,
            );
            bytes += size;
            imported++;
          } catch (e) {
            if (
              (e instanceof GithubError &&
                [
                  "github_file_limit",
                  "github_binary",
                  "github_sensitive_content",
                  "github_content",
                ].includes(e.message)) ||
              (e instanceof Error && e.message === "github_document_deleted")
            ) {
              cp.skipped.push({
                path: file.path,
                reason: (e as Error).message,
              });
              cp.partial = true;
              await retireChanged([{ path: file.path, sha: file.sha }]);
            } else throw e;
          }
          cp.index = (cp.index ?? 0) + 1;
        }
        const done = cp.listingComplete && (cp.index ?? 0) >= cp.files.length;
        if (done) {
          await persist(cp.partial ? "partial" : "completed");
          break;
        }
        if (step + 1 >= 60 || Date.now() >= deadline) {
          await persist("pending");
          break;
        }
        await persist("running", null, 0, true);
      }
    } catch (e) {
      const error = e instanceof GithubError ? e.message : "github_sync_failed";
      const status = e instanceof GithubError ? e.status : 0;
      const retry =
        error === "github_rate_limit" ||
        status >= 500 ||
        e instanceof TypeError ||
        e instanceof DOMException;
      const attempts = run.attempts + 1;
      await this.db.pool.query(
        "UPDATE github_sync_runs SET attempts=attempts+1 WHERE owner_id=$1 AND id=$2 AND lease_token=$3",
        [owner, id, lease],
      );
      try {
        await persist(
          retry && (error === "github_rate_limit" || attempts < 3)
            ? "waiting"
            : "failed",
          error,
          error === "github_rate_limit"
            ? (e as GithubError).retryAfter
            : Math.min(60, 5 * 2 ** attempts),
        );
      } catch {
        throw new GithubError("github_run_inactive");
      }
    }
    return this.status(owner, id);
  }
}
export function githubSettings(
  env: Record<string, unknown>,
  origin: string,
): GithubSettings | null {
  if (env.GITHUB_MODE !== "app") return null;
  for (const key of [
    "GITHUB_APP_ID",
    "GITHUB_CLIENT_ID",
    "GITHUB_CLIENT_SECRET",
    "GITHUB_PRIVATE_KEY",
    "GITHUB_APP_SLUG",
  ])
    if (typeof env[key] !== "string" || !env[key])
      throw new Error("github_configuration");
  if (
    !/^\d+$/.test(String(env.GITHUB_APP_ID)) ||
    !/^[\w-]+$/.test(String(env.GITHUB_APP_SLUG))
  )
    throw new Error("github_configuration");
  return {
    mode: "app",
    approved: env.GITHUB_IMPORT_APPROVED === "true",
    appId: String(env.GITHUB_APP_ID),
    clientId: String(env.GITHUB_CLIENT_ID),
    clientSecret: String(env.GITHUB_CLIENT_SECRET),
    privateKey: String(env.GITHUB_PRIVATE_KEY),
    slug: String(env.GITHUB_APP_SLUG),
    origin,
  };
}
