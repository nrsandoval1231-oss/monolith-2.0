import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  captures,
  dataset,
  history,
  loadCorpus,
  privatePath,
  reference,
  sha256,
} from "../longmemeval/corpus";
import { verifyCases } from "../longmemeval/proof";
import { result, verifyRow } from "../recall-lab-002/evaluation/audit";
import { replay } from "../recall-lab-002/evaluation/check";
import lab from "../recall-lab/receipts/clean/audit.json";

const readerDir = fileURLToPath(new URL(".", import.meta.url));
const expectedRun =
  "f94a7560988b7dbc0467d799a39b21d6f06e4876a7e8a7140f2fec21a8c4e964";
const normalize = (s: string) =>
  s.normalize("NFC").trim().replace(/\s+/gu, " ").toLowerCase();
type Prediction = { answer: string | null; evidence: string[] };
type Diagnostic = {
  kind: string;
  target: string;
  abstention: boolean;
  prediction: Prediction;
  ids: string[];
  deliveredEvidence: boolean | null;
  intactEvidence: boolean | null;
};
export function summarize(rows: Diagnostic[]) {
  const byKind: Record<
    string,
    {
      total: number;
      answered: number;
      abstained: number;
      literalMatches: number;
      evidenceAvailable: number;
      evidenceIntact: number;
      evidenceEvaluable: number;
      cited: number;
      intactCitations: number;
    }
  > = {};
  for (const row of rows) {
    const { answer, evidence } = row.prediction;
    assert(answer === null || typeof answer === "string");
    assert(
      Array.isArray(evidence) &&
        evidence.every((id) => typeof id === "string" && row.ids.includes(id)),
    );
    assert.equal(answer === null, evidence.length === 0);
    assert.equal(new Set(evidence).size, evidence.length);
    const m = (byKind[row.kind] ??= {
      total: 0,
      answered: 0,
      abstained: 0,
      literalMatches: 0,
      evidenceAvailable: 0,
      evidenceIntact: 0,
      evidenceEvaluable: 0,
      cited: 0,
      intactCitations: 0,
    });
    m.total++;
    m.answered += +(answer !== null);
    m.abstained += +(answer === null);
    m.literalMatches += +(
      !row.abstention &&
      answer !== null &&
      normalize(answer) === normalize(row.target)
    );
    m.evidenceEvaluable += +(row.deliveredEvidence !== null);
    m.evidenceAvailable += +(row.deliveredEvidence === true);
    m.evidenceIntact += +(row.intactEvidence === true);
    m.cited += evidence.length;
    m.intactCitations += evidence.length; // caller verifies every delivered span against its source
  }
  return byKind;
}

const python = `
import json, sys
sys.path.insert(0, sys.argv[1])
from reader import answer
for line in sys.stdin:
    item = json.loads(line)
    result = answer(item["question"], item["notes"], {"reader": "symbolic"})
    print(json.dumps(result, ensure_ascii=True))
`;

async function main() {
  const [delivery, corpusPath, output, ...extra] = process.argv.slice(2);
  assert(delivery && corpusPath && output && !extra.length);
  const dir = await privatePath(process.cwd(), delivery);
  const out = await privatePath(process.cwd(), output);
  const raw = readFileSync(resolve(dir, "results.jsonl"));
  const summary = JSON.parse(
    readFileSync(resolve(dir, "summary.json"), "utf8"),
  );
  assert.equal(sha256(raw), expectedRun);
  assert.equal(summary.rawResultsSha256, expectedRun);
  assert.equal(summary.protocol.mode, "deterministic");
  assert.deepEqual(summary.protocol.configs, ["E"]);
  const rows = raw
    .toString()
    .trimEnd()
    .split("\n")
    .map((line) => result.parse(JSON.parse(line)))
    .sort((a, b) => a.questionIndex - b.questionIndex);
  verifyCases(rows, ["E"], 500, { index: 1, count: 1 }, true);
  const writers = sha256(
    JSON.stringify(rows.map((row) => row.writes[0]?.sha256)),
  );
  assert.equal(writers, lab.orderedWriterHashes.intent);
  const corpus = await loadCorpus(corpusPath, false);
  const diagnostics: Diagnostic[] = [];
  for (let offset = 0; offset < rows.length; offset += 20) {
    const batch = rows.slice(offset, offset + 20).map((row) => {
      verifyRow(row, false);
      const index = row.questionIndex,
        example = corpus[index]!;
      const source = captures(history(example), index);
      const ref = reference(example);
      assert.equal(row.questionId, ref.questionId);
      assert.equal(row.kind, ref.kind);
      const [record] = replay(source, example.question, ref, row);
      assert(record);
      const trace = row.writes[0]!;
      const spans = record.items.flatMap((item, i) =>
        item.passage.map((line, j) => {
          const span = trace.items[i]!.spans[j]!;
          const capture = source.find(
            (c) => c.id === trace.items[i]!.captureId,
          );
          assert(
            capture &&
              Array.from(capture.text).slice(span.start, span.end).join("") ===
                line.text,
          );
          return {
            text: line.text,
            date: item.savedDay,
            speaker: line.speaker,
          };
        }),
      );
      const notes = spans
        .map((s, id) => ({ ...s, id: String(id) }))
        .filter(
          (n) =>
            (!n.speaker || n.speaker === "You") &&
            !/^ChatGPT(?::| · )/u.test(n.text),
        )
        .map(({ text, date, id }) => ({ text, date, id }));
      return { question: record.question, notes, ref, trace };
    });
    // Only question and source text cross the process boundary.
    const input =
      batch
        .map(({ question, notes }) => JSON.stringify({ question, notes }))
        .join("\n") + "\n";
    const proc = spawnSync("python", ["-I", "-B", "-c", python, readerDir], {
      input,
      encoding: "utf8",
      maxBuffer: 4 * 1024 * 1024,
      windowsHide: true,
      env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" },
    });
    assert.equal(proc.status, 0, "Symbolic reader failed");
    const predictions = proc.stdout
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as Prediction);
    assert.equal(predictions.length, batch.length);
    for (const [i, entry] of batch.entries()) {
      const { ref, trace, notes } = entry;
      diagnostics.push({
        kind: ref.kind,
        target: ref.answer,
        abstention: ref.abstention,
        prediction: predictions[i]!,
        ids: notes.map((n) => n.id),
        deliveredEvidence: trace.representedMessages,
        intactEvidence: trace.intactMessages,
      });
    }
  }
  const receipt = {
    status: "DIAGNOSTIC",
    semanticAccuracy: "NOT_MEASURED",
    dataset: dataset.sha256,
    run: expectedRun,
    writers,
    reader: "symbolic",
    byKind: summarize(diagnostics),
  };
  writeFileSync(out, JSON.stringify(receipt, null, 2) + "\n", {
    flag: "wx",
    mode: 0o600,
  });
  console.log("Verified 500 public cases; aggregate written.");
}
if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main().catch(() => {
    console.error("Public diagnostic failed. Check inputs and output path.");
    process.exitCode = 1;
  });
}
