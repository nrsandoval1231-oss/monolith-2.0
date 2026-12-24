// Score public labels after inference; this program never calls a model.
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";

const { values } = parseArgs({
  options: {
    notes: { type: "string" },
    questions: { type: "string" },
    report: { type: "string" },
  },
});
if (!values.notes || !values.questions || !values.report)
  throw new Error("Supply --notes --questions --report");
const [notesText, questionsText, reportText] = await Promise.all(
  [values.notes, values.questions, values.report].map((path) =>
    readFile(path, "utf8"),
  ),
);
const hash = (s) => createHash("sha256").update(s).digest("hex");
const jsonl = (s) =>
  s
    .split(/\r?\n/u)
    .filter(Boolean)
    .map((line) => JSON.parse(line));
const notes = new Map(jsonl(notesText).map((note) => [note.id, note]));
const questions = new Map(
  jsonl(questionsText).map((question) => [question.id, question]),
);
const report = JSON.parse(reportText);
if (
  report.schema !== "monolith.sprint-004.full-context.v1" ||
  report.hashes.notes !== hash(notesText) ||
  report.hashes.questions !== hash(questionsText) ||
  !Array.isArray(report.rows) ||
  !report.rows.length
)
  throw new Error("Report does not match the supplied public inputs");

function exactSpan(item) {
  const note = notes.get(item.id);
  if (
    !note ||
    typeof item.quote !== "string" ||
    !Number.isInteger(item.start) ||
    !Number.isInteger(item.end) ||
    item.start < 0 ||
    item.end <= item.start
  )
    return false;
  const source = [...(note.title.trim() + "\n\n" + note.body)];
  return (
    item.end <= source.length &&
    source.slice(item.start, item.end).join("") === item.quote
  );
}
function score(rows) {
  if (
    rows.length !== questions.size ||
    new Set(rows.map(({ id }) => id)).size !== questions.size
  )
    throw new Error("Every question must have exactly one result per arm");
  let required = 0,
    found = 0,
    cited = 0,
    valid = 0,
    invalid = 0,
    complete = 0,
    answerable = 0,
    emptyCorrect = 0,
    empty = 0;
  const errors = rows.filter(({ error }) => Boolean(error)).length;
  const dispositions = {};
  const textFlags = {
    unknown_with_text: 0,
    answered_without_text: 0,
    partial_without_text: 0,
    conflict_without_text: 0,
  };
  const indexed =
    rows[0]?.arm === "indexed"
      ? {
          claims: 0,
          claims_with_exact_links: 0,
          counterevidence_links: 0,
          invalid_counterevidence_links: 0,
        }
      : null;
  for (const row of rows) {
    const question = questions.get(row.id);
    if (!question) throw new Error("Unknown question in report: " + row.id);
    const gold = question.relevantNoteIds ?? question.relevant_note_ids;
    if (!Array.isArray(gold) || gold.some((id) => !notes.has(id)))
      throw new Error("Invalid public source labels: " + row.id);
    const evidence = row.evidence ?? [];
    const checked = evidence.filter(exactSpan);
    if (indexed && !row.error) {
      const exactIds = new Set(
        checked
          .filter(
            (item) =>
              item.sentence_id === `${item.id}@${item.start}:${item.end}`,
          )
          .map(({ sentence_id }) => sentence_id),
      );
      for (const claim of row.claims ?? []) {
        indexed.claims++;
        if (
          Array.isArray(claim.cite_ids) &&
          claim.cite_ids.length &&
          claim.cite_ids.every((id) => exactIds.has(id))
        )
          indexed.claims_with_exact_links++;
      }
      for (const id of row.counterevidence_ids ?? []) {
        indexed.counterevidence_links++;
        if (!exactIds.has(id)) indexed.invalid_counterevidence_links++;
      }
    }
    const ids = new Set(checked.map(({ id }) => id));
    const hits = gold.filter((id) => ids.has(id)).length;
    required += gold.length;
    found += hits;
    cited += ids.size;
    valid += checked.length;
    invalid += evidence.length - checked.length;
    if (gold.length) {
      answerable++;
      if (hits === gold.length) complete++;
    } else {
      empty++;
      if (
        ["unknown", "clarify"].includes(row.disposition) &&
        !evidence.length &&
        !row.error
      )
        emptyCorrect++;
    }
    const disposition = row.error ? "error" : row.disposition;
    dispositions[disposition] = (dispositions[disposition] ?? 0) + 1;
    const hasText =
      typeof row.answer === "string" && Boolean(row.answer.trim());
    if (disposition === "unknown" && hasText) textFlags.unknown_with_text++;
    if (["answered", "partial", "conflict"].includes(disposition) && !hasText)
      textFlags[disposition + "_without_text"]++;
  }
  const times = rows.map(({ latency_ms }) => latency_ms).sort((a, b) => a - b);
  const p = (n) =>
    times.length ? times[Math.ceil(n * times.length) - 1] : null;
  return {
    questions: rows.length,
    errors,
    exact_spans: `${valid}/${valid + invalid}`,
    source_recall: `${found}/${required}`,
    source_precision: `${found}/${cited}`,
    complete_sources: `${complete}/${answerable}`,
    empty_gold_abstention: `${emptyCorrect}/${empty}`,
    dispositions,
    text_flags: textFlags,
    ...(indexed ? { indexed_links: indexed } : {}),
    latency_ms: { p50: p(0.5), p95: p(0.95), max: times.at(-1) ?? null },
  };
}
const arms = [...new Set(report.rows.map(({ arm }) => arm))];
console.log(
  JSON.stringify(
    {
      note: "Source and span checks do not establish factual entailment or answer correctness.",
      arms: Object.fromEntries(
        arms.map((arm) => [
          arm,
          score(report.rows.filter((row) => row.arm === arm)),
        ]),
      ),
    },
    null,
    2,
  ),
);
