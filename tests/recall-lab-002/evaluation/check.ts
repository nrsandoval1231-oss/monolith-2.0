/** Offline only. Reads completed local snapshots without launching the runner. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { z } from "zod";
import { noteAnswerMessage, sentences } from "@monolith/memory";
import { speakerStarts } from "../../../packages/db/src/note-evidence";
import {
  captures,
  dataset,
  history,
  loadCorpus,
  privatePath,
  reference,
  sha256,
  type Capture,
  type Reference,
} from "../../longmemeval/corpus";
import { Measurement } from "../../longmemeval/metrics";
import {
  gradingProtocol,
  deadlineMs,
  readerOutputTokens,
} from "../../longmemeval/models";
import { codeManifest, verifyCases, parseShard } from "../../longmemeval/proof";
import {
  prompts,
  summarize,
  variants,
  type Result,
} from "../../longmemeval/run";
import {
  confirm,
  diagnose,
  inference,
  preflight,
  result,
  screen,
  verifyRow,
} from "./audit";

// Reconstruct selected, original UTC fixture sentences independently from trace offsets.
// Neither retrieval nor a model is rerun. Only version-zero benchmark captures qualify.
export function replay(
  source: Capture[],
  question: string,
  ref: Reference,
  row: z.infer<typeof result>,
) {
  const byId = new Map(source.map((c) => [c.id, c]));
  const measure = new Measurement(source);
  return row.writes.map(({ validated: _, ...trace }) => {
    assert(trace.candidates.every((id) => byId.has(id)));
    const shortened: string[] = [];
    const items = trace.items.map(({ n, captureId, spans }) => {
      const { text, capturedAt: savedAt } = byId.get(captureId)!;
      const points = Array.from(text);
      const lines = sentences(text);
      const speakers = speakerStarts(text, "ChatGPT");
      const omittedLines = lines.length - spans.length;
      if (omittedLines) shortened.push(captureId);
      let previous = -1;
      const passage = spans.map(({ start, end }, k) => {
        const j = lines.findIndex((s) => s.start === start && s.end === end);
        assert(j > previous);
        const line = lines[j]!.text;
        const speaker = speakers.filter((t) => t.start < start).at(-1)?.speaker;
        const gap =
          k && j === previous + 1
            ? points.slice(spans[k - 1]!.end, start).join("")
            : undefined;
        previous = j;
        return {
          text: line,
          gap,
          separated: !!k && gap === undefined,
          speaker: /^(?:You|ChatGPT|Claude|Gemini): /u.test(line)
            ? undefined
            : speaker,
          trailing:
            j === lines.length - 1 ? points.slice(end).join("") : undefined,
        };
      });
      return {
        n,
        source: "ChatGPT" as const,
        savedAt,
        savedDay: savedAt.slice(0, 10),
        passage,
        omittedLines,
      };
    });
    assert.deepEqual(trace.shortened, shortened);
    const record = {
      question,
      items,
      delivery: {
        selected: trace.candidates.length,
        omitted: trace.omitted.length,
        partial: shortened.length,
        unavailable: 0,
      },
    };
    const verified = measure.writer(
      ref,
      { ...trace, message: noteAnswerMessage(record) },
      record,
    );
    assert.deepEqual(
      verified,
      trace,
      "Writer serialization or coverage mismatch",
    );
    return record;
  });
}

const resources = z.object({
  database: z.object({
    postgres: z.string().min(1),
    pgvector: z.string().min(1),
  }),
  machine: z.object({
    platform: z.string().min(1),
    arch: z.string().min(1),
    cpus: z.int().positive(),
    totalMemoryBytes: z.int().positive(),
  }),
  executionMs: z.number().positive(),
  databaseBytes: z.int().positive(),
  resourceUsage: z.object({
    maxRSS: z.number().positive(),
    userCPUTime: z.number().nonnegative(),
    systemCPUTime: z.number().nonnegative(),
  }),
});
function retain(path: string, value: string) {
  if (existsSync(path)) assert.equal(readFileSync(path, "utf8"), value);
  else writeFileSync(path, value, { mode: 0o600, flag: "wx" });
}

async function main() {
  const [root, archive, external, expected, ...extra] = process.argv.slice(2);
  assert(
    root &&
      archive &&
      process.env.DATASET &&
      !extra.length &&
      !!external === !!expected,
  );
  const cwd = process.cwd();
  const dir = await privatePath(cwd, root);
  const out = await privatePath(cwd, archive);
  const read = (name: string) => readFileSync(resolve(dir, name));
  const finished = existsSync(resolve(dir, "summary.json"));
  const summaryBytes = finished ? read("summary.json") : null;
  const summary = summaryBytes && JSON.parse(summaryBytes.toString());
  const merged = Array.isArray(summary?.shards);
  const bytes = merged ? null : read("receipt.json");
  const receipt = bytes && JSON.parse(bytes.toString());
  const p = merged ? summary.protocol : receipt.protocol;
  const live = p.mode === "inference";
  assert(live || p.mode === "deterministic");
  const shard = merged
    ? { index: 1, count: 1 }
    : parseShard(p.shard.index + "/" + p.shard.count);
  const limit = z.int().min(1).max(500).parse(p.limit);
  if (live) {
    assert(!merged && shard.count === 1);
    const probe = preflight.parse(receipt.preflight);
    const models = inference.parse(p.inference);
    assert.deepEqual(probe.reader, {
      model: models.readerModel,
      revision: models.readerRevision,
    });
    assert.deepEqual(probe.judge, {
      model: models.judgeModel,
      revision: models.judgeRevision,
    });
    assert(
      models.readerRevision !== models.judgeRevision &&
        models.readerModel.trim().toLowerCase() !==
          models.judgeModel.trim().toLowerCase(),
    );
    assert(
      probe.controls.longBytes >= 46000 &&
        probe.controls.longBytes <= 48000 &&
        probe.readerCalls[2]!.bytes === probe.controls.longBytes,
    );
    assert(
      probe.readerCalls[2]!.inputTokens > probe.readerCalls[0]!.inputTokens &&
        probe.readerCalls.every((c) => c.outputTokens <= readerOutputTokens),
    );
    probe.judgeCalls.forEach((j, i) => {
      assert.equal(j.correct, !i);
      assert.deepEqual(j.supported, [!i]);
    });
  }
  const commit = z
    .string()
    .regex(/^[0-9a-f]{40}$/)
    .parse(p.commit);
  execFileSync("git", ["merge-base", "--is-ancestor", commit, "HEAD"]);
  const protocol = {
    dataset,
    mode: p.mode,
    configs: ["E"],
    limit,
    commit,
    ...(merged ? {} : { shard }),
    code: await codeManifest(cwd),
    node: process.version,
    variants,
    embeddings: "disabled for all conditions",
    writerDeadlineMs: deadlineMs,
    readerOutputTokens,
    gradingProtocol,
    prompts,
    inference: live ? inference.parse(p.inference) : "PENDING",
  };
  assert.deepEqual(
    p,
    protocol,
    "Run must match this frozen checkout and protocol",
  );
  const raw = read("results.jsonl");
  const resultsSha256 = sha256(raw);
  const rows = raw
    .toString()
    .trimEnd()
    .split("\n")
    .map((line) => result.parse(JSON.parse(line)));
  verifyCases(rows, ["E"], limit, shard, finished);
  const corpus = await loadCorpus(process.env.DATASET, false);
  for (const row of rows) {
    verifyRow(row, live);
    const fixture = corpus[row.questionIndex]!;
    const ref = reference(fixture);
    assert.equal(row.questionId, ref.questionId);
    assert.equal(row.kind, ref.kind);
    replay(
      captures(history(fixture), row.questionIndex),
      fixture.question,
      ref,
      row,
    );
  }
  const metrics = summarize(
    rows as Result[],
    ["E"],
    finished && limit === 500 && shard.count === 1,
  );
  if (finished) {
    assert.equal(summary.rawResultsSha256, resultsSha256);
    assert.deepEqual(summary.protocol, protocol);
    assert.deepEqual(summary.results, metrics);
    if (!merged) {
      assert.deepEqual(summary.database, receipt.database);
      assert.deepEqual(summary.machine, receipt.machine);
    }
  }
  const usage = finished
    ? z
        .array(resources)
        .min(1)
        .parse(merged ? summary.shards : [summary])
    : null;
  const descriptor = JSON.stringify(protocol) + "\n";
  const candidateSha256 = sha256(descriptor);
  const evidence = process.env.LAB_REVIEW
    ? readFileSync(process.env.LAB_REVIEW)
    : null;
  const diagnostics = diagnose(
    rows,
    resultsSha256,
    evidence ? JSON.parse(evidence.toString()) : undefined,
  );
  const decision = screen(
    metrics.E,
    rows,
    live,
    diagnostics.supportAndWarningsReviewed,
  );
  const byType = Object.fromEntries(
    [...new Set(rows.map((row) => row.kind))].map((kind) => {
      const cohort = rows.filter((r) => r.kind === kind);
      const { firstInput, finalInput, accuracy } = summarize(
        cohort as Result[],
        ["E"],
        false,
      ).E;
      return [kind, { firstInput, finalInput, accuracy }];
    }),
  );
  const experiment = {
    candidateSha256,
    byType,
    checkerSha256: sha256(
      Buffer.concat(
        ["check", "audit"].map((name) =>
          readFileSync(new URL(name + ".ts", import.meta.url)),
        ),
      ),
    ),
    resultsSha256,
    receiptSha256: bytes && sha256(bytes),
    summarySha256: summaryBytes && sha256(summaryBytes),
    reviewSha256: evidence && sha256(evidence),
    metrics,
    usage,
    diagnostics,
    decision,
  };
  mkdirSync(out, { recursive: true, mode: 0o700 });
  retain(resolve(out, candidateSha256 + ".candidate.json"), descriptor);
  const entry = JSON.stringify(experiment, null, 2) + "\n";
  retain(resolve(out, sha256(entry) + ".experiment.json"), entry);
  let status =
    !finished || !live || !decision.checks.complete
      ? "DIAGNOSTIC"
      : decision.eligible
        ? "PENDING_BLIND"
        : "HOLD";
  if (external) {
    assert(
      decision.eligible,
      "Blind confirmation requires a completed passing public run",
    );
    const verdict = confirm(
      readFileSync(external),
      expected!,
      candidateSha256,
      resultsSha256,
    );
    retain(
      resolve(out, verdict.corpusSha256 + ".confirmation.json"),
      JSON.stringify({ candidateSha256, resultsSha256, ...verdict }, null, 2) +
        "\n",
    );
    status = verdict.passed ? "PASS" : "HOLD";
  }
  console.log(
    JSON.stringify(
      { status, candidateSha256, experimentSha256: sha256(entry), ...decision },
      null,
      2,
    ),
  );
  if (status !== "PASS") process.exitCode = 2;
}

if (
  process.argv[1] &&
  pathToFileURL(resolve(process.argv[1])).href === import.meta.url
)
  main().catch((error) => {
    // Avoid printing raw rows or external evaluation material.
    console.error(
      "Receipt rejected",
      error instanceof z.ZodError
        ? error.issues.map((i) => i.path)
        : error?.stack
            ?.split("\n")
            .find((line: string) => line.includes("evaluation/")),
    );
    process.exitCode = 1;
  });
