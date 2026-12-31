import type { EvidenceRecord } from "@monolith/contracts";
import { evidenceItemMeasurement, noteAnswerMessage } from "@monolith/memory";
import { intentOrder } from "./note-intent";
import { searchStems } from "./note-search";

export const DEFAULT_EVIDENCE_BYTES = 48_000;
export const MAX_EVIDENCE_BYTES = 96_000;
export const MIN_EVIDENCE_BYTES = 8_000;

/** Leave room for the second search without replacing material the first writer saw. */
export const firstEvidenceBudget = (bytes: number) => Math.floor(bytes * 0.9);

const transcript =
  /^(ChatGPT|Claude|Gemini)(?: · [\s\S]*?)?\r?\n\r?\n(?=(You|\1): )/u;

type Source = NonNullable<EvidenceRecord["items"][number]["source"]>;
type Span = {
  start: number;
  end: number;
  index: number;
  kind: string;
  text: string;
};

export function evidenceSource(text: string, source: string): Source {
  if (source === "github") return "GitHub";
  return (transcript.exec(text)?.[1] as Source | undefined) ?? "notebook";
}

const chatSource = (source: Source) =>
  source !== "notebook" && source !== "GitHub";

export function speakerStarts(text: string, source: Source) {
  if (!chatSource(source)) return [];
  const turns = new RegExp(`(\\r?\\n\\r?\\n)(You|${source}): `, "gu");
  return [...text.matchAll(turns)].map((match) => ({
    start: Array.from(text.slice(0, match.index + match[1]!.length)).length,
    speaker: match[2]!,
  }));
}

/** Group the existing import format by exchange, or an ordinary note by paragraph. */
export function evidenceUnits<T extends Span>(
  text: string,
  lines: T[],
  source: Source,
) {
  const points = Array.from(text);
  const turns = speakerStarts(text, source);
  const units: T[][] = [];
  const smaller: T[][] = [];
  let current: T[] = [];
  let message: T[] = [];
  let prior: T | undefined;
  let turn = -1;
  for (const line of lines) {
    const previousTurn = turn;
    while (
      line.kind === "note" &&
      turns[turn + 1] &&
      turns[turn + 1]!.start <= line.start
    )
      turn++;
    const newTurn = turn !== previousTurn;
    const paragraph =
      prior &&
      /\r?\n[\t ]*\r?\n/u.test(points.slice(prior.end, line.start).join(""));
    const changedSource = prior && line.kind !== prior.kind;
    if (
      prior &&
      (changedSource ||
        (chatSource(source)
          ? newTurn && previousTurn >= 0 && turns[turn]!.speaker === "You"
          : paragraph))
    ) {
      units.push(current);
      current = [];
    }
    if ((changedSource || (newTurn && previousTurn >= 0)) && message.length) {
      smaller.push(message);
      message = [];
    }
    current.push(line);
    message.push(line);
    prior = line;
  }
  if (current.length) units.push(current);
  if (message.length) smaller.push(message);
  const hasEvidence = (unit: T[]) =>
    unit.some(
      (line) =>
        line.kind === "correction" ||
        !turns.length ||
        line.end > turns[0]!.start,
    );
  return {
    units: units.filter(hasEvidence),
    // A fallback can fit an individual turn or a short neighborhood when a whole unit cannot fit.
    smaller: chatSource(source)
      ? smaller.filter(hasEvidence)
      : units.flatMap((unit) =>
          unit.length > 3
            ? unit
                .filter((_, index) => index % 3 === 0)
                .map((_, index) => unit.slice(index * 3, index * 3 + 3))
            : [],
        ),
  };
}

interface Candidate<T> {
  lines: T[];
  units: T[][];
  smaller: T[][];
  /** A corrected original is eligible only together with its latest eligible correction. */
  correction: T[];
  kept?: T[];
}

type Item = EvidenceRecord["items"][number];

/** Pack whole exchanges/paragraphs, with an early turn for each ranked source. */
export function packEvidence<T extends Span>(
  candidates: Candidate<T>[],
  record: Omit<EvidenceRecord, "items" | "delivery">,
  question: string,
  bytes: number,
  item: (source: number, lines: T[], number: number) => Item,
  experimentalIntent = false,
): T[][] {
  const words = searchStems(question);
  const groups = (key: "units" | "smaller") =>
    candidates
      .map((candidate, rank) =>
        candidate[key]
          .map((lines, position) => ({
            lines,
            position,
            score: [
              ...searchStems(lines.map((line) => line.text).join(" ")),
            ].filter((word) => words.has(word)).length,
          }))
          .sort((a, b) => b.score - a.score || a.position - b.position)
          .map(({ lines }, depth) => ({
            lines,
            rank,
            priority: rank + depth * 8,
          })),
      )
      .flat()
      .sort((a, b) => a.priority - b.priority || a.rank - b.rank);
  const selected = candidates.map(({ kept }) => kept ?? []);
  // Reserve the serialized header with worst-case counters and item numbers. Those
  // counters can only shrink, so the final serialized message fits regardless of order.
  const count = candidates.length;
  const header: EvidenceRecord = {
    ...record,
    items: [],
    delivery: {
      selected: 9999,
      omitted: 9999,
      partial: 9999,
      unavailable: 9999,
    },
  };
  const prepared = candidates.map(({ lines }, rank) => {
    const { noteId: _, ...anonymous } = item(rank, lines, count);
    const measured = evidenceItemMeasurement(anonymous);
    return {
      ...measured,
      anonymous,
      byLine: new Map(lines.map((line, i) => [line, measured.lines[i]!])),
    };
  });
  const size = (rank: number, lines: T[]) => {
    if (!lines.length) return 0;
    const measure = prepared[rank]!;
    let used = measure.heading;
    let dates = 0;
    let before: T | undefined;
    for (const line of lines) {
      const cost = measure.byLine.get(line)!;
      used += !before
        ? cost.first
        : before.kind === line.kind && before.index + 1 === line.index
          ? cost.joined
          : cost.detached;
      dates += cost.date;
      before = line;
    }
    return used + (dates ? dates + measure.dateHeading : 0);
  };
  const sizes = selected.map((lines, rank) => size(rank, lines));
  let used =
    Buffer.byteLength(noteAnswerMessage(header)) +
    sizes.reduce((sum, value) => sum + value, 0);
  // The frozen selector was validated for complete imported transcripts.
  // Keep existing packing for mixed sources, gaps in eligible text, corrections
  // and retries, including the guarantee that a retry retains prior evidence.
  const useIntent =
    experimentalIntent &&
    !record.context &&
    candidates.every(({ lines, kept, correction }, i) => {
      const { source, passage } = prepared[i]!.anonymous;
      return (
        !kept &&
        !correction.length &&
        source &&
        chatSource(source) &&
        lines.every(
          (line, j) =>
            line.kind === "note" && line.index === j && !passage[j]!.label,
        )
      );
    });
  const ordered = useIntent
    ? intentOrder(
        record.question,
        prepared.map((p) => p.anonymous),
      ).map(({ rank, indices }) => ({
        rank,
        lines: indices.map((j) => candidates[rank]!.lines[j]!),
      }))
    : [...groups("units"), ...groups("smaller")];
  for (const { rank, lines } of ordered) {
    const own = selected[rank]!;
    const merged = [
      ...new Set([...own, ...lines, ...candidates[rank]!.correction]),
    ].sort(
      (a, b) =>
        Number(a.kind === "correction") - Number(b.kind === "correction") ||
        a.index - b.index,
    );
    if (merged.length === own.length) continue;
    const next = size(rank, merged);
    const delta = next - sizes[rank]!;
    if (used + delta > bytes) continue;
    sizes[rank] = next;
    used += delta;
    selected[rank] = merged;
  }
  return selected;
}
