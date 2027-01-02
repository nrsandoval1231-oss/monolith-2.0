import assert from "node:assert/strict";
import { z } from "zod";
import { dataset, sha256 } from "../../longmemeval/corpus";

const count = z.int().nonnegative();
const positive = z.int().positive();
const latency = z.number().nonnegative();
const digest = z.string().regex(/^[0-9a-f]{64}$/);
const id = z.string().min(1);
const yes = z.literal(true);
const tokens = { inputTokens: positive, outputTokens: positive };
const trace = z.object({
  candidates: z.array(id),
  omitted: z.array(id),
  shortened: z.array(id),
  items: z.array(
    z.object({
      n: positive,
      captureId: id,
      spans: z
        .array(
          z.object({
            start: count,
            end: positive,
            correction: z.literal(false),
          }),
        )
        .min(1),
    }),
  ),
  reasoning: z.boolean(),
  sha256: digest,
  bytes: positive,
  unreportedOmissions: z.array(id),
  unreportedClips: z.array(id),
  validated: z.boolean(),
  rankedMessages: z.boolean().nullable(),
  rankedConversations: z.boolean().nullable(),
  representedMessages: z.boolean().nullable(),
  intactMessages: z.boolean().nullable(),
  deliveredConversations: z.boolean().nullable(),
  annotatedMessages: z
    .object({
      total: positive,
      ranked: count,
      represented: count,
      intact: count,
    })
    .nullable(),
});
export const result = z.object({
  config: z.literal("E"),
  questionIndex: count,
  questionId: id,
  kind: id,
  latencyMs: latency,
  cpuUs: count,
  rssBytes: positive,
  prediction: z.string().trim().min(1).nullable(),
  fallback: z.boolean(),
  disposition: z
    .enum(["answered", "partial", "unknown", "clarify", "conflict", "changed"])
    .optional(),
  citations: z.object({
    total: count,
    exact: count,
    invalidClaimReferences: count,
  }),
  flaggedClaims: count,
  judgmentError: z.boolean(),
  judgment: z
    .object({
      correct: z.boolean(),
      supported: z.array(z.boolean()),
      latencyMs: latency,
      ...tokens,
    })
    .nullable(),
  usage: z
    .object({
      calls: count,
      unsettledCalls: count,
      inputTokens: count,
      outputTokens: count,
      costMicrousd: count,
    })
    .nullable(),
  writes: z.array(trace),
});
type Row = z.infer<typeof result>;

const model = z.object({
  model: id,
  revision: z.string().regex(/^sha256:[0-9a-f]{64}$/),
});
export const preflight = z.object({
  version: z.literal(1),
  passed: yes,
  costMicrousd: z.literal(0),
  reader: model,
  judge: model,
  artifactsVerified: yes,
  modelsListed: yes,
  controls: z.object({
    cited: yes,
    unknown: yes,
    longBytes: positive,
    positive: yes,
    negative: yes,
  }),
  readerCalls: z
    .array(z.object({ ...tokens, latencyMs: latency, bytes: positive }))
    .length(3),
  judgeCalls: z
    .array(
      z.object({
        ...tokens,
        latencyMs: latency,
        correct: z.boolean(),
        supported: z.array(z.boolean()),
      }),
    )
    .length(2),
});
export const inference = z.object({
  readerModel: id,
  judgeModel: id,
  readerRevision: model.shape.revision,
  judgeRevision: model.shape.revision,
});

export function verifyRow(row: Row, live: boolean) {
  const abstains = row.kind === "abstention";
  assert(row.citations.exact <= row.citations.total);
  if (!live)
    assert(
      !row.judgment && !row.prediction && !row.usage && !row.judgmentError,
    );
  if (row.judgment) assert(!row.judgmentError && row.prediction);
  if (!row.fallback)
    assert(
      row.writes.some((w) => w.validated) &&
        row.disposition &&
        row.disposition !== "changed",
    );
  for (const [i, w] of row.writes.entries()) {
    assert(w.bytes <= (i === 0 ? 43200 : 48000));
    const seen = new Set(w.candidates),
      included = new Set(w.items.map((item) => item.captureId));
    assert.equal(seen.size, w.candidates.length);
    assert.equal(included.size, w.items.length);
    assert.equal(included.size + w.omitted.length, seen.size);
    assert.deepEqual(new Set([...included, ...w.omitted]), seen);
    assert(w.shortened.every((k) => included.has(k)));
    for (const [j, item] of w.items.entries()) {
      assert.equal(item.n, j + 1);
      let end = 0;
      for (const span of item.spans) {
        assert(span.start >= end && span.end > span.start);
        end = span.end;
      }
    }
    for (const status of [
      w.rankedMessages,
      w.rankedConversations,
      w.deliveredConversations,
      w.representedMessages,
      w.intactMessages,
      w.annotatedMessages,
    ])
      assert.equal(status === null, abstains);
    if (w.deliveredConversations) assert(w.rankedConversations);
    const a = w.annotatedMessages;
    if (a) {
      assert(
        a.total >= a.ranked &&
          a.ranked >= a.represented &&
          a.represented >= a.intact,
      );
      assert.equal(a.total === a.ranked, w.rankedMessages);
      assert.equal(a.total === a.represented, w.representedMessages);
      assert.equal(a.total === a.intact, w.intactMessages);
    }
  }
}

const causes = [
  "retrieval",
  "evidenceDelivery",
  "entityResolution",
  "temporalReasoning",
  "multiHop",
  "answerSynthesis",
  "abstention",
  "unresolved",
] as const;
const review = z.strictObject({
  supportAndWarningsReviewSha256: digest.optional(),
  resultsSha256: digest,
  findings: z.array(
    z.strictObject({
      questionIndex: count,
      cause: z.enum(causes),
      evidenceSha256: digest,
    }),
  ),
});
export function diagnose(
  rows: Row[],
  resultsSha256: string,
  adjudication?: unknown,
) {
  const failures = rows.filter((r) => r.judgment?.correct === false);
  const findings = new Map<number, string>();
  let supportAndWarningsReviewed = false;
  if (adjudication !== undefined) {
    const notes = review.parse(adjudication);
    assert.equal(notes.resultsSha256, resultsSha256);
    supportAndWarningsReviewed = !!notes.supportAndWarningsReviewSha256;
    for (const f of notes.findings) {
      assert(
        !findings.has(f.questionIndex) &&
          failures.some((r) => r.questionIndex === f.questionIndex),
      );
      findings.set(f.questionIndex, f.cause);
    }
  }
  const counts = Object.fromEntries(causes.map((name) => [name, 0]));
  const cases = failures.map((row) => {
    const last = row.fallback
      ? undefined
      : [...row.writes].reverse().find((w) => w.validated);
    const observed =
      row.kind === "abstention"
        ? "abstention"
        : !last
          ? "unresolved"
          : !last.rankedMessages || !last.rankedConversations
            ? "retrieval"
            : !last.intactMessages || !last.deliveredConversations
              ? "evidenceDelivery"
              : row.disposition === "unknown"
                ? "abstention"
                : "unresolved";
    const reviewed = findings.get(row.questionIndex);
    counts[reviewed ?? observed]++;
    return { index: row.questionIndex, kind: row.kind, observed, reviewed };
  });
  return {
    supportAndWarningsReviewed,
    counts,
    cases,
    unjudged: rows.filter((r) => !r.judgment).length,
  };
}

const cover = z.object({
  answerable: count,
  allMessagesIntact: count,
  allConversationsRepresented: count,
});
const grades = z.object({ total: count, judged: count, correct: count });
const aggregate = z.object({
  questions: count,
  fullRun: z.boolean(),
  firstInput: cover,
  finalInput: cover,
  accuracy: grades.or(z.literal("PENDING")),
  abstention: grades.or(z.literal("PENDING")),
  integrity: z.object({
    unreportedClips: count,
    unreportedOmissions: count,
    invalidClaimReferences: count,
    directPassages: count,
    exactDirectPassages: count,
    judgmentErrors: count,
  }),
});
export function screen(
  summary: unknown,
  rows: Row[],
  live: boolean,
  reviewed = false,
) {
  const s = aggregate.parse(summary);
  const complete =
    s.fullRun &&
    s.questions === 500 &&
    rows.length === 500 &&
    s.firstInput.answerable === 470 &&
    s.finalInput.answerable === 470;
  const meets = (c: z.infer<typeof cover>) =>
    complete &&
    c.allMessagesIntact >= 461 &&
    c.allConversationsRepresented >= 466;
  const a = s.accuracy,
    b = s.abstention,
    t = s.integrity;
  const checks = {
    complete,
    firstInput: meets(s.firstInput),
    finalInput: meets(s.finalInput),
    judgment:
      live &&
      a !== "PENDING" &&
      a.total === 500 &&
      a.judged === 500 &&
      b !== "PENDING" &&
      b.judged === 30 &&
      b.total === 30 &&
      t.judgmentErrors === 0,
    accuracy: a !== "PENDING" && a.correct >= 475,
    supportAndWarningsReviewed: reviewed,
    sourceIntegrity:
      !t.unreportedClips &&
      !t.unreportedOmissions &&
      !t.invalidClaimReferences &&
      t.directPassages === t.exactDirectPassages,
    usage:
      live &&
      rows.every(
        (r) =>
          r.prediction &&
          r.judgment &&
          r.usage &&
          !r.usage.unsettledCalls &&
          !r.usage.costMicrousd &&
          (!r.writes.length || r.usage.calls > 0),
      ),
  };
  return { checks, eligible: Object.values(checks).every(Boolean) };
}

// Only one independently controlled aggregate may cross the blind boundary.
const blind = z.strictObject({
  version: z.literal(1),
  candidateSha256: digest,
  corpusSha256: digest,
  resultsSha256: digest,
  independent: yes,
  fresh: yes,
  sealed: yes,
  synthetic: yes,
  questions: z.literal(500),
  judged: z.literal(500),
  correct: count.max(500),
  abstentions: positive.max(499),
  abstentionsJudged: positive.max(499),
  allCategoriesJudged: yes,
  ownerIsolationChecked: yes,
  revisionEligibilityChecked: yes,
  privacyRegressions: count,
  silentClips: count,
  unreportedOmissions: count,
  invalidCitations: count,
  costMicrousd: z.literal(0),
  inputTokens: positive,
  outputTokens: positive,
  elapsedMs: positive,
});
export function confirm(
  bytes: Buffer,
  expected: string,
  candidate: string,
  publicResults: string,
) {
  assert.equal(sha256(bytes), digest.parse(expected));
  const r = blind.parse(JSON.parse(bytes.toString("utf8")));
  assert.equal(r.candidateSha256, candidate);
  assert.notEqual(r.corpusSha256, dataset.sha256);
  assert.notEqual(r.resultsSha256, publicResults);
  assert.equal(r.abstentions, r.abstentionsJudged);
  return {
    receiptSha256: expected,
    corpusSha256: r.corpusSha256,
    passed:
      r.correct >= 475 &&
      !r.privacyRegressions &&
      !r.silentClips &&
      !r.unreportedOmissions &&
      !r.invalidCitations,
  };
}
