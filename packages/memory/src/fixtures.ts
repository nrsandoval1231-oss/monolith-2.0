import type {
  OwnerModel,
  CandidateInput,
  ProcessingSource,
} from "@monolith/contracts";
export const fixtureSources = [
  "We originally planned Monolith as a productivity dashboard.",
  "We changed direction. Monolith should focus on personal memory and continuity instead.",
  "We decided to keep the interface simple and capture-first.",
  "I prefer warm ivory interfaces when designing software.",
  "Alex Rivera works at Cedar Labs.",
  "Alex Morgan works at Harbor Studio.",
  "We decided Cedar should use PostgreSQL because durable storage matters.",
  "We decided Cedar should use SQLite instead.",
  "My goal is to launch Cedar in June.",
] as const;
/** Build repeatable synonym-normalized fixture vectors for regression tests, not live semantic quality. */
export function fixtureVector(text: string, dimensions = 32) {
  const v = Array<number>(dimensions).fill(0);
  const normalized = text
    .toLowerCase()
    .replace(/remember|recollection|recall|continuity/g, "memory")
    .replace(/minimal|simple|effortless/g, "capture")
    .replace(/\bpostgres(?:ql)?\b/g, "postgresql")
    .replace(/\b(?:prefer|favor|taste)\b/g, "preference")
    .replace(/warm ivory|pale cream/g, "ivory")
    .replace(/visual style|aesthetic|interfaces?/g, "interface");
  for (const word of normalized.match(/[a-z]+/g) ?? []) {
    if (
      [
        "the",
        "a",
        "and",
        "to",
        "we",
        "i",
        "what",
        "which",
        "do",
        "when",
        "did",
        "is",
        "should",
        "as",
        "of",
        "it",
        "our",
        "was",
      ].includes(word)
    )
      continue;
    let h = 0;
    for (const c of word) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    v[h % dimensions] += 1;
  }
  if (!v.some(Boolean)) v[0] = 1;
  const norm = Math.sqrt(v.reduce((a, b) => a + b * b, 0));
  return v.map((x) => x / norm);
}
const usage = {
  inputTokens: 0,
  outputTokens: 0,
  embeddingTokens: 0,
  costMicrousd: 0,
};
/** Provide extraction for the documented synthetic corpus only, failing closed for unfamiliar source text. */
export function fixtureModel(): OwnerModel {
  return {
    mode: "fixture",
    model: "deterministic-fixture-v1",
    embeddingModel: "deterministic-fixture-v1",
    dimensions: 32,
    version: "fixture-v1",
    /** Classify an exact fixture source while retaining its original or correction span and historical context. */
    async extract(_owner, source: ProcessingSource) {
      const text = source.correction?.text || source.originalText;
      if (!fixtureSources.includes(text as (typeof fixtureSources)[number]))
        throw new Error("fixture_unknown_source");
      const project =
        text.includes("Monolith") || text.includes("capture-first")
          ? "Monolith"
          : text.includes("Cedar")
            ? "Cedar"
            : text.includes("Alex Morgan")
              ? "Alex Morgan"
              : text.includes("Alex Rivera")
                ? "Alex Rivera"
                : "software";
      const kind = text.includes("prefer")
        ? "preference"
        : text.includes("works")
          ? "person"
          : text.includes("goal")
            ? "goal"
            : "decision";
      const candidate: CandidateInput = {
        kind,
        source: source.correction?.text ? "correction" : "capture",
        start: 0,
        end: Array.from(text).length,
        subject: project,
        predicate:
          kind === "person"
            ? "organization"
            : kind === "preference" || text.includes("capture-first")
              ? "interface"
              : kind === "goal"
                ? "goal"
                : "direction",
        value: text,
        entities: [
          project,
          ...(text.includes("Cedar Labs")
            ? ["Alex Rivera", "Cedar Labs"]
            : text.includes("Harbor Studio")
              ? ["Harbor Studio"]
              : []),
        ],
        temporal: text.includes("originally") ? "historical" : "current",
        attribution: "owner",
        confidence: 0.85,
        durable: true,
        rationale: false,
      };
      return { candidates: [candidate], usage };
    },
    /** Embed fixture text deterministically with zero external calls or provider charges. */
    async embed(_owner, texts) {
      return { vectors: texts.map((t) => fixtureVector(t)), usage };
    },
  };
}
