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
  noteAnswerMessage,
  sentences,
  validateNoteAnswer,
  validateNoteSelection,
  validateSearchPlan,
  validateVectors,
  type Sentence,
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
  within,
} from "./note-sql";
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
const RRF_CONSTANT = 20;
const LEXICAL_WEIGHT = 0.4;
/** Keeps input plus reply within an 8192-token local slot; eighteen ordinary notes fit. */
const INPUT_CHARS = 14_000;
const NOTE_CHARS = 2_500;
const DEADLINE_MS = 75_000;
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
const abstention = "Your notes don't record this.";

type NoteRow = {
  id: string;
  captured_at: string;
  note_version: number;
  text: string;
  correction_id: string | null;
  correction_version: number;
  correction: string | null;
  review_order: string;
  rejected: string[] | null;
  superseded: string[] | null;
  spans: Array<[number, number]> | null;
};

type Line = Sentence & {
  kind: "note" | "correction";
  /** Position among all sentences of that source, so only neighbours merge. */
  index: number;
  label?: NoteAnswerLine["label"];
};

/** Lexical (BM25), dense and exact identifier channels over current text, in one statement. */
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
  SELECT 'lexical' || t.i AS channel,f.id,row_number() OVER (PARTITION BY t.i ORDER BY
      sum(ln(1+(s.total-df.df+0.5)/(df.df+0.5))*f.tf*2.2/(f.tf+1.2*(0.25+0.75*f.len/s.average))) DESC,f.id) AS rank
  FROM terms t JOIN frequencies f ON f.lexeme=t.term JOIN df ON df.lexeme=f.lexeme CROSS JOIN stats s
  GROUP BY t.i,f.id
), vectors AS MATERIALIZED (
  SELECT v.i::int AS i,v.value::vector AS vector FROM jsonb_array_elements_text($3::jsonb) WITH ORDINALITY v(value,i)
), dense AS (
  SELECT 'dense' || v.i AS channel,p.capture_id AS id,
    row_number() OVER (PARTITION BY v.i ORDER BY min(p.embedding <=> v.vector),p.capture_id) AS rank
  FROM vectors v CROSS JOIN note_passages p
  JOIN eligible e ON e.id=p.capture_id AND e.note_version=p.note_version
  LEFT JOIN corrected cr ON cr.capture_id=p.capture_id
  WHERE p.owner_id=$1 AND p.model=$4 AND p.dimensions=$5 AND p.correction_version=COALESCE(cr.version,0)
  GROUP BY v.i,p.capture_id
), identifiers AS (
  SELECT value AS id FROM jsonb_array_elements_text($7::jsonb)
), exact AS (
  SELECT 'identifier' AS channel,e.id,row_number() OVER (ORDER BY count(*) DESC,e.captured_at DESC,e.id) AS rank
  FROM identifiers i CROSS JOIN eligible e
  JOIN captures c ON c.owner_id=$1 AND c.id=e.id
  LEFT JOIN note_revisions n ON n.owner_id=$1 AND n.capture_id=e.id AND n.version=e.note_version
  LEFT JOIN corrected cr ON cr.capture_id=e.id
  CROSS JOIN LATERAL (SELECT COALESCE(n.text,c.original_text) || COALESCE(E'\\n' || cr.text,'') AS text) body
  WHERE strpos(lower(body.text),i.id)>0 AND i.id=ANY(${identifierTokensSql("body.text")})
  GROUP BY e.id,e.captured_at
)
SELECT channel,id,rank::int FROM (
  SELECT * FROM lexical UNION ALL SELECT * FROM dense UNION ALL SELECT * FROM exact
) ranked WHERE rank<=${CHANNEL_LIMIT}`;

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
      if (within(sentence.text, row.rejected)) return [];
      const label = within(sentence.text, row.superseded)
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

/** Each note's eligible text, clipped, oldest first: what the short sorting calls read. */
const overview = (rows: NoteRow[], question: string, chars: number) =>
  rows
    .map((row) => ({
      id: row.id,
      savedAt: new Date(row.captured_at).toISOString(),
      text: Array.from(
        noteLines(row, question)
          .map((line) => line.text)
          .join(" "),
      )
        .slice(0, chars)
        .join(""),
    }))
    .filter((note) => note.text)
    .sort(
      (a, b) => a.savedAt.localeCompare(b.savedAt) || a.id.localeCompare(b.id),
    );

export class NoteRecall {
  private readonly legacy: RecallRepository;
  private readonly githubApproved: boolean;
  private readonly deadlineMs: number;
  constructor(
    readonly pool: Pool,
    readonly model: OwnerModel,
    options: { githubApproved?: boolean; deadlineMs?: number } = {},
  ) {
    this.deadlineMs = options.deadlineMs ?? DEADLINE_MS;
    this.legacy = new RecallRepository(pool, model);
    this.githubApproved = options.githubApproved ?? model.mode === "fixture";
  }

  /** `signal` is the caller's request: aborting it, or the deadline, aborts the model call. */
  async recall(
    owner: string,
    question: string,
    context?: string,
    signal?: AbortSignal,
  ): Promise<RecallResponse> {
    const q = question.trim();
    const prior = context?.trim() || undefined;
    const deadline = AbortSignal.timeout(this.deadlineMs);
    const abort = signal ? AbortSignal.any([signal, deadline]) : deadline;
    for (let attempt = 0; attempt < 2; attempt++) {
      const uncertainties: string[] = [];
      const found = await this.retrieve(owner, q, prior, uncertainties, abort);
      const { vector } = found;
      const ids = await this.select(owner, q, prior, found, abort);
      // Loaded after planning and sorting, so a note deleted meanwhile is never sent to the model.
      const rows = ids.length ? await this.load(owner, ids, vector) : [];
      const { input, notes } = this.input(rows, ids, q, prior);
      if (!input.notes.length) return this.abstain(uncertainties);
      let answer: ValidatedNoteAnswer;
      try {
        answer = await this.answer(owner, input, abort);
      } catch (error) {
        // Nobody is waiting for an abandoned request.
        if (signal?.aborted) throw error;
        const fallback = await this.legacy.recall(
          owner,
          q,
          8,
          undefined,
          prior,
        );
        return {
          ...fallback,
          uncertainties: [...fallback.uncertainties, unavailable],
        };
      }
      // Anything deleted, edited, corrected or reviewed during the model call invalidates the answer.
      if (!(await this.unchanged(owner, notes))) continue;
      return this.respond(owner, answer, notes, uncertainties);
    }
    return this.abstain([
      "Your notes changed while this was being answered. Ask again.",
    ]);
  }

  private async answer(
    owner: string,
    input: NoteAnswerInput,
    signal: AbortSignal,
  ) {
    const ask = async (reasoning: boolean) => {
      signal.throwIfAborted();
      const reply = await this.model.answerFromNotes!(owner, input, {
        signal,
        reasoning,
      });
      return validateNoteAnswer(reply.output, input);
    };
    try {
      return await ask(true);
    } catch (error) {
      if (!retryable.has((error as Error).message)) throw error;
      return ask(false);
    }
  }

  private async embed(owner: string, texts: string[], signal: AbortSignal) {
    const result = await this.model.embed(owner, texts, "query", { signal });
    return validateVectors(
      result.vectors,
      texts.length,
      this.model.dimensions,
    ).map((v) => JSON.stringify(v));
  }

  /** Exact identifiers first, then word and meaning ranks fused. */
  private async rank(owner: string, query: string, vector: string | null) {
    const { rows } = await read<{
      channel: string;
      id: string;
      rank: number;
    }>(this.pool, candidateSql, [
      owner,
      JSON.stringify([lexicalText(query)]),
      JSON.stringify(vector ? [vector] : []),
      this.model.embeddingModel,
      this.model.dimensions,
      String(this.githubApproved),
      JSON.stringify(recallIdentifiers(query)),
    ]);
    const scores = new Map<string, number>();
    const exact = new Map<string, number>();
    for (const row of rows) {
      if (row.channel === "identifier") exact.set(row.id, row.rank);
      const weight = row.channel.startsWith("lexical") ? LEXICAL_WEIGHT : 1;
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
  }

  /** Rank for the question, then let the model name what else to look for. */
  private async retrieve(
    owner: string,
    question: string,
    context: string | undefined,
    uncertainties: string[],
    signal: AbortSignal,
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
    const main = await this.rank(owner, text, vector);
    const best = main.slice(0, ALWAYS_KEPT);
    const fallback = { ids: main.slice(0, NOTE_LIMIT), best, vector };
    if (!this.model.planSearch || !main.length) return fallback;
    try {
      const top = await this.load(owner, main.slice(0, PLAN_NOTES), vector);
      const reply = await this.model.planSearch(
        owner,
        {
          question,
          ...(context ? { context } : {}),
          notes: overview(top, text, PLAN_NOTE_CHARS).map(
            ({ savedAt, text }) => ({ savedAt, text }),
          ),
        },
        { signal },
      );
      // The queries are untrusted model output, only ever used as search input.
      const queries = validateSearchPlan(reply.output);
      if (!queries.length) return fallback;
      const vectors = vector ? await this.embed(owner, queries, signal) : [];
      const chosen = main.slice(0, MAIN_LIMIT);
      for (const [i, query] of queries.entries()) {
        const ranked = await this.rank(owner, query, vectors[i] ?? null);
        chosen.push(
          ...ranked.filter((id) => !chosen.includes(id)).slice(0, PER_SEARCH),
        );
      }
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
  ) {
    if (!this.model.selectNotes || ids.every((id) => best.includes(id)))
      return ids;
    try {
      const text = context ? `${context} ${question}` : question;
      const notes = overview(
        await this.load(owner, ids, vector),
        text,
        Math.min(PLAN_NOTE_CHARS, Math.floor(SELECTION_CHARS / ids.length)),
      );
      const reply = await this.model.selectNotes(
        owner,
        {
          question,
          ...(context ? { context } : {}),
          notes: notes.map(({ savedAt, text }) => ({ savedAt, text })),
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

  private async load(owner: string, ids: string[], vector: string | null) {
    const { rows } = await read<NoteRow>(
      this.pool,
      `SELECT ${currentNoteFields},c.captured_at,${reviewOrder} AS review_order,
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
      ],
    );
    return rows;
  }

  /** Spend the character budget on the best-ranked notes, then present them oldest first. */
  private input(
    rows: NoteRow[],
    ids: string[],
    question: string,
    context?: string,
  ) {
    const byId = new Map(rows.map((row) => [row.id, row]));
    const notes: Array<{ row: NoteRow; lines: Line[]; savedAt: string }> = [];
    const build = (): NoteAnswerInput => {
      let n = 0;
      return {
        question,
        ...(context ? { context } : {}),
        notes: notes.map((note) => ({
          savedAt: note.savedAt,
          lines: note.lines.map((line) => ({
            n: ++n,
            text: line.text,
            ...(line.label ? { label: line.label } : {}),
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
        savedAt: new Date(row.captured_at).toISOString(),
      });
      if (noteAnswerMessage(build()).length > INPUT_CHARS) notes.pop();
    }
    notes.sort(
      (a, b) =>
        a.savedAt.localeCompare(b.savedAt) || a.row.id.localeCompare(b.row.id),
    );
    return { input: build(), notes };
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
      if (
        last &&
        previous?.note === note &&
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
          capturedAt: note.savedAt,
          quote: line.text,
          spanStart: line.start,
          spanEnd: line.end,
          ...(line.kind === "correction"
            ? { correctionId: row.correction_id! }
            : {}),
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
