/**
 * Run a dataset through the real application path (repositories, note index and HTTP recall) with the
 * environment-configured model, on a disposable loopback *_test database. Never prints note text.
 *
 *   TEST_DATABASE_URL=... npx tsx --env-file=.env tests/recall-benchmark/completion-run.mjs \
 *     --notes corpus.jsonl --questions questions.jsonl --output out.json [--concurrency 2] [--extract] [--time-zone America/Chicago]
 *
 * An edit may carry `editedAt`, the time its text was saved; without it the note's capturedAt plus one
 * day is assumed. The receipt says how many edits were dated each way.
 *
 * The output is rewritten after every question; running again with the same notes, questions, prompts
 * and models keeps the answered ones and asks only the rest.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { createHash, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFile, rename, writeFile } from "node:fs/promises";
import { basename } from "node:path";
import { parseArgs } from "node:util";
import { serve } from "@hono/node-server";
import pg from "pg";
import { parseConfig } from "@monolith/config";
import {
  CLAIM_CHECK_PROMPT,
  configuration,
  judgeNoteAnswer,
  NOTE_ANSWER_PROMPT,
  NOTE_SCAN_PROMPT,
  NOTE_SELECTION_PROMPT,
  SEARCH_PLAN_PROMPT,
} from "@monolith/memory";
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
    concurrency: { type: "string", default: "2" },
    extract: { type: "boolean", default: false },
    // The zone the dataset's owner lives in, as the browser would send it.
    "time-zone": { type: "string", default: "UTC" },
  },
});
if (!options.notes || !options.questions || !options.output)
  throw new Error(
    "Supply --notes --questions --output [--concurrency 2] [--extract]",
  );
// Judgment keys must never reach a run.
for (const path of [options.notes, options.questions])
  if (/key/iu.test(basename(path)))
    throw new Error("Refusing to read an answer key file");
const concurrency = Number(options.concurrency);
if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 8)
  throw new Error("--concurrency must be 1 to 8");
const database = new URL(process.env.TEST_DATABASE_URL ?? "");
if (
  // Never the port a personal database server usually listens on.
  ["", "5432"].includes(database.port) ||
  !["postgres:", "postgresql:"].includes(database.protocol) ||
  !["127.0.0.1", "localhost", "[::1]"].includes(database.hostname) ||
  !/^\/[a-z][a-z0-9_]*_test$/u.test(database.pathname) ||
  database.search ||
  database.hash
)
  throw new Error("Use a disposable loopback PostgreSQL *_test database");

// The code that ran is the code there when the run started, not whatever is there when it ends.
const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const code = {
  gitSha: git("rev-parse", "HEAD"),
  dirty: Boolean(git("status", "--porcelain")),
};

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

const hashes = {
  notes: notes.sha256,
  questions: questions.sha256,
  prompt: sha256(NOTE_ANSWER_PROMPT),
  planPrompt: sha256(SEARCH_PLAN_PROMPT),
  selectionPrompt: sha256(NOTE_SELECTION_PROMPT),
  checkPrompt: sha256(CLAIM_CHECK_PROMPT),
  scanPrompt: sha256(NOTE_SCAN_PROMPT),
};
const models = {
  mode: config.mode,
  extraction: config.model ?? null,
  answer: config.answerModel ?? null,
  embedding: config.embeddingModel ?? null,
};
// Answers already recorded for exactly this input are kept; errors are asked again.
const done = new Map();
const previous = await readFile(options.output, "utf8").catch(() => null);
if (previous) {
  const { receipt, results } = JSON.parse(previous);
  if (
    JSON.stringify([receipt.sha256, receipt.models]) !==
    JSON.stringify([hashes, models])
  )
    throw new Error("--output holds a different run; choose another file");
  for (const result of results)
    if (result && !result.error) done.set(result.id, result);
}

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
  // Edits are dated by the dataset, never by today, so relative words in them resolve as written.
  const editDates = { fromDataset: 0, assumedDayAfterCapture: 0 };
  const dated = [];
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
    for (const edit of note.edits ?? []) {
      await captures.revise(owner, capture.id, {
        text: edit.body,
        expectedVersion: version++,
        operationId: randomUUID(),
      });
      editDates[edit.editedAt ? "fromDataset" : "assumedDayAfterCapture"]++;
      const savedAt = edit.editedAt
        ? new Date(edit.editedAt)
        : new Date(Date.parse(capturedAt) + 86_400_000);
      if (Number.isNaN(savedAt.getTime())) throw new Error("Invalid editedAt");
      dated.push([capture.id, version, savedAt]);
    }
  }
  if (dated.length) {
    // Revisions are immutable in the product; this is the disposable database, inside one transaction.
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        "ALTER TABLE note_revisions DISABLE TRIGGER note_revisions_immutable",
      );
      for (const [capture, version, savedAt] of dated) {
        await client.query(
          "UPDATE note_revisions SET created_at=$4 WHERE owner_id=$1 AND capture_id=$2 AND version=$3",
          [owner, capture, version, savedAt],
        );
        await client.query(
          "UPDATE captures SET edited_at=$4 WHERE owner_id=$1 AND id=$2 AND note_version=$3",
          [owner, capture, version, savedAt],
        );
      }
      await client.query(
        "ALTER TABLE note_revisions ENABLE TRIGGER note_revisions_immutable",
      );
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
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

  // Observe what each request retrieved and spent without giving the product a benchmark path.
  const asking = new AsyncLocalStorage();
  const flat = (text) => text.replace(/\s+/gu, " ");
  const sourceOf = (line) =>
    notes.rows.find((note) =>
      [note.body, note.title, ...(note.edits ?? []).map((e) => e.body)].some(
        (text) => text && flat(`${note.title ?? ""} ${text}`).includes(line),
      ),
    )?.id;
  const observed = new Map();
  const model = intelligence.model;
  for (const operation of [
    "embed",
    "planSearch",
    "selectNotes",
    "scanNotes",
    "answerFromNotes",
    "checkClaim",
  ]) {
    const call = model[operation]?.bind(model);
    if (!call) continue;
    model[operation] = async (...args) => {
      const seen = asking.getStore();
      const count = (usage) => {
        if (!seen || !usage) return;
        seen.calls[operation] = (seen.calls[operation] ?? 0) + 1;
        for (const key of Object.keys(seen.usage))
          seen.usage[key] += usage[key] ?? 0;
      };
      try {
        const result = await call(...args);
        count(result.usage);
        if (seen && operation === "scanNotes") {
          // The second look: how many one-line notes it read and which it named.
          seen.secondLook ??= { scanned: 0, picked: [] };
          seen.secondLook.scanned += args[1].notes.length;
          for (const n of result.output?.notes ?? []) {
            const line = args[1].notes[n - 1]?.text;
            if (line)
              seen.secondLook.picked.push(
                sourceOf(line.replace(/^(?:\([^)]*\) )+/u, "").slice(0, 40)),
              );
          }
        }
        if (seen && operation === "checkClaim")
          seen.passes.at(-1).checks.set(args[1].claim, result.p);
        // What the model wrote before any check, so a dropped claim can be examined.
        if (seen && operation === "answerFromNotes")
          seen.passes.push({
            reply: [result.output, args[1]],
            second: Boolean(seen.secondLook),
            checks: new Map(),
          });
        return result;
      } catch (error) {
        count(error.usage);
        throw error;
      }
    };
  }
  const noteRecall = intelligence.noteRecall;
  if (noteRecall) {
    const recall = noteRecall.recall.bind(noteRecall);
    noteRecall.recall = (who, question, context, signal, timeZone) => {
      const seen = {
        passes: [],
        retrieved: [],
        calls: {},
        usage: {
          inputTokens: 0,
          outputTokens: 0,
          reasoningTokens: 0,
          embeddingTokens: 0,
        },
      };
      observed.set(JSON.stringify([question, context ?? ""]), seen);
      return asking.run(seen, async () => {
        let response;
        try {
          response = await recall(who, question, context, signal, timeZone);
          return response;
        } finally {
          record(seen, response);
        }
      });
    };
  }
  /** The notes one reply was written from, and each claim's outcome as the product works it out. */
  function judgedPass({ reply, checks, second }) {
    const [output, input] = reply;
    const lines = new Map(
      input.notes.flatMap((n) => n.lines.map((l) => [l.n, l.text])),
    );
    const written = {
      ...output,
      claims: (output?.claims ?? []).map((claim) => ({
        ...claim,
        cited: (claim.cites ?? []).map((n) => lines.get(n) ?? null),
      })),
    };
    let released = null;
    try {
      // A dataset has no rejected statements, the one thing the product also has.
      const judged = judgeNoteAnswer(...reply);
      const settled = judged.settle(
        judged.claims.map((claim) => checks.get(claim.text) ?? null),
      );
      written.verdicts = settled.verdicts;
      released = settled.claims.map((claim) => claim.text).join("\n");
    } catch {
      written.verdicts = null;
    }
    const retrieved = [
      ...new Set(input.notes.map((n) => sourceOf(flat(n.lines[0].text)))),
    ];
    return { written, released, retrieved, second };
  }
  /** Keeps the reply the answer came from and, after a second look, what each pass read. */
  function record(seen, response) {
    const passes = seen.passes.map(judgedPass);
    delete seen.passes;
    const shown = (response?.parts ?? []).map((part) => part.text).join("\n");
    const final =
      passes.findLast((pass) => shown && pass.released === shown) ??
      passes.findLast((pass) => !pass.second);
    if (!final) return;
    seen.written = final.written;
    seen.retrieved = final.retrieved;
    if (seen.secondLook) {
      seen.secondLook.firstRetrieved = passes.find((p) => !p.second)?.retrieved;
      seen.secondLook.secondRetrieved = passes.find((p) => p.second)?.retrieved;
    }
  }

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
  const results = questions.rows.map((row) => done.get(row.id) ?? null);
  const receipt = {
    sha256: hashes,
    models,
    noteAnswers: Boolean(model.answerFromNotes),
    claimCheck: Boolean(model.checkClaim),
    ...code,
    extracted: options.extract,
    notes: notes.rows.length,
    editDates,
    timeZone: options["time-zone"],
    resumed: done.size,
  };
  let writing = Promise.resolve();
  const save = () =>
    (writing = writing.then(async () => {
      const partial = `${options.output}.partial`;
      await writeFile(
        partial,
        JSON.stringify({ receipt, results: results.filter(Boolean) }, null, 2) +
          "\n",
      );
      await rename(partial, options.output);
    }));
  let next = 0;
  async function worker() {
    while (next < questions.rows.length) {
      const at = next++;
      if (results[at]) continue;
      const { id, question } = questions.rows[at];
      // The question's context is the previous question of the conversation.
      const context = [questions.rows[at].context ?? []]
        .flat()
        .join(" ")
        .trim()
        .slice(0, 350);
      const asked = performance.now();
      const response = await fetch(`http://127.0.0.1:${port}/api/recall`, {
        method: "POST",
        headers: { Origin: origin, "Content-Type": "application/json" },
        body: JSON.stringify({
          question,
          ...(context ? { context } : {}),
          timeZone: options["time-zone"],
        }),
      });
      const body = await response.json();
      const latencyMs = Math.round(performance.now() - asked);
      const seen =
        observed.get(JSON.stringify([question.trim(), context])) ?? {};
      const passages = (body.directPassages ?? []).map((p) => ({
        noteId: noteIds.get(p.captureId),
        quote: p.quote,
      }));
      results[at] = response.ok
        ? {
            id,
            question,
            answer: body.answer,
            parts: (body.parts ?? []).map((part) => ({
              ...part,
              quotes: (part.passages ?? []).map((n) => passages[n - 1]),
            })),
            passages,
            disposition: body.disposition ?? null,
            answerSource: body.answerSource ?? null,
            uncertainties: body.uncertainties,
            latencyMs,
            ...seen,
          }
        : { id, question, error: response.status, latencyMs, ...seen };
      await save();
      sample();
    }
  }
  await Promise.all(Array.from({ length: concurrency }, worker));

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
  Object.assign(receipt, {
    questions: results.length,
    errors: results.filter((r) => r.error).length,
    ingestionSeconds: Number(ingestionSeconds.toFixed(2)),
    latencyMs: { p50: percentile(50), p95: percentile(95) },
    // Everything this run spent, indexing included.
    usage: (
      await pool.query(
        "SELECT operation,count(*)::int AS calls,coalesce(sum(input_tokens),0)::int AS input,coalesce(sum(output_tokens),0)::int AS output,coalesce(sum(embedding_tokens),0)::int AS embedding,count(*) FILTER (WHERE status<>'completed')::int AS failed FROM model_usage WHERE owner_id=$1 GROUP BY operation ORDER BY operation",
        [owner],
      )
    ).rows,
    peakRssBytes: peakRss,
    tableBytes,
  });
  await save();
  console.log(JSON.stringify(receipt));
} finally {
  clearInterval(sampler);
  server?.close();
  await pool.query("DELETE FROM users WHERE id=$1", [owner]).catch(() => {
    console.error("benchmark_cleanup_failed");
  });
  await pool.end();
}
