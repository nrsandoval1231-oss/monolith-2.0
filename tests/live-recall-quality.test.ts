import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import type {
  CandidateInput,
  OwnerModel,
  ProcessingSource,
} from "@monolith/contracts";
import { CaptureRepository } from "../packages/db/src/captures";
import { ProcessingRepository } from "../packages/db/src/processing";
import { RecallRepository } from "../packages/db/src/recall";
import { migrate } from "../packages/db/src/migrate";
import { testPool } from "./db";

type Fact = {
  quote: string;
  kind: CandidateInput["kind"];
  subject: string;
  predicate: string;
  value: string;
  entities: string[];
  temporal?: CandidateInput["temporal"];
  rationale?: boolean;
};
type SyntheticMemory = {
  id: string;
  capturedAt: string;
  facts: Fact[];
};

const memories: SyntheticMemory[] = [
  {
    id: "M01",
    capturedAt: "2026-10-01T12:00:00Z",
    facts: [
      {
        quote:
          "Marigold is a synthetic field-notes project for park volunteers.",
        kind: "project",
        subject: "Marigold",
        predicate: "purpose",
        value: "field-notes for park volunteers",
        entities: ["Marigold"],
      },
      {
        quote:
          "Mira Chen is its project lead at fictional Lantern Cooperative.",
        kind: "relationship",
        subject: "Marigold",
        predicate: "lead",
        value: "Mira Chen",
        entities: ["Marigold", "Mira Chen", "Lantern Cooperative"],
      },
    ],
  },
  {
    id: "M02",
    capturedAt: "2026-10-02T12:00:00Z",
    facts: [
      {
        quote:
          "Marigold decision: use SQLite for the first pilot because offline capture is required.",
        kind: "decision",
        subject: "Marigold",
        predicate: "database",
        value: "SQLite",
        entities: ["Marigold", "SQLite"],
        rationale: true,
      },
    ],
  },
  {
    id: "M03",
    capturedAt: "2026-10-03T12:00:00Z",
    facts: [
      {
        quote:
          "Marigold pilot is initially planned for twelve volunteers on November 20, 2026.",
        kind: "event",
        subject: "Marigold",
        predicate: "pilot plan",
        value: "twelve volunteers; November 20, 2026",
        entities: ["Marigold"],
      },
    ],
  },
  {
    id: "M04",
    capturedAt: "2026-10-06T12:00:00Z",
    facts: [
      {
        quote:
          "Marigold revised decision: invite three volunteers instead of twelve because citation review capacity is limited.",
        kind: "decision",
        subject: "Marigold",
        predicate: "volunteer count",
        value: "three instead of twelve",
        entities: ["Marigold"],
        rationale: true,
      },
      {
        quote: "The pilot date stays November 20, 2026.",
        kind: "event",
        subject: "Marigold",
        predicate: "pilot date",
        value: "November 20, 2026",
        entities: ["Marigold"],
      },
    ],
  },
  {
    id: "M05",
    capturedAt: "2026-10-07T12:00:00Z",
    facts: [
      {
        quote: "Juniper is a synthetic documentation search project.",
        kind: "project",
        subject: "Juniper",
        predicate: "purpose",
        value: "documentation search",
        entities: ["Juniper"],
      },
      {
        quote: "Omar Vale leads it at fictional Lantern Cooperative.",
        kind: "relationship",
        subject: "Juniper",
        predicate: "lead",
        value: "Omar Vale",
        entities: ["Juniper", "Omar Vale", "Lantern Cooperative"],
      },
    ],
  },
  {
    id: "M06",
    capturedAt: "2026-10-08T12:00:00Z",
    facts: [
      {
        quote: "Juniper depends on Marigold JSON exports.",
        kind: "relationship",
        subject: "Juniper",
        predicate: "depends on",
        value: "Marigold JSON exports",
        entities: ["Juniper", "Marigold"],
      },
      {
        quote:
          "The export must include original text, timestamps and stable source identifiers.",
        kind: "project",
        subject: "Marigold export",
        predicate: "required fields",
        value: "original text, timestamps and stable source identifiers",
        entities: ["Marigold", "Juniper"],
      },
    ],
  },
  {
    id: "M07",
    capturedAt: "2026-10-09T12:00:00Z",
    facts: [
      {
        quote:
          "Harbor decision: PostgreSQL with pgvector will power server-side hybrid keyword and vector search.",
        kind: "decision",
        subject: "Harbor",
        predicate: "will use",
        value: "PostgreSQL with pgvector and hybrid keyword/vector search",
        entities: ["Harbor", "PostgreSQL", "pgvector"],
      },
    ],
  },
  {
    id: "M08",
    capturedAt: "2026-10-10T12:00:00Z",
    facts: [
      {
        quote:
          "Marigold privacy requirement: remote processing requires explicit volunteer consent. Unconsented notes remain local.",
        kind: "decision",
        subject: "Marigold",
        predicate: "consent and remote processing",
        value: "unconsented notes remain local",
        entities: ["Marigold"],
      },
    ],
  },
  {
    id: "M09",
    capturedAt: "2026-10-11T12:00:00Z",
    facts: [
      {
        quote:
          "Juniper must quote original evidence and abstain when stored documents do not support an answer.",
        kind: "decision",
        subject: "Juniper",
        predicate: "unsupported answer policy",
        value: "quote evidence and abstain without support",
        entities: ["Juniper"],
      },
    ],
  },
  {
    id: "M10",
    capturedAt: "2026-10-12T12:00:00Z",
    facts: [
      {
        quote:
          "Marigold review meeting is scheduled for Thursday, November 12, 2026.",
        kind: "event",
        subject: "Marigold",
        predicate: "review meeting date",
        value: "Thursday, November 12, 2026",
        entities: ["Marigold"],
        temporal: "historical",
      },
    ],
  },
  {
    id: "M11",
    capturedAt: "2026-10-13T12:00:00Z",
    facts: [
      {
        quote:
          "Correction to the Marigold review meeting: Friday, November 13, 2026 replaces Thursday, November 12.",
        kind: "event",
        subject: "Marigold",
        predicate: "review meeting date",
        value: "Friday, November 13, 2026",
        entities: ["Marigold"],
      },
    ],
  },
  {
    id: "M12",
    capturedAt: "2026-10-14T12:00:00Z",
    facts: [
      {
        quote:
          "Willow is a synthetic garden journal, independent of Marigold and Juniper.",
        kind: "project",
        subject: "Willow",
        predicate: "relationship to other projects",
        value: "independent of Marigold and Juniper",
        entities: ["Willow", "Marigold", "Juniper"],
      },
      {
        quote: "Its maintainer is Leena Moss.",
        kind: "relationship",
        subject: "Willow",
        predicate: "maintainer",
        value: "Leena Moss",
        entities: ["Willow", "Leena Moss"],
      },
    ],
  },
  {
    id: "M13",
    capturedAt: "2026-10-15T12:00:00Z",
    facts: [
      {
        quote:
          "Willow watering plan: water the greenhouse every Tuesday at 07:30.",
        kind: "event",
        subject: "Willow greenhouse",
        predicate: "watering schedule",
        value: "every Tuesday at 07:30",
        entities: ["Willow", "greenhouse"],
      },
    ],
  },
  {
    id: "M22",
    capturedAt: "2026-10-16T12:00:00Z",
    facts: [
      {
        quote:
          "Cedar is an unrelated training project that mentions Atlas as a comparison.",
        kind: "project",
        subject: "Cedar",
        predicate: "comparison",
        value: "Atlas",
        entities: ["Cedar", "Atlas"],
      },
      {
        quote: "Cedar's maintainer is Dana Reed.",
        kind: "relationship",
        subject: "Cedar",
        predicate: "maintainer",
        value: "Dana Reed",
        entities: ["Cedar", "Dana Reed", "Atlas"],
      },
    ],
  },
  {
    id: "M14",
    capturedAt: "2026-10-16T12:00:00Z",
    facts: [
      {
        quote:
          "Mira reports the Marigold pilot budget is 400 dollars. This is her estimate, not a confirmed budget.",
        kind: "fact",
        subject: "Marigold",
        predicate: "budget estimate",
        value: "400 dollars, unconfirmed",
        entities: ["Marigold", "Mira Chen"],
      },
    ],
  },
  {
    id: "M15",
    capturedAt: "2026-10-17T12:00:00Z",
    facts: [
      {
        quote:
          "Omar reports the Marigold pilot budget is 650 dollars. The discrepancy with Mira has not been resolved.",
        kind: "fact",
        subject: "Marigold",
        predicate: "budget estimate",
        value: "650 dollars, unresolved discrepancy",
        entities: ["Marigold", "Omar Vale", "Mira Chen"],
      },
    ],
  },
  {
    id: "M16",
    capturedAt: "2026-10-18T12:00:00Z",
    facts: [
      {
        quote:
          "Juniper deployment is proposed for Cloudflare. No live deployment has been independently verified.",
        kind: "decision",
        subject: "Juniper",
        predicate: "deployment status",
        value: "proposed for Cloudflare; not verified live",
        entities: ["Juniper", "Cloudflare"],
      },
    ],
  },
  {
    id: "M17",
    capturedAt: "2026-10-19T12:00:00Z",
    facts: [
      {
        quote:
          "Marigold offline capture was demonstrated with synthetic notes on a test laptop. Mobile device acceptance has not happened.",
        kind: "fact",
        subject: "Marigold",
        predicate: "mobile acceptance status",
        value: "not accepted on mobile devices",
        entities: ["Marigold"],
      },
    ],
  },
  {
    id: "M18",
    capturedAt: "2026-10-20T12:00:00Z",
    facts: [
      {
        quote:
          "Juniper decision: postpone automatic repository sync; manual selected-document import comes first to limit ingestion.",
        kind: "decision",
        subject: "Juniper",
        predicate: "repository sync",
        value: "manual selected-document import first to limit ingestion",
        entities: ["Juniper"],
        rationale: true,
      },
    ],
  },
  {
    id: "M19",
    capturedAt: "2026-10-21T12:00:00Z",
    facts: [
      {
        quote:
          "Separate hobby note: the invented book The Copper Orchard is on my reading list.",
        kind: "fact",
        subject: "reading list",
        predicate: "book",
        value: "The Copper Orchard",
        entities: ["The Copper Orchard"],
      },
      {
        quote: "It has no documented connection to these projects.",
        kind: "fact",
        subject: "The Copper Orchard",
        predicate: "project relationship",
        value: "no documented project connection",
        entities: ["The Copper Orchard"],
      },
    ],
  },
  {
    id: "M20",
    capturedAt: "2026-10-22T12:00:00Z",
    facts: [
      {
        quote:
          "Marigold milestone: prepare a consent script before the November 20 pilot.",
        kind: "event",
        subject: "Marigold pilot",
        predicate: "pre-pilot requirement",
        value: "prepare a consent script",
        entities: ["Marigold"],
      },
      {
        quote:
          "Juniper demonstration follows receipt of a valid Marigold JSON export.",
        kind: "relationship",
        subject: "Juniper demonstration",
        predicate: "prerequisite",
        value: "valid Marigold JSON export",
        entities: ["Juniper", "Marigold"],
      },
    ],
  },
  {
    id: "D01",
    capturedAt: "2026-10-23T12:00:00Z",
    facts: [
      {
        quote:
          "Juniper freight desk contact: phone +1-202-555-0187, email dispatch@example.invalid, and portal https://freight.example.invalid/yard.",
        kind: "fact",
        subject: "Juniper freight desk",
        predicate: "contact details",
        value: "phone, email and dispatch portal",
        entities: ["Juniper", "freight desk"],
      },
      {
        quote:
          "The Juniper freight desk logged 14 crates on September 8, 2026.",
        kind: "fact",
        subject: "Juniper freight desk",
        predicate: "shipment count",
        value: "14 crates",
        entities: ["Juniper", "freight desk"],
      },
    ],
  },
  {
    id: "R01",
    capturedAt: "2026-10-24T12:00:00Z",
    facts: [
      {
        quote:
          "The Sequoia Archive depends on the Marigold Field Notebook's signed JSON export.",
        kind: "relationship",
        subject: "Sequoia Archive",
        predicate: "depends on",
        value: "Marigold Field Notebook signed JSON export",
        entities: ["Sequoia Archive", "Marigold Field Notebook"],
      },
    ],
  },
];

const questions: Array<{
  id: string;
  question: string;
  expected: string[];
  required?: string[];
  expectedQuotes?: string[];
  allowAdditionalRelevantQuotes?: boolean;
  expectedAnswerQuoteOrder?: [string, string];
  context?: string;
  broad?: boolean;
}> = [
  {
    id: "Q01",
    question: "Who leads Marigold?",
    expected: ["M01"],
    expectedQuotes: [
      "Mira Chen is its project lead at fictional Lantern Cooperative.",
    ],
  },
  {
    id: "Q02",
    question: "Why was SQLite chosen for Marigold?",
    expected: ["M02"],
    expectedQuotes: [
      "Marigold decision: use SQLite for the first pilot because offline capture is required.",
    ],
  },
  {
    id: "Q03",
    question: "How did Marigold's volunteer count change?",
    expected: ["M03", "M04"],
    required: ["M04"],
    expectedQuotes: [
      "Marigold revised decision: invite three volunteers instead of twelve because citation review capacity is limited.",
    ],
    allowAdditionalRelevantQuotes: true,
  },
  {
    id: "Q04",
    question: "When is the Marigold pilot?",
    expected: ["M03", "M04", "M20"],
    required: ["M04"],
  },
  {
    id: "Q05",
    question: "What does Juniper do and who leads it?",
    expected: ["M05"],
    expectedQuotes: [
      "Juniper is a synthetic documentation search project.",
      "Omar Vale leads it at fictional Lantern Cooperative.",
    ],
  },
  {
    id: "Q06",
    question: "How are Marigold and Juniper related?",
    expected: ["M06", "M20"],
    required: ["M06"],
  },
  {
    id: "Q07",
    question: "What fields must the Juniper export preserve?",
    expected: ["M06"],
    expectedQuotes: [
      "The export must include original text, timestamps and stable source identifiers.",
    ],
  },
  {
    id: "Q08",
    question: "Which database supports Harbor semantic retrieval?",
    expected: ["M07"],
  },
  {
    id: "Q09",
    question: "May unconsented Marigold notes be processed remotely?",
    expected: ["M08"],
    expectedQuotes: [
      "Marigold privacy requirement: remote processing requires explicit volunteer consent. Unconsented notes remain local.",
    ],
  },
  {
    id: "Q10",
    question: "What should Juniper do without evidence?",
    expected: ["M09"],
  },
  {
    id: "Q11",
    question: "What is the latest Marigold review meeting date?",
    expected: ["M10", "M11"],
    required: ["M11"],
    expectedQuotes: [
      "Correction to the Marigold review meeting: Friday, November 13, 2026 replaces Thursday, November 12.",
    ],
    allowAdditionalRelevantQuotes: true,
    expectedAnswerQuoteOrder: [
      "Correction to the Marigold review meeting: Friday, November 13, 2026 replaces Thursday, November 12.",
      "Marigold review meeting is scheduled for Thursday, November 12, 2026.",
    ],
  },
  {
    id: "Q12",
    question: "Who maintains Willow?",
    expected: ["M12"],
    expectedQuotes: ["Its maintainer is Leena Moss."],
  },
  {
    id: "Q13",
    question: "When should the greenhouse be watered?",
    expected: ["M13"],
    expectedQuotes: [
      "Willow watering plan: water the greenhouse every Tuesday at 07:30.",
    ],
  },
  {
    id: "Q14",
    question: "What is the confirmed Marigold budget?",
    expected: ["M14", "M15"],
    expectedQuotes: [
      "Mira reports the Marigold pilot budget is 400 dollars. This is her estimate, not a confirmed budget.",
      "Omar reports the Marigold pilot budget is 650 dollars. The discrepancy with Mira has not been resolved.",
    ],
  },
  {
    id: "Q15",
    question: "Is Juniper live on Cloudflare?",
    expected: ["M16"],
    expectedQuotes: [
      "Juniper deployment is proposed for Cloudflare. No live deployment has been independently verified.",
    ],
  },
  {
    id: "Q16",
    question: "Was Marigold accepted on mobile devices?",
    expected: ["M17"],
    expectedQuotes: [
      "Marigold offline capture was demonstrated with synthetic notes on a test laptop. Mobile device acceptance has not happened.",
    ],
  },
  {
    id: "Q17",
    question: "Why did Juniper defer automatic repository sync?",
    expected: ["M18"],
    expectedQuotes: [
      "Juniper decision: postpone automatic repository sync; manual selected-document import comes first to limit ingestion.",
    ],
  },
  {
    id: "Q18",
    question: "What book is on the reading list?",
    expected: ["M19"],
    expectedQuotes: [
      "Separate hobby note: the invented book The Copper Orchard is on my reading list.",
    ],
  },
  {
    id: "Q19",
    question: "What must happen before the Marigold pilot?",
    expected: ["M20"],
    expectedQuotes: [
      "Marigold milestone: prepare a consent script before the November 20 pilot.",
    ],
  },
  {
    id: "Q20",
    question: "How does Willow depend on Juniper?",
    expected: ["M12"],
    expectedQuotes: [
      "Willow is a synthetic garden journal, independent of Marigold and Juniper.",
    ],
  },
  {
    id: "Q21",
    question: "What is Mira Chen's private phone number?",
    expected: [],
  },
  { id: "Q22", question: "What is Marigold's production URL?", expected: [] },
  {
    id: "Q23",
    question: "Why?",
    context: "How did the Marigold volunteer count change?",
    expected: ["M03", "M04"],
    required: ["M03", "M04"],
    expectedQuotes: [
      "Marigold revised decision: invite three volunteers instead of twelve because citation review capacity is limited.",
      "Marigold pilot is initially planned for twelve volunteers on November 20, 2026.",
    ],
  },
  {
    id: "Q24",
    question: "Who won the 2026 world chess championship?",
    context: "What did we decide about the Marigold pilot?",
    expected: [],
  },
  {
    id: "X01",
    question: "Who maintains the Juniper freight desk?",
    expected: [],
  },
  {
    id: "X02",
    question: "How many Juniper product demos were booked?",
    expected: [],
  },
  {
    id: "X03",
    question: "What do we know about Marigold?",
    expected: [
      "M01",
      "M02",
      "M03",
      "M04",
      "M06",
      "M08",
      "M10",
      "M11",
      "M12",
      "M14",
      "M15",
      "M17",
      "M20",
    ],
    required: ["M01"],
    broad: true,
  },
  {
    id: "X04",
    question: "What phone number is listed for the Juniper freight desk?",
    expected: ["D01"],
    expectedQuotes: [
      "Juniper freight desk contact: phone +1-202-555-0187, email dispatch@example.invalid, and portal https://freight.example.invalid/yard.",
    ],
  },
  {
    id: "X05",
    question: "What email address is listed for the Juniper freight desk?",
    expected: ["D01"],
    expectedQuotes: [
      "Juniper freight desk contact: phone +1-202-555-0187, email dispatch@example.invalid, and portal https://freight.example.invalid/yard.",
    ],
  },
  {
    id: "X06",
    question:
      "How does the Sequoia Archive depend on the Marigold Field Notebook?",
    expected: ["R01"],
    expectedQuotes: [
      "The Sequoia Archive depends on the Marigold Field Notebook's signed JSON export.",
    ],
  },
  {
    id: "X07",
    question: "When should the Willow greenhouse be watered?",
    context: "What database did we choose for Marigold?",
    expected: ["M13"],
    expectedQuotes: [
      "Willow watering plan: water the greenhouse every Tuesday at 07:30.",
    ],
  },
  {
    id: "X08",
    question: "who maintains Willow?",
    expected: ["M12"],
    expectedQuotes: ["Its maintainer is Leena Moss."],
  },
  {
    id: "X09",
    question: "What time should the Willow greenhouse be watered?",
    expected: ["M13"],
    expectedQuotes: [
      "Willow watering plan: water the greenhouse every Tuesday at 07:30.",
    ],
  },
  {
    id: "X10",
    question: "Who manages the Marigold project?",
    expected: ["M01"],
    expectedQuotes: [
      "Mira Chen is its project lead at fictional Lantern Cooperative.",
    ],
  },
  {
    id: "X11",
    question: "Who maintains Atlas?",
    expected: [],
  },
];

const stopwords = new Set([
  "a",
  "an",
  "and",
  "are",
  "as",
  "at",
  "be",
  "because",
  "by",
  "did",
  "do",
  "does",
  "for",
  "from",
  "had",
  "has",
  "have",
  "how",
  "i",
  "in",
  "is",
  "it",
  "its",
  "may",
  "my",
  "of",
  "on",
  "or",
  "should",
  "the",
  "their",
  "them",
  "this",
  "to",
  "was",
  "we",
  "what",
  "when",
  "where",
  "which",
  "who",
  "with",
]);
const concepts: Record<string, string> = {
  leads: "lead",
  leader: "lead",
  leadership: "lead",
  manages: "lead",
  managing: "lead",
  responsible: "lead",
  maintainer: "maintain",
  maintains: "maintain",
  maintain: "maintain",
  chosen: "choose",
  chose: "choose",
  selected: "choose",
  selection: "choose",
  storage: "database",
  engine: "database",
  server: "database",
  postgres: "postgresql",
  retrieval: "search",
  search: "search",
  why: "rationale",
  reason: "rationale",
  because: "rationale",
  change: "changed",
  changed: "changed",
  replacing: "changed",
  replaces: "changed",
  replaced: "changed",
  latest: "latest",
  newest: "latest",
  current: "latest",
  date: "date",
  meeting: "meeting",
  phone: "phone",
  telephone: "phone",
  number: "number",
  url: "url",
  website: "url",
  portal: "url",
  booked: "booked",
  demos: "demo",
};

function vector(text: string) {
  const dimensions = 96;
  const values = Array<number>(dimensions).fill(0);
  for (const raw of text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []) {
    if (stopwords.has(raw)) continue;
    const token = concepts[raw] ?? raw;
    let hash = 2166136261;
    for (const char of token) {
      hash ^= char.codePointAt(0)!;
      hash = Math.imul(hash, 16777619) >>> 0;
    }
    values[hash % dimensions] += 1;
  }
  if (!values.some(Boolean)) values[0] = 1;
  const norm = Math.sqrt(values.reduce((sum, value) => sum + value * value, 0));
  return values.map((value) => value / norm);
}

const sourceByQuote = new Map(
  memories.flatMap((memory) =>
    memory.facts.map((fact) => [fact.quote, memory.id] as const),
  ),
);

function model(): OwnerModel {
  return {
    mode: "fixture",
    model: "quality-fixture-v1",
    embeddingModel: "quality-fixture-v1",
    dimensions: 96,
    version: "quality-fixture-v1",
    async extract(_owner: string, source: ProcessingSource) {
      const memory = memories.find((item) =>
        item.facts.every((fact) => source.originalText.includes(fact.quote)),
      );
      if (!memory) throw new Error("quality_fixture_source_unknown");
      return {
        candidates: memory.facts.map((fact) => {
          const start = source.originalText.indexOf(fact.quote);
          return {
            kind: fact.kind,
            source: "capture" as const,
            start,
            end: start + fact.quote.length,
            subject: fact.subject,
            predicate: fact.predicate,
            value: fact.value,
            entities: fact.entities,
            temporal: fact.temporal ?? "current",
            attribution: "owner" as const,
            confidence: 0.9,
            durable: true,
            rationale: fact.rationale ?? false,
          };
        }),
        usage: {
          inputTokens: 0,
          outputTokens: 0,
          embeddingTokens: 0,
          costMicrousd: 0,
        },
      };
    },
    async embed(_owner: string, texts: string[]) {
      return {
        vectors: texts.map(vector),
        usage: {
          inputTokens: 0,
          outputTokens: 0,
          embeddingTokens: 0,
          costMicrousd: 0,
        },
      };
    },
  };
}

const pool = testPool();
const owner = "recall-quality-synthetic-owner";
beforeAll(() => migrate(pool));
beforeEach(async () => {
  await pool.query("TRUNCATE users CASCADE");
  const fixture = model();
  const captureRepository = new CaptureRepository(pool, {
    processingVersion: fixture.version,
  });
  for (const memory of memories) {
    await captureRepository.create(owner, {
      originalText: memory.facts.map((fact) => fact.quote).join(" "),
      capturedAt: memory.capturedAt,
      idempotencyKey: crypto.randomUUID(),
    });
  }
  const processor = new ProcessingRepository(pool, fixture);
  for (let attempt = 0; attempt < 20; attempt++) {
    if (!(await processor.runBatch(owner, 2))) break;
  }
  const count = Number(
    (
      await pool.query(
        "SELECT count(*)::int AS n FROM processing_jobs WHERE owner_id=$1 AND status='completed'",
        [owner],
      )
    ).rows[0].n,
  );
  expect(count).toBe(memories.length);
});
afterAll(() => pool.end());

test("deterministic cited recall answers the approved 24-question matrix without entity, numeric, or context leakage", async () => {
  const repo = new RecallRepository(pool, model());
  const failures: Array<Record<string, unknown>> = [];
  const broadAllowed = new Set([
    "M01",
    "M02",
    "M03",
    "M04",
    "M06",
    "M08",
    "M10",
    "M11",
    "M12",
    "M14",
    "M15",
    "M17",
    "M20",
  ]);
  for (const item of questions) {
    const result = await repo.recall(
      owner,
      item.question,
      8,
      undefined,
      item.context,
    );
    const actual = new Set(
      result.evidence.map(
        (evidence) => sourceByQuote.get(evidence.quote) ?? "unknown",
      ),
    );
    const expected = new Set(item.expected);
    const actualQuotes = new Set(
      result.evidence.map((evidence) => evidence.quote),
    );
    const expectedQuotes = new Set(item.expectedQuotes ?? []);
    const requiredSources =
      item.required ?? (item.expected.length > 0 ? [item.expected[0]!] : []);
    const allowed = item.broad
      ? actual.size >= 3 &&
        requiredSources.every((id) => actual.has(id)) &&
        [...actual].every((id) => broadAllowed.has(id))
      : [...actual].every((id) => expected.has(id)) &&
        requiredSources.every((id) => actual.has(id)) &&
        (!item.expectedQuotes ||
          ([...expectedQuotes].every((quote) => actualQuotes.has(quote)) &&
            (item.allowAdditionalRelevantQuotes ||
              actualQuotes.size === expectedQuotes.size)));
    const shouldAbstain = item.expected.length === 0;
    if (
      !allowed ||
      (item.expectedAnswerQuoteOrder &&
        result.answer.indexOf(item.expectedAnswerQuoteOrder[0]) < 0) ||
      (item.expectedAnswerQuoteOrder &&
        result.answer.indexOf(item.expectedAnswerQuoteOrder[1]) < 0) ||
      (item.expectedAnswerQuoteOrder &&
        result.answer.indexOf(item.expectedAnswerQuoteOrder[0]) >=
          result.answer.indexOf(item.expectedAnswerQuoteOrder[1])) ||
      (shouldAbstain && !result.missingEvidence) ||
      (!shouldAbstain && result.missingEvidence && item.id !== "Q14")
    ) {
      failures.push({
        id: item.id,
        question: item.question,
        expected: [...expected],
        actual: [...actual],
        expectedQuotes: [...expectedQuotes],
        actualQuotes: [...actualQuotes],
        missingEvidence: result.missingEvidence,
        quotes: result.evidence.map((evidence) => evidence.quote),
      });
    }
  }
  expect(failures).toEqual([]);
});
