import test from "node:test";
import assert from "node:assert/strict";
import { validateCandidates } from "@monolith/memory";
import { extractSprint004, sourceSegments } from "./sprint-004-extraction.mjs";

test("segments preserve exact codepoint spans across emoji, punctuation and line breaks", () => {
  const source =
    "🌱 Atlas\nNori chose Atlas; Cedar costs 12.50. Use v2.1 after review.";
  const spans = sourceSegments(source);
  assert.deepEqual(
    spans.map(({ start, end }) =>
      Array.from(source).slice(start, end).join(""),
    ),
    [
      "🌱 Atlas",
      "Nori chose Atlas;",
      "Cedar costs 12.50.",
      "Use v2.1 after review.",
    ],
  );
});

test("title offsets stay in code points and future years are not historical", () => {
  const originalText = "🌱 Atlas plan\n\nNori approved Atlas.";
  const { candidates } = extractSprint004({ originalText });
  assert.equal(candidates.length, 1);
  assert.equal(
    Array.from(originalText)
      .slice(candidates[0].start, candidates[0].end)
      .join(""),
    "Nori approved Atlas.",
  );

  const future = extractSprint004({
    originalText: "Atlas timeline\n\nAtlas will launch in 2030.",
    capturedAt: "2027-01-01T00:00:00.000Z",
  });
  assert.equal(future.candidates[0].temporal, "uncertain");

  const past = extractSprint004({
    originalText: "Atlas timeline\n\nAtlas was approved in 2025.",
    capturedAt: "2027-01-01T00:00:00.000Z",
  });
  assert.equal(past.candidates[0].temporal, "historical");
});

test("candidate retains negation, uncertainty, attribution and rationale as exact source spans", () => {
  const originalText =
    "Atlas Plan\n\nNori did not approve Atlas in 2025. Maybe Atlas will launch. Priya said “Atlas is blocked by Cedar.”\nWe chose Cedar because it has exact citations.";
  const { candidates } = extractSprint004({ originalText });
  const points = Array.from(originalText);
  const quoted = candidates.map((candidate) => ({
    ...candidate,
    quote: points.slice(candidate.start, candidate.end).join(""),
  }));
  assert.equal(quoted[0].quote, "Nori did not approve Atlas in 2025.");
  assert.equal(quoted[0].temporal, "historical");
  assert.equal(quoted[1].temporal, "uncertain");
  assert.equal(quoted[2].attribution, "uncertain");
  assert.equal(quoted[3].rationale, true);
  assert.ok(
    quoted.every(({ quote, start, end }) => end > start && quote.length > 0),
  );

  const source = {
    captureId: "capture-test",
    capturedAt: "2026-12-01T12:00:00.000Z",
    originalText,
    correction: null,
  };
  const normalized = validateCandidates(source, candidates);
  assert.ok(
    normalized.every(
      (candidate) =>
        points.slice(candidate.start, candidate.end).join("") ===
        candidate.quote,
    ),
  );
  assert.ok(!normalized.some(({ quote }) => quote.includes("Maybe")));
  assert.ok(
    normalized.some(
      ({ quote, attribution }) =>
        quote.includes("Priya said") && attribution === "uncertain",
    ),
  );
});
