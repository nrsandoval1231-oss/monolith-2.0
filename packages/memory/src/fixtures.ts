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

export const riversideSources = {
  call: "Riverside call with Jo. Utility service slipped. May need 5–10 MW of temporary power by June. No commitment.",
  update:
    "Riverside update. Jo says utility service is now expected in August. Temporary power is still an option.",
  revisedUpdate:
    "Riverside update. Jo says utility service is now expected in September. Temporary power is still an option.",
  garden: "Jo at the neighborhood garden wants five volunteers for Saturday.",
} as const;
const riversideTexts = new Set<string>(Object.values(riversideSources));

function riversideOrganization(text: string) {
  if (!riversideTexts.has(text)) return;
  const person = { kind: "person", label: "Jo" };
  if (text === riversideSources.garden)
    return {
      title: "Neighborhood garden",
      tags: ["volunteers"],
      collections: [person, { kind: "topic", label: "Neighborhood garden" }],
    };
  return {
    title:
      text === riversideSources.call ? "Riverside call" : "Riverside update",
    tags: ["Utility service", "Temporary power"],
    collections: [
      person,
      { kind: "project", label: "Riverside" },
      { kind: "topic", label: "Utility service" },
      { kind: "topic", label: "Temporary power" },
    ],
  };
}

function riversideCandidates(
  text: string,
  fromCorrection: boolean,
): CandidateInput[] {
  if (text === riversideSources.garden) return [];
  const sentences = text.split(/(?<=\.) /u);
  const common: Omit<CandidateInput, "start" | "end" | "value" | "predicate"> =
    {
      kind: "project",
      source: fromCorrection ? "correction" : "capture",
      subject: "Riverside",
      entities: ["Riverside"],
      attribution: "uncertain",
      temporal: "uncertain",
      confidence: 0.85,
      durable: true,
    };
  return [
    {
      ...common,
      start: 0,
      end: Array.from(sentences[0] + " " + sentences[1]).length,
      predicate: "utility service",
      value: "",
    },
    {
      ...common,
      start: Array.from(sentences[0] + " " + sentences[1] + " ").length,
      end: Array.from(text).length,
      predicate: "temporary power",
      value: "",
    },
  ];
}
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
      const organization =
        source.organizeNote && !source.github
          ? riversideOrganization(source.originalText)
          : undefined;
      if (riversideTexts.has(text))
        return {
          candidates: riversideCandidates(
            text,
            Boolean(source.correction?.text),
          ),
          ...(organization ? { organization } : {}),
          usage,
        };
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
      return {
        candidates: [candidate],
        ...(organization ? { organization } : {}),
        usage,
      };
    },
    /** Embed fixture text deterministically with zero external calls or provider charges. */
    async embed(_owner, texts) {
      return { vectors: texts.map((t) => fixtureVector(t)), usage };
    },
  };
}
