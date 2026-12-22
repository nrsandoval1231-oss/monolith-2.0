// Offline retrieval diagnostic. The fixture extractor retains each entire note.
// Use only a disposable local test database. No provider or owner data.
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";
import { testPool, testDatabaseUrl } from "./db.ts";
import { migrate } from "../packages/db/src/migrate.ts";
import { CaptureRepository } from "../packages/db/src/captures.ts";
import { ProcessingRepository } from "../packages/db/src/processing.ts";
import { RecallRepository } from "../packages/db/src/recall.ts";
const url = new URL(testDatabaseUrl);
if (
  url.hostname !== "127.0.0.1" ||
  url.pathname !== "/alpha_test" ||
  url.search
)
  throw Error("Use disposable local alpha_test");
const corpus = JSON.parse(
  await readFile(
    new URL(
      "./evidence/launch-audit/live-acceptance-corpus.json",
      import.meta.url,
    ),
    "utf8",
  ),
);
const projects = [
  "Linden",
  "Kestrel",
  "Meadow",
  "Aspen",
  "Juniper",
  "Sparrow",
  "Cobalt",
  "Summit",
  "Flint",
  "Marsh",
];
const owners = [
  "Rae",
  "Max",
  "Lena",
  "Luis",
  "Ari",
  "Bea",
  "Ken",
  "Jo",
  "Iris",
  "Sam",
];
const notes = [...corpus.memories];
for (const [i, p] of projects.entries()) {
  const texts = [
    owners[i] + " leads " + p + " and will bring the revised plan on Friday.",
    p + " needs " + (i + 2) + " volunteers for the first weekend shift.",
    "Keep the " + p + " export on the office laptop until the archive review.",
    "The proposed " +
      p +
      " budget is $" +
      (1250 + 300 * i) +
      ". Finance has yet to confirm it.",
    "Moved the " +
      p +
      " review meeting from May " +
      (i + 1) +
      " to May " +
      (i + 12) +
      ".",
    "For " + p + ", the mobile pilot depends on a signed consent form.",
    "Before the " +
      p +
      " trial, test offline search and check the database backup.",
    "The " +
      p +
      " deployment is on hold while " +
      owners[i] +
      " finishes the training guide.",
  ];
  for (const originalText of texts)
    notes.push({
      id: "D" + notes.length,
      originalText,
      capturedAt: new Date(
        Date.UTC(2026, 9, 1 + (notes.length % 24), 13, i),
      ).toISOString(),
    });
}
if (notes.length !== 100) throw Error("Unexpected corpus size");
const pool = testPool(),
  owner = "offline-" + randomUUID();
const usage = {
  inputTokens: 0,
  outputTokens: 0,
  embeddingTokens: 0,
  costMicrousd: 0,
};
const vectorFor = (text) => {
  const vector = Array(32).fill(0);
  for (const token of text.toLocaleLowerCase("en-US").match(/[a-z0-9]+/g) ??
    []) {
    let hash = 2166136261;
    for (const char of token)
      hash = Math.imul(hash ^ char.charCodeAt(0), 16777619) >>> 0;
    const index = hash % vector.length;
    vector[index] += 1;
  }
  const norm =
    Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0)) || 1;
  return vector.map((value) => value / norm);
};
const model = {
  mode: "fixture",
  model: "offline-100-v1",
  embeddingModel: "offline-100-v1",
  version: "offline-100-v1",
  dimensions: 32,
  async embed(_, texts) {
    return { vectors: texts.map(vectorFor), usage };
  },
  async extract(_, source) {
    const quote = source.originalText;
    const entities = [...projects, "Atlas", "Harbor", "Cedar"].filter((p) =>
      quote.includes(p),
    );
    return {
      candidates: [
        {
          kind: "project",
          source: "capture",
          start: 0,
          end: Array.from(quote).length,
          quote,
          subject: entities[0] ?? "Notebook",
          predicate: "records",
          value: quote,
          entities,
          temporal: "current",
          attribution: "owner",
          confidence: 0.9,
          durable: true,
        },
      ],
      usage,
    };
  },
};
try {
  await migrate(pool);
  const captures = new CaptureRepository(pool, {
    processingVersion: model.version,
  });
  const sources = new Map();
  for (const note of notes) {
    const { capture } = await captures.create(owner, {
      originalText: note.originalText,
      capturedAt: note.capturedAt,
      idempotencyKey: randomUUID(),
    });
    sources.set(capture.id, note);
  }
  const processor = new ProcessingRepository(
    pool,
    model,
    undefined,
    true,
    true,
  );
  for (let n = 0; n < 110 && (await processor.runBatch(owner, 3)); n++) {}
  const count = (
    await pool.query(
      "select count(distinct capture_id)::int n from memories where owner_id=$1 and is_current",
      [owner],
    )
  ).rows[0].n;
  if (count !== 100) throw Error("Only " + count + " notes indexed");
  const recall = new RecallRepository(pool, model);
  const results = [];
  let exact = 0,
    emitted = 0,
    found = 0,
    total = 0;
  for (const q of corpus.questions) {
    const start = performance.now();
    const r = await recall.recall(owner, q.question, 5, undefined, q.context);
    const ms = Math.round(performance.now() - start);
    const got = new Set();
    for (const e of r.evidence) {
      const note = sources.get(e.captureId);
      if (!note) throw Error("Unknown source");
      got.add(note.id);
      emitted++;
      if (
        Array.from(note.originalText).slice(e.spanStart, e.spanEnd).join("") ===
        e.quote
      )
        exact++;
    }
    const expected = q.expectedSources;
    total += expected.length;
    found += expected.filter((id) => got.has(id)).length;
    results.push({
      id: q.id,
      expected,
      got: [...got],
      pass: got.size === expected.length && expected.every((id) => got.has(id)),
      ms,
    });
  }
  console.log(
    JSON.stringify(
      {
        count,
        passed: results.filter((r) => r.pass).length,
        questions: results.length,
        found,
        total,
        exact,
        emitted,
        p95ms: results.map((r) => r.ms).sort((a, b) => a - b)[
          Math.ceil(0.95 * results.length) - 1
        ],
        results,
      },
      null,
      2,
    ),
  );
} finally {
  try {
    await pool.query("delete from users where id=$1", [owner]);
  } finally {
    await pool.end();
  }
}
