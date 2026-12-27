/**
 * Answers from the current original notes: hybrid retrieval over whole notes, numbered sentences,
 * one model call, server validation and citations rebuilt from offsets. Nothing private is logged.
 */
import type { Pool } from "pg";
import type {
  DirectRecallPassage,
  MemoryConnection,
  MemoryEvidence,
  NoteAnswerInput,
  NoteAnswerLine,
  OwnerModel,
  RecallResponse,
} from "@monolith/contracts";
import {
  claimCheckInput,
  judgeNoteAnswer,
  noteAnswerMessage,
  sentences,
  validateNoteScan,
  validateNoteSelection,
  validateSearchPlan,
  validateVectors,
  localDay,
  type Sentence,
  type JudgedClaim,
  type ValidatedNoteAnswer,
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
/** Notes answered from when the planning step proposes nothing. */
const NOTE_LIMIT = 16;
/** With follow-up searches: this many from the question, then a few from each search. */
const MAIN_LIMIT = 12;
const PER_SEARCH = 2;
const PLAN_NOTES = 6;
const PLAN_NOTE_CHARS = 1_500;
/** The sorting step never removes this many of the question's own best notes. */
const ALWAYS_KEPT = 6;
const SELECTION_CHARS = 16_000;
/**
 * The second look, when the first answer releases nothing or not everything: one line of each of up to
 * this many unread notes further down the ranking, read in batches.
 */
const SCAN_NOTES = 150;
const SCAN_BATCH = 20;
const SCAN_NOTE_CHARS = 200;
/** How far each channel ranks for it, so that many unread notes can be reached. */
const SCAN_CHANNEL_LIMIT = 200;
/** The best notes already read are shown to it, clipped. */
const SCAN_READ = 8;
const SCAN_READ_CHARS = 160;
/** Held back from the deadline for the second answer and its checks. */
const SECOND_ANSWER_MS = 15_000;
/** Less time than this is not worth starting the second look in. */
const MIN_SCAN_MS = 5_000;
const RRF_CONSTANT = 20;
const LEXICAL_WEIGHT = 0.4;
/** Keeps input plus reply within an 8192-token local slot; eighteen ordinary notes fit. */
const INPUT_CHARS = 14_000;
const NOTE_CHARS = 2_500;
/** Model work for one question. With the fallback's limit the request ends within 85 seconds. */
const DEADLINE_MS = 80_000;
/** Held back for an answer without reasoning, which takes a few seconds. */
const QUICK_MS = 8_000;
/** Less time than this is not worth starting a reasoning answer in. */
const MIN_REASONING_MS = 20_000;
const FALLBACK_MS = 3_000;
/** The longest the claim checks of one answer may take, and the least worth starting them in. */
const CHECK_MS = 10_000;
const MIN_CHECK_MS = 3_000;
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
const unchecked =
  "An answer was written but could not be checked against your notes. Showing matching passages instead.";
const partlyUnchecked =
  "Part of the answer could not be checked against your notes.";
const abstention = "Your notes don't record this.";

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
  label?: NoteAnswerLine["label"];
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

/** Each note's eligible text, clipped, oldest first: what the short sorting calls read. */
const overview = (
  rows: NoteRow[],
  question: string,
  chars: number,
  timeZone?: string,
) =>
  rows
    .map((row) => ({
      id: row.id,
      at: new Date(row.saved_at).toISOString(),
      savedAt: savedDay(row, timeZone),
      writtenDay: writtenDay(row, timeZone),
      text: clipped(noteLines(row, question), chars),
    }))
    .filter((note) => note.text)
    .sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id));

/** One set of notes as sent to the model; `ranked` holds their positions from best match to worst. */
type Pass = {
  input: NoteAnswerInput;
  notes: Array<{ row: NoteRow; lines: Line[]; savedAt: string }>;
  ranked: number[];
};

/** The notes an answer's claims cite. Sentences are numbered through the notes in the order sent. */
function citedNotes({
  notes,
  answer,
}: Pass & { answer: { claims: JudgedClaim[] } }) {
  const noteOf = notes.flatMap((note) => note.lines.map(() => note.row.id));
  return answer.claims.flatMap((claim) =>
    claim.lines.map((n) => noteOf[n - 1]!),
  );
}

export class NoteRecall {
  private readonly githubApproved: boolean;
  private readonly deadlineMs: number;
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
    const quick = Math.min(QUICK_MS, this.deadlineMs / 4);
    const ends = performance.now() + this.deadlineMs;
    const deadline = AbortSignal.timeout(this.deadlineMs);
    const abort = signal ? AbortSignal.any([signal, deadline]) : deadline;
    // Everything before the answer leaves time for one without reasoning.
    const early = AbortSignal.any([
      abort,
      AbortSignal.timeout(Math.floor(this.deadlineMs - quick)),
    ]);
    const fallback = (reason: "unavailable" | "unverified") =>
      this.fallback(owner, q, prior, early.aborted, reason);
    try {
      for (let attempt = 0; attempt < 2; attempt++) {
        const uncertainties: string[] = [];
        const found = await this.retrieve(
          owner,
          q,
          prior,
          uncertainties,
          early,
          timeZone,
        );
        const { vector } = found;
        const ids = await this.select(owner, q, prior, found, early, timeZone);
        // Loaded after planning and sorting, so a note deleted meanwhile is never sent to the model.
        const rows = ids.length
          ? await this.load(owner, ids, vector, timeZone)
          : [];
        const { input, notes, ranked } = this.input(
          rows,
          ids,
          q,
          prior,
          timeZone,
        );
        if (!input.notes.length) return this.abstain(uncertainties);
        const pass = { input, notes, ranked };
        const first = await this.write(owner, pass, abort, ends, quick);
        if (!first) continue;
        signal?.throwIfAborted();
        let chosen = first;
        const { claims, disposition } = first.settled;
        if (
          !claims.length ||
          disposition === "partial" ||
          disposition === "unknown"
        ) {
          const second = await this.secondLook(
            owner,
            { question: q, context: prior, timeZone },
            found,
            first,
            { abort, ends, quick, signal },
          );
          if (
            second?.settled.claims.length &&
            (!claims.length || second.settled.disposition === "answered")
          )
            chosen = second;
          // The second look took time, during which a note may have changed.
          if (!(await this.unchanged(owner, chosen.notes))) continue;
        }
        const { settled } = chosen;
        if (!settled.claims.length && settled.dropped)
          return await fallback("unverified");
        return await this.respond(owner, settled, chosen.notes, uncertainties);
      }
    } catch (error) {
      // Nobody is waiting for an abandoned request.
      if (signal?.aborted) throw error;
      return fallback("unavailable");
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
    reason: "unavailable" | "unverified",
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
      uncertainties: [
        ...result.uncertainties,
        reason === "unavailable" ? unavailable : unchecked,
      ],
      fallback: reason,
    };
  }

  /**
   * Answer from one set of notes and check the claims. Null when the notes changed during a model call:
   * anything deleted, edited, corrected or reviewed then invalidates the answer, and the old text is never
   * sent again.
   */
  private async write(
    owner: string,
    pass: Pass,
    signal: AbortSignal,
    ends: number,
    quick: number,
  ) {
    const { input, notes, ranked } = pass;
    const answer = await this.answer(owner, input, signal, {
      left: () => ends - performance.now() - quick,
      unchanged: () => this.unchanged(owner, notes),
      rejected: this.rejected(notes),
    });
    if (!answer || !(await this.unchanged(owner, notes))) return null;
    const checks = await this.check(
      owner,
      answer.claims,
      input,
      ranked,
      signal,
      ends - performance.now(),
    );
    // The checks are model calls too.
    if (checks.length && !(await this.unchanged(owner, notes))) return null;
    return { ...pass, answer, settled: answer.settle(checks) };
  }

  /**
   * Read one line of each note further down the question's ranking and answer again with those the model
   * names. Null when there is nothing to read, nothing is named, too little time is left or anything fails:
   * the first answer then stands.
   */
  private async secondLook(
    owner: string,
    asked: { question: string; context?: string; timeZone?: string },
    found: { best: string[]; vector: string | null },
    first: Pass & { answer: { claims: JudgedClaim[] } },
    time: {
      abort: AbortSignal;
      ends: number;
      quick: number;
      signal?: AbortSignal;
    },
  ) {
    const { question, context, timeZone } = asked;
    const { abort, ends, quick } = time;
    const forScan =
      ends -
      performance.now() -
      Math.min(SECOND_ANSWER_MS, this.deadlineMs / 4);
    if (
      !this.model.scanNotes ||
      forScan < Math.min(MIN_SCAN_MS, this.deadlineMs / 8)
    )
      return null;
    try {
      const limit = AbortSignal.any([
        abort,
        AbortSignal.timeout(Math.floor(forScan)),
      ]);
      const picks = await this.scan(owner, asked, found.vector, first, limit);
      if (!picks.length) return null;
      const kept = await this.select(
        owner,
        question,
        context,
        { ids: picks, best: [], vector: found.vector },
        limit,
        timeZone,
      );
      if (!kept.length) return null;
      const ids = [...new Set([...citedNotes(first), ...found.best, ...kept])];
      const rows = await this.load(owner, ids, found.vector, timeZone);
      const pass = this.input(rows, ids, question, context, timeZone);
      return await this.write(owner, pass, abort, ends, quick);
    } catch (error) {
      if (time.signal?.aborted) throw error;
      return null;
    }
  }

  /** The unread notes the model names as worth reading, those of the best-ranked batch first. */
  private async scan(
    owner: string,
    {
      question,
      context,
      timeZone,
    }: { question: string; context?: string; timeZone?: string },
    vector: string | null,
    first: Pass,
    signal: AbortSignal,
  ): Promise<string[]> {
    const text = context ? `${context} ${question}` : question;
    const read = new Set(first.notes.map((note) => note.row.id));
    const ranking = (
      await this.rank(owner, [text], vector ? [vector] : [], SCAN_CHANNEL_LIMIT)
    )[0]!;
    const unread = ranking.filter((id) => !read.has(id)).slice(0, SCAN_NOTES);
    if (!unread.length) return [];
    const rows = new Map(
      (await this.load(owner, unread, vector, timeZone)).map((row) => [
        row.id,
        row,
      ]),
    );
    const listed = unread.flatMap((id) => {
      const row = rows.get(id);
      if (!row) return [];
      const line = oneLine(row, text, SCAN_NOTE_CHARS);
      const day = timeZone
        ? localDay(new Date(row.captured_at), timeZone)
        : new Date(row.captured_at).toISOString().slice(0, 10);
      return line ? [{ id, day, text: line }] : [];
    });
    const already = first.ranked
      .slice(0, SCAN_READ)
      .map((i) => oneLine(first.notes[i]!.row, text, SCAN_READ_CHARS));
    const batches = Array.from(
      { length: Math.ceil(listed.length / SCAN_BATCH) },
      (_, i) => listed.slice(i * SCAN_BATCH, (i + 1) * SCAN_BATCH),
    );
    const picks: string[][] = [];
    // One failure ends the whole look, the calls still running included.
    const stop = new AbortController();
    const limit = AbortSignal.any([signal, stop.signal]);
    let next = 0;
    const worker = async () => {
      while (next < batches.length) {
        const at = next++;
        const batch = batches[at]!;
        limit.throwIfAborted();
        const reply = await this.model.scanNotes!(
          owner,
          {
            question,
            ...(context ? { context } : {}),
            read: already,
            notes: batch.map(({ day, text }) => ({ day, text })),
          },
          { signal: limit },
        );
        picks[at] = validateNoteScan(reply.output, batch.length).map(
          (i) => batch[i]!.id,
        );
      }
    };
    try {
      await Promise.all(
        Array.from({ length: this.model.scanConcurrency ?? 2 }, () => worker()),
      );
    } catch (error) {
      stop.abort();
      throw error;
    }
    return picks.flat();
  }

  /**
   * A reasoning answer when it fits, otherwise or after it fails one without. Null when the notes changed
   * in between.
   */
  private async answer(
    owner: string,
    input: NoteAnswerInput,
    signal: AbortSignal,
    time: {
      left: () => number;
      unchanged: () => Promise<boolean>;
      rejected: Array<{ note: number; text: string }>;
    },
  ) {
    const ask = async (reasoning: boolean, limit: AbortSignal) => {
      limit.throwIfAborted();
      const reply = await this.model.answerFromNotes!(owner, input, {
        signal: limit,
        reasoning,
      });
      return judgeNoteAnswer(reply.output, input, time.rejected);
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
   * Ask the model about each claim it can still decide, all at once. Null where there is no answer: no
   * such method, too little time left, a timeout, a usage limit or an unreadable reply. Empty when no
   * call was made. Nothing about a claim is logged.
   */
  private async check(
    owner: string,
    claims: JudgedClaim[],
    input: NoteAnswerInput,
    ranked: number[],
    signal: AbortSignal,
    left: number,
  ): Promise<Array<number | null>> {
    const asked = (claim: JudgedClaim) => claim.outcome !== "rejected";
    if (!this.model.checkClaim || left < MIN_CHECK_MS || !claims.some(asked))
      return [];
    const limit = AbortSignal.any([
      signal,
      AbortSignal.timeout(Math.floor(Math.min(CHECK_MS, left))),
    ]);
    const ask = async (claim: JudgedClaim) => {
      try {
        limit.throwIfAborted();
        const { p } = await this.model.checkClaim!(
          owner,
          claimCheckInput(input, claim, ranked),
          { signal: limit },
        );
        return p >= 0 && p <= 1 ? p : null;
      } catch {
        return null;
      }
    };
    // One goes first: a check that cannot succeed is paid for once, not once a claim.
    const first = claims.findIndex(asked);
    const lead = await ask(claims[first]!);
    if (lead === null) return claims.map(() => null);
    return Promise.all(
      claims.map(async (claim, i) =>
        i === first ? lead : asked(claim) ? ask(claim) : null,
      ),
    );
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

  /** Rank for the question, then let the model name what else to look for. */
  private async retrieve(
    owner: string,
    question: string,
    context: string | undefined,
    uncertainties: string[],
    signal: AbortSignal,
    timeZone?: string,
  ) {
    const text = context ? `${context} ${question}` : question;
    let vector: string | null = null;
    try {
      vector = (await this.embed(owner, [text], signal))[0]!;
    } catch {
      uncertainties.push(
        "Meaning-based search was unavailable, so only word matches were searched.",
      );
    }
    const main = (await this.rank(owner, [text], vector ? [vector] : []))[0]!;
    const best = main.slice(0, ALWAYS_KEPT);
    const fallback = { ids: main.slice(0, NOTE_LIMIT), best, vector };
    if (!this.model.planSearch || !main.length) return fallback;
    try {
      const top = await this.load(
        owner,
        main.slice(0, PLAN_NOTES),
        vector,
        timeZone,
      );
      const reply = await this.model.planSearch(
        owner,
        {
          question,
          ...(context ? { context } : {}),
          notes: overview(top, text, PLAN_NOTE_CHARS, timeZone).map(
            ({ savedAt, writtenDay, text }) => ({ savedAt, writtenDay, text }),
          ),
        },
        { signal },
      );
      // The queries are untrusted model output, only ever used as search input.
      const queries = validateSearchPlan(reply.output);
      if (!queries.length) return fallback;
      const vectors = vector ? await this.embed(owner, queries, signal) : [];
      const chosen = main.slice(0, MAIN_LIMIT);
      for (const ranked of await this.rank(owner, queries, vectors))
        chosen.push(
          ...ranked.filter((id) => !chosen.includes(id)).slice(0, PER_SEARCH),
        );
      return { ids: chosen, best, vector };
    } catch {
      // Planning only widens the search: any failure leaves the question's own ranking.
      return fallback;
    }
  }

  /** Let the model set aside notes that only share words. Any failure keeps them all. */
  private async select(
    owner: string,
    question: string,
    context: string | undefined,
    {
      ids,
      best,
      vector,
    }: { ids: string[]; best: string[]; vector: string | null },
    signal: AbortSignal,
    timeZone?: string,
  ) {
    if (!this.model.selectNotes || ids.every((id) => best.includes(id)))
      return ids;
    try {
      const text = context ? `${context} ${question}` : question;
      const notes = overview(
        await this.load(owner, ids, vector, timeZone),
        text,
        Math.min(PLAN_NOTE_CHARS, Math.floor(SELECTION_CHARS / ids.length)),
        timeZone,
      );
      const reply = await this.model.selectNotes(
        owner,
        {
          question,
          ...(context ? { context } : {}),
          notes: notes.map(({ savedAt, writtenDay, text }) => ({
            savedAt,
            writtenDay,
            text,
          })),
        },
        { signal },
      );
      const keep = validateNoteSelection(reply.output, notes.length);
      if (!keep) return ids;
      const dropped = new Set(
        notes.filter((_, i) => !keep[i]).map((note) => note.id),
      );
      return ids.filter((id) => best.includes(id) || !dropped.has(id));
    } catch {
      return ids;
    }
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

  /** Spend the character budget on the best-ranked notes, then present them oldest first. */
  private input(
    rows: NoteRow[],
    ids: string[],
    question: string,
    context?: string,
    timeZone?: string,
  ) {
    const byId = new Map(rows.map((row) => [row.id, row]));
    const notes: Array<{ row: NoteRow; lines: Line[]; savedAt: string }> = [];
    const day = (row: NoteRow) =>
      timeZone ? { savedDay: savedDay(row, timeZone) } : {};
    const build = (): NoteAnswerInput => {
      let n = 0;
      return {
        question,
        ...(context ? { context } : {}),
        notes: notes.map((note) => ({
          savedAt: note.savedAt,
          ...day(note.row),
          ...(writtenDay(note.row, timeZone)
            ? { writtenDay: writtenDay(note.row, timeZone) }
            : {}),
          lines: note.lines.map((line) => ({
            n: ++n,
            text: line.text,
            ...(line.label ? { label: line.label } : {}),
            ...(writtenDay(note.row, timeZone) && line.kind === "note"
              ? firstSaved(note.row, line.text, timeZone)
              : {}),
          })),
        })),
      };
    };
    for (const id of ids) {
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
    const best = [...notes];
    notes.sort(
      (a, b) =>
        a.savedAt.localeCompare(b.savedAt) || a.row.id.localeCompare(b.row.id),
    );
    // Positions in the input from best to worst match.
    return {
      input: build(),
      notes,
      ranked: best.map((note) => notes.indexOf(note)),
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
    answer: ValidatedNoteAnswer,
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
