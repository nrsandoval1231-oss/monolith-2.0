/**
 * Run a dataset through the real application path (repositories, note index and HTTP recall) with the
 * environment-configured model, on a disposable loopback *_test database. Never prints note text.
 *
 *   TEST_DATABASE_URL=... npx tsx --env-file=.env tests/recall-benchmark/completion-run.mjs \
 *     --notes corpus.jsonl --questions questions.jsonl --output out.json [--parallel 2] [--extract]
 */
import { createHash, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { basename } from "node:path";
import { parseArgs } from "node:util";
import { serve } from "@hono/node-server";
import pg from "pg";
import { parseConfig } from "@monolith/config";
import { configuration, NOTE_ANSWER_PROMPT } from "@monolith/memory";
import { CaptureRepository } from "../../packages/db/src/captures.ts";
import { LifecycleRepository } from "../../packages/db/src/lifecycle.ts";
import { migrate } from "../../packages/db/src/migrate.ts";
import { NoteIndex } from "../../packages/db/src/note-index.ts";
import { createApp } from "../../apps/api/src/app.ts";
import { createIntelligence } from "../../apps/api/src/intelligence.ts";

const { values: options } = parseArgs({
  options: {
    notes: { type: "string" },
    questions: { type: "string" },
    output: { type: "string" },
    parallel: { type: "string", default: "2" },
    extract: { type: "boolean", default: false },
  },
});
if (!options.notes || !options.questions || !options.output)
  throw new Error(
    "Supply --notes --questions --output [--parallel 2] [--extract]",
  );
// Judgment keys must never reach a run.
for (const path of [options.notes, options.questions])
  if (/key/iu.test(basename(path)))
    throw new Error("Refusing to read an answer key file");
const parallel = Number(options.parallel);
if (!Number.isInteger(parallel) || parallel < 1 || parallel > 8)
  throw new Error("--parallel must be 1 to 8");
const database = new URL(process.env.TEST_DATABASE_URL ?? "");
if (
  !["postgres:", "postgresql:"].includes(database.protocol) ||
  !["127.0.0.1", "localhost", "[::1]"].includes(database.hostname) ||
  !/^\/[a-z][a-z0-9_]*_test$/u.test(database.pathname) ||
  database.search ||
  database.hash
)
  throw new Error("Use a disposable loopback PostgreSQL *_test database");

const sha256 = (value) => createHash("sha256").update(value).digest("hex");
async function readJsonl(path) {
  const bytes = await readFile(path);
  const rows = bytes
    .toString("utf8")
    .split(/\r?\n/u)
    .filter((line) => line.trim())
    .map((line) => JSON.parse(line));
  if (new Set(rows.map((row) => row.id)).size !== rows.length)
    throw new Error("Duplicate benchmark record id");
  return { rows, sha256: sha256(bytes) };
}
const notes = await readJsonl(options.notes);
const questions = await readJsonl(options.questions);
const config = configuration(process.env);
if (!config) throw new Error("Configure a model in the environment");

const owner = `benchmark-${randomUUID()}`;
const pool = new pg.Pool({ connectionString: database.toString(), max: 8 });
let server;
let peakRss = 0;
const sample = () => {
  peakRss = Math.max(peakRss, process.memoryUsage().rss);
};
const sampler = setInterval(sample, 250);
try {
  await migrate(pool);
  const intelligence = createIntelligence(pool, process.env);
  const processingVersion = options.extract
    ? intelligence.model.version
    : undefined;
  const captures = new CaptureRepository(pool, { processingVersion });
  const lifecycle = new LifecycleRepository(pool, { processingVersion });
  const started = performance.now();
  const noteIds = new Map();
  const captureIds = new Map();
  for (const note of notes.rows) {
    const body = note.title?.trim()
      ? `${note.title.trim()}\n\n${note.body}`
      : note.body;
    const capturedAt = note.capturedAt ?? "2027-01-01T12:00:00.000Z";
    const { capture } = await captures.create(owner, {
      originalText: body,
      capturedAt,
      idempotencyKey: randomUUID(),
    });
    noteIds.set(capture.id, note.id);
    captureIds.set(note.id, capture.id);
    let version = 0;
    for (const edit of note.edits ?? [])
      await captures.revise(owner, capture.id, {
        text: edit.body,
        expectedVersion: version++,
        operationId: randomUUID(),
      });
  }
  if (options.extract)
    while (await intelligence.processing.runBatch(owner, 2)) sample();
  if (intelligence.model.answerFromNotes) {
    const index = new NoteIndex(pool, intelligence.model);
    while (await index.indexPending(owner, 50)) sample();
    const {
      rows: [{ missing }],
    } = await pool.query(
      `SELECT count(*)::int AS missing FROM captures c WHERE c.owner_id=$1 AND NOT EXISTS(
         SELECT 1 FROM note_passages p WHERE p.owner_id=c.owner_id AND p.capture_id=c.id AND p.note_version=c.note_version)`,
      [owner],
    );
    if (missing) throw new Error(`Indexing incomplete for ${missing} notes`);
  }
  for (const note of notes.rows)
    if (note.deleted) await lifecycle.delete(owner, captureIds.get(note.id));
  const ingestionSeconds = (performance.now() - started) / 1000;

  const origin = "http://localhost:5173";
  const app = createApp(
    captures,
    parseConfig({
      NODE_ENV: "development",
      AUTH_MODE: "development",
      DEV_USER_ID: owner,
      APP_ORIGIN: origin,
      DATABASE_URL: database.toString(),
    }),
    undefined,
    intelligence,
  );
  const port = await new Promise((resolve) => {
    server = serve(
      { fetch: app.fetch, port: 0, hostname: "127.0.0.1" },
      (info) => resolve(info.port),
    );
  });
  const results = new Array(questions.rows.length);
  let next = 0;
  async function worker() {
    while (next < questions.rows.length) {
      const at = next++;
      const { id, question, context } = questions.rows[at];
      const asked = performance.now();
      const response = await fetch(`http://127.0.0.1:${port}/api/recall`, {
        method: "POST",
        headers: { Origin: origin, "Content-Type": "application/json" },
        body: JSON.stringify({ question, ...(context ? { context } : {}) }),
      });
      const body = await response.json();
      const latencyMs = Math.round(performance.now() - asked);
      results[at] = response.ok
        ? {
            id,
            question,
            answer: body.answer,
            parts: body.parts ?? [],
            passages: (body.directPassages ?? []).map((p) => ({
              noteId: noteIds.get(p.captureId),
              quote: p.quote,
            })),
            disposition: body.disposition ?? null,
            answerSource: body.answerSource ?? null,
            uncertainties: body.uncertainties,
            latencyMs,
          }
        : { id, question, error: response.status, latencyMs };
      sample();
    }
  }
  await Promise.all(Array.from({ length: parallel }, worker));

  const tableBytes = {};
  for (const table of [
    "captures",
    "note_revisions",
    "note_passages",
    "memories",
    "memory_embeddings",
  ])
    tableBytes[table] = Number(
      (await pool.query("SELECT pg_total_relation_size($1) AS n", [table]))
        .rows[0].n,
    );
  const latencies = results.map((r) => r.latencyMs).sort((a, b) => a - b);
  const percentile = (p) =>
    latencies[Math.max(0, Math.ceil((p / 100) * latencies.length) - 1)];
  const git = (...args) =>
    execFileSync("git", args, { encoding: "utf8" }).trim();
  const receipt = {
    gitSha: git("rev-parse", "HEAD"),
    dirty: Boolean(git("status", "--porcelain")),
    sha256: {
      notes: notes.sha256,
      questions: questions.sha256,
      prompt: sha256(NOTE_ANSWER_PROMPT),
    },
    models: {
      mode: config.mode,
      extraction: config.model ?? null,
      answer: config.answerModel ?? null,
      embedding: config.embeddingModel ?? null,
    },
    noteAnswers: Boolean(intelligence.model.answerFromNotes),
    extracted: options.extract,
    notes: notes.rows.length,
    questions: results.length,
    errors: results.filter((r) => r.error).length,
    ingestionSeconds: Number(ingestionSeconds.toFixed(2)),
    latencyMs: { p50: percentile(50), p95: percentile(95) },
    peakRssBytes: peakRss,
    tableBytes,
  };
  await writeFile(
    options.output,
    JSON.stringify({ receipt, results }, null, 2) + "\n",
  );
  console.log(JSON.stringify(receipt));
} finally {
  clearInterval(sampler);
  server?.close();
  await pool.query("DELETE FROM users WHERE id=$1", [owner]).catch(() => {
    console.error("benchmark_cleanup_failed");
  });
  await pool.end();
}
