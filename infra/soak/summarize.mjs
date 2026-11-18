// Summarize a soak log (content-free JSONL): source-open failure rate, recall latency, processing time,
// failed/quota-failed queue observations, and (read-only) AI spend since the soak started.
//   node infra/soak/summarize.mjs [path-to-soak.jsonl]
import { readFileSync, existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const file = process.argv[2] ?? join(homedir(), "MonolithSoak", "soak.jsonl");
const rows = readFileSync(file, "utf8")
  .trim()
  .split("\n")
  .map((l) => JSON.parse(l));
const pct = (a, p) =>
  a.length
    ? [...a].sort((x, y) => x - y)[
        Math.min(a.length - 1, Math.floor(a.length * p))
      ]
    : null;
const opens = rows.filter((r) => r.ev === "open");
const bad = opens.filter((r) => r.status !== 200);
const recalls = rows.filter((r) => r.ev === "recall");
const proc = rows
  .filter((r) => r.ev === "processed" && r.ms != null)
  .map((r) => r.ms);
const queues = rows.filter((r) => r.ev === "queue" && r.queue);
const start = rows.find((r) => r.ev === "start")?.at,
  end = rows.at(-1)?.at;
const summary = {
  from: start,
  to: end,
  cycles: rows.filter((r) => r.ev === "create").length,
  createFailures: rows.filter((r) => r.ev === "create" && r.status !== 201)
    .length,
  sourceOpens: opens.length,
  sourceOpenFailures: bad.length,
  sourceOpenFailureRate: opens.length
    ? +(bad.length / opens.length).toFixed(5)
    : null,
  failuresByStatus: Object.fromEntries(
    [...new Set(bad.map((r) => r.status))].map((s) => [
      s,
      bad.filter((r) => r.status === s).length,
    ]),
  ),
  openMs: {
    p50: pct(
      opens.map((r) => r.ms),
      0.5,
    ),
    p95: pct(
      opens.map((r) => r.ms),
      0.95,
    ),
    max: pct(
      opens.map((r) => r.ms),
      1,
    ),
  },
  recall: {
    n: recalls.length,
    non200: recalls.filter((r) => r.status !== 200).length,
    degraded: recalls.filter((r) => r.degraded).length,
    answeredWithEvidence: recalls.filter((r) => r.evidence > 0).length,
    ms: {
      p50: pct(
        recalls.map((r) => r.ms),
        0.5,
      ),
      p95: pct(
        recalls.map((r) => r.ms),
        0.95,
      ),
      max: pct(
        recalls.map((r) => r.ms),
        1,
      ),
    },
  },
  processingSecondsToComplete: {
    p50: pct(proc, 0.5) && Math.round(pct(proc, 0.5) / 1000),
    p95: pct(proc, 0.95) && Math.round(pct(proc, 0.95) / 1000),
    notCompleted: rows.filter((r) => r.ev === "processed" && r.ms == null)
      .length,
  },
  jobFailures: rows.filter((r) => r.ev === "job_failed").length,
  cycleErrors: rows.filter((r) => r.ev === "cycle_error").length,
  queueObservations: queues.length,
  queueFailedMax: Math.max(0, ...queues.map((r) => r.queue.failed ?? 0)),
  queueQuotaFailedMax: Math.max(
    0,
    ...queues.map((r) => r.queue.quotaFailed ?? 0),
  ),
  queueOldestWaitingSecondsMax: Math.max(
    0,
    ...queues.map((r) => r.queue.oldestWaitingSeconds ?? 0),
  ),
};
// Optional read-only spend since the soak began.
const envFile = join(homedir(), ".monolith-backup.env");
if (start && existsSync(envFile)) {
  process.loadEnvFile(envFile);
  try {
    const { default: pg } = await import("pg");
    const c = new pg.Client({
      connectionString: process.env.BACKUP_DATABASE_URL,
    });
    await c.connect();
    const r = await c.query(
      "SELECT count(*)::int calls, coalesce(sum(cost_microusd) FILTER (WHERE status='completed'),0)::bigint spent, count(*) FILTER (WHERE status='failed')::int failed FROM model_usage WHERE created_at >= $1",
      [start],
    );
    summary.aiUsage = {
      calls: r.rows[0].calls,
      failedCalls: r.rows[0].failed,
      costMicroUsd: Number(r.rows[0].spent),
      costUsd: +(Number(r.rows[0].spent) / 1e6).toFixed(4),
    };
    await c.end();
  } catch {
    summary.aiUsage = "unavailable";
  }
}
console.log(JSON.stringify(summary, null, 2));
