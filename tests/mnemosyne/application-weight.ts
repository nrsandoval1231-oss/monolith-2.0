import assert from "node:assert/strict";

export function intentSource(source: string, weight: "12" | "3") {
  const pattern = /\b12\s*\/\s*Math\.sqrt\(1\s*\+\s*rank\)/g;
  assert.equal(
    [...source.matchAll(pattern)].length,
    1,
    "Unexpected intent source",
  );
  return source.replace(pattern, `${weight} / Math.sqrt(1 + rank)`);
}
