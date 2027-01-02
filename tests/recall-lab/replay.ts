import assert from "node:assert/strict";
import type { EvidenceRecord } from "@monolith/contracts";
import { sentences, noteAnswerMessage } from "@monolith/memory";
import {
  DEFAULT_EVIDENCE_BYTES,
  firstEvidenceBudget,
  speakerStarts,
  evidenceUnits,
  packEvidence,
} from "../../packages/db/src/note-evidence";
import type { Capture, Reference } from "../longmemeval/corpus";
import { Measurement } from "../longmemeval/metrics";
import { prepare, subset } from "./select";

export const budget = firstEvidenceBudget(DEFAULT_EVIDENCE_BYTES);

// Only the immutable, unedited UTC fixtures from the pinned runner are supported.
// Rebuild the full eligible lines from its ordered first-write IDs. Verify the
// entire B serialization before accepting any alternative on the same pool.
function materialize({ text, capturedAt }: Capture, rank: number) {
  const points = Array.from(text);
  const lines = sentences(text).map((s, index) => ({
    ...s,
    index,
    kind: "note",
  }));
  const speakers = speakerStarts(text, "ChatGPT");
  const item: EvidenceRecord["items"][number] = {
    n: rank + 1,
    savedAt: capturedAt,
    savedDay: capturedAt.slice(0, 10),
    source: "ChatGPT",
    omittedLines: 0,
    passage: lines.map(({ text, start, end }, i) => {
      const speaker = speakers.filter((s) => s.start < start).at(-1)?.speaker;
      return {
        text,
        ...(i ? { gap: points.slice(lines[i - 1]!.end, start).join("") } : {}),
        ...(speaker && !/^(?:You|ChatGPT|Claude|Gemini): /u.test(text)
          ? { speaker }
          : {}),
        ...(i === lines.length - 1 && end < points.length
          ? { trailing: points.slice(end).join("") }
          : {}),
      };
    }),
  };
  return { item, lines };
}

export function replay(
  question: string,
  source: Capture[],
  control: { candidates: string[]; sha256: string },
  strategies: string[],
  reference: () => Reference,
  verify: boolean,
) {
  const { candidates } = control;
  assert.equal(new Set(candidates).size, candidates.length);
  const byId = new Map(source.map((c) => [c.id, c]));
  const pool = candidates.map((id) => byId.get(id)!);
  const data = pool.map(materialize);
  const items = data.map((d) => d.item);
  const measure = new Measurement(pool);
  const evaluate = (picks: number[][]) => {
    assert.equal(picks.length, pool.length);
    const omitted: string[] = [],
      shortened: string[] = [];
    const chosen = picks
      .flatMap((indices, r) => {
        const { id, capturedAt } = pool[r]!;
        if (!indices.length) {
          omitted.push(id);
          return [];
        }
        assert(
          indices.every(
            (j, i) =>
              Number.isInteger(j) &&
              j > (indices[i - 1] ?? -1) &&
              j < data[r]!.lines.length,
          ),
        );
        if (indices.length < data[r]!.lines.length) shortened.push(id);
        return [{ indices, r, id, capturedAt }];
      })
      .sort(
        (a, b) =>
          Date.parse(a.capturedAt) - Date.parse(b.capturedAt) ||
          a.id.localeCompare(b.id),
      );
    const record: EvidenceRecord = {
      question,
      delivery: {
        selected: pool.length,
        omitted: omitted.length,
        partial: shortened.length,
        unavailable: 0,
      },
      items: chosen.map(({ indices, r }, i) =>
        subset(items[r]!, indices, i + 1),
      ),
    };
    const trace = {
      candidates,
      omitted,
      shortened,
      reasoning: false,
      message: noteAnswerMessage(record),
      items: chosen.map(({ indices, r, id }, i) => ({
        n: i + 1,
        captureId: id,
        spans: indices.map((j) => {
          const { start, end } = data[r]!.lines[j]!;
          return { start, end, correction: false };
        }),
      })),
    };
    const result = measure.writer(reference(), trace, record);
    assert(
      result.bytes <= budget &&
        !result.unreportedClips.length &&
        !result.unreportedOmissions.length,
    );
    return result;
  };
  if (verify) {
    const groups = data.map(({ lines }, i) => ({
      lines,
      correction: [],
      ...evidenceUnits(pool[i]!.text, lines, "ChatGPT"),
    }));
    const selected = packEvidence(
      groups,
      { question },
      question,
      budget,
      (rank, lines, n) =>
        subset(
          items[rank]!,
          lines.map((l) => l.index),
          n,
        ),
    );
    assert.equal(
      evaluate(selected.map((list) => list.map((l) => l.index))).sha256,
      control.sha256,
      "B replay mismatch",
    );
  }
  const start = performance.now();
  const run = prepare(question, items);
  const prepareMs = performance.now() - start;
  return strategies.map((name) => {
    const then = performance.now();
    const picks = run(name, budget);
    const ms = performance.now() - then;
    const {
      intactMessages,
      deliveredConversations,
      rankedMessages,
      representedMessages,
      sha256,
      bytes,
    } = evaluate(picks);
    return {
      name,
      intactMessages,
      deliveredConversations,
      rankedMessages,
      representedMessages,
      sha256,
      bytes,
      ms,
      prepareMs,
    };
  });
}
