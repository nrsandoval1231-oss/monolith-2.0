import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { readFile, writeFile } from "node:fs/promises";
import { createInterface } from "node:readline";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

const stop = new Set(
  "a an and are as at be been by did do does for from how i in is it me my of on or the this to was were what when where which who why with would you".split(
    " ",
  ),
);
const words = (s) => [
  ...new Set(
    (
      s
        .normalize("NFKC")
        .toLowerCase()
        .match(/[\p{L}\p{N}]+/gu) ?? []
    ).filter((t) => t.length > 1 && !stop.has(t)),
  ),
];
const dot = (a, b) => a.reduce((sum, x, i) => sum + x * b[i], 0);
export const retrievalArms = [
  "lexical",
  "dense",
  "hybrid",
  "expanded",
  "diversified",
];
const isUnitVector = (vector, dimension) =>
  dimension > 0 &&
  Array.isArray(vector) &&
  vector.length === dimension &&
  vector.every(Number.isFinite) &&
  Math.abs(dot(vector, vector) - 1) < 0.001;
const anchors = (s) => [
  ...new Set(
    [
      ...(s.match(/\b[A-Z][\p{L}\p{N}]+(?:[ -][A-Z][\p{L}\p{N}]+)+\b/gu) ?? []),
      ...(s.match(/\b[A-Z]{2,}[\d-]+[A-Z\d-]*\b/gu) ?? []),
    ].map((x) => x.toLowerCase()),
  ),
];
const defaults = {
  seedCount: 3,
  maxDepth: 40,
  diversity: 0.18,
  anchorMaxFraction: 0.2,
};

// Embeddings must be normalized by the adapter. This function receives no judgments.
export function createRetriever(notes, vectors, config = {}) {
  const c = { ...defaults, ...config };
  const dimension = vectors[0]?.length;
  if (
    vectors.length !== notes.length ||
    !notes.length ||
    new Set(notes.map((n) => n.id)).size !== notes.length ||
    vectors.some((vector) => !isUnitVector(vector, dimension))
  )
    throw Error("Invalid note vectors or IDs");
  const text = notes.map((n) => n.title + "\n" + n.body);
  const tokens = text.map(words),
    df = new Map();
  for (const ts of tokens) for (const t of ts) df.set(t, (df.get(t) ?? 0) + 1);
  const idf = (t) =>
    Math.log(
      1 + (notes.length - (df.get(t) ?? 0) + 0.5) / ((df.get(t) ?? 0) + 0.5),
    );
  const sort = (scores) =>
    scores
      .map((score, i) => ({ i, score }))
      .sort(
        (a, b) =>
          b.score - a.score || notes[a.i].id.localeCompare(notes[b.i].id),
      )
      .map((x) => x.i);
  const lexical = (q) => {
    const terms = words(q),
      scores = tokens.map((ts) =>
        terms.reduce((v, t) => v + (ts.includes(t) ? idf(t) : 0), 0),
      );
    return sort(scores).filter((i) => scores[i] > 0);
  };
  const dense = (v) => sort(vectors.map((n) => dot(n, v)));
  const fuse = (lists) => {
    const scores = notes.map(() => 0);
    for (const [list, weight] of lists)
      for (let i = 0; i < Math.min(list.length, 100); i++)
        scores[list[i]] += weight / (60 + i + 1);
    return sort(scores);
  };
  const ids = (list) => list.map((i) => notes[i].id);
  const lower = text.map((s) => s.toLowerCase());
  return async (question, embed) => {
    const parts = question
      .split(/\s+(?:and|or|versus|vs\.?|while)\s+|[;?]\s*/iu)
      .map((x) => x.trim())
      .filter((x) => words(x).length >= 3);
    const queries = [
      question,
      ...new Set(parts.filter((x) => x !== question)),
    ].slice(0, 5);
    const qvectors = await embed(queries);
    if (
      qvectors.length !== queries.length ||
      qvectors.some((vector) => !isUnitVector(vector, dimension))
    )
      throw Error("Invalid query embeddings");
    const dl = qvectors.map(dense),
      ll = queries.map(lexical);
    const hybrid = fuse([
      [dl[0], 1],
      [ll[0], 1],
    ]);
    const lists = [
      [dl[0], 2],
      [ll[0], 2],
    ];
    for (let i = 1; i < queries.length; i++) lists.push([dl[i], 1], [ll[i], 1]);
    const seeds = [
      ...new Set([
        ...hybrid.slice(0, c.seedCount),
        ...dl.slice(1).flatMap((x) => x.slice(0, 2)),
      ]),
    ];
    const exact = [...new Set(seeds.flatMap((i) => anchors(text[i])))].filter(
      (a) => {
        const count = lower.filter((s) => s.includes(a)).length;
        return (
          count >= 2 && count <= Math.ceil(notes.length * c.anchorMaxFraction)
        );
      },
    );
    const expansionScores = lower.map((s) =>
      exact.reduce(
        (v, a) =>
          v +
          (s.includes(a)
            ? Math.log(notes.length / lower.filter((t) => t.includes(a)).length)
            : 0),
        0,
      ),
    );
    const expanded = sort(expansionScores).filter(
      (i) => expansionScores[i] > 0,
    );
    if (expanded.length) lists.push([expanded, 1]);
    const expandedRank = fuse(lists);
    const remaining = expandedRank.slice(0, c.maxDepth),
      diversified = [];
    const relevance = new Map(
      remaining.map((n, i) => [n, 1 - i / remaining.length]),
    );
    while (remaining.length) {
      let best = 0,
        bestScore = -Infinity;
      for (let i = 0; i < remaining.length; i++) {
        const n = remaining[i],
          overlap = diversified.length
            ? Math.max(...diversified.map((d) => dot(vectors[n], vectors[d])))
            : 0;
        const score =
          (1 - c.diversity) * relevance.get(n) - c.diversity * overlap;
        if (score > bestScore) {
          best = i;
          bestScore = score;
        }
      }
      diversified.push(...remaining.splice(best, 1));
    }
    return {
      lexical: ids(ll[0]),
      dense: ids(dl[0]),
      hybrid: ids(hybrid),
      expanded: ids(expandedRank),
      diversified: ids([...diversified, ...expandedRank.slice(c.maxDepth)]),
    };
  };
}

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const readRows = (bytes) =>
  bytes.toString("utf8").split(/\r?\n/u).filter(Boolean).map(JSON.parse);
const uniqueIds = (rows) =>
  rows.every((r) => typeof r.id === "string" && r.id) &&
  new Set(rows.map((r) => r.id)).size === rows.length;

async function main() {
  const { values: o } = parseArgs({
    options: Object.fromEntries(
      [
        "notes",
        "questions",
        "adapter",
        "python",
        "model-dir",
        "output",
        "seed-count",
        "max-depth",
        "diversity",
        "anchor-max-fraction",
      ].map((k) => [k, { type: "string" }]),
    ),
  });
  if (
    !["notes", "questions", "adapter", "python", "model-dir", "output"].every(
      (k) => o[k],
    )
  )
    throw Error(
      "Supply --notes --questions --adapter --python --model-dir --output",
    );
  const config = {
    seedCount: Number(o["seed-count"] ?? 3),
    maxDepth: Number(o["max-depth"] ?? 40),
    diversity: Number(o.diversity ?? 0.18),
    anchorMaxFraction: Number(o["anchor-max-fraction"] ?? 0.2),
  };
  if (
    !Number.isInteger(config.seedCount) ||
    config.seedCount < 1 ||
    !Number.isInteger(config.maxDepth) ||
    config.maxDepth < 1 ||
    !Number.isFinite(config.diversity) ||
    config.diversity < 0 ||
    config.diversity > 1 ||
    !Number.isFinite(config.anchorMaxFraction) ||
    config.anchorMaxFraction <= 0 ||
    config.anchorMaxFraction > 1
  )
    throw Error("Invalid retrieval configuration");
  const [nb, qb] = await Promise.all([
    readFile(o.notes),
    readFile(o.questions),
  ]);
  const notes = readRows(nb),
    questions = readRows(qb);
  if (
    !uniqueIds(notes) ||
    !uniqueIds(questions) ||
    !notes.length ||
    !questions.length ||
    notes.some(
      (n) => typeof n.title !== "string" || typeof n.body !== "string",
    ) ||
    questions.some((q) => typeof q.question !== "string")
  )
    throw Error("Invalid notes or questions");
  // The pinned adapter reads UTF-8 bytes, uses CPU ONNX, and returns normalized MiniLM vectors.
  const child = spawn(o.python, [o.adapter, "minilm", o["model-dir"]], {
    stdio: ["pipe", "pipe", "inherit"],
  });
  const exited = once(child, "exit");
  const lines = createInterface({ input: child.stdout })[
    Symbol.asyncIterator
  ]();
  const embed = async (texts) => {
    child.stdin.write(JSON.stringify(texts) + "\n");
    const line = await lines.next();
    if (line.done) throw Error("Embedding adapter exited");
    const result = JSON.parse(line.value);
    if (
      !Array.isArray(result) ||
      result.length !== texts.length ||
      result.some(
        (v) => !Array.isArray(v) || v.some((x) => !Number.isFinite(x)),
      )
    )
      throw Error("Invalid embedding response");
    return result;
  };
  try {
    const text = notes.map((n) => n.title + "\n" + n.body),
      vectors = [];
    for (let i = 0; i < text.length; i += 16)
      vectors.push(...(await embed(text.slice(i, i + 16))));
    const retrieve = createRetriever(notes, vectors, config),
      rows = [];
    for (const q of questions) {
      const result = await retrieve(q.question, embed);
      for (const [name, ranked] of Object.entries(result))
        rows.push({ questionId: q.id, config: name, ranked });
    }
    await writeFile(
      o.output,
      JSON.stringify(
        {
          schema: "monolith.sprint-004.retrieval.v1",
          arms: retrievalArms,
          corpus: {
            notes: notes.length,
            questions: questions.length,
            notesSha256: sha256(nb),
            questionsSha256: sha256(qb),
          },
          profile: "minilm",
          config,
          rows,
        },
        null,
        2,
      ) + "\n",
      { flag: "wx", mode: 0o600 },
    );
  } finally {
    child.stdin.end();
    const [code] = await exited;
    if (code !== 0)
      throw Error("Embedding adapter failed with exit code " + code);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await main();
