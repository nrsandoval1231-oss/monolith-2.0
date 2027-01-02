import { test, expect } from "vitest";
import { sentences, noteAnswerMessage } from "@monolith/memory";
import { captures, dataset, sha256 } from "../../longmemeval/corpus";
import { confirm, diagnose, result, screen, verifyRow } from "./audit";
import { replay } from "./check";

const hash = sha256("test");
const question = "How many?";
const savedAt = "2025-03-01T00:00:00.000Z";
const source = captures(
  [
    {
      capturedAt: savedAt,
      turns: [
        { role: "user", content: "Two. 🧑🏿‍🚀  " },
        { role: "assistant", content: "Agreed.\r\n" },
      ],
    },
  ],
  0,
);
const [{ id, text }] = source;
const ref = {
  questionId: "test",
  answer: "Two",
  abstention: false,
  kind: "temporal-reasoning",
  sessions: new Set([0]),
  turns: [{ session: 0, turn: 0 }],
};
const message = noteAnswerMessage({
  question,
  delivery: { selected: 1, partial: 0, omitted: 0, unavailable: 0 },
  items: [
    {
      n: 1,
      savedAt,
      source: "ChatGPT",
      savedDay: savedAt.slice(0, 10),
      passage: [{ text }],
    },
  ],
});
const row = result.parse({
  questionId: "test",
  questionIndex: 0,
  kind: ref.kind,
  config: "E",
  latencyMs: 1,
  rssBytes: 10,
  cpuUs: 1,
  prediction: "Two",
  fallback: false,
  disposition: "answered",
  judgmentError: false,
  flaggedClaims: 0,
  citations: { exact: 1, total: 1, invalidClaimReferences: 0 },
  judgment: {
    correct: false,
    supported: [true],
    latencyMs: 1,
    inputTokens: 8,
    outputTokens: 1,
  },
  usage: {
    calls: 1,
    unsettledCalls: 0,
    inputTokens: 300,
    outputTokens: 10,
    costMicrousd: 0,
  },
  writes: [
    {
      candidates: [id],
      omitted: [],
      shortened: [],
      unreportedClips: [],
      unreportedOmissions: [],
      validated: true,
      items: [
        {
          captureId: id,
          n: 1,
          spans: sentences(text).map(({ start, end }) => ({
            start,
            end,
            correction: false,
          })),
        },
      ],
      reasoning: true,
      sha256: sha256(message),
      bytes: Buffer.byteLength(message),
      rankedMessages: true,
      rankedConversations: true,
      representedMessages: true,
      deliveredConversations: true,
      intactMessages: true,
      annotatedMessages: { total: 1, ranked: 1, represented: 1, intact: 1 },
    },
  ],
});

test("reconstructs exact source Unicode and boundary whitespace, rejects falsified writer results", () => {
  verifyRow(row, true);
  replay(source, question, ref, row);
  const edited = structuredClone(row);
  edited.writes[0].sha256 = hash;
  expect(() => replay(source, question, ref, edited)).toThrow();
  edited.writes[0].items[0].spans[0].end++;
  expect(() => replay(source, question, ref, edited)).toThrow();
  expect(() => verifyRow(row, false)).toThrow();
});
test("incorrect temporal case with intact evidence has no presumed reasoning cause", () => {
  expect(diagnose([row], hash).counts.unresolved).toBe(1);
  const annotations = {
    resultsSha256: hash,
    findings: [
      { questionIndex: 0, cause: "entityResolution", evidenceSha256: hash },
    ],
  };
  expect(diagnose([row], hash, annotations).counts.entityResolution).toBe(1);
  expect(() => diagnose([row], sha256("other"), annotations)).toThrow();
  expect(() =>
    diagnose([{ ...row, judgment: null }], hash, annotations),
  ).toThrow();
});
test("both writer attempts and the full judged public cohort must clear the floors", () => {
  const cover = {
    answerable: 470,
    allMessagesIntact: 461,
    allConversationsRepresented: 466,
  };
  const summary = {
    questions: 500,
    fullRun: true,
    firstInput: cover,
    finalInput: cover,
    accuracy: { total: 500, judged: 500, correct: 475 },
    abstention: { total: 30, judged: 30, correct: 28 },
    integrity: {
      unreportedClips: 0,
      unreportedOmissions: 0,
      invalidClaimReferences: 0,
      directPassages: 500,
      exactDirectPassages: 500,
      judgmentErrors: 0,
    },
  };
  const rows = Array(500).fill(row);
  expect(screen(summary, rows, true).eligible).toBe(false);
  expect(screen(summary, rows, true, true).eligible).toBe(true);
  expect(screen(summary, rows, false, true).eligible).toBe(false);
  for (const update of [
    { firstInput: { ...cover, allMessagesIntact: 460 } },
    { finalInput: { ...cover, allConversationsRepresented: 465 } },
    { accuracy: { ...summary.accuracy, correct: 474 } },
    { abstention: { ...summary.abstention, judged: 29 } },
    { fullRun: false },
    { integrity: { ...summary.integrity, unreportedClips: 1 } },
  ])
    expect(screen({ ...summary, ...update }, rows, true, true).eligible).toBe(
      false,
    );
});
test("independent attestation must match the frozen candidate, digest and population", () => {
  const external = {
    version: 1,
    candidateSha256: hash,
    corpusSha256: sha256("independent"),
    resultsSha256: sha256("external"),
    independent: true,
    fresh: true,
    synthetic: true,
    sealed: true,
    questions: 500,
    judged: 500,
    correct: 475,
    abstentions: 35,
    abstentionsJudged: 35,
    allCategoriesJudged: true,
    ownerIsolationChecked: true,
    revisionEligibilityChecked: true,
    privacyRegressions: 0,
    silentClips: 0,
    unreportedOmissions: 0,
    invalidCitations: 0,
    costMicrousd: 0,
    inputTokens: 10,
    outputTokens: 5,
    elapsedMs: 10,
  };
  const verify = (update: object, expected?: string) => {
    const bytes = Buffer.from(JSON.stringify({ ...external, ...update }));
    return confirm(bytes, expected ?? sha256(bytes), hash, sha256("public"));
  };
  expect(verify({}).passed).toBe(true);
  expect(verify({ correct: 474 }).passed).toBe(false);
  expect(verify({ privacyRegressions: 1 }).passed).toBe(false);
  expect(() => verify({}, hash)).toThrow();
  for (const update of [
    { questions: 499 },
    { judged: 499 },
    { candidateSha256: sha256("wrong") },
    { fresh: false },
    { corpusSha256: dataset.sha256 },
    { answers: [] },
    { abstentionsJudged: 34 },
  ])
    expect(() => verify(update)).toThrow();
});
