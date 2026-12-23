import { createHash, randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { execFileSync, spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { parseArgs } from "node:util";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { once } from "node:events";
import pg from "pg";

// Sprint 004 comparison over a public corpus with explicit note-level judgments.
// All database reads and writes are scoped to a fresh random owner.
const { values: o } = parseArgs({
  options: Object.fromEntries(
    [
      "runtime",
      "notes",
      "questions",
      "profile",
      "model-dir",
      "ranker-dir",
      "adapter",
      "python",
      "output",
    ].map((k) => [k, { type: "string" }]),
  ),
});
if (
  ![
    "runtime",
    "notes",
    "questions",
    "profile",
    "model-dir",
    "adapter",
    "python",
    "output",
  ].every((k) => o[k]) ||
  !["minilm", "bge", "e5", "nomic"].includes(o.profile)
)
  throw new Error(
    "Supply --runtime --notes --questions --profile minilm|bge|e5|nomic --model-dir --adapter --python --output; optionally --ranker-dir",
  );
const runtime = resolve(o.runtime);
if (
  execFileSync("git", ["status", "--porcelain"], {
    cwd: runtime,
    encoding: "utf8",
  }).trim()
)
  throw new Error("Runtime checkout must be clean");
const db = new URL(process.env.TEST_DATABASE_URL ?? "");
if (
  db.protocol !== "postgresql:" ||
  db.hostname !== "127.0.0.1" ||
  !/^\/[a-z][a-z0-9_]*_test$/u.test(db.pathname) ||
  db.search ||
  db.hash
)
  throw new Error("Use a disposable loopback PostgreSQL *_test database");
const read = async (p) =>
  (await readFile(p, "utf8"))
    .trim()
    .split(/\r?\n/u)
    .filter(Boolean)
    .map(JSON.parse);
const notes = await read(o.notes),
  questions = await read(o.questions);
if (
  !notes.length ||
  !questions.length ||
  questions.some(
    (q) => !Array.isArray(q.relevantNoteIds ?? q.relevant_note_ids),
  )
)
  throw new Error(
    "Each question needs relevantNoteIds judgments from the public corpus custodian (empty is valid for unanswerable questions)",
  );
const noteIds = new Set(notes.map((n) => n.id));
if (
  questions.some((q) =>
    (q.relevantNoteIds ?? q.relevant_note_ids).some((id) => !noteIds.has(id)),
  )
)
  throw new Error(
    "A relevance judgment references a note outside the supplied corpus",
  );
const hash = async (p) =>
  createHash("sha256")
    .update(await readFile(p))
    .digest("hex");
const importDb = (name) =>
  import(pathToFileURL(join(runtime, "packages/db/src", name + ".ts")).href);
const [{ migrate }, { CaptureRepository }, { ProcessingRepository }] =
  await Promise.all(["migrate", "captures", "processing"].map(importDb));
function localProcess(profile, dir) {
  const child = spawn(o.python, [resolve(o.adapter), profile, resolve(dir)], {
    stdio: ["pipe", "pipe", "inherit"],
    env: { PATH: process.env.PATH ?? "", PYTHONNOUSERSITE: "1" },
  });
  const exit = once(child, "exit"),
    lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  const call = async (value) => {
    child.stdin.write(JSON.stringify(value) + "\n");
    const r = await lines.next();
    if (r.done) throw Error(`${profile} adapter exited`);
    return JSON.parse(r.value);
  };
  return { child, exit, call };
}
const embedder = localProcess(o.profile, o["model-dir"]);
const reranker = o["ranker-dir"]
  ? localProcess("reranker", o["ranker-dir"])
  : null;
const prefix = (text, role) =>
  o.profile === "e5"
    ? `${role}: ${text}`
    : o.profile === "nomic"
      ? `${role === "query" ? "search_query" : "search_document"}: ${text}`
      : o.profile === "bge" && role === "query"
        ? `Represent this sentence for searching relevant passages: ${text}`
        : text;
const embed = (texts) => embedder.call(texts);
const pool = new pg.Pool({ connectionString: db.toString(), max: 4 }),
  owner = "s004-retrieval-" + randomUUID();
const started = performance.now();
const cpuStarted = process.cpuUsage();
const dimensions = o.profile === "nomic" ? 768 : 384;
const lexicalStopWords = new Set([
  "a",
  "an",
  "and",
  "are",
  "as",
  "at",
  "be",
  "been",
  "by",
  "did",
  "do",
  "does",
  "for",
  "from",
  "how",
  "i",
  "in",
  "is",
  "it",
  "me",
  "my",
  "of",
  "on",
  "or",
  "the",
  "this",
  "to",
  "was",
  "were",
  "what",
  "when",
  "where",
  "which",
  "who",
  "why",
  "with",
  "would",
  "you",
]);
const model = {
  mode: "fixture",
  model: "sprint-004-public-corpus",
  embeddingModel: `benchmark-${o.profile}`,
  version: "benchmark-source-v1",
  dimensions,
  async embed(_owner, texts) {
    return {
      usage: {
        inputTokens: 0,
        outputTokens: 0,
        embeddingTokens: 0,
        costMicrousd: 0,
      },
      vectors: await embed(texts.map((text) => prefix(text, "passage"))),
    };
  },
  async extract(_owner, { originalText }) {
    const cut = originalText.indexOf("\n\n") + 2,
      body = originalText.slice(cut),
      candidates = [];
    let offset = cut;
    for (const frag of body.match(/[^.!?\n]+[.!?]?/gu) ?? []) {
      const quote = frag.trim(),
        at = originalText.indexOf(quote, offset);
      offset = at + quote.length;
      if (!quote) continue;
      candidates.push({
        kind: "fact",
        source: "capture",
        start: [...originalText.slice(0, at)].length,
        end: [...originalText.slice(0, at + quote.length)].length,
        quote,
        subject: "",
        predicate: "fact",
        value: "",
        entities: [],
        temporal: "current",
        attribution: "owner",
        confidence: 0.85,
        durable: true,
        rationale: false,
      });
      if (candidates.length === 8) break;
    }
    return {
      candidates,
      usage: {
        inputTokens: 0,
        outputTokens: 0,
        embeddingTokens: 0,
        costMicrousd: 0,
      },
    };
  },
};
const captureMap = new Map();
try {
  const preparationStarted = performance.now();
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
  for (const note of notes) {
    const source = `${note.title.trim()}\n\n${note.body}`;
    const { capture } = await captures.create(owner, {
      originalText: source,
      capturedAt: note.capturedAt ?? "2027-01-01T12:00:00.000Z",
      idempotencyKey: randomUUID(),
    });
    captureMap.set(capture.id, note.id);
  }
  for (let i = 0; i <= notes.length; i++)
    if (!(await processor.runBatch(owner, 2))) break;
  const preparationMs = performance.now() - preparationStarted;
  const { rows: memories } = await pool.query(
    "SELECT m.id,m.capture_id,m.text FROM memories m WHERE m.owner_id=$1 AND m.review_state <> 'rejected' ORDER BY m.id",
    [owner],
  );
  if (!memories.length) throw new Error("No eligible indexed passages");
  const passagesById = new Map(memories.map((m) => [m.id, m]));
  const configs = [
    "lexical",
    "dense",
    ...[20, 50, 100].flatMap((depth) =>
      ["rrf", "rrf-multi-passage", "rrf-filtered"].map(
        (kind) => `${kind}-d${depth}`,
      ),
    ),
  ];
  const records = [];
  const embeddingTimes = [],
    lexicalTimes = [],
    denseTimes = [];
  for (const q of questions) {
    const embeddingStarted = performance.now();
    const vector = (await embed([prefix(q.question, "query")]))[0];
    const embeddingMs = performance.now() - embeddingStarted;
    embeddingTimes.push(embeddingMs);
    const normalizedTerms = [
      ...new Set(
        (
          q.question
            .normalize("NFKC")
            .toLocaleLowerCase("en-US")
            .match(/[\p{L}\p{N}]+/gu) ?? []
        ).filter((term) => term.length > 1 && !lexicalStopWords.has(term)),
      ),
    ];
    const lexicalQuery = normalizedTerms.join(" OR ");
    const lexicalStarted = performance.now();
    const { rows: lex } = lexicalQuery
      ? await pool.query(
          "SELECT id,ts_rank_cd(search_vector,websearch_to_tsquery('english',$2)) score FROM memories WHERE owner_id=$1 AND review_state <> 'rejected' AND search_vector @@ websearch_to_tsquery('english',$2) ORDER BY score DESC,id",
          [owner, lexicalQuery],
        )
      : { rows: [] };
    const lexicalMs = performance.now() - lexicalStarted;
    lexicalTimes.push(lexicalMs);
    const denseStarted = performance.now();
    const { rows: dense } = await pool.query(
      "SELECT m.id,1-(e.embedding <=> $2::vector) score FROM memories m JOIN memory_embeddings e ON (e.owner_id,e.memory_id)=(m.owner_id,m.id) WHERE m.owner_id=$1 AND m.review_state <> 'rejected' AND e.model=$3 AND e.dimensions=$4 ORDER BY e.embedding <=> $2::vector,m.id",
      [owner, JSON.stringify(vector), model.embeddingModel, model.dimensions],
    );
    const denseMs = performance.now() - denseStarted;
    denseTimes.push(denseMs);
    const gold = new Set(q.relevantNoteIds ?? q.relevant_note_ids);
    const passageNote = new Map(
      memories.map((m) => [m.id, captureMap.get(m.capture_id)]),
    );
    for (const config of configs) {
      const rankStarted = performance.now();
      const [method, depthText] = config.split("-d"),
        depth = Number(depthText) || memories.length;
      const eligible = (row) =>
        method !== "rrf-filtered" || passagesById.get(row.id).text.length >= 12;
      const lexicalRows = lex.filter(eligible).slice(0, depth);
      const denseRows = dense.filter(eligible).slice(0, depth);
      const lexicalRank = new Map(lexicalRows.map((row, i) => [row.id, i + 1]));
      const denseRank = new Map(denseRows.map((row, i) => [row.id, i + 1]));
      let candidates;
      if (method === "lexical")
        candidates = lexicalRows.map((row, i) => ({ id: row.id, score: -i }));
      else if (method === "dense")
        candidates = denseRows.map((row, i) => ({ id: row.id, score: -i }));
      else {
        const union = new Set([...lexicalRank.keys(), ...denseRank.keys()]);
        candidates = [...union].map((id) => {
          const lexicalPosition = lexicalRank.get(id);
          const densePosition = denseRank.get(id);
          return {
            id,
            score:
              (lexicalPosition ? 1 / (60 + lexicalPosition) : 0) +
              (densePosition ? 1 / (60 + densePosition) : 0),
          };
        });
      }
      candidates.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
      let ranked = [];
      if (method === "rrf-multi-passage") {
        const grouped = new Map();
        for (const c of candidates) {
          const id = passageNote.get(c.id);
          if (id) grouped.set(id, [...(grouped.get(id) || []), c.score]);
        }
        ranked = [...grouped]
          .map(([id, scores]) => ({
            id,
            score: scores
              .sort((a, b) => b - a)
              .slice(0, 3)
              .reduce((a, b) => a + b, 0),
          }))
          .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))
          .map((x) => x.id);
      } else
        for (const c of candidates) {
          const id = passageNote.get(c.id);
          if (id && !ranked.includes(id)) ranked.push(id);
        }
      const rankingMs = performance.now() - rankStarted;
      records.push({
        questionId: q.id,
        config,
        ranked,
        gold: [...gold],
        timingsMs: {
          embedding: embeddingMs,
          lexicalSql: lexicalMs,
          denseSql: denseMs,
          ranking: rankingMs,
        },
      });
    }
    if (reranker) {
      const rankStarted = performance.now();
      const lexicalRank = new Map(
        lex.slice(0, 100).map((row, i) => [row.id, i + 1]),
      );
      const denseRank = new Map(
        dense.slice(0, 100).map((row, i) => [row.id, i + 1]),
      );
      const full = [...new Set([...lexicalRank.keys(), ...denseRank.keys()])]
        .map((id) => ({
          id,
          score:
            (lexicalRank.has(id) ? 1 / (60 + lexicalRank.get(id)) : 0) +
            (denseRank.has(id) ? 1 / (60 + denseRank.get(id)) : 0),
        }))
        .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))
        .slice(0, 100);
      const passages = full.map((c) => passagesById.get(c.id));
      const scores = await reranker.call(
        passages.map((m) => ({
          query: q.question,
          passage: m.text,
        })),
      );
      if (
        !Array.isArray(scores) ||
        scores.length !== passages.length ||
        scores.some((x) => !Number.isFinite(x))
      )
        throw Error("Invalid local reranker response");
      const ranked = [];
      for (const item of passages
        .map((m, i) => ({ id: passageNote.get(m.id), score: scores[i] }))
        .sort((a, b) => b.score - a.score)) {
        if (item.id && !ranked.includes(item.id)) ranked.push(item.id);
      }
      records.push({
        questionId: q.id,
        config: "reranker-d100",
        ranked,
        gold: [...gold],
        timingsMs: {
          embedding: embeddingMs,
          lexicalSql: lexicalMs,
          denseSql: denseMs,
          reranking: performance.now() - rankStarted,
        },
      });
    }
  }
  const ks = [1, 5, 10, 20, 50],
    aggregate = {};
  const summarize = (values) => {
    const sorted = [...values].sort((a, b) => a - b);
    if (!sorted.length) return null;
    return {
      count: sorted.length,
      p50: sorted[Math.ceil(sorted.length * 0.5) - 1],
      p95: sorted[Math.ceil(sorted.length * 0.95) - 1],
      mean: sorted.reduce((a, b) => a + b, 0) / sorted.length,
    };
  };
  for (const config of [...configs, ...(reranker ? ["reranker-d100"] : [])]) {
    const all = records.filter((r) => r.config === config),
      rows = all.filter((r) => r.gold.length > 0),
      metrics = {
        answerableQuestions: rows.length,
        unanswerableQuestions: all.length - rows.length,
        abstentionEvaluation: "not measured by a ranking-only benchmark",
      };
    for (const k of ks) {
      let hit = 0,
        p = 0,
        r = 0,
        rr = 0,
        nd = 0,
        complete = 0;
      for (const row of rows) {
        const rel = new Set(row.gold),
          top = row.ranked.slice(0, k);
        const found = top.filter((id) => rel.has(id)).length;
        hit += found > 0 ? 1 : 0;
        p += found / k;
        r += found / rel.size;
        complete += [...rel].every((id) => top.includes(id)) ? 1 : 0;
        const first = top.findIndex((id) => rel.has(id));
        if (first >= 0) rr += 1 / (first + 1);
        let dcg = 0;
        top.forEach((id, i) => {
          if (rel.has(id)) dcg += 1 / Math.log2(i + 2);
        });
        const ideal = Array.from(
          { length: Math.min(k, rel.size) },
          (_, i) => 1 / Math.log2(i + 2),
        ).reduce((a, b) => a + b, 0);
        nd += ideal ? dcg / ideal : 0;
      }
      metrics[`k${k}`] = rows.length
        ? {
            hitRate: hit / rows.length,
            precision: p / rows.length,
            recall: r / rows.length,
            completeSourceSetRate: complete / rows.length,
            mrr: rr / rows.length,
            ndcg: nd / rows.length,
          }
        : null;
    }
    const metricKey = config === "reranker-d100" ? "reranking" : "ranking";
    const times = all.map((r) => r.timingsMs[metricKey]);
    metrics.latencyMs = {
      coldFirstQuery: times[0] ?? null,
      warmQueries: summarize(times.slice(1)),
      allQueries: summarize(times),
    };
    aggregate[config] = metrics;
  }
  const storage = {};
  for (const table of [
    "captures",
    "memories",
    "memory_embeddings",
    "processing_jobs",
  ]) {
    const {
      rows: [row],
    } = await pool.query(
      `SELECT count(*)::int rows,coalesce(sum(pg_column_size(t)),0)::bigint bytes FROM ${table} t WHERE owner_id=$1`,
      [owner],
    );
    storage[table] = { rows: row.rows, bytes: Number(row.bytes) };
  }
  const out = {
    schema: "monolith.sprint-004.retrieval.v1",
    revision: execFileSync("git", ["rev-parse", "HEAD"], {
      cwd: runtime,
      encoding: "utf8",
    }).trim(),
    corpus: {
      notes: notes.length,
      questions: questions.length,
      answerable: questions.filter(
        (q) => (q.relevantNoteIds ?? q.relevant_note_ids).length,
      ).length,
      unanswerable: questions.filter(
        (q) => !(q.relevantNoteIds ?? q.relevant_note_ids).length,
      ).length,
      notesSha256: await hash(o.notes),
      questionsSha256: await hash(o.questions),
    },
    ownerIsolation:
      "random owner id; all retrieval and storage queries owner scoped; finally delete owner",
    resources: {
      cpuUs: process.cpuUsage(cpuStarted),
      processMaxRssKiB: process.resourceUsage().maxRSS,
      wallMs: Math.round(performance.now() - started),
      preparationMs,
      storage,
    },
    phaseLatencyMs: {
      queryEmbedding: {
        coldFirstQuery: embeddingTimes[0] ?? null,
        warmQueries: summarize(embeddingTimes.slice(1)),
        allQueries: summarize(embeddingTimes),
      },
      lexicalSql: {
        coldFirstQuery: lexicalTimes[0] ?? null,
        warmQueries: summarize(lexicalTimes.slice(1)),
        allQueries: summarize(lexicalTimes),
      },
      denseSql: {
        coldFirstQuery: denseTimes[0] ?? null,
        warmQueries: summarize(denseTimes.slice(1)),
        allQueries: summarize(denseTimes),
      },
    },
    rerankers: {
      status: reranker ? "local cross-encoder evaluated" : "not run",
      modelDirectory: reranker ? resolve(o["ranker-dir"]) : null,
    },
    ablationNotes:
      "Lexical query terms are normalized, stop words removed and OR-combined; zero-match documents are excluded. Each RRF channel is capped at the named per-channel depth, and documents receive votes only from channels where they appeared. rrf-multi-passage sums up to three highest passage RRF scores for each note; filtered excludes passages shorter than 12 characters before per-channel top-depth selection. completeSourceSetRate requires every judged relevant note at K. Empty-gold questions are counted separately; abstention is not evaluated.",
    metrics: aggregate,
    rows: records,
  };
  await writeFile(resolve(o.output), JSON.stringify(out, null, 2) + "\n", {
    flag: "wx",
    mode: 0o600,
  });
  console.log(
    JSON.stringify({
      output: resolve(o.output),
      configurations: configs.length,
      questions: questions.length,
    }),
  );
} finally {
  embedder.child.stdin.end();
  reranker?.child.stdin.end();
  try {
    await pool.query("DELETE FROM users WHERE id=$1", [owner]);
  } finally {
    await pool.end();
    await embedder.exit;
    if (reranker) await reranker.exit;
  }
}
