// Gate 1 soak: every cycle creates one SYNTHETIC note on staging, waits for scheduled processing, opens its
// sources repeatedly, asks one recall question, then deletes it. Writes content-free JSONL only (route shape,
// status, milliseconds, counts); never note text, tokens or identifiers. Reads the Access token from the
// cloudflared cache each cycle, and the spend total (read-only) from BACKUP_DATABASE_URL if available.
//
//   node infra/soak/soak.mjs            (SOAK_HOURS=48, SOAK_CYCLE_MIN=15, SOAK_OUT=<dir>)
import { execFileSync } from "node:child_process";
import { appendFileSync, mkdirSync, existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const O = "https://monolith.sabrathena.com";
const hours = Number(process.env.SOAK_HOURS ?? 48);
const cycleMs = Number(process.env.SOAK_CYCLE_MIN ?? 15) * 60_000;
const outDir = process.env.SOAK_OUT ?? join(homedir(), "MonolithSoak");
mkdirSync(outDir, { recursive: true });
const log = join(outDir, "soak.jsonl");
const startedAt = Date.now();
const write = (o) =>
  appendFileSync(
    log,
    JSON.stringify({ at: new Date().toISOString(), ...o }) + "\n",
  );

const token = () => {
  try {
    return execFileSync("cloudflared", ["access", "token", "-app=" + O], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return "";
  }
};
async function call(path, init = {}) {
  const t = token(); // fetched before the clock starts: only the request itself is timed
  const t0 = Date.now();
  try {
    const r = await fetch(O + path, {
      ...init,
      headers: {
        "Cf-Access-Token": t,
        "Content-Type": "application/json",
        Origin: O,
      },
      redirect: "manual",
      signal: AbortSignal.timeout(20_000),
    });
    const text = await r.text();
    let body = null;
    try {
      body = JSON.parse(text);
    } catch {
      /* not json (e.g. an Access redirect page) */
    }
    return { status: r.status, ms: Date.now() - t0, body };
  } catch (e) {
    return {
      status: e.name === "TimeoutError" ? -1 : -2,
      ms: Date.now() - t0,
      body: null,
    };
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const route = (p) => p.replace(/[0-9a-f-]{36}/g, ":id").split("?")[0];

async function cycle(n) {
  const tag = crypto.randomUUID().slice(0, 8);
  const created = await call("/api/captures", {
    method: "POST",
    body: JSON.stringify({
      originalText: `Synthetic soak ${tag}. I decided that project Soak${tag} uses PostgreSQL because durable evidence matters.`,
      capturedAt: new Date().toISOString(),
      idempotencyKey: crypto.randomUUID(),
    }),
  });
  write({ ev: "create", n, status: created.status, ms: created.ms });
  const id = created.body?.capture?.id;
  if (!id) return;
  // Wait for scheduled processing (cron every 5 minutes), up to 20 minutes.
  const t0 = Date.now();
  let processedMs = null;
  while (Date.now() - t0 < 20 * 60_000) {
    await sleep(15_000);
    const d = await call(`/api/captures/${id}/intelligence`);
    write({
      ev: "open",
      route: route(`/api/captures/${id}/intelligence`),
      status: d.status,
      ms: d.ms,
      phase: "wait",
    });
    const jobs = d.body?.jobs ?? [];
    if (jobs.some((j) => j.status === "failed")) {
      write({ ev: "job_failed", n });
      break;
    }
    if (jobs.some((j) => j.status === "completed")) {
      processedMs = Date.now() - t0;
      break;
    }
  }
  write({ ev: "processed", n, ms: processedMs, memories: undefined });
  // Source-opening burst: 5 rounds of the three source reads.
  for (let i = 0; i < 5; i++)
    for (const p of [
      `/api/captures/${id}`,
      `/api/captures/${id}/corrections`,
      `/api/captures/${id}/intelligence`,
    ]) {
      const r = await call(p);
      write({
        ev: "open",
        route: route(p),
        status: r.status,
        ms: r.ms,
        phase: "burst",
      });
      await sleep(1000);
    }
  const q = await call("/api/recall", {
    method: "POST",
    body: JSON.stringify({ question: `What did I decide about Soak${tag}?` }),
  });
  write({
    ev: "recall",
    n,
    status: q.status,
    ms: q.ms,
    evidence: q.body?.evidence?.length ?? null,
    missing: q.body?.missingEvidence ?? null,
    degraded: (q.body?.uncertainties ?? []).some((u) =>
      /Semantic matching was unavailable/.test(u),
    ),
  });
  const del = await call(`/api/captures/${id}`, { method: "DELETE" });
  write({ ev: "delete", n, status: del.status });
  const s = await call("/api/intelligence/status");
  write({ ev: "queue", status: s.status, queue: s.body?.queue ?? null });
}

write({ ev: "start", hours, cycleMin: cycleMs / 60_000 });
for (let n = 1; Date.now() - startedAt < hours * 3_600_000; n++) {
  const c0 = Date.now();
  try {
    await cycle(n);
  } catch (e) {
    write({
      ev: "cycle_error",
      n,
      error: e instanceof Error ? e.name : "unknown",
    });
  }
  const wait = cycleMs - (Date.now() - c0);
  if (wait > 0) await sleep(wait);
}
write({ ev: "end" });
