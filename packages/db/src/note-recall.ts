/**
 * Answers from the current original notes: a pool of notes (the question's ranking, imagined notes and
 * linked notes, merged), every one of them in the evidence record, one model call, a server check that
 * warns about what the cited notes do not hold, one more search when the reply gives no answer, and
 * citations rebuilt from offsets and re-read before they are returned. Nothing private is logged.
 */
import type { Pool } from "pg";
import type {
  DirectRecallPassage,
  EvidenceLine,
  EvidenceRecord,
  OwnerModel,
  RecallResponse,
} from "@monolith/contracts";
import {
  connected,
  entitiesOf,
  itemText,
  judgeNoteAnswer,
  noteAnswerMessage,
  sentences,
  shared,
  validateGathered,
  validateImagined,
  validateVectors,
  localDay,
  type Sentence,
  type JudgedClaim,
  type JudgedNoteAnswer,
} from "@monolith/memory";
import { queryWithDeadline } from "./deadline";
import {
  currentNoteFields,
  currentTextJoin,
  decidedQuotes,
  eligibleNoteSql,
  covers,
  type DecidedQuote,
  holds,
} from "./note-sql";
import { NoteSearch, questionEmbedder, type NoteRanking } from "./note-search";
import { decomposeSearchQueries, expandNoteCandidates } from "./note-answer";
import {
  DEFAULT_EVIDENCE_BYTES,
  firstEvidenceBudget,
  evidenceSource,
  evidenceUnits,
  packEvidence,
  speakerStarts,
  MIN_EVIDENCE_BYTES,
  MAX_EVIDENCE_BYTES,
} from "./note-evidence";
import { RecallRepository } from "./recall";

/** A broad ranking must not be slowed (or broken) by JIT compilation. */
const read = <R extends Record<string, any> = any>(
  pool: Pool,
  sql: string,
  params: unknown[],
) => queryWithDeadline<R>(pool, sql, params, undefined, { jit: false });
/** The most notes the pool holds. Every one of them goes into the evidence record. */
const POOL = 100;
const EVIDENCE_POOL = 120;
/** The best notes of the question's ranking that linked notes are looked for from. */
const SEEDS = 8;
/** The best notes of the pool are always set out in full; the rest are listed to short calls, in batches. */
const ALWAYS_KEPT = 8;
const BATCH = 28;
const LINE_CHARS = 240;
/** The best notes are shown to each of those calls, clipped. */
const FOUND = 8;
const FOUND_CHARS = 160;
/** The share of the deadline gathering may take before the first answer. */
const GATHER_SHARE = 0.4;
/** Held back from the deadline for the second answer. */
const SECOND_ANSWER_MS = 15_000;
/** Less time than this is not worth starting the retry in. */
const MIN_RETRY_MS = 5_000;
const RRF_CONSTANT = 20;
/**
 * Characters of the record's items, so that a full pool of ordinary notes goes in whole. A local model
 * needs a context of 12288 tokens per request: 2400 for the reply, some 1150 for the prompt and the
 * question, and the items run at about 2.55 characters a token (dates cost the most). The retry's limit
 * is higher so that it can add notes to the first record.
 */
export const RECORD_CHARS = 19_000;
export const RETRY_CHARS = 21_000;
/** A longer note contributes only its relevant sentences. */
const NOTE_CHARS = 1_200;
/** The most notes a second search adds by its ranking. */
const ADDED = 40;
/** Notes listed under "not in your notes". */
const NEAREST = 5;
/** Model work for one question. With the fallback's limit the request ends within 85 seconds. */
const DEADLINE_MS = 80_000;
/** Held back for an answer without reasoning, which takes a few seconds. */
const QUICK_MS = 8_000;
/** Less time than this is not worth starting a reasoning answer in. */
const MIN_REASONING_MS = 20_000;
const FALLBACK_MS = 3_000;
/** Failures that a second attempt without reasoning can plausibly fix. */
const retryable = new Set([
  "model_output_truncated",
  "model_answer_invalid",
  "invalid_note_answer",
]);
const unavailable =
  "Written answers are unavailable right now. Showing matching passages instead.";
const abstention = "Your notes don't record this.";
const changedNotes =
  "Your notes changed while this was being answered. Ask again.";
const meaningUnavailable =
  "Meaning-based search was unavailable, so only word matches were searched.";
/** A first pass slower than this leaves no room to reason twice. */
const SLOW_MS = 25_000;

type NoteRow = {
  id: string;
  source: string;
  captured_at: string;
  note_version: number;
  text: string;
  correction_id: string | null;
  correction_version: number;
  correction: string | null;
  correction_saved_at: Date | null;
  review_order: string;
  rejected: DecidedQuote[] | null;
  superseded: DecidedQuote[] | null;
  /** When the current text was saved: the revision's own time once a note has been edited. */
  saved_at: string;
  spans: Array<[number, number]> | null;
  /** The text as first captured, and the last revision of each later day. */
  original: string;
  history: Array<{ at: string; text: string }> | null;
};

type Line = Sentence & {
  kind: "note" | "correction";
  /** Position among all sentences of that source, so only neighbours merge. */
  index: number;
  label?: EvidenceLine["label"];
};

/** Changes whenever a note is added, removed, edited or corrected, without reading any text. */
const stampSql = `SELECT md5(COALESCE(string_agg(c.id::text||':'||c.note_version||':'||COALESCE(cr.version,0),',' ORDER BY c.id),'')) AS stamp
  FROM captures c ${currentTextJoin} WHERE c.owner_id=$1 AND ${eligibleNoteSql("$2")}`;

/** Owners whose names and identifiers are kept between questions. */
const LINKING_OWNERS = 20;

/** Every eligible note's current text, for the names and identifiers that connect notes. */
const currentTextSql = `SELECT c.id,COALESCE(n.text,c.original_text) || COALESCE(E'\\n' || cr.text,'') AS text
  FROM captures c ${currentTextJoin} WHERE c.owner_id=$1 AND ${eligibleNoteSql("$2")}`;

/** The closest passages of each pair of notes. */
const similaritySql = `WITH pairs AS (
  SELECT (v.value->>0)::uuid AS seed,(v.value->>1)::uuid AS note FROM jsonb_array_elements($2::jsonb) v
), passages AS MATERIALIZED (
  SELECT p.capture_id,p.embedding FROM note_passages p
  JOIN captures c ON c.owner_id=$1 AND c.id=p.capture_id AND c.note_version=p.note_version
  ${currentTextJoin}
  WHERE p.owner_id=$1 AND p.model=$3 AND p.dimensions=$4 AND p.correction_version=COALESCE(cr.version,0)
    AND p.capture_id IN (SELECT seed FROM pairs UNION SELECT note FROM pairs)
)
SELECT pairs.seed,pairs.note,max(1-(a.embedding <=> b.embedding))::float AS similarity
FROM pairs JOIN passages a ON a.capture_id=pairs.seed JOIN passages b ON b.capture_id=pairs.note
GROUP BY pairs.seed,pairs.note`;

const reviewOrder = `(SELECT COALESCE(max(r.review_order),0)::text FROM memory_reviews r JOIN memories m ON m.owner_id=r.owner_id AND m.id=r.memory_id WHERE m.owner_id=c.owner_id AND m.capture_id=c.id)`;

const stamp = (row: {
  id: string;
  note_version: number;
  correction_version: number;
  review_order: string;
}) =>
  `${row.id}:${row.note_version}:${row.correction_version}:${row.review_order}`;

const skip = new Set(
  "the and for was were are did does what when where which who why how with about that this there any our you have has had".split(
    " ",
  ),
);
const stems = (text: string) =>
  (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])
    .filter((w) => w.length > 2 && !skip.has(w))
    .map((w) => w.replace(/(?:ing|ed|es|s)$/u, ""));

/** The lines one note contributes: everything when short, otherwise the best sentences and neighbours. */
function noteLines(row: NoteRow, strict = false): Line[] {
  const collect = (text: string, kind: Line["kind"]): Line[] =>
    sentences(text).flatMap((sentence, index) => {
      const where = {
        source: kind === "note" ? ("capture" as const) : kind,
        noteVersion: row.note_version,
        correctionId: row.correction_id,
      };
      if (
        covers(sentence, where, row.rejected) ||
        (strict && holds(sentence, where, row.rejected))
      )
        return [];
      const label = covers(sentence, where, row.superseded)
        ? ("marked outdated by owner" as const)
        : kind === "correction"
          ? ("owner correction" as const)
          : undefined;
      return [{ ...sentence, kind, index, ...(label ? { label } : {}) }];
    });
  return [
    ...collect(row.text, "note"),
    ...(row.correction ? collect(row.correction, "correction") : []),
  ];
}

/** A long note cut to what of it bears on the question, within NOTE_CHARS. */
function trimmed(row: NoteRow, all: Line[], question: string): Line[] {
  const size = (line: Line) => line.text.length + 8;
  if (all.reduce((total, line) => total + size(line), 0) <= NOTE_CHARS)
    return all;
  const wanted = new Set(stems(question));
  const score = (line: Line) =>
    new Set(stems(line.text).filter((w) => wanted.has(w))).size +
    (line.kind === "correction" ? 100 : 0) +
    (line.kind === "note" &&
    (row.spans ?? []).some(
      ([start, end]) => line.start >= start && line.end <= end,
    )
      ? 1.5
      : 0);
  const chosen = new Set<number>();
  let used = 0;
  const take = (i: number) => {
    const line = all[i];
    if (!line || chosen.has(i) || used + size(line) > NOTE_CHARS) return;
    chosen.add(i);
    used += size(line);
  };
  take(0);
  for (const { i } of all
    .map((line, i) => ({ i, score: score(line) }))
    .sort((a, b) => b.score - a.score || a.i - b.i)) {
    take(i);
    take(i - 1);
    take(i + 1);
  }
  return all.filter((_, i) => chosen.has(i));
}

/** The day a text was saved: the owner's own when the zone is known, the UTC date otherwise. */
const savedDay = (row: NoteRow, timeZone?: string) =>
  timeZone
    ? localDay(new Date(row.saved_at), timeZone)
    : new Date(row.saved_at).toISOString().slice(0, 10);

/** The day the note was written, when its current text was saved on another. */
const writtenDay = (row: NoteRow, timeZone?: string) => {
  const day = (at: string) =>
    timeZone
      ? localDay(new Date(at), timeZone)
      : new Date(at).toISOString().slice(0, 10);
  const written = day(row.captured_at);
  return row.note_version && written !== day(row.saved_at)
    ? written
    : undefined;
};

/** Words two sentences may share without being about the same thing. */
const small = new Set("a an and at is it of on the to was".split(" "));
const wordsOf = (text: string) =>
  new Set(
    (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter(
      (word) => !small.has(word),
    ),
  );
/** Whether one sentence may be the other changed: half the words of the shorter are in the longer. */
function resembles(earlier: string, later: string) {
  const a = wordsOf(earlier);
  const b = wordsOf(later);
  const shared = [...b].filter((word) => a.has(word)).length;
  return shared > 0 && shared * 2 >= Math.min(a.size, b.size);
}

/**
 * When a sentence of an edited note was first saved. One that was there word for word keeps that day.
 * One that resembles a sentence the edit removed, or arrives where a removed one has no likeness, may
 * report the same thing or a new one, so its day is unknown: both days are given.
 */
const firstSaved = (row: NoteRow, text: string, timeZone?: string) => {
  const day = (at: Date | string) =>
    timeZone
      ? localDay(new Date(at), timeZone)
      : new Date(at).toISOString().slice(0, 10);
  const versions = [
    { at: row.captured_at, text: row.original },
    ...(row.history ?? []),
    { at: row.saved_at, text: row.text },
  ].map(({ at, text }) => ({ at, said: sentences(text).map((s) => s.text) }));
  const found = versions.findIndex((version) => version.said.includes(text));
  const { at, said } = versions.at(found)!;
  const earlier = versions.slice(0, Math.max(found, 0));
  const removed = (version: (typeof versions)[number]) =>
    version.said.filter((old) => !said.includes(old));
  // The edit that brought these words also took out a sentence that nothing new resembles: they may
  // be that sentence written again.
  const previous = earlier.at(-1);
  const added = said.filter((now) => !previous?.said.includes(now));
  const lost =
    previous &&
    removed(previous).find((old) => !added.some((now) => resembles(old, now)));
  const before =
    earlier.find((version) =>
      removed(version).some((old) => resembles(old, text)),
    ) ?? earlier.find((version) => lost && version.said.includes(lost));
  return before && day(before.at) !== day(at)
    ? { changed: [day(before.at), day(at)] as [string, string] }
    : { day: day(at) };
};

/** A note's lines as one, each with its label, cut to `chars` characters. */
const clipped = (lines: Line[], chars: number) =>
  Array.from(
    lines
      .map((line) => (line.label ? `(${line.label}) ${line.text}` : line.text))
      .join(" "),
  )
    .slice(0, chars)
    .join("");

/** The same with corrections leading, so that clipping cannot hide them. */
const oneLine = (
  row: NoteRow,
  question: string,
  chars: number,
  strict = false,
) => {
  const lines = trimmed(row, noteLines(row, strict), question);
  return clipped(
    [
      ...lines.filter((line) => line.kind === "correction"),
      ...lines.filter((line) => line.kind === "note"),
    ],
    chars,
  );
};

/** One note of a record: what it says there, and in which of the two parts. */
type PassNote = {
  row: NoteRow;
  lines: Line[];
  savedAt: string;
  other: boolean;
  /** Not all of the note's sentences are here. */
  cut?: boolean;
};

export type Pass = {
  record: EvidenceRecord;
  /** In the order of the record's items. */
  notes: PassNote[];
  /** Notes wanted in the record that are not in it, and notes cut to their best sentence. */
  left: string[];
  shortened: string[];
  unavailable?: string[];
  candidates: string[];
};

/** Restricted to an in-process evaluator. Never logged or attached to HTTP responses. */
export interface NoteEvidenceTrace {
  candidates: readonly string[];
  items: ReadonlyArray<{
    n: number;
    captureId: string;
    spans: ReadonlyArray<{ start: number; end: number; correction: boolean }>;
  }>;
  omitted: readonly string[];
  shortened: readonly string[];
  unavailable?: readonly string[];
  message: string;
  reasoning: boolean;
}

export interface NoteRecallOptions {
  githubApproved?: boolean;
  deadlineMs?: number;
  evidenceDelivery?: boolean;
  experimentalIntent?: boolean;
  intelligentReading?: boolean;
  multiHop?: boolean;
  evidenceBytes?: number;
  trace?: (event: NoteEvidenceTrace) => void;
}
type Answered = Pass & { judged: JudgedNoteAnswer };

interface Asked {
  question: string;
  context?: string;
  timeZone?: string;
}
const searchText = ({ question, context }: Asked) =>
  context ? `${context} ${question}` : question;

interface Times {
  abort: AbortSignal;
  ends: number;
  quick: number;
  signal?: AbortSignal;
  /** False to answer without reasoning. */
  reason?: boolean;
}

type Found = {
  /** Notes found by search, best first. */
  pool: string[];
  ranking: NoteRanking;
  imagined: string[];
};

/** Reciprocal rank fusion of ranked lists of ids, at equal weight. */
function fused(lists: string[][]) {
  const scores = new Map<string, number>();
  for (const list of lists)
    list.forEach((id, i) =>
      scores.set(id, (scores.get(id) ?? 0) + 1 / (RRF_CONSTANT + i)),
    );
  // A stable sort: equal scores keep the order of the first list that named them.
  return [...scores.keys()].sort((a, b) => scores.get(b)! - scores.get(a)!);
}

/** A note cut to the sentence that says most about the question, and its corrections. */
function bestSentence(lines: Line[], question: string): Line[] {
  const wanted = new Set(stems(question));
  const score = (line: Line) =>
    new Set(stems(line.text).filter((w) => wanted.has(w))).size;
  const own = lines.filter((line) => line.kind === "note");
  const best = own.reduce<Line | undefined>(
    (top, line) => (!top || score(line) > score(top) ? line : top),
    undefined,
  );
  return lines.filter((line) => line === best || line.kind === "correction");
}

/** A pass has an answer when the check returned a sentence of it. */
const answers = ({ judged }: Answered) => judged.claims.length > 0;

export class NoteRecall {
  private readonly githubApproved: boolean;
  private readonly deadlineMs: number;
  private readonly notes: NoteSearch;
  private readonly evidenceBytes: number;
  /** Names and identifiers only, per owner, for the notes as they were at `stamp`. */
  private readonly linking = new Map<
    string,
    { stamp: string; index: Awaited<ReturnType<typeof entitiesOf>> }
  >();
  constructor(
    readonly pool: Pool,
    readonly model: OwnerModel,
    private readonly options: NoteRecallOptions = {},
  ) {
    this.deadlineMs = options.deadlineMs ?? DEADLINE_MS;
    this.evidenceBytes = options.evidenceBytes ?? DEFAULT_EVIDENCE_BYTES;
    if (
      !Number.isInteger(this.evidenceBytes) ||
      this.evidenceBytes < MIN_EVIDENCE_BYTES ||
      this.evidenceBytes > MAX_EVIDENCE_BYTES
    )
      throw new Error("Invalid recall configuration: RECALL_EVIDENCE_BYTES");
    this.githubApproved = options.githubApproved ?? model.mode === "fixture";
    this.notes = new NoteSearch(pool, model, {
      githubApproved: this.githubApproved,
      widerEvidence: options.evidenceDelivery,
    });
  }

  /**
   * `signal` is the caller's request: aborting it, or the deadline, aborts the model call. `timeZone` is
   * the owner's, used only to read relative words in notes; it is never stored or logged.
   */
  async recall(
    owner: string,
    question: string,
    context?: string,
    signal?: AbortSignal,
    timeZone?: string,
  ): Promise<RecallResponse> {
    const q = question.trim();
    const prior = context?.trim() || undefined;
    const asked: Asked = { question: q, context: prior, timeZone };
    const quick = Math.min(QUICK_MS, this.deadlineMs / 4);
    const started = performance.now();
    const ends = started + this.deadlineMs;
    const deadline = AbortSignal.timeout(this.deadlineMs);
    const abort = signal ? AbortSignal.any([signal, deadline]) : deadline;
    // Everything before the answer leaves time for one without reasoning.
    const early = AbortSignal.any([
      abort,
      AbortSignal.timeout(Math.floor(this.deadlineMs - quick)),
    ]);
    const time = { abort, ends, quick, signal };
    // One retry to a question, however often the notes change under it.
    let retried = false;
    try {
      for (let attempt = 0; attempt < 2; attempt++) {
        const found = await this.search(owner, asked, early);
        const picked = await this.gather(
          owner,
          asked,
          found.pool.slice(0, FOUND),
          found.pool.slice(ALWAYS_KEPT),
          found.imagined,
          found.ranking.vector,
          AbortSignal.any([
            early,
            AbortSignal.timeout(Math.floor(this.deadlineMs * GATHER_SHARE)),
          ]),
        );
        // Gathering only says which part a note is in: every note of the pool goes in.
        const pass = await this.evidence(
          owner,
          asked,
          found.ranking.vector,
          found.pool,
          new Set([...found.pool.slice(0, ALWAYS_KEPT), ...picked]),
        );
        let first: Answered | null = null;
        if (pass.record.items.length) {
          first = await this.write(owner, pass, time);
          if (!first) continue;
        }
        signal?.throwIfAborted();
        let second: Answered | null = null;
        if (first && !retried && !answers(first)) {
          retried = true;
          // After a slow first pass the second answer goes without reasoning.
          second = await this.retry(owner, asked, found, first, {
            ...time,
            reason: performance.now() - started <= SLOW_MS,
          });
          // The retry took time, during which a note may have changed.
          if (!(await this.unchanged(owner, (second ?? first).notes))) continue;
        }
        // The retry's answer when it has one, else the first's: an answer is never traded for none.
        const chosen = [second, first].find(
          (pass): pass is Answered => !!pass && answers(pass),
        );
        const response = chosen
          ? await this.respond(chosen.judged, chosen.notes, found)
          : await this.abstain(owner, found, second ?? first);
        const citations = await this.verify(
          owner,
          response.directPassages ?? [],
        );
        // What the answer rests on, its corrections and the owner's decisions are still as it read them.
        const rests = chosen ?? second ?? first;
        if (
          citations.valid === citations.total &&
          (!rests || (await this.unchanged(owner, rests.notes)))
        )
          return this.reportOmissions(response, rests ?? pass);
      }
    } catch (error) {
      // Nobody is waiting for an abandoned request.
      if (signal?.aborted) throw error;
      return this.fallback(owner, q, prior, early.aborted);
    }
    return {
      ...this.unanswered([]),
      answer: changedNotes,
      parts: [
        {
          text: changedNotes,
          citations: [],
          supported: false,
          kind: "unknown",
        },
      ],
      disposition: "changed",
    };
  }

  private reportOmissions(response: RecallResponse, pass: Pass | null) {
    const delivery = pass?.record.delivery;
    if (!delivery || (!delivery.omitted && !delivery.partial)) return response;
    return {
      ...response,
      uncertainties: [
        ...response.uncertainties,
        `Evidence sent: ${delivery.selected - delivery.omitted} of ${delivery.selected} candidate sources. ${delivery.partial} were partial.`,
      ],
    };
  }

  /**
   * The earlier extractive recall, with its own short limit on any model call. After the deadline it
   * makes none and matches words only.
   */
  private async fallback(
    owner: string,
    question: string,
    context: string | undefined,
    expired: boolean,
  ): Promise<RecallResponse> {
    const signal = AbortSignal.timeout(FALLBACK_MS);
    const model: OwnerModel | null = expired
      ? null
      : {
          ...this.model,
          embed: (who, texts, role) =>
            this.model.embed(who, texts, role, { signal }),
        };
    const result = await new RecallRepository(this.pool, model, undefined, {
      githubApproved: this.githubApproved,
    }).recall(owner, question, 8, undefined, context);
    return {
      ...result,
      mode: this.model.mode,
      uncertainties: [...result.uncertainties, unavailable],
      fallback: "unavailable",
    };
  }

  /**
   * Answer from one record and check what it states. Null when the notes changed during a model call:
   * anything deleted, edited, corrected or reviewed then invalidates the answer, and the old text is never
   * sent again.
   */
  private async write(
    owner: string,
    pass: Pass,
    { abort, ends, quick, reason = true }: Times,
  ): Promise<Answered | null> {
    if (!(await this.unchanged(owner, pass.notes))) return null;
    const judged = await this.answer(owner, pass, abort, {
      left: () => (reason ? ends - performance.now() - quick : -1),
      unchanged: () => this.unchanged(owner, pass.notes),
      rejected: this.rejected(pass.notes),
    });
    if (!judged || !(await this.unchanged(owner, pass.notes))) return null;
    return { ...pass, judged };
  }

  /**
   * Search once more with what was missing and answer again. Every note of the first record stays in the
   * second; the search only adds notes and moves them up. Null when too little time is left or anything
   * fails: the first answer then stands.
   */
  private async retry(
    owner: string,
    asked: Asked,
    found: Found,
    first: Answered,
    time: Times,
  ): Promise<Answered | null> {
    const forGather =
      time.ends -
      performance.now() -
      Math.min(SECOND_ANSWER_MS, this.deadlineMs / 4);
    if (forGather < Math.min(MIN_RETRY_MS, this.deadlineMs / 8)) return null;
    try {
      const limit = AbortSignal.any([
        time.abort,
        AbortSignal.timeout(Math.floor(forGather)),
      ]);
      const missing = first.judged.sought;
      const terms = [...missing, searchText(asked)].join(" ");
      // What follows sends words of the first answer's notes, so only while they are as they were.
      const current = () => this.unchanged(owner, first.notes);
      if (!(await current())) return null;
      const ranked = (await this.rankQuestion(owner, terms, limit)).ids.slice(
        0,
        ADDED,
      );
      const sent = new Set(first.notes.map((note) => note.row.id));
      const picked = await this.gather(
        owner,
        asked,
        found.pool.slice(0, FOUND),
        [
          ...new Set([
            ...first.notes
              .filter((note) => note.other)
              .map((note) => note.row.id),
            ...ranked.filter((id) => !sent.has(id)),
          ]),
        ],
        missing,
        found.ranking.vector,
        limit,
        current,
      );
      const pass = await this.evidence(
        owner,
        asked,
        found.ranking.vector,
        [...new Set([...picked, ...found.pool, ...ranked])],
        new Set(picked),
        first.notes,
      );
      return await this.write(owner, pass, time);
    } catch (error) {
      if (time.signal?.aborted) throw error;
      return null;
    }
  }

  /**
   * A reasoning answer when it fits, otherwise or after it fails one without. Null when the notes changed
   * in between.
   */
  private async answer(
    owner: string,
    pass: Pass,
    signal: AbortSignal,
    time: {
      left: () => number;
      unchanged: () => Promise<boolean>;
      rejected: Array<{ note: number; text: string }>;
    },
  ) {
    const record = pass.record;
    const ask = async (reasoning: boolean, limit: AbortSignal) => {
      limit.throwIfAborted();
      // The model is sent item numbers, never note ids.
      const input = {
        ...record,
        items: record.items.map(({ noteId: _, ...item }) => item),
      };
      this.options.trace?.({
        candidates: pass.candidates,
        items: pass.notes.map(({ row, lines }, i) => ({
          n: i + 1,
          captureId: row.id,
          spans: lines.map(({ start, end, kind }) => ({
            start,
            end,
            correction: kind === "correction",
          })),
        })),
        omitted: pass.left,
        shortened: pass.shortened,
        unavailable: pass.unavailable,
        message: noteAnswerMessage(input),
        reasoning,
      });
      const reply = await this.model.answerFromNotes!(owner, input, {
        signal: limit,
        reasoning,
        intelligentReading: this.options.intelligentReading,
      });
      return judgeNoteAnswer(
        reply.output,
        record,
        time.rejected,
        Boolean(record.delivery),
      );
    };
    const budget = time.left();
    if (budget >= Math.min(MIN_REASONING_MS, this.deadlineMs / 4)) {
      const own = AbortSignal.timeout(Math.floor(budget));
      try {
        return await ask(true, AbortSignal.any([signal, own]));
      } catch (error) {
        const { message, name } = error as Error;
        const slow = own.aborted || name === "TimeoutError";
        if (signal.aborted || !(slow || retryable.has(message))) throw error;
      }
      if (!(await time.unchanged())) return null;
    }
    return ask(false, signal);
  }

  /**
   * The note search's ranking of a question. Its embedding keeps that search's own short limit, and the
   * request's `signal` ends the call too.
   */
  private rankQuestion(
    owner: string,
    question: string,
    signal: AbortSignal,
    context?: string,
  ) {
    const embed = this.queryEmbedder(owner, signal);
    const text = searchText({ question, context });
    return this.notes.ranking(owner, question, {
      context,
      embed: async () => (await embed([text])).vectors[0],
    });
  }

  private queryEmbedder(owner: string, signal: AbortSignal) {
    return questionEmbedder(
      {
        ...this.model,
        embed: (who, texts, role, options) =>
          this.model.embed(who, texts, role, {
            signal: AbortSignal.any([signal, options!.signal!]),
          }),
      },
      owner,
    );
  }

  private async embed(owner: string, texts: string[], signal: AbortSignal) {
    const result = await this.model.embed(owner, texts, "query", { signal });
    return validateVectors(result.vectors, texts.length, this.model.dimensions);
  }

  /**
   * The pool: the question's ranking, what imagined notes find and the notes linked to the best ones by a
   * shared name or identifier, merged by reciprocal rank fusion. A source that fails adds nothing.
   */
  private async search(
    owner: string,
    asked: Asked,
    signal: AbortSignal,
  ): Promise<Found> {
    // Imagining needs only the question, so it runs while the question's own notes are ranked.
    const imagining = this.imagine(owner, asked, signal).catch(() => []);
    const ranking = await this.rankQuestion(
      owner,
      asked.question,
      signal,
      asked.context,
    );
    const without = async (more: () => Promise<string[]>) => {
      try {
        signal.throwIfAborted();
        return await more();
      } catch {
        return [];
      }
    };
    const imagined = await imagining;
    const lists = [
      ranking.ids,
      await without(() => this.ranked(owner, imagined, signal)),
      await without(() => this.linked(owner, ranking.ids.slice(0, SEEDS))),
    ];
    const cap = this.options.evidenceDelivery ? EVIDENCE_POOL : POOL;
    const primary = fused(lists).slice(0, cap);
    if (!this.options.multiHop) return { pool: primary, ranking, imagined };

    const embed = this.queryEmbedder(owner, signal);
    const extra = await without(async () =>
      (
        await this.notes.rankingBatch(
          owner,
          decomposeSearchQueries(asked.question, asked.context).slice(1),
          embed,
        )
      ).ids.slice(0, 6),
    );
    const hop2Ids = await without(
      async () =>
        (
          await expandNoteCandidates(
            this.pool,
            this.notes,
            this.model,
            owner,
            asked.question,
            asked.context ?? "",
            ranking,
            new Set([...primary.slice(0, 8), ...extra.slice(0, 4)]),
            embed,
            signal,
          )
        ).hop2Ids,
    );
    const pool = [
      ...new Set([...primary.slice(0, 8), ...extra, ...hop2Ids, ...primary]),
    ].slice(0, cap);
    return { pool, ranking, imagined };
  }

  /** Short notes the model imagines could have held the answer. */
  private async imagine(
    owner: string,
    { question, context }: Asked,
    signal: AbortSignal,
  ) {
    if (this.options.experimentalIntent && this.options.evidenceDelivery)
      return [];
    if (!this.model.imagineNotes) return [];
    const reply = await this.model.imagineNotes(
      owner,
      { question, ...(context ? { context } : {}) },
      { signal },
    );
    // Untrusted model output, only ever used as search input.
    return validateImagined(reply.output);
  }

  /** The notes those find, their rankings fused with equal weights. */
  private async ranked(owner: string, notes: string[], signal: AbortSignal) {
    if (!notes.length) return [];
    // Embedded in one call; without vectors, words and identifiers still rank.
    const vectors = await this.embed(owner, notes, signal).catch(
      () => undefined,
    );
    const lists: string[][] = [];
    for (const [i, note] of notes.entries())
      lists.push(
        (
          await this.notes.ranking(owner, note, {
            embed: async () => vectors?.[i],
          })
        ).ids,
      );
    return fused(lists);
  }

  /** Notes that share a name or identifier with the best ones, rarer ones counting more. */
  private async linked(owner: string, seeds: string[]) {
    const weights = shared(await this.index(owner), seeds);
    const pairs = [...weights].flatMap(([seed, notes]) =>
      [...notes.keys()].map((note) => [seed, note]),
    );
    if (!pairs.length) return [];
    const found = await read<{
      seed: string;
      note: string;
      similarity: number;
    }>(this.pool, similaritySql, [
      owner,
      JSON.stringify(pairs),
      this.model.embeddingModel,
      this.model.dimensions,
    ]);
    const similarity = new Map(
      found.rows.map((row) => [`${row.seed} ${row.note}`, row.similarity]),
    );
    return connected(
      seeds,
      weights,
      (seed, note) => similarity.get(`${seed} ${note}`) ?? -1,
    );
  }

  /** The owner's names and identifiers, read again only after a note changed. */
  private async index(owner: string) {
    const params = [owner, String(this.githubApproved)];
    const { rows } = await read<{ stamp: string }>(this.pool, stampSql, params);
    const { stamp } = rows[0]!;
    const kept = this.linking.get(owner);
    if (kept?.stamp === stamp) return kept.index;
    const texts = await read<{ id: string; text: string }>(
      this.pool,
      currentTextSql,
      params,
    );
    const index = await entitiesOf(
      new Map(texts.rows.map((row) => [row.id, row.text])),
    );
    this.linking.delete(owner);
    this.linking.set(owner, { stamp, index });
    if (this.linking.size > LINKING_OWNERS)
      this.linking.delete(this.linking.keys().next().value!);
    return index;
  }

  /**
   * The notes the model names as worth reading among `rest`. A failed batch contributes nothing and
   * starts no further one.
   */
  private async gather(
    owner: string,
    asked: Asked,
    best: string[],
    rest: string[],
    hint: string[],
    vector: string | null,
    signal: AbortSignal,
    /** False once the notes the hint came from have changed: nothing more is sent. */
    current: () => Promise<boolean> = async () => true,
  ) {
    const picks: string[][] = [];
    if (this.options.experimentalIntent && this.options.evidenceDelivery)
      return [];
    if (!this.model.gatherNotes || !rest.length) return [];
    const { question, context, timeZone } = asked;
    const text = searchText(asked);
    let next = 0;
    let failed = false;
    const batch = async (at: number) => {
      const listed = rest.slice(at * BATCH, (at + 1) * BATCH);
      // Loaded right before each send, so a note deleted, edited or rejected meanwhile is not sent.
      const rows = new Map(
        (await this.load(owner, [...best, ...listed], vector, timeZone)).map(
          (row) => [row.id, row],
        ),
      );
      const lines = (of: string[], chars: number) =>
        of.flatMap((id) => {
          const row = rows.get(id);
          const line = row
            ? oneLine(row, text, chars, this.options.evidenceDelivery)
            : "";
          return line ? [{ id, row: row!, text: line }] : [];
        });
      const notes = lines(listed, LINE_CHARS);
      if (!notes.length) return;
      if (
        !(await current()) ||
        (this.options.evidenceDelivery &&
          !(await this.unchanged(
            owner,
            [...rows.values()].map((row) => ({ row })),
          )))
      ) {
        failed = true;
        return;
      }
      signal.throwIfAborted();
      const reply = await this.model.gatherNotes!(
        owner,
        {
          question,
          ...(context ? { context } : {}),
          found: lines(best, FOUND_CHARS).map((note) => note.text),
          ...(hint.length ? { hint } : {}),
          notes: notes.map((note) => ({
            day: savedDay(note.row, timeZone),
            text: note.text,
          })),
        },
        { signal },
      );
      picks[at] = validateGathered(reply.output, notes.length).map(
        (i) => notes[i]!.id,
      );
    };
    const worker = async () => {
      while (!failed && !signal.aborted && next * BATCH < rest.length) {
        try {
          await batch(next++);
        } catch {
          failed = true;
        }
      }
    };
    await Promise.all(
      Array.from({ length: this.model.gatherConcurrency ?? 2 }, () => worker()),
    );
    return picks.flat();
  }

  private async load(
    owner: string,
    ids: string[],
    vector: string | null,
    timeZone?: string,
  ) {
    const { rows } = await read<NoteRow>(
      this.pool,
      `SELECT ${currentNoteFields},c.captured_at,c.source,c.original_text AS original,
         (SELECT x.created_at FROM corrections x WHERE x.owner_id=c.owner_id AND x.id=cr.id) AS correction_saved_at,
         (SELECT jsonb_agg(jsonb_build_object('at',v.created_at,'text',v.text) ORDER BY v.version) FROM (
            SELECT DISTINCT ON ((r.created_at AT TIME ZONE zone.name)::date) r.version,r.created_at,r.text
            FROM note_revisions r
            CROSS JOIN (SELECT COALESCE((SELECT name FROM pg_timezone_names WHERE name=$7 LIMIT 1),'UTC') AS name) zone
            WHERE r.owner_id=c.owner_id AND r.capture_id=c.id AND r.version<=c.note_version
            ORDER BY (r.created_at AT TIME ZONE zone.name)::date,r.version DESC) v) AS history,COALESCE(n.created_at,c.captured_at) AS saved_at,${reviewOrder} AS review_order,
         ${decidedQuotes("'accepted','rejected'", "rejected")} AS rejected,
         ${decidedQuotes("'active','superseded'", "superseded")} AS superseded,
         (SELECT jsonb_agg(jsonb_build_array(s.span_start,s.span_end)) FROM (
            SELECT p.span_start,p.span_end FROM note_passages p
            WHERE $3::text IS NOT NULL AND p.owner_id=c.owner_id AND p.capture_id=c.id AND p.model=$4 AND p.dimensions=$5
              AND p.note_version=c.note_version AND p.correction_version=COALESCE(cr.version,0) AND p.ordinal>0
            ORDER BY p.embedding <=> $3::vector LIMIT 3) s) AS spans
       FROM captures c ${currentTextJoin}
       WHERE c.owner_id=$1 AND c.id IN (SELECT value::uuid FROM jsonb_array_elements_text($2::jsonb)) AND ${eligibleNoteSql("$6")}`,
      [
        owner,
        JSON.stringify(ids),
        vector,
        this.model.embeddingModel,
        this.model.dimensions,
        String(this.githubApproved),
        timeZone ?? "UTC",
      ],
    );
    return rows;
  }

  /** What the owner rejected that a supplied sentence still holds, among other things it says. */
  private rejected(notes: Array<{ row: NoteRow; lines: Line[] }>) {
    return notes.flatMap(({ row, lines }, note) =>
      (row.rejected ?? [])
        .filter((quote) =>
          lines.some((line) =>
            holds(
              line,
              {
                source: line.kind === "note" ? "capture" : line.kind,
                noteVersion: row.note_version,
                correctionId: row.correction_id,
              },
              [quote],
            ),
          ),
        )
        .map(({ text }) => ({ note, text })),
    );
  }

  /**
   * The evidence record of these notes as they are now, `wanted` best first. Every note goes in: those of
   * `likely` set out in full, the rest a line each, each part oldest first. When they do not fit, the
   * lowest-ranked are cut to their best sentence, and only then left out. Notes of `keep` are in as they
   * were, whatever the limit.
   */
  private async evidence(
    owner: string,
    { question, context, timeZone }: Asked,
    vector: string | null,
    wanted: string[],
    likely: Set<string>,
    keep: PassNote[] = [],
  ): Promise<Pass> {
    const kept = new Map(keep.map((note) => [note.row.id, note]));
    const ids = [
      ...new Set([
        ...wanted.filter((id) => likely.has(id)),
        ...wanted,
        ...kept.keys(),
      ]),
    ];
    const missing = ids.filter((id) => !kept.has(id));
    const rows = missing.length
      ? await this.load(owner, missing, vector, timeZone)
      : [];
    const byId = new Map(rows.map((row) => [row.id, row]));
    const left: string[] = [];
    const item = (
      { row, lines, savedAt, other }: PassNote,
      n: number,
      omittedLines?: number,
    ): EvidenceRecord["items"][number] => {
      const written = writtenDay(row, timeZone);
      const source = this.options.evidenceDelivery
        ? evidenceSource(row.text, row.source)
        : undefined;
      const original = source
        ? {
            note: Array.from(row.text),
            correction: Array.from(row.correction ?? ""),
          }
        : undefined;
      const speakers = source ? speakerStarts(row.text, source) : [];
      const trailing = source
        ? {
            note: row.text.slice(row.text.trimEnd().length),
            correction:
              row.correction?.slice(row.correction.trimEnd().length) ?? "",
          }
        : undefined;
      return {
        n,
        noteId: row.id,
        savedAt,
        ...(timeZone ? { savedDay: savedDay(row, timeZone) } : {}),
        ...(written ? { writtenDay: written } : {}),
        ...(source ? { source, omittedLines } : other ? { other } : {}),
        passage: lines.map((line, i) => {
          const before = lines[i - 1];
          const exactGap =
            original &&
            before &&
            before.kind === line.kind &&
            before.index + 1 === line.index &&
            before.label === line.label
              ? original[line.kind].slice(before.end, line.start).join("")
              : undefined;
          const speaker =
            source && line.kind === "note"
              ? speakers.filter((turn) => turn.start < line.start).at(-1)
                  ?.speaker
              : undefined;
          const tail = trailing?.[line.kind];
          return {
            text: line.text,
            ...(original && line.index === 0 && line.start
              ? { leading: original[line.kind].slice(0, line.start).join("") }
              : {}),
            ...(tail &&
            line.end + Array.from(tail).length === original![line.kind].length
              ? { trailing: tail }
              : {}),
            ...(speaker && !/^(?:You|ChatGPT|Claude|Gemini): /u.test(line.text)
              ? { speaker }
              : {}),
            ...(source &&
            before?.kind === line.kind &&
            before.index + 1 < line.index
              ? { separated: true }
              : {}),
            ...(exactGap === undefined ? {} : { gap: exactGap }),
            ...(line.label ? { label: line.label } : {}),
            ...(written && line.kind === "note"
              ? firstSaved(row, line.text, timeZone)
              : {}),
          };
        }),
      };
    };
    const size = (note: PassNote) => itemText(item(note, POOL)).length;
    const about = `${context ?? ""} ${question}`;
    const limit = keep.length ? RETRY_CHARS : RECORD_CHARS;
    /** Best first, those already sent before any other. */
    const fixed: PassNote[] = [];
    const added: PassNote[] = [];
    for (const id of ids) {
      const before = kept.get(id);
      if (before) {
        fixed.push(likely.has(id) ? { ...before, other: false } : before);
        continue;
      }
      const row = byId.get(id);
      const lines = row ? noteLines(row, this.options.evidenceDelivery) : [];
      // Deleted meanwhile, or nothing of it may be shown.
      if (
        !lines.length ||
        (this.options.evidenceDelivery &&
          row?.correction &&
          !lines.some((line) => line.kind === "correction"))
      ) {
        left.push(id);
        continue;
      }
      added.push({
        row: row!,
        lines,
        savedAt: new Date(row!.saved_at).toISOString(),
        other: !likely.has(id),
      });
    }
    if (this.options.evidenceDelivery) {
      const unavailable = [...left];
      const ranked = [...fixed, ...added];
      const candidates = ranked.map((note) => {
        const { row } = note;
        // Keep the very same sentence objects on retry so unchanged parts deduplicate by identity.
        const previous = new Map(
          note.lines.map((line) => [`${line.kind}:${line.index}`, line]),
        );
        const all = note.cut
          ? noteLines(row, true).map(
              (line) => previous.get(`${line.kind}:${line.index}`) ?? line,
            )
          : note.lines;
        return {
          lines: all,
          correction: all.filter((line) => line.kind === "correction"),
          ...evidenceUnits(row.text, all, evidenceSource(row.text, row.source)),
          kept: kept.has(row.id) ? note.lines : undefined,
        };
      });
      const message = { question, ...(context ? { context } : {}) };
      const picks = packEvidence(
        candidates,
        message,
        about,
        keep.length
          ? this.evidenceBytes
          : firstEvidenceBudget(this.evidenceBytes),
        (rank, lines, n) =>
          item(
            { ...ranked[rank]!, lines },
            n,
            candidates[rank]!.lines.length - lines.length,
          ),
        !keep.length && this.options.experimentalIntent,
      );
      const notes = ranked
        .flatMap((note, i) => {
          const lines = picks[i]!;
          if (lines.length)
            return [
              {
                ...note,
                lines,
                cut: lines.length !== candidates[i]!.lines.length,
              },
            ];
          left.push(note.row.id);
          return [];
        })
        .sort(
          (a, b) =>
            new Date(a.row.captured_at).getTime() -
              new Date(b.row.captured_at).getTime() ||
            a.row.id.localeCompare(b.row.id),
        );
      const shortened = notes
        .filter((note) => note.cut)
        .map((note) => note.row.id);
      return {
        record: {
          ...message,
          delivery: {
            selected: ids.length,
            omitted: left.length,
            partial: shortened.length,
            unavailable: unavailable.length,
          },
          items: notes.map((note, i) => {
            const total =
              candidates[ranked.findIndex(({ row }) => row.id === note.row.id)]!
                .lines.length;
            return item(note, i + 1, total - note.lines.length);
          }),
        },
        notes,
        left,
        shortened,
        unavailable,
        candidates: ids,
      };
    }
    // Two characters of the limit are held back, as they were when the answers were measured.
    let total = 2 + fixed.reduce((sum, note) => sum + size(note), 0);
    // A note sent cut down that has become likely is set out in full again, where it fits.
    fixed.forEach((note, i) => {
      if (!note.cut || !likely.has(note.row.id)) return;
      const whole = { ...note, lines: noteLines(note.row), cut: false };
      const grown = size(whole) - size(note);
      if (total + grown > limit) return;
      fixed[i] = whole;
      total += grown;
    });
    total += added.reduce((sum, note) => sum + size(note), 0);
    // Over the budget, and only then: long notes are trimmed, then cut to a sentence, then left out.
    for (const cut of [
      (note: PassNote) =>
        trimmed(note.row, note.lines, about) as PassNote["lines"],
      (note: PassNote) => bestSentence(note.lines, about),
    ])
      for (let i = added.length - 1; i >= 0 && total > limit; i--) {
        const note = added[i]!;
        const lines = cut(note);
        if (lines.length === note.lines.length) continue;
        added[i] = { ...note, lines, cut: true };
        total += size(added[i]!) - size(note);
      }
    while (added.length && total > limit) {
      const note = added.pop()!;
      total -= size(note);
      left.push(note.row.id);
    }
    const notes = [...fixed, ...added].sort(
      (a, b) =>
        Number(a.other) - Number(b.other) ||
        a.savedAt.localeCompare(b.savedAt) ||
        a.row.id.localeCompare(b.row.id),
    );
    return {
      record: {
        question,
        ...(context ? { context } : {}),
        items: notes.map((note, i) => item(note, i + 1)),
      },
      notes,
      left,
      shortened: notes.filter((note) => note.cut).map((note) => note.row.id),
      candidates: ids,
    };
  }

  private async unchanged(owner: string, notes: Array<{ row: NoteRow }>) {
    const { rows } = await read(
      this.pool,
      `SELECT c.id,c.note_version,COALESCE(cr.version,0) AS correction_version,${reviewOrder} AS review_order
       FROM captures c ${currentTextJoin}
       WHERE c.owner_id=$1 AND c.id IN (SELECT value::uuid FROM jsonb_array_elements_text($2::jsonb)) AND ${eligibleNoteSql("$3")}`,
      [
        owner,
        JSON.stringify(notes.map((note) => note.row.id)),
        String(this.githubApproved),
      ],
    );
    const current = new Set(rows.map((row) => stamp(row as NoteRow)));
    return notes.every((note) => current.has(stamp(note.row)));
  }

  /** How many of these citations quote exactly what the current revision or correction holds there. */
  private async verify(owner: string, passages: DirectRecallPassage[]) {
    const { rows } = passages.length
      ? await read<{
          id: string;
          note_version: number;
          text: string;
          correction_id: string | null;
          correction: string | null;
        }>(
          this.pool,
          `SELECT ${currentNoteFields} FROM captures c ${currentTextJoin}
           WHERE c.owner_id=$1 AND c.id IN (SELECT value::uuid FROM jsonb_array_elements_text($2::jsonb)) AND ${eligibleNoteSql("$3")}`,
          [
            owner,
            JSON.stringify(passages.map((p) => p.captureId)),
            String(this.githubApproved),
          ],
        )
      : { rows: [] };
    const current = new Map(rows.map((row) => [row.id, row]));
    const valid = passages.filter((passage) => {
      const row = current.get(passage.captureId);
      if (!row || row.note_version !== passage.noteVersion) return false;
      const text = passage.correctionId
        ? row.correction_id === passage.correctionId && row.correction
        : row.text;
      return (
        !!text &&
        Array.from(text).slice(passage.spanStart, passage.spanEnd).join("") ===
          passage.quote
      );
    }).length;
    return { valid, total: passages.length };
  }

  private unanswered(
    uncertainties: string[],
    nearest: DirectRecallPassage[] = [],
  ): RecallResponse {
    return {
      mode: this.model.mode,
      answer: abstention,
      parts: [
        { text: abstention, citations: [], supported: false, kind: "unknown" },
      ],
      answerSource: "notes",
      disposition: "unknown",
      evidence: [],
      directPassages: nearest,
      relationships: [],
      uncertainties,
      missingEvidence: true,
    };
  }

  /** "Not in your notes", with the nearest notes as a list. */
  private async abstain(
    owner: string,
    { ranking }: Found,
    pass: Answered | null,
  ) {
    const uncertainties = ranking.meaningUnavailable
      ? [meaningUnavailable]
      : [];
    const missing = pass?.judged.missing ?? [];
    if (missing.length)
      uncertainties.push(`Not recorded in your notes: ${missing.join("; ")}`);
    return this.unanswered(
      uncertainties,
      await this.notes.passages(this.pool, owner, ranking, NEAREST),
    );
  }

  private async respond(
    answer: { claims: JudgedClaim[] } & Pick<
      JudgedNoteAnswer,
      "missing" | "disposition"
    >,
    notes: PassNote[],
    { ranking }: Found,
  ): Promise<RecallResponse> {
    const { disposition, claims, missing } = answer;
    const uncertainties = ranking.meaningUnavailable
      ? [meaningUnavailable]
      : [];
    if (missing.length)
      uncertainties.push(`Not recorded in your notes: ${missing.join("; ")}`);
    if (disposition === "conflict")
      uncertainties.push(
        "Your notes disagree about this and nothing in them settles it.",
      );
    if (disposition === "clarify")
      uncertainties.push(
        "This could mean more than one thing in your notes. Say which you mean.",
      );
    const numbered = notes.flatMap((note) =>
      note.lines.map((line) => ({ note, line })),
    );
    const cited = new Set(claims.flatMap((claim) => claim.lines));
    const passages: DirectRecallPassage[] = [];
    const passageOf = new Map<number, number>();
    let previous: (typeof numbered)[number] | undefined;
    numbered.forEach((item, i) => {
      const n = i + 1;
      if (!cited.has(n)) return;
      const { note, line } = item;
      const { row } = note;
      const source = line.kind === "note" ? row.text : row.correction!;
      const last = passages.at(-1);
      const outdated = line.label === "marked outdated by owner";
      if (
        last &&
        previous?.note === note &&
        Boolean(last.markedOutdated) === outdated &&
        previous.line.kind === line.kind &&
        previous.line.index === line.index - 1
      ) {
        last.spanEnd = line.end;
        last.quote = Array.from(source)
          .slice(last.spanStart, line.end)
          .join("");
      } else
        passages.push({
          captureId: row.id,
          noteVersion: row.note_version,
          capturedAt: new Date(row.captured_at).toISOString(),
          savedAt: new Date(
            line.kind === "correction"
              ? row.correction_saved_at!
              : row.saved_at,
          ).toISOString(),
          quote: line.text,
          spanStart: line.start,
          spanEnd: line.end,
          ...(line.kind === "correction"
            ? { correctionId: row.correction_id! }
            : {}),
          ...(outdated ? { markedOutdated: true } : {}),
        });
      passageOf.set(n, passages.length);
      previous = item;
    });
    const partial = disposition === "partial" || disposition === "unknown";
    return {
      mode: this.model.mode,
      answer: claims.map((claim) => claim.text).join("\n"),
      parts: claims.map((claim) => ({
        text: claim.text,
        citations: [],
        passages: [...new Set(claim.lines.map((n) => passageOf.get(n)!))].sort(
          (a, b) => a - b,
        ),
        supported: !claim.unverified.length && !claim.warnings.length,
        kind: "claim" as const,
        ...(claim.unverified.length ? { unverified: claim.unverified } : {}),
        ...(claim.warnings.length ? { warnings: claim.warnings } : {}),
      })),
      answerSource: "notes",
      disposition,
      evidence: [],
      directPassages: passages,
      relationships: [],
      uncertainties,
      missingEvidence: partial,
    };
  }
}
