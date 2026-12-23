#!/usr/bin/env node
// Public development fixture evaluator. Run from repository root:
// node --import tsx tests/recall-benchmark/sprint-004-reasoning-eval.mjs --corpus PATH --questions PATH [--module oracle|quote] [--variant source|passage|gold-passage|hints] [--baseline JSONL] [--output PATH]
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { synthesizeSprint004Answer } from "../../packages/db/src/sprint-004-answer.ts";

const args = process.argv.slice(2);
const options = Object.fromEntries(args.reduce((out, a, i) => a.startsWith("--") && args[i + 1] && !args[i + 1].startsWith("--") ? (out.push([a.slice(2), args[i + 1]]), out) : out, []));
if (!options.corpus || !options.questions) throw new Error("--corpus and --questions are required public JSONL paths");
const moduleName = options.module ?? "oracle";
const variant = options.variant ?? "passage";
if (!["oracle", "quote"].includes(moduleName)) throw new Error("--module must be oracle or quote");
if (!["source", "passage", "gold-passage", "hints"].includes(variant)) throw new Error("--variant must be source, passage, gold-passage, or hints");
const jsonl = (s) => s.split(/\r?\n/u).filter(Boolean).map((x) => JSON.parse(x));
const [notes, questions] = await Promise.all([options.corpus, options.questions].map(async (p) => jsonl(await readFile(resolve(p), "utf8"))));
const baselines = options.baseline ? new Map(jsonl(await readFile(resolve(options.baseline), "utf8")).map((x) => [x.id, x])) : new Map();
const sentenceSplit = (s) => s.split(/(?<=[.!?])\s+|[;\n]+/u).map((x) => x.trim()).filter(Boolean);
const oldCue = /\b(?:previously|formerly|replaced|superseded|corrected|was|were|tentative|originally|before)\b/iu;
const properNames = (s) => [...new Set((s.match(/\b[A-Z][\p{L}\p{N}'’-]+(?:\s+[A-Z][\p{L}\p{N}'’-]+)*/gu) ?? []).filter((x) => !/^(?:The|After|When|What|Who|Does|Can|Is|Did|No|Yes|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\b/u.test(x)))];
function toEvidence(note, text, index) {
  const hints = variant === "hints";
  const temporalState = hints ? (oldCue.test(text) ? "historical" : "current") : "uncertain";
  const names = hints ? properNames(`${note.title}. ${text}`) : [];
  const role = hints ? (text.match(/\b(?:maintains?|handles?|approves?|owns?|leads?|responsible for|scheduled for|replaced|requires?|needs?)\b/iu)?.[0] ?? "") : "";
  return {
    id: `${note.id}:p${index + 1}`, captureId: note.id, sourceKind: "capture", correctionId: null,
    quote: text, spanStart: 0, spanEnd: text.length, sourceSha256: "public-fixture", text,
    kind: "fact", confidence: 1, attribution: "owner", hasRationale: false,
    reviewVersion: 0, reviewOrigin: null, reviewState: "unreviewed", temporalState,
    model: "fixture", processingVersion: "dev", extractedAt: note.capturedAt,
    capturedAt: note.capturedAt, entities: names, subject: names[0] ?? "", predicate: role,
    value: "", score: 1, relevance: { semantic: 1, keyword: 1 },
  };
}
const expectedTerms = (s) => new Set((s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((t) => t.length > 1 && !new Set(["the","for","and","from","with","that","this","was","were","are","is","to","of","on","at","a","an","did","does","can","could","it","its","we","our","after","before","because","until"]).has(t)));
const answerTerms = (s) => expectedTerms(s);
const norm = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const results = [];
for (const q of questions) {
  // Public inputs only: relevantNoteIds and expected are the human-written
  // judge labels. No hidden artifacts or keyed evaluator are read.
  const selected = variant === "gold-passage" ? notes.filter((n) => q.relevantNoteIds.includes(n.id)) : notes;
  const evidence = selected.flatMap((note) => {
    let pieces = variant === "source" ? [note.body] : sentenceSplit(note.body);
    if (variant === "gold-passage") {
      const expected = expectedTerms(q.expected);
      pieces = pieces.filter((piece) => [...expected].filter((term) => expectedTerms(piece).has(term)).length > 0);
    }
    return pieces.map((piece, i) => toEvidence(note, piece, i));
  });
  let answer;
  if (moduleName === "quote") answer = { answer: evidence.map((p) => `“${p.quote}” [${p.id}]`).join("\n"), facets: [], partial: evidence.length === 0 };
  else answer = synthesizeSprint004Answer(q.question, evidence);
  const citedNoteIds = [...new Set((answer.answer.match(/\[(d\d+):p\d+\]/gu) ?? []).map((x) => x.slice(1, x.indexOf(":"))))];
  const expected = expectedTerms(q.expected);
  const returned = answerTerms(answer.answer);
  const hit = [...expected].filter((x) => returned.has(x)).length;
  const termRecall = expected.size ? hit / expected.size : 1;
  const sourceHit = q.relevantNoteIds.filter((x) => citedNoteIds.includes(x)).length;
  const sourceRecall = q.relevantNoteIds.length ? sourceHit / q.relevantNoteIds.length : (citedNoteIds.length === 0 ? 1 : 0);
  const exactExpectedPhrase = norm(answer.answer).includes(norm(q.expected));
  const baseline = baselines.get(q.id);
  const baselineIds = baseline?.citedNoteIds ?? baseline?.evidence_ids ?? [];
  const baselineAnswer = baseline?.answer ?? "";
  const baselineExpectedRecall = expected.size ? [...expected].filter((x) => answerTerms(baselineAnswer).has(x)).length / expected.size : 1;
  const baselineSourceRecall = q.relevantNoteIds.length ? q.relevantNoteIds.filter((x) => baselineIds.includes(x)).length / q.relevantNoteIds.length : baselineIds.length === 0 ? 1 : 0;
  const baselineExpectedHits = [...expected].filter((x) => answerTerms(baselineAnswer).has(x)).length;
  results.push({ id: q.id, category: q.category, question: q.question, judgeLabel: q.expected, relevantNoteIds: q.relevantNoteIds, citedNoteIds, answer: answer.answer, partial: answer.partial, expectedTermRecall: termRecall, exactExpectedPhrase, sourceRecall, abstained: citedNoteIds.length === 0, ...(baseline ? { baseline: { answer: baselineAnswer, citedNoteIds: baselineIds, expectedTermRecall: baselineExpectedRecall, expectedTermCount: expected.size, expectedTermHits: baselineExpectedHits, exactExpectedPhrase: norm(baselineAnswer).includes(norm(q.expected)), sourceRecall: baselineSourceRecall, abstentionCorrect: q.relevantNoteIds.length ? baselineIds.length > 0 : baselineIds.length === 0 } } : {}) });
}
const categories = [...new Set(questions.map((q) => q.category))].sort();
const summary = Object.fromEntries(categories.map((category) => {
  const rows = results.filter((r) => r.category === category);
  const requiredSources = rows.reduce((n, r) => n + r.relevantNoteIds.length, 0);
  const foundSources = rows.reduce((n, r) => n + r.relevantNoteIds.filter((id) => r.citedNoteIds.includes(id)).length, 0);
  const expectedTermDenominator = rows.reduce((n, r) => n + expectedTerms(r.judgeLabel).size, 0);
  const expectedTermNumerator = rows.reduce((n, r) => n + Math.round(r.expectedTermRecall * expectedTerms(r.judgeLabel).size), 0);
  const abstentionCorrect = rows.filter((r) => r.relevantNoteIds.length ? !r.abstained : r.abstained).length;
  const citedSources = rows.reduce((n, r) => n + r.citedNoteIds.length, 0);
  return [category, { n: rows.length, expectedTermCoverage: `${expectedTermNumerator}/${expectedTermDenominator}`, exactExpectedPhrase: `${rows.filter((r) => r.exactExpectedPhrase).length}/${rows.length}`, relevantSourceRecall: `${foundSources}/${requiredSources}`, relevantSourcePrecision: `${foundSources}/${citedSources}`, abstentionCorrect: `${abstentionCorrect}/${rows.length}` }];
}));
function mean(xs) { return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0; }
const baselineRows = results.filter((r) => r.baseline);
const baselineSummary = baselineRows.length ? {
  n: baselineRows.length,
  expectedTermCoverage: `${baselineRows.reduce((n, r) => n + r.baseline.expectedTermHits, 0)}/${baselineRows.reduce((n, r) => n + r.baseline.expectedTermCount, 0)}`,
  meanPerQuestionExpectedTermRecall: mean(baselineRows.map((r) => r.baseline.expectedTermRecall)),
  exactExpectedPhrase: `${baselineRows.filter((r) => r.baseline.exactExpectedPhrase).length}/${baselineRows.length}`,
  relevantSourceRecall: `${baselineRows.reduce((n, r) => n + r.relevantNoteIds.filter((id) => r.baseline.citedNoteIds.includes(id)).length, 0)}/${baselineRows.reduce((n, r) => n + r.relevantNoteIds.length, 0)}`,
  relevantSourcePrecision: `${baselineRows.reduce((n, r) => n + r.relevantNoteIds.filter((id) => r.baseline.citedNoteIds.includes(id)).length, 0)}/${baselineRows.reduce((n, r) => n + r.baseline.citedNoteIds.length, 0)}`,
  abstentionCorrect: `${baselineRows.filter((r) => r.baseline.abstentionCorrect).length}/${baselineRows.length}`,
} : null;
const report = { module: moduleName, variant, questions: results.length, baselineQuestionsMatched: baselineRows.length, baselineSummary, judgeLabels: "public fixture expected strings and relevantNoteIds", summary, results };
const output = JSON.stringify(report, null, 2) + "\n";
if (options.output) await writeFile(resolve(options.output), output, "utf8"); else process.stdout.write(output);
