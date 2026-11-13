/** Deterministic read-only GitHub transport and knowledge selection. No repository instructions are executed. */
export const githubLimits = {
  files: 20,
  fileBytes: 32768,
  characters: 10000,
  bytes: 204800,
  calls: 200,
  entries: 10000,
} as const;
export type GithubDocumentType =
  | "overview"
  | "requirements"
  | "architecture"
  | "decision"
  | "plan"
  | "manifest";
export function selectGithubFile(
  path: string,
  size: number,
): { type: GithubDocumentType; priority: number } | null {
  if (
    !Number.isSafeInteger(size) ||
    size < 0 ||
    size > githubLimits.fileBytes ||
    path.length > 500 ||
    /[\\\x00-\x1f?#]/.test(path)
  )
    return null;
  const parts = path.toLowerCase().split("/");
  if (
    parts.some(
      (p) =>
        !p ||
        p === "." ||
        p === ".." ||
        /^(?:node_modules|vendor|dist|build|out|coverage|target|generated|data|datasets|\.git|\.next|\.cache|private|secrets?)$/.test(
          p,
        ) ||
        /(?:^\.|env|credential|secret|password|token|private[-_]?key|\.pem$|\.key$|lock\.)/.test(
          p,
        ),
    )
  )
    return null;
  const name = parts.at(-1)!;
  if (
    /^(?:package\.json|pyproject\.toml|cargo\.toml|go\.mod|requirements\.txt|composer\.json|gemfile|dockerfile|docker-compose\.ya?ml)$/.test(
      name,
    ) &&
    parts.length <= 3
  )
    return { type: "manifest", priority: 5 };
  if (!/\.(?:md|mdx|rst|txt)$/.test(name)) return null;
  if (/^(readme|overview)(?:[._-].*)?\.(?:md|mdx|rst|txt)$/.test(name))
    return { type: "overview", priority: 0 };
  if (
    /(?:prd|requirements?|specification|spec)(?:[._-]|$)/.test(name) ||
    parts.includes("specs")
  )
    return { type: "requirements", priority: 1 };
  if (/(?:architecture|technical[-_]design|design)(?:[._-]|$)/.test(name))
    return { type: "architecture", priority: 2 };
  if (
    parts.some((p) => /^(?:adr|adrs|decisions)$/.test(p)) ||
    /(?:adr|decision)(?:[._-]|$)/.test(name)
  )
    return { type: "decision", priority: 3 };
  if (
    /(?:roadmap|implementation|plan)(?:[._-]|$)/.test(name) ||
    parts.includes("plans")
  )
    return { type: "plan", priority: 4 };
  return null;
}
export function checkPermissions(permissions: Record<string, string>) {
  if (
    permissions.contents !== "read" ||
    Object.entries(permissions).some(
      ([key, value]) =>
        !["contents", "metadata"].includes(key) || value !== "read",
    )
  )
    throw new GithubError("github_permissions");
}
export class GithubError extends Error {
  constructor(
    code: string,
    readonly retryAfter = 0,
    readonly status = 0,
  ) {
    super(code);
    this.name = "GithubError";
  }
}
export async function boundedGithubJson(response: Response, maxBytes: number) {
  const reader = response.body?.getReader();
  if (!reader) throw new GithubError("github_response");
  let size = 0;
  const chunks: Uint8Array[] = [];
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) throw new GithubError("github_response_limit");
      chunks.push(value);
    }
  } finally {
    await reader.cancel();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    throw new GithubError("github_response");
  }
}
export class GithubClient {
  constructor(
    private readonly token: string,
    private readonly request: typeof fetch = fetch,
  ) {}
  async get(path: string, maxBytes = 1048576): Promise<any> {
    if (
      !/^\/[a-zA-Z0-9_/%?.=&-]+$/.test(path) ||
      path.startsWith("//") ||
      /(?:\.\.|%2e|[?&](?:access_)?token=)/i.test(path) ||
      path.includes("#")
    )
      throw new GithubError("github_path");
    const response = await this.request("https://api.github.com" + path, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${this.token}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "Monolith-Project-Intelligence",
      },
      redirect: "manual",
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) {
      const retry = response.headers.get("retry-after"),
        reset = response.headers.get("x-ratelimit-reset");
      if (
        response.status === 429 ||
        (response.status === 403 &&
          (retry || response.headers.get("x-ratelimit-remaining") === "0"))
      ) {
        const seconds = retry
          ? /^\d+$/.test(retry)
            ? Number(retry)
            : (Date.parse(retry) - Date.now()) / 1000
          : Number(reset) - Date.now() / 1000;
        throw new GithubError(
          "github_rate_limit",
          Math.min(
            86400,
            Math.max(1, Math.ceil(Number.isFinite(seconds) ? seconds : 60)),
          ),
          response.status,
        );
      }
      throw new GithubError("github_http", 0, response.status);
    }
    return boundedGithubJson(response, maxBytes);
  }
}
export function githubText(encoded: string) {
  if (
    typeof encoded !== "string" ||
    encoded.length > 50000 ||
    !/^[A-Za-z0-9+/=\r\n]*$/.test(encoded)
  )
    throw new GithubError("github_content");
  let raw: string;
  try {
    raw = atob(encoded.replace(/\s/g, ""));
  } catch {
    throw new GithubError("github_content");
  }
  const bytes = Uint8Array.from(raw, (c) => c.charCodeAt(0));
  if (bytes.length > githubLimits.fileBytes)
    throw new GithubError("github_file_limit");
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new GithubError("github_binary");
  }
  if (
    text.length > githubLimits.characters ||
    !text.trim() ||
    /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(text)
  )
    throw new GithubError("github_file_limit");
  // Reject obvious credentials even when their filenames look harmless. This is defense in depth, not a secret scanner guarantee.
  if (
    /-----BEGIN (?:[A-Z ]+ )?PRIVATE KEY-----|\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[A-Z0-9]{16}|sk-[A-Za-z0-9_-]{20,})/.test(
      text,
    )
  )
    throw new GithubError("github_sensitive_content");
  const assignments = text.matchAll(
    /(?:password|secret|token|api[_-]?key|authorization)["']?\s*[:=]\s*["']?([^\s"'\n,}]{6,})/gi,
  );
  for (const match of assignments)
    if (
      !/^(?:\$|<|process\.env|os\.environ|example|placeholder|changeme|your[_-])/i.test(
        match[1],
      )
    )
      throw new GithubError("github_sensitive_content");
  return text;
}
