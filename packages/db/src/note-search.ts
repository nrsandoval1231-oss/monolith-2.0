/**
 * Which of the owner's current notes match a question: exact identifiers first, then word (BM25) and
 * meaning (passage embedding) ranks fused by reciprocal rank fusion, each shown with one snippet of
 * the current text. Nothing private is logged.
 */
import type { Pool, PoolClient } from "pg";
import type { DirectRecallPassage, OwnerModel } from "@monolith/contracts";
import { sentences, validateVectors } from "@monolith/memory";
import { queryWithDeadline } from "./deadline";
import {
  covers,
  holds,
  currentNoteFields,
  currentTextJoin,
  decidedQuotes,
  eligibleNoteSql,
  type DecidedQuote,
} from "./note-sql";
import {
  identifierTokensSql,
  recallExtendedIdentifiers,
  recallIdentifiers,
} from "./recall-identifiers";

/** A broad ranking must not be slowed (or broken) by JIT compilation. */
const read = <R extends Record<string, any> = any>(
  pool: Pool,
  sql: string,
  params: unknown[],
) => queryWithDeadline<R>(pool, sql, params, undefined, { jit: false });
const CHANNEL_LIMIT = 60;
const EVIDENCE_CHANNEL_LIMIT = 100;
const RRF_CONSTANT = 20;
const LEXICAL_WEIGHT = 0.45;
const CORE_ID_WEIGHT = 1.6;
export const NOTE_LIMIT = 10;
const QUESTION_EMBED_MS = 3000;
/** Code points in a snippet. */
const SNIPPET_CHARS = 500;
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

/**
 * Question embeddings for one recall request. A text is embedded once, a call that is slow is given up
 * after a short deadline, and after one failure no other is tried: a provider that is down or slow costs
 * the request one wait, and words answer it.
 */
export function questionEmbedder(model: OwnerModel, owner: string) {
  const calls = new Map<string, ReturnType<OwnerModel["embed"]>>();
  let failed: ReturnType<OwnerModel["embed"]> | undefined;
  return (texts: string[]) => {
    if (failed) return failed;
    const key = JSON.stringify(texts);
    let call = calls.get(key);
    if (!call) {
      const signal = AbortSignal.timeout(QUESTION_EMBED_MS);
      call = Promise.race([
        model.embed(owner, texts, "query", { signal }),
        new Promise<never>((_, reject) =>
          signal.addEventListener("abort", () => reject(signal.reason)),
        ),
      ]);
      const made = call;
      made.catch(() => {
        failed = made;
      });
      calls.set(key, call);
    }
    return call;
  };
}
export type QuestionEmbedder = ReturnType<typeof questionEmbedder>;

/**
 * Lexical (BM25), dense, exact identifier, and abbreviated numeric-core channels over current text
 * for several searches in one statement, so what they share (eligible notes, corrections, lengths)
 * is worked out once.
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
), core_identifiers AS (
  SELECT q.i::int AS i,v.value AS id FROM jsonb_array_elements($9::jsonb) WITH ORDINALITY q(ids,i)
  CROSS JOIN LATERAL jsonb_array_elements_text(q.ids) v(value)
), core_exact AS (
  SELECT 'identifier_core' AS channel,i.i,e.id,row_number() OVER (PARTITION BY i.i ORDER BY count(*) DESC,e.captured_at DESC,e.id) AS rank
  FROM core_identifiers i CROSS JOIN eligible e
  JOIN captures c ON c.owner_id=$1 AND c.id=e.id
  LEFT JOIN note_revisions n ON n.owner_id=$1 AND n.capture_id=e.id AND n.version=e.note_version
  LEFT JOIN corrected cr ON cr.capture_id=e.id
  CROSS JOIN LATERAL (SELECT COALESCE(n.text,c.original_text) || COALESCE(E'\\n' || cr.text,'') AS text) body
  WHERE strpos(lower(body.text),i.id)>0 AND i.id=ANY(${identifierTokensSql("body.text")})
  GROUP BY i.i,e.id,e.captured_at
)
SELECT channel,i,id,rank::int FROM (
  SELECT * FROM lexical UNION ALL SELECT * FROM dense UNION ALL SELECT * FROM exact UNION ALL SELECT * FROM core_exact
) ranked WHERE rank<=$8`;

export type NoteRow = {
  id: string;
  captured_at: Date;
  note_version: number;
  text: string;
  correction_id: string | null;
  correction: string | null;
  rejected: DecidedQuote[] | null;
  superseded: DecidedQuote[] | null;
  span: [number, number] | null;
  source: string;
};

/** The text a snippet is read from, and which of its sentences the owner has not rejected. */
export function readableNote(row: NoteRow) {
  const correctionId = row.correction_id ?? undefined;
  const text = correctionId ? row.correction! : row.text;
  const where = {
    source: correctionId ? ("correction" as const) : ("capture" as const),
    noteVersion: row.note_version,
    correctionId: row.correction_id,
  };
  const all = sentences(text);
  const allowed = all.map((s) => !covers(s, where, row.rejected));
  return { correctionId, text, where, points: Array.from(text), all, allowed };
}

/** A span can be contained by a reviewed quote or include one among other sentences. */
export function isOutdated(
  row: NoteRow,
  where: Parameters<typeof covers>[1],
  span: Parameters<typeof covers>[0],
) {
  return (
    covers(span, where, row.superseded) || holds(span, where, row.superseded)
  );
}

/** Is a snippet read earlier still from the current text, with nothing in it since rejected? */
function allows(row: NoteRow, passage: DirectRecallPassage) {
  const { correctionId, all, allowed, where } = readableNote(row);
  return (
    passage.noteVersion === row.note_version &&
    passage.correctionId === correctionId &&
    Boolean(passage.markedOutdated) ===
      isOutdated(row, where, {
        text: passage.quote,
        start: passage.spanStart,
        end: passage.spanEnd,
      }) &&
    all.every(
      (s, i) =>
        allowed[i] || s.end <= passage.spanStart || s.start >= passage.spanEnd,
    )
  );
}

export const searchStems = (text: string) =>
  new Set(
    lexicalText(text)
      .split(/[\s.-]+/u)
      .filter((word) => word.length > 1)
      .map((word) => word.replace(/(?:ing|ed|es|s)$/u, "")),
  );

/**
 * One or two adjacent sentences of the current text, or of the owner's correction of it: the window
 * naming an identifier asked about, else nearest the closest indexed passage, else matching most words.
 * Sentences the owner rejected are never part of it; null when nothing else is left.
 */
function snippet(row: NoteRow, question: string): DirectRecallPassage | null {
  const { correctionId, points, all, allowed, where } = readableNote(row);
  const words = searchStems(question);
  const identifiers = recallExtendedIdentifiers(question).primary;
  // The indexed passages are windows of the note, not of its correction.
  const near = correctionId ? null : row.span;
  let best: { start: number; quote: string; score: number[] } | undefined;
  for (const [i, sentence] of all.entries()) {
    if (!allowed[i]) continue;
    const next = all[i + 1];
    const end =
      next && allowed[i + 1] && next.end - sentence.start <= SNIPPET_CHARS
        ? next.end
        : Math.min(sentence.end, sentence.start + SNIPPET_CHARS);
    const quote = points.slice(sentence.start, end).join("").trimEnd();
    const named = recallExtendedIdentifiers(quote).primary;
    const own = searchStems(quote);
    const score = [
      identifiers.filter((id) => named.includes(id)).length,
      near
        ? Math.max(
            0,
            Math.min(end, near[1]) - Math.max(sentence.start, near[0]),
          )
        : 0,
      [...words].filter((word) => own.has(word)).length,
    ];
    const at = best ? score.findIndex((v, n) => v !== best!.score[n]) : 0;
    if (!best || (at >= 0 && score[at]! > best.score[at]!))
      best = { start: sentence.start, quote, score };
  }
  return best
    ? {
        captureId: row.id,
        noteVersion: row.note_version,
        capturedAt: new Date(row.captured_at).toISOString(),
        quote: best.quote,
        spanStart: best.start,
        spanEnd: best.start + Array.from(best.quote).length,
        ...(correctionId ? { correctionId } : {}),
        ...(isOutdated(row, where, {
          text: best.quote,
          start: best.start,
          end: best.start + Array.from(best.quote).length,
        })
          ? { markedOutdated: true }
          : {}),
        ...(row.source === "github" ? { github: true } : {}),
      }
    : null;
}

export interface NoteRanking {
  /** The question with its context, as searched. */
  text: string;
  /** Capture ids, best first. */
  ids: string[];
  vector: string | null;
  meaningUnavailable: boolean;
}

export interface NoteSearchOptions {
  context?: string;
  /** A query embedding of the searched text that the caller already has or also needs. */
  embed?: () => Promise<number[] | undefined>;
}

export class NoteSearch {
  private readonly githubApproved: boolean;
  private readonly channelLimit: number;
  constructor(
    private readonly pool: Pool,
    private readonly model: OwnerModel | null,
    options: { githubApproved?: boolean; widerEvidence?: boolean } = {},
  ) {
    this.githubApproved = options.githubApproved ?? model?.mode === "fixture";
    this.channelLimit = options.widerEvidence
      ? EVIDENCE_CHANNEL_LIMIT
      : CHANNEL_LIMIT;
  }

  /** Whether the owner has any passage embedded by the current model. */
  async indexed(owner: string) {
    if (!this.model) return false;
    try {
      const { rowCount } = await this.pool.query(
        "SELECT 1 FROM note_passages WHERE owner_id=$1 AND model=$2 AND dimensions=$3 LIMIT 1",
        [owner, this.model.embeddingModel, this.model.dimensions],
      );
      return Boolean(rowCount);
    } catch (error) {
      // The table or its grant is missing: recall keeps working on an installation not yet migrated.
      const { code } = error as { code?: string };
      if (code === "42P01" || code === "42501") return false;
      throw error;
    }
  }

  async search(
    owner: string,
    question: string,
    options: NoteSearchOptions = {},
  ) {
    const ranking = await this.ranking(owner, question, options);
    return {
      passages: await this.passages(this.pool, owner, ranking),
      meaningUnavailable: ranking.meaningUnavailable,
    };
  }

  /** The order of the matching notes. Without an embedding, words and identifiers still rank. */
  async ranking(
    owner: string,
    question: string,
    { context, embed }: NoteSearchOptions = {},
  ): Promise<NoteRanking> {
    const prior = context?.trim();
    const text = prior ? `${prior} ${question.trim()}` : question.trim();
    let vector: string | null = null;
    if (this.model)
      try {
        const own = embed
          ? await embed()
          : (await questionEmbedder(this.model, owner)([text])).vectors[0];
        vector = JSON.stringify(
          validateVectors([own!], 1, this.model.dimensions)[0],
        );
      } catch {
        // Words and identifiers still rank; the reply says meaning was unavailable.
      }
    const ids = await this.rankBatch(
      owner,
      [text],
      vector !== null ? [vector] : [],
    );
    return {
      text,
      ids,
      vector,
      meaningUnavailable: Boolean(this.model) && vector === null,
    };
  }

  /** Multi-query batched ranking (for decomposed sub-questions or Hop-2 bridge queries) in one SQL round-trip. */
  async rankingBatch(
    owner: string,
    queries: readonly string[],
    embedder?: QuestionEmbedder,
  ): Promise<{ ids: string[]; meaningUnavailable: boolean }> {
    const clean = [
      ...new Set(queries.map((q) => q.trim()).filter((q) => q.length >= 2)),
    ].slice(0, 6);
    if (!clean.length) return { ids: [], meaningUnavailable: false };
    let vectors: string[] = [];
    let meaningUnavailable = false;
    if (this.model) {
      try {
        const call = embedder ?? questionEmbedder(this.model, owner);
        const embedded = await call(clean);
        const valid = validateVectors(
          embedded.vectors,
          clean.length,
          this.model.dimensions,
        );
        vectors = valid.map((v) => JSON.stringify(v));
      } catch {
        meaningUnavailable = true;
      }
    }
    const ids = await this.rankBatch(owner, clean, vectors);
    return { ids, meaningUnavailable };
  }

  /** Read full current eligible note rows (with latest correction and owner rejections) in one snapshot query. */
  async readRows(
    db: Pool | PoolClient,
    owner: string,
    ids: readonly string[],
    vector: string | null = null,
  ): Promise<NoteRow[]> {
    const wanted = [...new Set(ids)].slice(0, 32);
    if (!wanted.length) return [];
    const { rows } = await db.query<NoteRow>(
      `SELECT ${currentNoteFields},c.captured_at,c.source,
         ${decidedQuotes("'accepted','rejected'", "rejected")} AS rejected,
         ${decidedQuotes("'active','superseded'", "superseded")} AS superseded,
         (SELECT jsonb_build_array(p.span_start,p.span_end) FROM note_passages p
            WHERE $3::text IS NOT NULL AND p.owner_id=c.owner_id AND p.capture_id=c.id AND p.model=$4 AND p.dimensions=$5
              AND p.note_version=c.note_version AND p.correction_version=COALESCE(cr.version,0) AND p.ordinal>0
            ORDER BY p.embedding <=> $3::vector,p.ordinal LIMIT 1) AS span
       FROM captures c ${currentTextJoin}
       WHERE c.owner_id=$1 AND c.id IN (SELECT value::uuid FROM jsonb_array_elements_text($2::jsonb)) AND ${eligibleNoteSql("$6")}`,
      [
        owner,
        JSON.stringify(wanted),
        vector,
        this.model?.embeddingModel ?? "",
        this.model?.dimensions ?? 0,
        String(this.githubApproved),
      ],
    );
    const byId = new Map(rows.map((row) => [row.id, row]));
    return wanted.flatMap((id) => {
      const row = byId.get(id);
      return row ? [row] : [];
    });
  }

  /**
   * The best `limit` ranked notes with their snippets. One statement reads eligibility and text, so
   * deleted, replaced or another owner's text can never appear. With `kept`, snippets chosen earlier are
   * returned as they are, and only while the current text and the owner's decisions still allow them.
   */
  async passages(
    db: Pool | PoolClient,
    owner: string,
    { text, ids, vector }: NoteRanking,
    limit = NOTE_LIMIT,
    kept?: Map<string, DirectRecallPassage>,
  ): Promise<DirectRecallPassage[]> {
    // Read a few beyond the limit: a note with nothing left to show is omitted.
    const wanted = ids.slice(0, limit * 3);
    if (!wanted.length) return [];
    const rows = await this.readRows(db, owner, wanted, vector);
    return rows
      .flatMap((row) => {
        if (!kept) return snippet(row, text) || [];
        const passage = kept.get(row.id);
        return passage && allows(row, passage) ? passage : [];
      })
      .slice(0, limit);
  }

  /** Exact identifiers first, then numeric cores, word and meaning ranks fused. */
  private async rankBatch(
    owner: string,
    queries: readonly string[],
    vectors: readonly string[],
  ) {
    const lexicalQueries = queries.map(lexicalText);
    const ext = queries.map(recallExtendedIdentifiers);
    const primaryIds = ext.map((e) => e.primary);
    const secondaryIds = ext.map((e) => e.secondary);
    const { rows } = await read<{
      channel: string;
      i: number;
      id: string;
      rank: number;
    }>(this.pool, candidateSql, [
      owner,
      JSON.stringify(lexicalQueries),
      JSON.stringify(vectors),
      this.model?.embeddingModel ?? "",
      this.model?.dimensions ?? 0,
      String(this.githubApproved),
      JSON.stringify(primaryIds),
      this.channelLimit,
      JSON.stringify(secondaryIds),
    ]);
    const scores = new Map<string, number>();
    const exact = new Map<string, number>();
    const perQueryScores = new Map<number, Map<string, number>>();
    const perQueryExact = new Map<number, Map<string, number>>();
    for (const row of rows) {
      let qScores = perQueryScores.get(row.i);
      if (!qScores) {
        qScores = new Map();
        perQueryScores.set(row.i, qScores);
      }
      let qExact = perQueryExact.get(row.i);
      if (!qExact) {
        qExact = new Map();
        perQueryExact.set(row.i, qExact);
      }
      if (row.channel === "identifier") {
        const prev = exact.get(row.id);
        if (prev === undefined || row.rank < prev) exact.set(row.id, row.rank);
        const qPrev = qExact.get(row.id);
        if (qPrev === undefined || row.rank < qPrev)
          qExact.set(row.id, row.rank);
      }
      const weight =
        row.channel === "lexical"
          ? LEXICAL_WEIGHT
          : row.channel === "identifier_core"
            ? CORE_ID_WEIGHT
            : 1.0;
      const contrib = weight / (RRF_CONSTANT + row.rank - 1);
      scores.set(row.id, (scores.get(row.id) ?? 0) + contrib);
      qScores.set(row.id, (qScores.get(row.id) ?? 0) + contrib);
    }
    const fused = [...scores.keys()].sort(
      (a, b) =>
        (exact.get(a) ?? Infinity) - (exact.get(b) ?? Infinity) ||
        scores.get(b)! - scores.get(a)! ||
        a.localeCompare(b),
    );
    if (queries.length <= 1) return fused;
    // Round-robin interleave each peer query's top hits so no single sub-query crowds out another.
    const perQueryLists: string[][] = [];
    for (let i = 1; i <= queries.length; i++) {
      const qScores = perQueryScores.get(i);
      if (!qScores) continue;
      const qExact = perQueryExact.get(i);
      perQueryLists.push(
        [...qScores.keys()].sort(
          (a, b) =>
            (qExact?.get(a) ?? Infinity) - (qExact?.get(b) ?? Infinity) ||
            qScores.get(b)! - qScores.get(a)! ||
            a.localeCompare(b),
        ),
      );
    }
    const interleaved: string[] = [];
    const seen = new Set<string>();
    const maxDepth = Math.max(0, ...perQueryLists.map((l) => l.length));
    for (let depth = 0; depth < maxDepth; depth++) {
      for (const list of perQueryLists) {
        const id = list[depth];
        if (id && !seen.has(id)) {
          seen.add(id);
          interleaved.push(id);
        }
      }
    }
    for (const id of fused) {
      if (!seen.has(id)) {
        seen.add(id);
        interleaved.push(id);
      }
    }
    return interleaved;
  }
}

export { recallIdentifiers };
