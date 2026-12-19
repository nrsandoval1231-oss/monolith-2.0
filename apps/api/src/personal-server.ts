import { timingSafeEqual, createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { isIP } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { serve } from "@hono/node-server";
import { Pool } from "pg";
import { Hono } from "hono";
import type { Session } from "@monolith/contracts";
import { CaptureRepository } from "@monolith/db";
import { createIntelligence } from "./intelligence";
import { createApp } from "./app";

const required = (name: string): string => {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Personal runtime requires ${name}`);
  return value;
};
const origin = required("PERSONAL_APP_ORIGIN");
const publicUrl = new URL(origin);
const publicHost = publicUrl.host;
function loopbackPort(name: string, fallback: number) {
  const value = process.env[name] ?? String(fallback);
  if (!/^\d+$/.test(value) || Number(value) < 1024 || Number(value) > 65535)
    throw new Error(`Invalid ${name}`);
  return Number(value);
}
const databasePort = loopbackPort("PERSONAL_DB_PORT", 55433);
const bindPort = loopbackPort("PERSONAL_BIND_PORT", 13002);
const expectedLogin = required("PERSONAL_TAILSCALE_LOGIN").toLowerCase();
const allowedIps = new Set(
  required("PERSONAL_TAILSCALE_DEVICE_IPS")
    .split(",")
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean),
);
const ownerSecret = required("PERSONAL_OWNER_SECRET");
if (
  publicUrl.origin !== origin ||
  publicUrl.protocol !== "https:" ||
  !publicUrl.hostname.endsWith(".ts.net")
)
  throw new Error(
    "Personal origin must be the exact HTTPS Tailscale hostname and port",
  );
if (ownerSecret.length < 32)
  throw new Error("Personal owner secret must contain at least 32 characters");
if (
  allowedIps.size < 2 ||
  allowedIps.size > 4 ||
  [...allowedIps].some((address) => !isIP(address))
)
  throw new Error(
    "Configure exactly the enrolled desktop and iPhone Tailscale IPs",
  );

const ownerDigest = createHash("sha256").update(ownerSecret).digest();
const ownerId = required("PERSONAL_OWNER_ID");
const authenticateOwner = async (request: Request): Promise<Session | null> => {
  const authorization = request.headers.get("authorization") ?? "";
  const match = /^Basic\s+([A-Za-z0-9+/=]+)$/i.exec(authorization);
  if (!match) return null;
  let decoded: string;
  try {
    decoded = Buffer.from(match[1], "base64").toString("utf8");
  } catch {
    return null;
  }
  const separator = decoded.indexOf(":");
  if (separator < 0 || decoded.slice(0, separator) !== "owner") return null;
  const submitted = createHash("sha256")
    .update(decoded.slice(separator + 1))
    .digest();
  if (!timingSafeEqual(ownerDigest, submitted)) return null;
  return { id: ownerId, mode: "access" };
};

const databaseUrl = required("PERSONAL_DATABASE_URL");
const db = new URL(databaseUrl);
if (
  !["postgres:", "postgresql:"].includes(db.protocol) ||
  db.hostname !== "127.0.0.1" ||
  db.port !== String(databasePort) ||
  db.pathname !== "/monolith_alpha_personal" ||
  db.username !== "monolith_alpha_api" ||
  db.search ||
  db.hash
)
  throw new Error(
    "Personal runtime requires the dedicated API login and personal database on the configured loopback port",
  );
const pool = new Pool({
  connectionString: databaseUrl,
  max: 5,
  connectionTimeoutMillis: 5000,
});
pool.on("error", () =>
  console.warn(
    "Personal database connection interrupted; retrying on next request.",
  ),
);
if (
  process.env.MEMORY_MODE === "remote" &&
  process.env.MODEL_MONTHLY_COST_MICROUSD !== "24000000"
)
  throw new Error("Personal remote processing requires the $24 monthly cap");
if (!["remote", "disabled"].includes(required("MEMORY_MODE")))
  throw new Error("Personal processing mode must be remote or disabled");
const intelligence = createIntelligence(pool, process.env);
const admitted = process.env.PERSONAL_ADMISSION_ENABLED === "true";
if (!admitted && intelligence.model)
  throw new Error("Personal model must be disabled until admission opens");
const api = createApp(
  new CaptureRepository(pool, {
    processingVersion: intelligence.model?.version,
  }),
  { APP_ORIGIN: origin, authenticateRequest: authenticateOwner },
  undefined,
  intelligence,
);

const webRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../web/dist",
);
const mimeTypes: Record<string, string> = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".txt": "text/plain; charset=utf-8",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
};
const gate = new Hono();
gate.use("*", async (c, next) => {
  await next();
  c.header("Cache-Control", "private, no-store");
  c.header("Strict-Transport-Security", "max-age=31536000");
  c.header("X-Content-Type-Options", "nosniff");
  c.header("Referrer-Policy", "no-referrer");
  c.header("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  c.header(
    "Content-Security-Policy",
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; upgrade-insecure-requests",
  );
});
gate.all("*", async (c) => {
  const request = c.req.raw;
  const forwardedHost = request.headers
    .get("x-forwarded-host")
    ?.trim()
    .toLowerCase();
  const forwardedProto = request.headers
    .get("x-forwarded-proto")
    ?.trim()
    .toLowerCase();
  const host = request.headers.get("host")?.toLowerCase();
  const login = request.headers.get("tailscale-user-login")?.toLowerCase();
  const forwardedFor = request.headers
    .get("x-forwarded-for")
    ?.trim()
    .toLowerCase();
  if (
    forwardedHost !== publicHost.toLowerCase() ||
    forwardedProto !== "https" ||
    host !== publicHost.toLowerCase() ||
    login !== expectedLogin ||
    !forwardedFor ||
    !allowedIps.has(forwardedFor)
  )
    return c.text("Not found", 404);
  const user = await authenticateOwner(request);
  if (!user) {
    c.header(
      "WWW-Authenticate",
      'Basic realm="Monolith Personal", charset="UTF-8"',
    );
    return c.text("Owner authentication required", 401);
  }
  if (!admitted)
    return c.text(
      "Monolith Personal is waiting for storage and recovery verification.",
      503,
    );
  const suppliedOrigin = request.headers.get("origin");
  if (
    (suppliedOrigin || !["GET", "HEAD"].includes(request.method)) &&
    suppliedOrigin !== origin
  )
    return c.text("Forbidden", 403);
  if (request.method === "OPTIONS")
    return new Response(null, {
      status: 204,
      headers: { "Cache-Control": "no-store" },
    });
  if (new URL(request.url).pathname.startsWith("/api/"))
    return api.fetch(request);
  if (!["GET", "HEAD"].includes(request.method))
    return c.text("Method not allowed", 405);
  let pathname: string;
  try {
    pathname = decodeURIComponent(new URL(request.url).pathname);
  } catch {
    return c.text("Not found", 404);
  }
  const relative = pathname === "/" ? "index.html" : pathname.slice(1);
  const filePath = path.resolve(webRoot, relative);
  if (filePath !== webRoot && !filePath.startsWith(`${webRoot}${path.sep}`))
    return c.text("Not found", 404);
  try {
    const body = await readFile(filePath);
    return new Response(request.method === "HEAD" ? null : body, {
      headers: {
        "Content-Type":
          mimeTypes[path.extname(filePath)] ?? "application/octet-stream",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    if (path.extname(relative)) return c.text("Not found", 404);
    try {
      const index = await readFile(path.join(webRoot, "index.html"));
      return new Response(index, {
        headers: {
          "Content-Type": mimeTypes[".html"],
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
        },
      });
    } catch {
      return c.text("Personal web build is unavailable", 503);
    }
  }
});

serve({ fetch: gate.fetch, port: bindPort, hostname: "127.0.0.1" }, () => {
  console.log(
    JSON.stringify({
      event: "personal_api_started",
      version: intelligence.model?.version ?? null,
      mode: intelligence.model?.mode ?? "disabled",
    }),
  );
});
