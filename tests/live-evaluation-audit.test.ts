import { expect, test } from "vitest";
import type {
  MemoryEvidence,
  RecallResponse,
} from "../packages/contracts/src/intelligence";
import { auditRecall } from "./live-evaluation-audit";

const originalText = "A😀B café";
const captureId = "capture-1";
const sources = { [captureId]: { corpusId: "M01", originalText } };

async function hash(text: string) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(text),
  );
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

async function fixture(overrides: Partial<MemoryEvidence> = {}) {
  const evidence = {
    id: "memory-1",
    captureId,
    sourceKind: "capture",
    correctionId: null,
    quote: "😀B",
    spanStart: 1,
    spanEnd: 3,
    sourceSha256: await hash(originalText),
    text: "Emoji followed by B",
    kind: "fact",
    confidence: 1,
    attribution: "owner",
    hasRationale: false,
    reviewVersion: 0,
    reviewOrigin: null,
    reviewState: "unreviewed",
    temporalState: "current",
    model: "synthetic",
    processingVersion: "test",
    extractedAt: "2026-11-01T00:00:00.000Z",
    capturedAt: "2026-11-01T00:00:00.000Z",
    entities: [],
    subject: "",
    predicate: "is",
    value: "😀B",
    score: 1,
    relevance: { semantic: 1, keyword: 0, entity: 0, recency: 0 },
    ...overrides,
  } as MemoryEvidence;
  return {
    mode: "fixture",
    answer: "The source says “😀B” [1]",
    evidence: [evidence],
    relationships: [],
    uncertainties: [],
    missingEvidence: false,
  } satisfies RecallResponse;
}

test("validates source mapping, exact Unicode code-point span, hash and numbered citation", async () => {
  const result = await auditRecall({
    response: await fixture(),
    sources,
    expectedSources: ["M01", "M02"],
  });

  expect(result).toMatchObject({
    relevantSources: ["M01"],
    unexpectedSources: [],
    missingExpectedSources: ["M02"],
    allEvidenceValid: true,
    citationsPresentWhenEvidence: true,
    everyCitationValid: true,
    counts: {
      evidence: 1,
      validEvidence: 1,
      invalidEvidence: 0,
      citations: 1,
      validCitations: 1,
      invalidCitations: 0,
    },
    descriptive: { precision: 1, recall: 0.5, humanQualityReviewed: false },
  });
});

test.each([
  ["corrupt span", { spanEnd: 2 }],
  ["corrupt quote", { quote: "AB" }],
  ["corrupt hash", { sourceSha256: "0".repeat(64) }],
  ["foreign capture", { captureId: "outside-corpus" }],
] as const)("rejects %s evidence", async (_label, override) => {
  const result = await auditRecall({
    response: await fixture(override),
    sources,
    expectedSources: ["M01"],
  });
  expect(result.allEvidenceValid).toBe(false);
  expect(result.everyCitationValid).toBe(false);
  expect(result.counts.invalidEvidence).toBe(1);
  expect(result.counts.invalidCitations).toBe(1);
});

test.each(["[0]", "[2]", "[abc]"])(
  "rejects an invalid citation reference %s",
  async (reference) => {
    const response = await fixture();
    response.answer = `Answer ${reference}`;
    const result = await auditRecall({
      response,
      sources,
      expectedSources: ["M01"],
    });
    expect(result.citationsPresentWhenEvidence).toBe(true);
    expect(result.everyCitationValid).toBe(false);
    expect(result.counts.invalidCitations).toBe(1);
  },
);

test("does not treat a sourced answer without citations as valid", async () => {
  const response = await fixture();
  response.answer = "Uncited answer";
  const result = await auditRecall({
    response,
    sources,
    expectedSources: ["M01"],
  });
  expect(result.citationsPresentWhenEvidence).toBe(false);
  expect(result.everyCitationValid).toBe(false);
  expect(result.counts.citations).toBe(0);
});

test("keeps unsupported abstention distinct from an empty response", async () => {
  const abstention = await auditRecall({
    response: {
      ...(await fixture()),
      answer: "I could not find supporting evidence.",
      evidence: [],
      missingEvidence: true,
    },
    sources,
    expectedSources: [],
  });
  const empty = await auditRecall({
    response: {
      ...(await fixture()),
      answer: "",
      evidence: [],
      missingEvidence: false,
    },
    sources,
    expectedSources: [],
  });

  expect(abstention).toMatchObject({
    missingEvidence: true,
    resultState: "abstained",
    everyCitationValid: true,
    descriptive: { precision: null, recall: null, humanQualityReviewed: false },
  });
  expect(empty).toMatchObject({
    missingEvidence: true,
    resultState: "empty",
    everyCitationValid: true,
  });
});
