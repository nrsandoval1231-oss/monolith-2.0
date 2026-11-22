import { spawn, spawnSync, type ChildProcess } from "node:child_process";

/**
 * pg_dump / pg_restore, from PATH when a recent enough client is installed, otherwise from a pinned
 * pgvector/Postgres Docker image. The password travels only in the child's environment (PGPASSWORD),
 * never on a command line, and is never printed.
 */
const image = process.env.BACKUP_PG_IMAGE ?? "pgvector/pgvector:pg17";
const native = (tool: string) =>
  spawnSync(tool, ["--version"], { encoding: "utf8" }).status === 0;

export interface Target {
  host: string;
  port: string;
  user: string;
  password: string;
  database: string;
  sslmode: string | null;
}
export function parseTarget(url: string): Target {
  const u = new URL(url);
  return {
    host: u.hostname,
    port: u.port || "5432",
    user: decodeURIComponent(u.username),
    password: decodeURIComponent(u.password),
    database: decodeURIComponent(u.pathname.slice(1)),
    sslmode: u.searchParams.get("sslmode"),
  };
}
export const isLocalHost = (h: string) =>
  ["127.0.0.1", "localhost", "::1", "[::1]"].includes(h);

export function spawnPg(
  tool: "pg_dump" | "pg_restore" | "psql",
  t: Target,
  args: string[],
  stdio: ["pipe" | "ignore", "pipe", "pipe"] = ["ignore", "pipe", "pipe"],
): ChildProcess {
  const env = { ...process.env, PGPASSWORD: t.password } as NodeJS.ProcessEnv;
  if (t.sslmode) env.PGSSLMODE = t.sslmode;
  const common = ["-h", t.host, "-p", t.port, "-U", t.user];
  if (native(tool)) return spawn(tool, [...common, ...args], { env, stdio });
  // Inside Docker, the host's loopback is host.docker.internal.
  const host = isLocalHost(t.host) ? "host.docker.internal" : t.host;
  const dockerArgs = [
    "run",
    "--rm",
    "-i",
    "-e",
    "PGPASSWORD",
    ...(t.sslmode ? ["-e", "PGSSLMODE"] : []),
    image,
    tool,
    "-h",
    host,
    "-p",
    t.port,
    "-U",
    t.user,
    ...args,
  ];
  return spawn("docker", dockerArgs, { env, stdio });
}

/** Resolve with captured stderr (never stdout) when the process exits 0; otherwise reject without leaking credentials. */
export function done(child: ChildProcess, label: string): Promise<string> {
  let stderr = "";
  child.stderr?.on("data", (d) => (stderr += d));
  return new Promise((resolve, reject) => {
    child.on("error", (e) =>
      reject(new Error(`${label} could not start: ${e.message}`)),
    );
    child.on("close", (code) =>
      code === 0
        ? resolve(stderr)
        : reject(
            new Error(
              `${label} failed (exit ${code}): ${stderr.slice(0, 500)}`,
            ),
          ),
    );
  });
}
