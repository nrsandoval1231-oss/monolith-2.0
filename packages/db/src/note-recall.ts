/**
 * Answers from the current original notes: a wide pool (the question's own ranking, imagined notes and
 * connected notes), an evidence record of the notes worth reading, one model call, a server check of every
 * stated value, one more search when that leaves too little, and citations rebuilt from offsets. Nothing
 * private is logged.
 */
import type { Pool } from "pg";
import type {
  DirectRecallPassage,
  EvidenceLine,
  EvidenceRecord,
  MemoryConnection,
  MemoryEvidence,
  OwnerModel,
  RecallResponse,
} from "@monolith/contracts";
import {
  connected,
  entitiesOf,
  judgeNoteAnswer,
  noteAnswerMessage,
  sentences,
  shared,
  validateGathered,
  validateImagined,
  validateVectors,
  localDay,
  type Sentence,
  type JudgedNoteAnswer,
  UNNAMED,
} from "@monolith/memory";
import { queryWithDeadline } from "./deadline";
import {
  type MemoryConnectionRow,
  toMemoryConnection,
} from "./memory-connections";
import {
  currentNoteFields,
  currentTextJoin,
  decidedQuotes,
  eligibleNoteSql,
  covers,
  type DecidedQuote,
  holds,
} from "./note-sql";
import { resetIndexAttempts } from "./note-index";
import {
  RecallRepository,
  eligibleSql,
  evidence,
  notRejectedSql,
  sourceFields,
  sourceJoin,
} from "./recall";
import { identifierTokensSql, recallIdentifiers } from "./recall-identifiers";

/** A broad ranking must not be slowed (or broken) by JIT compilation. */
const read = <R extends Record<string, any> = any>(
  pool: Pool,
  sql: string,
  params: unknown[],
) => queryWithDeadline<R>(pool, sql, params, undefined, { jit: false });
const CHANNEL_LIMIT = 60;
/** The pool: this many from the question's own ranking, then from imagined notes, then connected notes. */
const RANKED = 40;
const IMAGINED = 10;
const LINKED = 40;
/** The best notes of the question's ranking that connected notes are looked for from. */
const SEEDS = 8;
/** The best notes of the pool are always read; the rest are listed to short calls, in batches. */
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
const LEXICAL_WEIGHT = 0.4;
/** Keeps input plus reply within an 8192-token local slot. */
const INPUT_CHARS = 14_000;
/** A longer note contributes only its relevant sentences. */
const NOTE_CHARS = 600;
/** Model work for one question. With the fallback's limit the request ends within 85 seconds. */
const DEADLINE_MS = 80_000;
/** Held back for an answer without reasoning, which takes a few seconds. */
const QUICK_MS = 8_000;
/** Less time than this is not worth starting a reasoning answer in. */
const MIN_REASONING_MS = 20_000;
const FALLBACK_MS = 3_000;
/** Words that say how something is asked, not what about. Ignored by word matching only. */
const questionWords = new Set(
  "a about after all also am an and any are around as at back be been before being but by can could d did do does doing done down each ever few for from get got had has have he her here him his how i if in into is it its just kind know last ll long lot many me more most much my no not of off on one or other our out over own re s same say she should so some something stuff t than that the their them then there these they thing things this those through time to too up us use used ve very was we were what whats when where which while who whose why will with would you your".split(
    " ",
  ),
);
const lexicalText = (text: string) =>
  (text.toLowerCase().match(/[\p{L}\p{N}]+(?:[-.][\p{L}\p{N}]+)*/gu) ?? [])
    .filter((word) => !questionWords.has(word))
    .join(" ");
/** Failures that a second attempt without reasoning can plausibly fix. */
const retryable = new Set([
  "model_output_truncated",
  "model_answer_invalid",
  "invalid_note_answer",
]);
const unavailable =
  "Written answers are unavailable right now. Showing matching passages instead.";
const partlyUnchecked =
  "Part of the answer could not be checked against your notes.";
const abstention = "Your notes don't record this.";
/** A first pass slower than this leaves no room to reason twice. */
const SLOW_MS = 25_000;

type NoteRow = {
  id: string;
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

/**
 * Lexical (BM25), dense and exact identifier channels over current text for several searches in one
 * statement, so what they share (eligible notes, corrections, lengths) is worked out once.
 */
const candidateSql = `WITH queries AS (
  SELECT o.i::int AS i,o.value AS text FROM jsonb_array_elements_text($2::jsonb) WITH ORDINALITY o(value,i)
), terms AS (
  SELECT q.i,t.term FROM queries q, unnest(tsvector_to_array(to_tsvector('english',q.text))) AS t(term)
), anyterm AS (
  SELECT COALESCE(string_agg(DISTINCT '''' || replace(replace(term,'\\','\\\\'),'''','''''') || '''',' | '),'')::tsquery AS query FROM terms
), eligible AS MATERIALIZED (
  SELECT c.id,c.note_version,c.captured_at,c.source,octet_length(c.original_text) AS len
  FROM captures c WHERE c.owner_id=$1 AND ${eligibleNoteSql("$6")}
), corrected AS MATERIALIZED (
  SELECT DISTINCT ON (x.capture_id) x.capture_id,x.version,x.text FROM corrections x
  JOIN eligible e ON e.id=x.capture_id AND e.note_version=x.note_version
  WHERE x.owner_id=$1 ORDER BY x.capture_id,x.version DESC
), matched AS (
  SELECT c.id FROM captures c WHERE c.owner_id=$1 AND c.source='web' AND c.note_version=0
    AND to_tsvector('english',c.original_text) @@ (SELECT query FROM anyterm)
  UNION SELECT r.capture_id FROM note_revisions r JOIN eligible e ON e.id=r.capture_id AND e.note_version=r.version
    WHERE r.owner_id=$1 AND to_tsvector('english',r.text) @@ (SELECT query FROM anyterm)
  UNION SELECT capture_id FROM corrected WHERE to_tsvector('english',text) @@ (SELECT query FROM anyterm)
  UNION SELECT c.id FROM captures c JOIN eligible e ON e.id=c.id WHERE c.owner_id=$1 AND c.source='github'
    AND to_tsvector('english',c.original_text) @@ (SELECT query FROM anyterm)
), documents AS MATERIALIZED (
  SELECT e.id,octet_length(body.text) AS len,to_tsvector('english',body.text) AS document
  FROM matched JOIN eligible e ON e.id=matched.id
  JOIN captures c ON c.owner_id=$1 AND c.id=e.id
  LEFT JOIN note_revisions n ON n.owner_id=$1 AND n.capture_id=e.id AND n.version=e.note_version
  LEFT JOIN corrected cr ON cr.capture_id=e.id
  CROSS JOIN LATERAL (SELECT COALESCE(n.text,c.original_text) || COALESCE(E'\\n' || cr.text,'') AS text) body
), frequencies AS MATERIALIZED (
  SELECT d.id,d.len,w.lexeme,cardinality(w.positions) AS tf FROM documents d, unnest(d.document) w
  WHERE w.lexeme IN (SELECT term FROM terms)
), df AS (
  SELECT lexeme,count(*)::float AS df FROM frequencies GROUP BY lexeme
), stats AS (
  SELECT count(*)::float AS total,greatest(avg(len),1)::float AS average FROM eligible
), lexical AS (
  SELECT 'lexical' AS channel,t.i,f.id,row_number() OVER (PARTITION BY t.i ORDER BY
      sum(ln(1+(s.total-df.df+0.5)/(df.df+0.5))*f.tf*2.2/(f.tf+1.2*(0.25+0.75*f.len/s.average))) DESC,f.id) AS rank
  FROM terms t JOIN frequencies f ON f.lexeme=t.term JOIN df ON df.lexeme=f.lexeme CROSS JOIN stats s
  GROUP BY t.i,f.id
), vectors AS MATERIALIZED (
  SELECT v.i::int AS i,v.value::vector AS vector FROM jsonb_array_elements_text($3::jsonb) WITH ORDINALITY v(value,i)
), dense AS (
  SELECT 'dense' AS channel,v.i,p.capture_id AS id,
    row_number() OVER (PARTITION BY v.i ORDER BY min(p.embedding <=> v.vector),p.capture_id) AS rank
  FROM vectors v CROSS JOIN note_passages p
  JOIN eligible e ON e.id=p.capture_id AND e.note_version=p.note_version
  LEFT JOIN corrected cr ON cr.capture_id=p.capture_id
  WHERE p.owner_id=$1 AND p.model=$4 AND p.dimensions=$5 AND p.correction_version=COALESCE(cr.version,0)
  GROUP BY v.i,p.capture_id
), identifiers AS (
  SELECT q.i::int AS i,v.value AS id FROM jsonb_array_elements($7::jsonb) WITH ORDINALITY q(ids,i)
  CROSS JOIN LATERAL jsonb_array_elements_text(q.ids) v(value)
), exact AS (
  SELECT 'identifier' AS channel,i.i,e.id,row_number() OVER (PARTITION BY i.i ORDER BY count(*) DESC,e.captured_at DESC,e.id) AS rank
  FROM identifiers i CROSS JOIN eligible e
  JOIN captures c ON c.owner_id=$1 AND c.id=e.id
  LEFT JOIN note_revisions n ON n.owner_id=$1 AND n.capture_id=e.id AND n.version=e.note_version
  LEFT JOIN corrected cr ON cr.capture_id=e.id
  CROSS JOIN LATERAL (SELECT COALESCE(n.text,c.original_text) || COALESCE(E'\\n' || cr.text,'') AS text) body
  WHERE strpos(lower(body.text),i.id)>0 AND i.id=ANY(${identifierTokensSql("body.text")})
  GROUP BY i.i,e.id,e.captured_at
)
SELECT channel,i,id,rank::int FROM (
  SELECT * FROM lexical UNION ALL SELECT * FROM dense UNION ALL SELECT * FROM exact
) ranked WHERE rank<=$8`;

/** Changes whenever a note is added, removed, edited or corrected, without reading any text. */
const stampSql = `SELECT md5(COALESCE(string_agg(c.id::text||':'||c.note_version||':'||COALESCE(cr.version,0),',' ORDER BY c.id),'')) AS stamp
  FROM captures c ${currentTextJoin} WHERE c.owner_id=$1 AND ${eligibleNoteSql("$2")}`;

/** Owners whose names and identifiers are kept between questions. */
const LINKING_OWNERS = 20;
/** The most notes the retry takes in because they hold a missing term. */
const HOLDERS = 8;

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
function noteLines(row: NoteRow, question: string): Line[] {
  const collect = (text: string, kind: Line["kind"]): Line[] =>
    sentences(text).flatMap((sentence, index) => {
      const where = {
        source: kind === "note" ? ("capture" as const) : kind,
        noteVersion: row.note_version,
        correctionId: row.correction_id,
      };
      if (covers(sentence, where, row.rejected)) return [];
      const label = covers(sentence, where, row.superseded)
        ? ("marked outdated by owner" as const)
        : kind === "correction"
          ? ("owner correction" as const)
          : undefined;
      return [{ ...sentence, kind, index, ...(label ? { label } : {}) }];
    });
  const all = [
    ...collect(row.text, "note"),
    ...(row.correction ? collect(row.correction, "correction") : []),
  ];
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
const oneLine = (row: NoteRow, question: string, chars: number) => {
  const lines = noteLines(row, question);
  return clipped(
    [
      ...lines.filter((line) => line.kind === "correction"),
      ...lines.filter((line) => line.kind === "note"),
    ],
    chars,
  );
};

/** The notes sent to the model and the record made of them. */
type Pass = {
  record: EvidenceRecord;
  notes: Array<{ row: NoteRow; lines: Line[]; savedAt: string }>;
  /** Notes from best match to worst. */
  best: string[];
};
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

/** The notes an answer's claims cite. Sentences are numbered through the notes in the order sent. */
function citedNotes({ notes, judged }: Answered) {
  const noteOf = notes.flatMap((note) => note.lines.map(() => note.row.id));
  return judged.claims.flatMap((claim) =>
    claim.lines.map((n) => noteOf[n - 1]!),
  );
}

/** Whether the second answer has its direct answer where the first did not, or says more. */
const better = (first: JudgedNoteAnswer, second: JudgedNoteAnswer) =>
  !second.firstRemoved &&
  second.claims.length > (first.firstRemoved ? 0 : first.claims.length);

export class NoteRecall {
  private readonly githubApproved: boolean;
  private readonly deadlineMs: number;
  /** Names and identifiers only, per owner, for the notes as they were at `stamp`. */
  private readonly linking = new Map<
    string,
    { stamp: string; index: Awaited<ReturnType<typeof entitiesOf>> }
  >();
  constructor(
    readonly pool: Pool,
    readonly model: OwnerModel,
    options: { githubApproved?: boolean; deadlineMs?: number } = {},
  ) {
    this.deadlineMs = options.deadlineMs ?? DEADLINE_MS;
    this.githubApproved = options.githubApproved ?? model.mode === "fixture";
  }

  /** An explicit reprocess request lets the indexer try this note again. */
  retryIndex(owner: string, capture: string) {
    return resetIndexAttempts(this.pool, owner, capture);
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
        const uncertainties: string[] = [];
        const found = await this.search(owner, asked, uncertainties, early);
        const picked = await this.gather(
          owner,
          asked,
          found,
          found.pool,
          found.imagined,
          AbortSignal.any([
            early,
            AbortSignal.timeout(Math.floor(this.deadlineMs * GATHER_SHARE)),
          ]),
        );
        // Without a gathering call every note of the pool is read, as far as the record holds.
        const ids = this.model.gatherNotes
          ? [...found.pool.slice(0, ALWAYS_KEPT), ...picked]
          : found.pool;
        const pass = await this.evidence(owner, ids, asked, found.vector);
        let first: Answered | null = null;
        if (pass.record.items.length) {
          first = await this.write(owner, pass, time);
          if (!first) continue;
        }
        signal?.throwIfAborted();
        let chosen = first;
        const judged = first?.judged;
        if (
          !retried &&
          (!judged || !judged.claims.length || judged.firstRemoved)
        ) {
          retried = true;
          // After a slow first pass the second answer goes without reasoning.
          const second = await this.retry(owner, asked, found, first, {
            ...time,
            reason: performance.now() - started <= SLOW_MS,
          });
          if (second && (!judged || better(judged, second.judged)))
            chosen = second;
          // The retry took time, during which a note may have changed.
          if (chosen && !(await this.unchanged(owner, chosen.notes))) continue;
        }
        // Without its direct answer, what is left of a reply is not an answer.
        if (!chosen || chosen.judged.firstRemoved)
          return this.abstain(
            chosen?.judged.dropped
              ? [...uncertainties, partlyUnchecked]
              : uncertainties,
          );
        return await this.respond(
          owner,
          chosen.judged,
          chosen.notes,
          uncertainties,
        );
      }
    } catch (error) {
      // Nobody is waiting for an abandoned request.
      if (signal?.aborted) throw error;
      return this.fallback(owner, q, prior, early.aborted);
    }
    return this.abstain([
      "Your notes changed while this was being answered. Ask again.",
    ]);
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
    const result = await new RecallRepository(this.pool, model).recall(
      owner,
      question,
      8,
      undefined,
      context,
    );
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
    const judged = await this.answer(owner, pass.record, abort, {
      left: () => (reason ? ends - performance.now() - quick : -1),
      unchanged: () => this.unchanged(owner, pass.notes),
      rejected: this.rejected(pass.notes),
    });
    if (!judged || !(await this.unchanged(owner, pass.notes))) return null;
    return { ...pass, judged };
  }

  /**
   * Search once more with what was missing and answer again, naming what the first answer could not show.
   * Notes that write a missing term go in as they are; others not in the first record are gathered again.
   * Null when nothing is found, too little time is left or anything fails: the first answer then stands.
   */
  private async retry(
    owner: string,
    asked: Asked,
    found: { pool: string[]; vector: string | null },
    first: Answered | null,
    time: Times,
  ): Promise<Answered | null> {
    const forGather =
      time.ends -
      performance.now() -
      Math.min(SECOND_ANSWER_MS, this.deadlineMs / 4);
    if (
      !this.model.gatherNotes ||
      forGather < Math.min(MIN_RETRY_MS, this.deadlineMs / 8)
    )
      return null;
    try {
      const limit = AbortSignal.any([
        time.abort,
        AbortSignal.timeout(Math.floor(forGather)),
      ]);
      const judged = first?.judged;
      const lacking = (judged?.removed ?? [])
        .filter((removed) => removed.values.length)
        .map(({ text, values }) => ({ text, values }));
      const values = [...new Set(lacking.flatMap((l) => l.values))];
      const missing = [
        ...values,
        ...(judged?.missing ?? []).filter((phrase) => phrase !== UNNAMED),
      ];
      const terms = [...missing, searchText(asked)].join(" ");
      let vectors: string[] = [];
      try {
        vectors = await this.embed(owner, [terms], limit);
      } catch {
        // Words alone still search.
      }
      const ranking = (await this.rank(owner, [terms], vectors))[0]!;
      const sent = new Set(first?.notes.map((note) => note.row.id));
      const holders = await this.holding(owner, values);
      const others = [
        ...new Set([...ranking.slice(0, RANKED), ...found.pool]),
      ].filter((id) => !sent.has(id) && !holders.includes(id));
      const picked = await this.gather(
        owner,
        asked,
        found,
        others,
        missing,
        limit,
        0,
      );
      // A holder already sent is still worth asking about: the reply may have cited another item.
      if (!picked.length && !holders.length) return null;
      const ids = [
        ...(first ? citedNotes(first) : []),
        ...holders,
        ...found.pool.slice(0, ALWAYS_KEPT),
        ...picked,
      ];
      const pass = await this.evidence(
        owner,
        ids,
        asked,
        found.vector,
        lacking,
      );
      return pass.record.items.length
        ? await this.write(owner, pass, time)
        : null;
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
    record: EvidenceRecord,
    signal: AbortSignal,
    time: {
      left: () => number;
      unchanged: () => Promise<boolean>;
      rejected: Array<{ note: number; text: string }>;
    },
  ) {
    const ask = async (reasoning: boolean, limit: AbortSignal) => {
      limit.throwIfAborted();
      // The model is sent item numbers, never note ids.
      const reply = await this.model.answerFromNotes!(
        owner,
        {
          ...record,
          items: record.items.map(({ noteId: _, ...item }) => item),
        },
        { signal: limit, reasoning },
      );
      return judgeNoteAnswer(reply.output, record, time.rejected);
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

  private async embed(owner: string, texts: string[], signal: AbortSignal) {
    const result = await this.model.embed(owner, texts, "query", { signal });
    return validateVectors(
      result.vectors,
      texts.length,
      this.model.dimensions,
    ).map((v) => JSON.stringify(v));
  }

  /** Per search: exact identifiers first, then word and meaning ranks fused. */
  private async rank(
    owner: string,
    queries: string[],
    vectors: string[],
    depth = CHANNEL_LIMIT,
  ) {
    const { rows } = await read<{
      channel: string;
      i: number;
      id: string;
      rank: number;
    }>(this.pool, candidateSql, [
      owner,
      JSON.stringify(queries.map(lexicalText)),
      `[${vectors.map((v) => JSON.stringify(v)).join(",")}]`,
      this.model.embeddingModel,
      this.model.dimensions,
      String(this.githubApproved),
      JSON.stringify(queries.map((query) => recallIdentifiers(query))),
      depth,
    ]);
    return queries.map((_, query) => {
      const scores = new Map<string, number>();
      const exact = new Map<string, number>();
      for (const row of rows) {
        if (row.i !== query + 1) continue;
        if (row.channel === "identifier") exact.set(row.id, row.rank);
        const weight = row.channel === "lexical" ? LEXICAL_WEIGHT : 1;
        scores.set(
          row.id,
          (scores.get(row.id) ?? 0) + weight / (RRF_CONSTANT + row.rank - 1),
        );
      }
      return [...scores.keys()].sort(
        (a, b) =>
          (exact.get(a) ?? Infinity) - (exact.get(b) ?? Infinity) ||
          scores.get(b)! - scores.get(a)! ||
          a.localeCompare(b),
      );
    });
  }

  /**
   * The pool, best first: the question's own ranking, what imagined notes find, then notes connected to
   * the best ones by a shared name or identifier.
   */
  private async search(
    owner: string,
    asked: Asked,
    uncertainties: string[],
    signal: AbortSignal,
  ) {
    const text = searchText(asked);
    // Imagining needs only the question, so it runs while the question's own notes are ranked.
    const imagining = this.imagine(owner, asked, signal).catch(() => []);
    let vector: string | null = null;
    try {
      vector = (await this.embed(owner, [text], signal))[0]!;
    } catch {
      uncertainties.push(
        "Meaning-based search was unavailable, so only word matches were searched.",
      );
    }
    const main = (await this.rank(owner, [text], vector ? [vector] : []))[0]!;
    const pool = main.slice(0, RANKED);
    let imagined: string[] = [];
    if (!pool.length) return { pool, vector, imagined };
    const widen = async (limit: number, more: () => Promise<string[]>) => {
      try {
        signal.throwIfAborted();
        const added = (await more()).filter((id) => !pool.includes(id));
        pool.push(...added.slice(0, limit));
      } catch {
        // Widening only adds notes: any failure leaves what was already found.
      }
    };
    await widen(IMAGINED, async () => {
      imagined = await imagining;
      return this.ranked(owner, imagined, vector !== null, signal);
    });
    await widen(LINKED, () => this.linked(owner, main.slice(0, SEEDS)));
    return { pool, vector, imagined };
  }

  /** Short notes the model imagines could have held the answer. */
  private async imagine(
    owner: string,
    { question, context }: Asked,
    signal: AbortSignal,
  ) {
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
  private async ranked(
    owner: string,
    notes: string[],
    meaning: boolean,
    signal: AbortSignal,
  ) {
    if (!notes.length) return [];
    const vectors = meaning ? await this.embed(owner, notes, signal) : [];
    const scores = new Map<string, number>();
    for (const ranked of await this.rank(owner, notes, vectors))
      ranked.forEach((id, i) =>
        scores.set(id, (scores.get(id) ?? 0) + 1 / (RRF_CONSTANT + i)),
      );
    return [...scores.keys()].sort(
      (a, b) => scores.get(b)! - scores.get(a)! || a.localeCompare(b),
    );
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

  /** The notes that write one of these terms exactly, those writing most of them first. */
  private async holding(owner: string, terms: string[]) {
    if (!terms.length) return [];
    const { rows } = await read<{ id: string }>(
      this.pool,
      `SELECT n.id FROM (${currentTextSql}) n
       CROSS JOIN jsonb_array_elements_text($3::jsonb) t(term)
       WHERE n.text ~* ('(^|[^[:alnum:]])' || regexp_replace(t.term,'([^[:alnum:] ])','\\\\\\1','g') || '($|[^[:alnum:]])')
       GROUP BY n.id ORDER BY count(*) DESC,n.id LIMIT $4`,
      [owner, String(this.githubApproved), JSON.stringify(terms), HOLDERS],
    );
    return rows.map((row) => row.id);
  }

  /**
   * The notes the model names as worth reading among those of `ids` past the first `kept`. A failed batch contributes nothing and starts no further one.
   */
  private async gather(
    owner: string,
    asked: Asked,
    found: { pool: string[]; vector: string | null },
    ids: string[],
    hint: string[],
    signal: AbortSignal,
    kept = ALWAYS_KEPT,
  ) {
    const rest = ids.slice(kept);
    const picks: string[][] = [];
    if (!this.model.gatherNotes || !rest.length) return [];
    const { question, context, timeZone } = asked;
    const text = searchText(asked);
    const best = found.pool.slice(0, FOUND);
    let next = 0;
    let failed = false;
    const batch = async (at: number) => {
      const listed = rest.slice(at * BATCH, (at + 1) * BATCH);
      // Loaded right before each send, so a note deleted, edited or rejected meanwhile is not sent.
      const rows = new Map(
        (
          await this.load(owner, [...best, ...listed], found.vector, timeZone)
        ).map((row) => [row.id, row]),
      );
      const lines = (of: string[], chars: number) =>
        of.flatMap((id) => {
          const row = rows.get(id);
          const line = row ? oneLine(row, text, chars) : "";
          return line ? [{ id, row: row!, text: line }] : [];
        });
      const notes = lines(listed, LINE_CHARS);
      if (!notes.length) return;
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
      `SELECT ${currentNoteFields},c.captured_at,c.original_text AS original,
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
   * The evidence record of these notes as they are now. The character budget goes to the best first; the
   * items are presented oldest first.
   */
  private async evidence(
    owner: string,
    ids: string[],
    { question, context, timeZone }: Asked,
    vector: string | null,
    lacking: NonNullable<EvidenceRecord["lacking"]> = [],
  ): Promise<Pass> {
    const wanted = [...new Set(ids)];
    const rows = wanted.length
      ? await this.load(owner, wanted, vector, timeZone)
      : [];
    const byId = new Map(rows.map((row) => [row.id, row]));
    const notes: Pass["notes"] = [];
    const item = (
      { row, lines, savedAt }: Pass["notes"][number],
      i: number,
    ) => {
      const written = writtenDay(row, timeZone);
      return {
        n: i + 1,
        noteId: row.id,
        savedAt,
        ...(timeZone ? { savedDay: savedDay(row, timeZone) } : {}),
        ...(written ? { writtenDay: written } : {}),
        passage: lines.map((line) => ({
          text: line.text,
          ...(line.label ? { label: line.label } : {}),
          ...(written && line.kind === "note"
            ? firstSaved(row, line.text, timeZone)
            : {}),
        })),
      };
    };
    const build = (): EvidenceRecord => ({
      question,
      ...(context ? { context } : {}),
      ...(lacking.length ? { lacking } : {}),
      items: notes.map(item),
    });
    for (const id of wanted) {
      const row = byId.get(id);
      if (!row) continue;
      const lines = noteLines(row, `${context ?? ""} ${question}`);
      if (!lines.length) continue;
      notes.push({
        row,
        lines,
        savedAt: new Date(row.saved_at).toISOString(),
      });
      if (noteAnswerMessage(build()).length > INPUT_CHARS) notes.pop();
    }
    const best = notes.map((note) => note.row.id);
    notes.sort(
      (a, b) =>
        a.savedAt.localeCompare(b.savedAt) || a.row.id.localeCompare(b.row.id),
    );
    return { record: build(), notes, best };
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

  private abstain(uncertainties: string[]): RecallResponse {
    return {
      mode: this.model.mode,
      answer: abstention,
      parts: [
        { text: abstention, citations: [], supported: false, kind: "unknown" },
      ],
      answerSource: "notes",
      disposition: "unknown",
      evidence: [],
      directPassages: [],
      relationships: [],
      uncertainties,
      missingEvidence: true,
    };
  }

  private async respond(
    owner: string,
    answer: JudgedNoteAnswer,
    notes: Array<{ row: NoteRow; lines: Line[]; savedAt: string }>,
    uncertainties: string[],
  ): Promise<RecallResponse> {
    const { disposition, claims, missing } = answer;
    if (answer.dropped) uncertainties.push(partlyUnchecked);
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
    if (!claims.length) return this.abstain(uncertainties);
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
        supported: true,
        kind: "claim" as const,
      })),
      answerSource: "notes",
      disposition,
      evidence: [],
      directPassages: passages,
      relationships: await this.relationships(owner, [
        ...new Set(passages.map((p) => p.captureId)),
      ]),
      uncertainties,
      missingEvidence: partial,
    };
  }

  /** Grounded, unrejected note relationships between two cited notes. */
  private async relationships(
    owner: string,
    captures: string[],
  ): Promise<MemoryConnection[]> {
    if (captures.length < 2) return [];
    const list = JSON.stringify(captures);
    const edges = (
      await read<MemoryConnectionRow>(
        this.pool,
        `SELECT e.* FROM memory_connection_projection e
         JOIN memories a ON a.owner_id=e.owner_id AND a.id=e.from_memory_id
         JOIN memories b ON b.owner_id=e.owner_id AND b.id=e.to_memory_id
         WHERE e.owner_id=$1 AND e.grounded AND e.status<>'rejected'
           AND a.capture_id IN (SELECT value::uuid FROM jsonb_array_elements_text($2::jsonb))
           AND b.capture_id IN (SELECT value::uuid FROM jsonb_array_elements_text($2::jsonb))
         ORDER BY e.created_at,e.id LIMIT 20`,
        [owner, list],
      )
    ).rows;
    if (!edges.length) return [];
    const { rows } = await read(
      this.pool,
      `SELECT ${sourceFields} FROM memories m ${sourceJoin}
       WHERE m.owner_id=$1 AND ${eligibleSql} AND ${notRejectedSql}
         AND m.id IN (SELECT value::uuid FROM jsonb_array_elements_text($2::jsonb))`,
      [
        owner,
        JSON.stringify(
          edges.flatMap((e) => [e.from_memory_id, e.to_memory_id]),
        ),
      ],
    );
    const byId = new Map<string, MemoryEvidence>();
    for (const row of rows) {
      const memory = await evidence(row);
      if (memory) byId.set(memory.id, memory);
    }
    return edges.flatMap((edge) => toMemoryConnection(edge, byId) ?? []);
  }
}
