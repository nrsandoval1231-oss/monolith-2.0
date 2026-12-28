/**
 * Score a completion-run.mjs output against a dataset's answer key. The only step that reads a key.
 *
 *   node tests/recall-benchmark/score-answers.mjs out.json tests/recall-benchmark/<dataset>/key.jsonl
 *
 * A question is declined when no sentence was released or the answer says unknown. An answerable one is
 * right when it was answered, every required fact matches and no forbidden claim does; any other is right
 * when declined.
 */
import { readFileSync } from "node:fs";

/** Listed on its own as well; its scoring is unchanged. */
const APART = "hq050";

const [run, keyFile] = process.argv.slice(2);
if (!run || !keyFile) throw new Error("Supply <run.json> <key.jsonl>");
const keys = new Map(
  readFileSync(keyFile, "utf8")
    .split(/\r?\n/u)
    .filter((line) => line.trim())
    .map((line) => JSON.parse(line))
    .map((key) => [key.id, key]),
);
const matches = (pattern, text) => new RegExp(pattern, "iu").test(text);

const table = new Map();
const wrong = [];
const apart = [];
const latencies = [];
const citations = { valid: 0, total: 0 };
const warned = { right: 0, wrong: 0 };
const nearest = { valid: 0, total: 0 };
let retries = 0;
/** Questions where no written answer was available, and those a decline came from only that. */
let fallbacks = 0;
let declinedByFallback = 0;
/** Questions with a needed note that the record held only as its best sentence. */
let shortened = 0;
for (const result of JSON.parse(readFileSync(run, "utf8")).results) {
  const key = keys.get(result.id);
  const claims = (result.parts ?? []).filter((part) => part.kind === "claim");
  const text = claims
    .map((claim) => claim.text)
    .join(" ")
    .replaceAll("\u2011", "-")
    .replaceAll("\u202f", " ");
  const declined =
    !text || result.disposition === "unknown" || !result.disposition;
  const missed = key.requiredFacts
    .filter((fact) => !matches(fact.match, text))
    .map((fact) => fact.fact);
  const bad = key.forbidden
    .filter((claim) => matches(claim.match, text))
    .map((claim) => claim.claim);
  const right = key.answerable
    ? !declined && !missed.length && !bad.length && !result.error
    : declined;
  const holds = (ids) =>
    key.requiredNoteIds.every((id) => (ids ?? []).includes(id));
  for (const group of [
    key.category,
    key.answerable ? "ANSWERABLE" : "NOT IN YOUR NOTES",
  ]) {
    const row = table.get(group) ?? [0, 0, 0, 0];
    row[0] += right;
    row[1] += 1;
    row[2] += holds(result.found);
    row[3] += holds(result.recorded);
    table.set(group, row);
  }
  citations.valid += result.citations?.valid ?? 0;
  citations.total += result.citations?.total ?? 0;
  nearest.valid += result.nearest?.valid ?? 0;
  nearest.total += result.nearest?.total ?? 0;
  fallbacks += Boolean(result.fallback);
  declinedByFallback += Boolean(!key.answerable && right && result.fallback);
  if (claims.some((claim) => claim.unverified || claim.warnings))
    warned[right ? "right" : "wrong"] += 1;
  retries += Boolean(result.retry?.searched);
  shortened += key.requiredNoteIds.some((id) =>
    result.records?.some((record) => record.shortened.includes(id)),
  );
  latencies.push(result.latencyMs);
  const listing = [
    `${result.id} ${key.category} ${right ? "right" : "WRONG"} ${result.disposition ?? result.error} found=${holds(result.found) ? "ok" : "MISSING"} recorded=${holds(result.recorded) ? "ok" : "MISSING"}`,
    `  ${result.question}`,
    `  want ${key.answerable ? JSON.stringify(missed) : "not in your notes"}${bad.length ? ` BAD ${JSON.stringify(bad)}` : ""}`,
    ...claims.map(
      (claim) =>
        `   + ${claim.text}${claim.unverified ? ` [unverified ${claim.unverified.join(", ")}]` : ""}${claim.warnings ? ` [${claim.warnings.join(", ")}]` : ""}`,
    ),
  ].join("\n");
  if (result.id === APART) apart.push(listing);
  if (!right) wrong.push(listing);
}

console.log("category: right/total, needed notes found, needed notes recorded");
for (const [group, [right, total, found, recorded]] of table)
  console.log(
    `${group}: ${right}/${total}, found ${found}, recorded ${recorded}`,
  );
console.log(`valid citations: ${citations.valid}/${citations.total}`);
console.log(`nearest notes that open: ${nearest.valid}/${nearest.total}`);
console.log(
  `written answer unavailable: ${fallbacks}, of which not in your notes and declined only by that: ${declinedByFallback}`,
);
console.log(`questions with a needed note cut to one sentence: ${shortened}`);
console.log(
  `answers with a warning: ${warned.right} right, ${warned.wrong} wrong`,
);
latencies.sort((a, b) => a - b);
const at = (p) => latencies[Math.max(0, Math.ceil(p * latencies.length) - 1)];
console.log(
  `questions ${latencies.length}, latency p50 ${at(0.5)} ms, p95 ${at(0.95)} ms, retries ${retries}`,
);
console.log(`\nwrong or missed (${wrong.length}):\n${wrong.join("\n\n")}`);
if (apart.length) console.log(`\nlisted apart:\n${apart.join("\n\n")}`);
