import type {
  DirectRecallPassage,
  EvidenceRecord,
  RecallResponse,
} from "@monolith/contracts";
import type { NoteEvidenceTrace } from "@monolith/db/note-recall";
import { itemText, noteAnswerMessage } from "@monolith/memory";
import {
  sha256,
  type Capture,
  type Reference,
  type SourceSpan,
} from "./corpus";

type Delivered = SourceSpan & { captureId: string; text: string };
type VerifiedItem = {
  captureId: string;
  rendered: string;
  spans: SourceSpan[];
};

function validSpan(points: readonly string[], { start, end }: SourceSpan) {
  return (
    Number.isInteger(start) &&
    Number.isInteger(end) &&
    start >= 0 &&
    end > start &&
    end <= points.length
  );
}

function overlaps(left: SourceSpan, right: SourceSpan) {
  return left.start < right.end && right.start < left.end;
}

/** Gaps made only of whitespace can be preserved by the serialiser rather than owned by a sentence. */
function covers(
  points: readonly string[],
  spans: readonly SourceSpan[],
  target: SourceSpan,
) {
  let end = target.start;
  for (const span of spans) {
    if (!overlaps(span, target)) continue;
    if (
      /\S/u.test(points.slice(end, Math.min(span.start, target.end)).join(""))
    )
      return false;
    end = Math.max(end, span.end);
    if (end >= target.end) return true;
  }
  return (
    end > target.start && !/\S/u.test(points.slice(end, target.end).join(""))
  );
}

export class Measurement {
  private readonly source: Map<string, Capture & { points: string[] }>;
  constructor(captures: readonly Capture[]) {
    this.source = new Map(
      captures.map((capture) => [
        capture.id,
        { ...capture, points: Array.from(capture.text) },
      ]),
    );
  }

  private proveQuote({ captureId, start, end, text }: Delivered) {
    const source = this.source.get(captureId);
    return (
      !!source &&
      validSpan(source.points, { start, end }) &&
      source.points.slice(start, end).join("") === text
    );
  }

  citations(response: RecallResponse) {
    const passages = response.directPassages ?? [];
    const opens = passages.map(
      (passage) =>
        passage.noteVersion === 0 &&
        !passage.correctionId &&
        this.proveQuote({
          captureId: passage.captureId,
          start: passage.spanStart,
          end: passage.spanEnd,
          text: passage.quote,
        }),
    );
    const claimRefs = (response.parts ?? [])
      .filter((part) => part.kind === "claim")
      .flatMap((part) => (part.passages?.length ? part.passages : [0]));
    return {
      exact: opens.filter(Boolean).length,
      total: passages.length,
      invalidClaimReferences: claimRefs.filter(
        (index) => !Number.isInteger(index) || !opens[index - 1],
      ).length,
    };
  }

  private coverage(
    ref: Reference,
    candidates: readonly string[],
    items: VerifiedItem[],
  ) {
    const ranked = new Set(candidates);
    const visibleSessions = new Set<number>();
    const rankedSessions = new Set(
      candidates.flatMap((id) => {
        const source = this.source.get(id);
        return source ? [source.session] : [];
      }),
    );
    const represented = new Set<string>();
    const intact = new Set<string>();
    const rankedTurns = new Set<string>();
    for (const source of this.source.values()) {
      if (!ranked.has(source.id)) continue;
      source.turns.forEach((turn) =>
        rankedTurns.add(`${source.session}:${turn.turn}`),
      );
    }
    const partialCaptures = [];
    for (const item of items) {
      const source = this.source.get(item.captureId)!;
      let intactTurns = 0;
      for (const turn of source.turns) {
        const key = `${source.session}:${turn.turn}`;
        if (!item.spans.some((span) => overlaps(span, turn))) continue;
        visibleSessions.add(source.session);
        represented.add(key);
        const content = source.points.slice(turn.start, turn.end).join("");
        if (
          covers(source.points, item.spans, turn) &&
          item.rendered.includes(content)
        ) {
          intactTurns++;
          if (turn.complete) intact.add(key);
        }
      }
      if (intactTurns < source.turns.length)
        partialCaptures.push(item.captureId);
    }
    const targets = ref.turns.map(({ session, turn }) => `${session}:${turn}`);
    return {
      rankedConversations: ref.abstention
        ? null
        : [...ref.sessions].every((session) => rankedSessions.has(session)),
      rankedMessages: ref.abstention
        ? null
        : targets.every((key) => rankedTurns.has(key)),
      deliveredConversations: ref.abstention
        ? null
        : [...ref.sessions].every((session) => visibleSessions.has(session)),
      representedMessages: ref.abstention
        ? null
        : targets.every((key) => represented.has(key)),
      intactMessages: ref.abstention
        ? null
        : targets.every((key) => intact.has(key)),
      annotatedMessages: ref.abstention
        ? null
        : {
            total: targets.length,
            ranked: targets.filter((key) => rankedTurns.has(key)).length,
            represented: targets.filter((key) => represented.has(key)).length,
            intact: targets.filter((key) => intact.has(key)).length,
          },
      partialCaptures,
    };
  }

  historical(
    ref: Reference,
    candidates: readonly string[],
    passages: DirectRecallPassage[],
  ) {
    const items = passages.map(
      ({ captureId, spanStart: start, spanEnd: end, quote: text }) => {
        if (!this.proveQuote({ captureId, start, end, text }))
          throw new Error(
            "Historical search returned a passage that does not open at its recorded offsets",
          );
        return { captureId, spans: [{ start, end }], rendered: text };
      },
    );
    const ids = new Set(items.map((item) => item.captureId));
    return {
      rankedCandidates: candidates.length,
      items: items.length,
      bytes: items.reduce(
        (total, item) => total + Buffer.byteLength(item.rendered),
        0,
      ),
      ...this.coverage(ref, candidates, items),
      // The public top-ten result is the historical retrieval boundary.
      retrievedConversations: this.coverage(ref, [...ids], items)
        .rankedConversations,
    };
  }

  writer(ref: Reference, trace: NoteEvidenceTrace, record: EvidenceRecord) {
    if (
      trace.message !== noteAnswerMessage(record) ||
      trace.items.length !== record.items.length
    )
      throw new Error(
        "Observed evidence differs from the production writer input",
      );
    const items = trace.items.map(({ n, captureId, spans }, index) => {
      const item = record.items[index];
      const source = this.source.get(captureId);
      if (!item || item.n !== n || !source || item.noteId !== undefined)
        throw new Error(
          "Writer item identity is mismatched or discloses an internal capture ID",
        );
      const rendered = itemText(item);
      if (!trace.message.includes(rendered))
        throw new Error(
          "Writer serialization does not contain its recorded item",
        );
      if (spans.length !== item.passage.length)
        throw new Error("Writer evidence and source offsets differ in count");
      spans.forEach((span, position) => {
        if (
          span.correction ||
          !validSpan(source.points, span) ||
          source.points.slice(span.start, span.end).join("") !==
            item.passage[position]!.text
        )
          throw new Error(
            "Writer evidence does not open at its recorded offsets",
          );
      });
      return {
        captureId,
        rendered,
        spans: spans.filter(({ start, end }) =>
          rendered.includes(source.points.slice(start, end).join("")),
        ),
      };
    });
    const ids = new Set(items.map((item) => item.captureId));
    const omitted = new Set(trace.omitted);
    const shortened = new Set(trace.shortened);
    const { partialCaptures, ...coverage } = this.coverage(
      ref,
      trace.candidates,
      items,
    );
    return {
      ...coverage,
      reasoning: trace.reasoning,
      candidates: [...trace.candidates],
      items: trace.items,
      sha256: sha256(trace.message),
      bytes: Buffer.byteLength(trace.message),
      omitted: [...omitted],
      shortened: [...shortened],
      unreportedOmissions: trace.candidates.filter(
        (id) => !ids.has(id) && !omitted.has(id),
      ),
      unreportedClips: partialCaptures.filter((id) => !shortened.has(id)),
    };
  }
}

export type WriterMetrics = ReturnType<Measurement["writer"]>;
export type HistoricalMetrics = ReturnType<Measurement["historical"]>;
