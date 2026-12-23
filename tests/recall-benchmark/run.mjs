import { createHash, randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { execFileSync, spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { parseArgs } from "node:util";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { once } from "node:events";
import pg from "pg";
import { extractSprint004 } from "./sprint-004-extraction.mjs";

const { values: options } = parseArgs({
  options: {
    ...Object.fromEntries(
      [
        "runtime",
        "notes",
        "questions",
        "model",
        "python",
        "output",
        "extractor",
      ].map((key) => [key, { type: "string" }]),
    ),
    trace: { type: "boolean" },
  },
});
const requiredOptions = [
  "runtime",
  "notes",
  "questions",
  "model",
  "python",
  "output",
];
if (requiredOptions.some((key) => !options[key]))
  throw new Error(
    "Supply --runtime --notes --questions --model --python --output [--extractor pinned|sprint004-rules]",
  );
const extractorId = options.extractor ?? "pinned";
const tracing = options.trace === true;
if (!["pinned", "sprint004-rules"].includes(extractorId))
  throw new Error("Unknown extractor; use pinned or sprint004-rules");

const runtime = resolve(options.runtime);
const revision = execFileSync("git", ["rev-parse", "HEAD"], {
  cwd: runtime,
  encoding: "utf8",
}).trim();
if (
  execFileSync("git", ["status", "--porcelain", "--untracked-files=normal"], {
    cwd: runtime,
    encoding: "utf8",
  }).trim()
)
  throw new Error("Benchmark runtime must be a clean Git checkout");
const database = new URL(process.env.TEST_DATABASE_URL ?? "");
if (
  database.protocol !== "postgresql:" ||
  database.hostname !== "127.0.0.1" ||
  !/^\/[a-z][a-z0-9_]*_test$/u.test(database.pathname) ||
  database.search ||
  database.hash
) {
  throw new Error("Use a disposable PostgreSQL *_test database on 127.0.0.1");
}

async function sha256(path) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex");
}

async function readJsonl(path, validate) {
  const bytes = await readFile(path);
  const seen = new Set();
  const records = bytes
    .toString("utf8")
    .trim()
    .split(/\r?\n/u)
    .map((line) => {
      const row = JSON.parse(line);
      if (
        !row ||
        typeof row.id !== "string" ||
        !row.id ||
        seen.has(row.id) ||
        !validate(row)
      )
        throw new Error("Invalid or duplicate benchmark record");
      seen.add(row.id);
      return row;
    });
  return { records, sha256: createHash("sha256").update(bytes).digest("hex") };
}

const { records: notes, sha256: noteHash } = await readJsonl(
  options.notes,
  (row) =>
    typeof row.title === "string" &&
    typeof row.body === "string" &&
    row.body.trim().length > 0 &&
    (row.capturedAt === undefined ||
      (typeof row.capturedAt === "string" &&
        Number.isFinite(Date.parse(row.capturedAt)))),
);
const { records: questions, sha256: questionHash } = await readJsonl(
  options.questions,
  (row) =>
    typeof row.question === "string" &&
    row.question.trim().length > 0 &&
    (row.context === undefined || typeof row.context === "string"),
);
const hashes = {
  notes: noteHash,
  questions: questionHash,
  runner: await sha256(fileURLToPath(import.meta.url)),
  sprint004Extractor: await sha256(
    fileURLToPath(new URL("./sprint-004-extraction.mjs", import.meta.url)),
  ),
  embedder: await sha256(
    fileURLToPath(new URL("./embed-local.py", import.meta.url)),
  ),
  runtimeLockfile: await sha256(join(runtime, "package-lock.json")),
  model: await sha256(join(options.model, "model.onnx")),
  tokenizer: await sha256(join(options.model, "tokenizer.json")),
};
if (
  hashes.model !==
    "b941bf19f1f1283680f449fa6a7336bb5600bdcd5f84d10ddc5cd72218a0fd21" ||
  hashes.tokenizer !==
    "be50c3628f2bf5bb5e3a7f17b1f74611b2561a3a27eeab05e5aa30f411572037"
)
  throw new Error("Unexpected offline model artifacts");

const importDb = (name) =>
  import(pathToFileURL(join(runtime, "packages/db/src", name + ".ts")).href);
const [
  { migrate },
  { CaptureRepository },
  { ProcessingRepository },
  { RecallRepository },
] = await Promise.all(
  ["migrate", "captures", "processing", "recall"].map(importDb),
);

const modelProcess = spawn(
  options.python,
  [
    fileURLToPath(new URL("./embed-local.py", import.meta.url)),
    resolve(options.model),
  ],
  {
    stdio: ["pipe", "pipe", "inherit"],
    env: { PATH: process.env.PATH ?? "", PYTHONNOUSERSITE: "1" },
  },
);
const modelExit = once(modelProcess, "exit");
const replies = createInterface({ input: modelProcess.stdout })[
  Symbol.asyncIterator
]();
const usage = {
  inputTokens: 0,
  outputTokens: 0,
  embeddingTokens: 0,
  costMicrousd: 0,
};
const calls = { extract: 0, embed: 0, embeddedTexts: 0, embeddedCodePoints: 0 };
const modelId = "benchmark-minilm-l6-v2-1110a243";
const names =
  /(?<![\p{L}\p{N}])[\p{Lu}][\p{L}\d'’.-]*(?:\s+[\p{Lu}][\p{L}\d'’.-]*){0,3}/gu;
const stopNames =
  /^(?:a|an|the|we|i|he|she|it|they|this|that|new|old|if|when|note|notes|memo|update|monday|tuesday|wednesday|thursday|friday|saturday|sunday|january|february|march|april|may|june|july|august|september|october|november|december)$/iu;
const kinds = [
  ["preference", /\b(?:prefer|preference|favo[u]?rite|would rather)\b/iu],
  [
    "decision",
    /\b(?:decided|decision|approved|cancelled|canceled|confirm(?:ed|ation)|instead of|replaces|supersedes)\b/iu,
  ],
  [
    "relationship",
    /\b(?:depends? on|requires?|blocked by|reports to|works with|independent of)\b/iu,
  ],
  ["event", /\b(?:scheduled|appointment|deadline|rescheduled|meeting|due)\b/iu],
  ["project", /\b(?:project|pilot|initiative|program|workstream)\b/iu],
];
const model = {
  mode: "fixture",
  model:
    extractorId === "pinned"
      ? "benchmark-source-extractor-v1"
      : "benchmark-sprint004-rules-v1",
  embeddingModel: modelId,
  version:
    extractorId === "pinned"
      ? "benchmark-source-v1"
      : "benchmark-sprint004-rules-v1",
  dimensions: 384,
  async embed(_owner, texts) {
    calls.embed++;
    calls.embeddedTexts += texts.length;
    calls.embeddedCodePoints += texts.reduce(
      (n, text) => n + [...text].length,
      0,
    );
    modelProcess.stdin.write(JSON.stringify(texts) + "\n");
    const reply = await replies.next();
    if (reply.done) throw new Error("Offline model closed without a response");
    return { usage, vectors: JSON.parse(reply.value) };
  },
  async extract(_owner, source) {
    const { originalText } = source;
    calls.extract++;
    if (extractorId === "sprint004-rules") return extractSprint004(source);
    const bodyOffset = originalText.indexOf("\n\n") + 2;
    const title = originalText.slice(0, bodyOffset - 2);
    const body = originalText.slice(bodyOffset);
    const fragments = /[?]|\b(?:maybe|perhaps|for now|today only)\b/iu.test(
      body,
    )
      ? (body.match(/[^.!?\n]+[.!?]?/gu) ?? [])
      : [body];
    const candidates = [];
    let offset = bodyOffset;
    for (const fragment of fragments) {
      const quote = fragment.trim();
      const start = originalText.indexOf(quote, offset);
      offset = start + quote.length;
      if (
        !quote ||
        /[?]|\b(?:maybe|perhaps|for now|today only)\b/iu.test(quote)
      )
        continue;
      const entities = [
        ...new Set(
          [...(quote.match(names) ?? []), ...(title.match(names) ?? [])]
            .map((name) => name.replace(/[.]+$/u, ""))
            .filter((name) => name.length > 1 && !stopNames.test(name)),
        ),
      ].slice(0, 12);
      const kind =
        kinds.find(([, marker]) => marker.test(quote))?.[0] ?? "fact";
      const spanStart = [...originalText.slice(0, start)].length;
      candidates.push({
        kind,
        source: "capture",
        start: spanStart,
        end: spanStart + [...quote].length,
        quote,
        subject: entities[0] ?? "",
        predicate: kind,
        value: "",
        entities,
        temporal: "current",
        attribution: "owner",
        confidence: 0.85,
        durable: true,
        rationale: /\b(?:because|due to|so that)\b/iu.test(quote),
      });
      if (candidates.length === 8) break;
    }
    return { candidates, usage };
  },
};
const pool = new pg.Pool({ connectionString: database.toString(), max: 4 });
const owner = "recall-benchmark-" + randomUUID();
const byCapture = new Map();
const rows = [];
const started = performance.now();
const cpu = process.cpuUsage();
try {
  await migrate(pool);
  const captures = new CaptureRepository(pool, {
    processingVersion: model.version,
  });
  const processor = new ProcessingRepository(
    pool,
    model,
    undefined,
    true,
    true,
  );
  const traceEvents = [];
  const recall = new RecallRepository(
    pool,
    model,
    undefined,
    tracing ? (event) => traceEvents.push(event) : undefined,
  );
  for (const note of notes) {
    const source = note.title.trim() + "\n\n" + note.body;
    const { capture } = await captures.create(owner, {
      originalText: source,
      capturedAt: note.capturedAt ?? "2027-01-01T12:00:00.000Z",
      idempotencyKey: randomUUID(),
    });
    byCapture.set(capture.id, { id: note.id, source });
  }
  for (let batch = 0; batch <= notes.length; batch++) {
    if (!(await processor.runBatch(owner, 2))) break;
  }
  const ingestionMs = performance.now() - started;
  const storage = {};
  for (const table of [
    "captures",
    "memories",
    "memory_embeddings",
    "memory_relationships",
    "note_relationships",
    "processing_jobs",
  ]) {
    const {
      rows: [row],
    } = await pool.query(
      `SELECT count(*)::int AS rows, count(DISTINCT ${table === "memories" ? "capture_id" : "id"})::int AS subjects,
              coalesce(sum(pg_column_size(t)),0)::bigint AS bytes
       FROM ${table} t WHERE owner_id=$1`,
      [owner],
    );
    storage[table] = {
      rows: row.rows,
      subjects: row.subjects,
      bytes: Number(row.bytes),
    };
  }
  const { rows: workerStates } = await pool.query(
    "SELECT status, count(*)::int AS notes FROM processing_jobs WHERE owner_id=$1 GROUP BY status ORDER BY status",
    [owner],
  );
  if (
    workerStates.length !== 1 ||
    workerStates[0].status !== "completed" ||
    workerStates[0].notes !== notes.length ||
    calls.extract !== notes.length
  )
    throw new Error("Benchmark did not process every note");
  const beforeRecall = { ...calls };
  for (const question of questions) {
    traceEvents.length = 0;
    const start = performance.now();
    const result = await recall.recall(
      owner,
      question.question,
      5,
      undefined,
      question.context,
    );
    const latency_ms = Math.round((performance.now() - start) * 100) / 100;
    const cited = new Set(
      result.parts?.flatMap(({ citations }) => citations) ?? [],
    );
    const passages = result.evidence.map((item, i) => {
      const note = byCapture.get(item.captureId);
      const original =
        note && [...note.source].slice(item.spanStart, item.spanEnd).join("");
      return {
        note_id: note?.id ?? null,
        index: i + 1,
        cited: cited.has(i + 1),
        quote: item.quote,
        start: item.spanStart,
        end: item.spanEnd,
        valid: Boolean(
          note && item.noteVersion === undefined && original === item.quote,
        ),
      };
    });
    const directIds = [
      ...new Set(
        (result.directPassages ?? []).map(
          (item) => byCapture.get(item.captureId)?.id,
        ),
      ),
    ];
    rows.push({
      id: question.id,
      answer: result.answer,
      parts: result.parts,
      evidence_ids: [
        ...new Set(
          passages.filter((item) => item.cited).map((item) => item.note_id),
        ),
      ],
      retrieved_ids: [...new Set(passages.map((item) => item.note_id))],
      direct_ids: directIds,
      evidence: passages,
      relationships: result.relationships.map(
        ({ type, grounded, status, evidence }) => ({
          type,
          grounded,
          status,
          notes: evidence.map(
            (item) => byCapture.get(item.captureId)?.id ?? null,
          ),
        }),
      ),
      invalid_citation_references: [...cited].filter(
        (index) => !passages[index - 1],
      ),
      missing_evidence: result.missingEvidence,
      ...(tracing
        ? {
            trace: traceEvents.map((event) => ({
              stage: event.stage,
              elapsedMs: event.elapsedMs,
              requestId: event.requestId,
              parentRequestId: event.parentRequestId,
              noteIds: event.captureIds.map((id) => {
                const noteId = byCapture.get(id)?.id;
                if (noteId === undefined)
                  throw new Error("Trace referenced an unmapped capture");
                return noteId;
              }),
              ...(event.counts ? { counts: event.counts } : {}),
            })),
          }
        : {}),
      abstained:
        result.missingEvidence && !result.parts?.some((part) => part.supported),
      latency_ms,
    });
  }
  const latencies = rows
    .map(({ latency_ms }) => latency_ms)
    .sort((a, b) => a - b);
  const postgres = (
    await pool.query(
      "SELECT version() AS version, (SELECT extversion FROM pg_extension WHERE extname='vector') AS vector",
    )
  ).rows[0];
  const receipt = {
    revision,
    extractor: {
      id: extractorId,
      version: model.version,
      kind:
        extractorId === "pinned"
          ? "pinned-fixture-heuristic"
          : "experimental-source-rules",
      license: "not-applicable-no-model-artifact",
    },
    hashes,
    postgres,
    node: process.version,
    notes: notes.length,
    questions: rows.length,
    ingestion_ms: Math.round(ingestionMs),
    wall_ms: Math.round(performance.now() - started),
    cpu_us: process.cpuUsage(cpu),
    process_max_rss_kib: process.resourceUsage().maxRSS,
    storage,
    worker_states: workerStates,
    ...(tracing
      ? {
          ingestion_coverage: (
            await pool.query(
              `SELECT c.id,
                 EXISTS(SELECT 1 FROM processing_jobs j WHERE j.owner_id=c.owner_id AND j.capture_id=c.id AND j.status='completed') AS processed,
                 (SELECT count(*)::int FROM memories m WHERE m.owner_id=c.owner_id AND m.capture_id=c.id) AS memories,
                 (SELECT count(*)::int FROM memory_embeddings e JOIN memories m ON (m.owner_id,m.id)=(e.owner_id,e.memory_id) WHERE m.owner_id=c.owner_id AND m.capture_id=c.id) AS embeddings
               FROM captures c WHERE c.owner_id=$1 ORDER BY c.created_at,c.id`,
              [owner],
            )
          ).rows.map((row) => ({
            note_id: byCapture.get(row.id)?.id ?? null,
            source: true,
            processed: row.processed,
            memories: row.memories,
            embeddings: row.embeddings,
          })),
        }
      : {}),
    usage,
    ingestion_calls: beforeRecall,
    recall_calls: Object.fromEntries(
      Object.entries(calls).map(([key, count]) => [
        key,
        count - beforeRecall[key],
      ]),
    ),
    latency_ms: Object.fromEntries(
      [0.5, 0.95, 0.99, 1].map((p) => [
        `p${Math.round(p * 100)}`,
        latencies[Math.ceil(p * latencies.length) - 1],
      ]),
    ),
  };
  await writeFile(
    options.output,
    rows.map((row) => JSON.stringify(row)).join("\n") + "\n",
    { flag: "wx", mode: 0o600 },
  );
  await writeFile(
    options.output + ".receipt.json",
    JSON.stringify(receipt, null, 2) + "\n",
    { flag: "wx", mode: 0o600 },
  );
  console.log(JSON.stringify(receipt));
} finally {
  modelProcess.stdin.end();
  try {
    await pool.query("DELETE FROM users WHERE id=$1", [owner]);
  } finally {
    await pool.end();
    await modelExit;
  }
}
