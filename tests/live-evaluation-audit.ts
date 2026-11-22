import type { RecallResponse } from "../packages/contracts/src/intelligence";

export interface RecallAuditInput {
  response: RecallResponse;
  sources: Record<string, { corpusId: string; originalText: string }>;
  expectedSources: string[];
}

export interface RecallAudit {
  relevantSources: string[];
  unexpectedSources: string[];
  missingExpectedSources: string[];
  allEvidenceValid: boolean;
  citationsPresentWhenEvidence: boolean;
  everyCitationValid: boolean;
  counts: {
    evidence: number;
    validEvidence: number;
    invalidEvidence: number;
    citations: number;
    validCitations: number;
    invalidCitations: number;
  };
  missingEvidence: boolean;
  resultState: "abstained" | "answered" | "empty";
  descriptive: {
    precision: number | null;
    recall: number | null;
    humanQualityReviewed: false;
  };
}

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(text),
  );
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

/**
 * Deterministically checks returned evidence and answer citation references.
 * This does not assess whether an answer is factually correct or useful.
 */
export async function auditRecall({
  response,
  sources,
  expectedSources,
}: RecallAuditInput): Promise<RecallAudit> {
  const expected = [...new Set(expectedSources)];
  const mappedSources: string[] = [];
  const unexpectedSources: string[] = [];
  let validEvidence = 0;

  for (const evidence of response.evidence) {
    const source = sources[evidence.captureId];
    if (source) {
      mappedSources.push(source.corpusId);
      const points = Array.from(source.originalText);
      const spanIsValid =
        Number.isInteger(evidence.spanStart) &&
        Number.isInteger(evidence.spanEnd) &&
        evidence.spanStart >= 0 &&
        evidence.spanEnd > evidence.spanStart &&
        evidence.spanEnd <= points.length &&
        points.slice(evidence.spanStart, evidence.spanEnd).join("") ===
          evidence.quote;
      const hashIsValid =
        /^[a-f0-9]{64}$/i.test(evidence.sourceSha256) &&
        (await sha256(source.originalText)) ===
          evidence.sourceSha256.toLowerCase();
      if (spanIsValid && hashIsValid) validEvidence++;
    } else {
      unexpectedSources.push(evidence.captureId);
    }
  }

  const returnedSources = [...new Set(mappedSources)];
  const relevantSources = returnedSources.filter((source) =>
    expected.includes(source),
  );
  for (const source of returnedSources)
    if (!expected.includes(source)) unexpectedSources.push(source);
  const uniqueUnexpectedSources = [...new Set(unexpectedSources)];
  const missingExpectedSources = expected.filter(
    (source) => !relevantSources.includes(source),
  );

  const citationReferences = [...response.answer.matchAll(/\[([^\]]*)\]/g)].map(
    (match) => match[1]!,
  );
  // Hash checks are asynchronous; resolve them without making the audit nondeterministic.
  const citationValidity = await Promise.all(
    citationReferences.map(async (reference) => {
      if (!/^[1-9]\d*$/.test(reference)) return false;
      const evidence = response.evidence[Number(reference) - 1];
      if (!evidence) return false;
      const source = sources[evidence.captureId];
      if (!source) return false;
      const points = Array.from(source.originalText);
      return (
        Number.isInteger(evidence.spanStart) &&
        Number.isInteger(evidence.spanEnd) &&
        evidence.spanStart >= 0 &&
        evidence.spanEnd > evidence.spanStart &&
        evidence.spanEnd <= points.length &&
        points.slice(evidence.spanStart, evidence.spanEnd).join("") ===
          evidence.quote &&
        /^[a-f0-9]{64}$/i.test(evidence.sourceSha256) &&
        (await sha256(source.originalText)) ===
          evidence.sourceSha256.toLowerCase()
      );
    }),
  );
  const citationsPresentWhenEvidence =
    response.evidence.length === 0 || citationReferences.length > 0;
  const counts = {
    evidence: response.evidence.length,
    validEvidence,
    invalidEvidence: response.evidence.length - validEvidence,
    citations: citationReferences.length,
    validCitations: citationValidity.filter(Boolean).length,
    invalidCitations: citationValidity.filter((valid) => !valid).length,
  };
  const missingEvidence =
    response.missingEvidence || response.evidence.length === 0;
  const resultState = response.missingEvidence
    ? "abstained"
    : !response.answer.trim() && response.evidence.length === 0
      ? "empty"
      : "answered";
  const precision =
    relevantSources.length + uniqueUnexpectedSources.length === 0
      ? null
      : relevantSources.length /
        (relevantSources.length + uniqueUnexpectedSources.length);
  const recall =
    expected.length === 0
      ? null
      : (expected.length - missingExpectedSources.length) / expected.length;

  return {
    relevantSources,
    unexpectedSources: uniqueUnexpectedSources,
    missingExpectedSources,
    allEvidenceValid: counts.invalidEvidence === 0,
    citationsPresentWhenEvidence,
    everyCitationValid:
      citationsPresentWhenEvidence && counts.invalidCitations === 0,
    counts,
    missingEvidence,
    resultState,
    descriptive: { precision, recall, humanQualityReviewed: false },
  };
}
