import type { Pool, PoolClient } from "pg";
import type {
  ConnectionAdjudication,
  ConnectionAdjudicationInput,
  ContextualRecall,
  OwnerModel,
  ContextualSuggestion,
  MemoryEvidence,
  NoteCollection,
  NoteRelationship,
  NoteRelationshipList,
  NoteRelationshipReview,
  NoteRelationshipReviewInput,
  NoteRelationshipStatus,
  NoteRelationshipType,
  RejectedNoteRelationshipPage,
} from "@monolith/contracts";
import {
  classifyNoteRelationship,
  isRelationshipPassageEligible,
  sourceHash,
  needsPairCheck,
} from "@monolith/memory";
import { withReadDeadline, type ReadDeadline } from "./deadline";
import { lockGithub } from "./github-lock";
import { evidence, sourceFields, sourceJoin, notRejectedSql } from "./recall";

export class NoteRelationshipConflictError extends Error {}

export type LinkRow = {
  id: string;
  from_memory_id: string;
  to_memory_id: string;
  from_capture_id: string;
  to_capture_id: string;
  from_note_version: number;
  to_note_version: number;
  status: NoteRelationshipStatus;
  version: number;
  can_undo: boolean;
  legacy_rejected: boolean;
  basis: string;
  type: NoteRelationshipType;
  direction: "undirected" | "from_to";
  provenance: "explicit" | "inferred";
  rationale: string;
  confidence: number;
};
type ChoiceRow = {
  relationship_id: string;
  capture_id: string;
  note_version: number;
  requested_basis: string;
  decision: NoteRelationshipReviewInput["decision"];
  status: NoteRelationshipStatus;
  basis: string | null;
  version: number;
};

const viewEdges = `SELECT * FROM current_note_relationships WHERE owner_id=$1
AND ($2 IN (capture_low_id,capture_high_id))`;

function reviewReceipt(row: ChoiceRow): NoteRelationshipReview {
  return {
    id: row.relationship_id,
    status: row.status,
    version: row.version,
    canUndo: row.status === "rejected" || row.decision !== "undo",
  };
}

function passage(value: MemoryEvidence) {
  return {
    captureId: value.captureId,
    noteVersion: value.noteVersion ?? 0,
    capturedAt: value.capturedAt,
    quote: value.quote,
    spanStart: value.spanStart,
    spanEnd: value.spanEnd,
  };
}

export async function readEvidence(
  client: PoolClient,
  owner: string,
  rows: readonly LinkRow[],
): Promise<NoteRelationship[]> {
  if (!rows.length) return [];
  const passages = await client.query(
    `SELECT ${sourceFields} FROM memories m ${sourceJoin}
       WHERE m.owner_id=$1 AND m.id=ANY($2::uuid[])`,
    [owner, rows.flatMap((row) => [row.from_memory_id, row.to_memory_id])],
  );
  const byId = new Map<string, ReturnType<typeof passage>>();
  for (const row of passages.rows) {
    const match = await evidence(row);
    if (match) byId.set(match.id, passage(match));
  }
  const relationships: NoteRelationship[] = [];
  for (const row of rows) {
    const from = byId.get(row.from_memory_id);
    const to = byId.get(row.to_memory_id);
    if (!from || !to) continue;
    relationships.push({
      id: row.id,
      type: row.type,
      confidence: row.confidence,
      rationale: row.rationale,
      basis: row.basis,
      direction: row.direction,
      provenance: row.provenance,
      status: row.status,
      version: row.version,
      canUndo: row.status === "rejected" || row.can_undo,
      from,
      to,
    });
  }
  return relationships;
}

const sentences = new Intl.Segmenter("en", { granularity: "sentence" });
const connectiveWords = new Set([
  "and",
  "are",
  "for",
  "from",
  "has",
  "have",
  "into",
  "its",
  "now",
  "our",
  "says",
  "that",
  "the",
  "then",
  "this",
  "was",
  "were",
  "will",
  "with",
]);
const normalizedPassage = (text: string) =>
  text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
const meaningfulWords = (text: string) =>
  new Set(
    normalizedPassage(text)
      .split(" ")
      .filter(
        (word) =>
          word.length >= 3 && /\p{L}/u.test(word) && !connectiveWords.has(word),
      ),
  ).size;

/** The request supplies only an offset. Bound the context to one saved sentence. */
function writingSegment(text: string, points: string[], offset: number) {
  if (!offset || offset > points.length) return null;
  const position = points.slice(0, offset).join("").length;
  const lineStart = text.lastIndexOf("\n", position - 1) + 1;
  const newline = text.indexOf("\n", position);
  const lineEnd = newline < 0 ? text.length : newline;
  const sentence = [...sentences.segment(text.slice(lineStart, lineEnd))].find(
    ({ index, segment }) =>
      index < position - lineStart &&
      index + segment.length >= position - lineStart,
  );
  if (!sentence || meaningfulWords(sentence.segment) < 3) return null;
  const start = Array.from(text.slice(0, lineStart + sentence.index)).length;
  return {
    start,
    end: start + Array.from(sentence.segment).length,
    signature: normalizedPassage(sentence.segment),
  };
}

function diverseSuggestions(
  candidates: ContextualSuggestion[],
  captureId: string,
) {
  const selected: ContextualSuggestion[] = [];
  const deferred: ContextualSuggestion[] = [];
  const seenNotes = new Set<string>();
  const seenExcerpts = new Set<string>();
  const seenTitles = new Set<string>();
  for (const candidate of candidates) {
    const { from, to } = candidate.relationship;
    const related = from.captureId === captureId ? to : from;
    const excerpt = normalizedPassage(related.quote);
    const title = normalizedPassage(candidate.relatedTitle);
    if (seenNotes.has(related.captureId) || seenExcerpts.has(excerpt)) continue;
    seenNotes.add(related.captureId);
    seenExcerpts.add(excerpt);
    if (seenTitles.has(title)) deferred.push(candidate);
    else {
      selected.push(candidate);
      seenTitles.add(title);
    }
  }
  return [...selected, ...deferred].slice(0, 3);
}

export class NoteRelationshipRepository {
  constructor(
    private readonly pool: Pool,
    private readonly deadline?: ReadDeadline,
  ) {}

  async get(
    owner: string,
    captureId: string,
  ): Promise<NoteRelationshipList | null> {
    const page = await this.readPage(owner, captureId, "active", null);
    return page
      ? { noteVersion: page.noteVersion, relationships: page.relationships }
      : null;
  }

  getRejected(
    owner: string,
    captureId: string,
    cursor: string | null = null,
  ): Promise<RejectedNoteRelationshipPage | null> {
    return this.readPage(owner, captureId, "rejected", cursor);
  }

  contextualRecall(
    owner: string,
    captureId: string,
    version: number,
    offset: number,
    processorVersions: readonly string[],
  ): Promise<ContextualRecall | null> {
    return withReadDeadline(
      this.pool,
      async (client) => {
        const {
          rows: [capture],
        } = await client.query<{
          note_version: number;
          source_text: string | null;
          pending: boolean | null;
          retry_after_ms: number | null;
        }>(
          `SELECT c.note_version,coalesce(n.text,c.original_text) AS source_text,
              job.processor_version=ANY($3::text[]) AND job.finished_at IS NULL
                AND (job.status='running' OR (job.status IN ('pending','failed') AND job.attempts<3)) AS pending,
              CASE WHEN job.available_at>now() THEN
                ceil(1000*extract(epoch FROM (least(job.available_at,now()+interval '2147483647 milliseconds')-now())))::int
              END AS retry_after_ms
           FROM captures c LEFT JOIN note_revisions n
             ON (n.owner_id,n.capture_id,n.version)=(c.owner_id,c.id,c.note_version)
           LEFT JOIN LATERAL (
             SELECT status,finished_at,processor_version,available_at,attempts FROM processing_jobs j
             WHERE j.owner_id=c.owner_id AND j.capture_id=c.id AND j.note_version=c.note_version
               AND j.source_revision=coalesce((SELECT max(r.version) FROM corrections r
                 WHERE (r.owner_id,r.capture_id)=(c.owner_id,c.id)),0)
             ORDER BY generation DESC LIMIT 1
           ) job ON true
           WHERE c.owner_id=$1 AND c.id=$2 AND c.source='web' AND c.type='text'`,
          [owner, captureId, processorVersions],
        );
        if (!capture) return null;
        const silent: ContextualRecall = {
          noteVersion: capture.note_version,
          state: "silent",
          contextKey: null,
          suggestions: [],
        };
        if (
          !processorVersions.length ||
          version !== capture.note_version ||
          !capture.source_text
        )
          return silent;
        const points = Array.from(capture.source_text);
        const segment = writingSegment(capture.source_text, points, offset);
        if (!segment) return silent;
        const contextKey = await sourceHash(
          JSON.stringify([captureId, segment.signature]),
        );
        const { rows } = await client.query<
          LinkRow & { related_title: string }
        >(
          `SELECT edge.*,coalesce(choice.title,org.title,
              nullif(left(btrim(split_part(coalesce(revision.text,other.original_text), E'\\n',1)),100),''),
              'Untitled note') AS related_title
           FROM current_note_relationships edge
           JOIN memories anchor ON anchor.owner_id=edge.owner_id AND anchor.id=
             CASE WHEN edge.from_capture_id=$2 THEN edge.from_memory_id ELSE edge.to_memory_id END
           JOIN captures other ON other.owner_id=edge.owner_id AND other.id=
             CASE WHEN edge.from_capture_id=$2 THEN edge.to_capture_id ELSE edge.from_capture_id END
           LEFT JOIN note_revisions revision
             ON (revision.owner_id,revision.capture_id,revision.version)=(other.owner_id,other.id,other.note_version)
           LEFT JOIN current_note_organization org ON (org.owner_id,org.capture_id)=(other.owner_id,other.id)
           LEFT JOIN note_organization_overrides choice ON (choice.owner_id,choice.capture_id)=(other.owner_id,other.id)
           WHERE edge.owner_id=$1 AND $2 IN (edge.capture_low_id,edge.capture_high_id)
             AND edge.status<>'rejected' AND edge.confidence>=0.74
             AND anchor.span_end>$3 AND anchor.span_start<$4
             AND anchor.span_start<=$5 AND anchor.span_end>=$5-6
           ORDER BY (edge.status='accepted') DESC,edge.confidence DESC,other.captured_at DESC,edge.id LIMIT 30`,
          [owner, captureId, segment.start, segment.end, offset],
        );
        const titles = new Map(rows.map((row) => [row.id, row.related_title]));
        const links = await readEvidence(client, owner, rows);
        const qualified = links.filter((link) => {
          const here = link.from.captureId === captureId ? link.from : link.to;
          const overlap = points
            .slice(
              Math.max(here.spanStart, segment.start),
              Math.min(here.spanEnd, segment.end),
            )
            .join("");
          const beyondAnchor = points.slice(here.spanEnd, offset).join("");
          return (
            meaningfulWords(overlap) >= 3 && !/[\p{L}\p{N}]/u.test(beyondAnchor)
          );
        });
        const suggestions = diverseSuggestions(
          qualified.map((relationship) => ({
            relationship,
            relatedTitle: titles.get(relationship.id) ?? "Untitled note",
          })),
          captureId,
        );
        const state = suggestions.length
          ? "ready"
          : capture.pending
            ? "pending"
            : "silent";
        return {
          noteVersion: version,
          state,
          contextKey,
          suggestions,
          ...(state === "pending" && capture.retry_after_ms !== null
            ? { retryAfterMs: capture.retry_after_ms }
            : {}),
        };
      },
      this.deadline,
    );
  }

  private readPage(
    owner: string,
    captureId: string,
    kind: "active" | "rejected",
    cursor: string | null,
  ): Promise<RejectedNoteRelationshipPage | null> {
    return withReadDeadline(
      this.pool,
      async (client) => {
        const {
          rows: [capture],
        } = await client.query<{ note_version: number }>(
          "SELECT note_version FROM captures WHERE owner_id=$1 AND id=$2 AND source='web' AND type='text'",
          [owner, captureId],
        );
        if (!capture) return null;
        const pageSize = 30;
        const rejected = kind === "rejected";
        const { rows } = rejected
          ? await client.query<LinkRow>(
              `${viewEdges} AND status='rejected' AND ($3::uuid IS NULL OR id>$3) ORDER BY id LIMIT $4`,
              [owner, captureId, cursor, pageSize + 1],
            )
          : await client.query<LinkRow>(
              `${viewEdges} AND status<>'rejected' ORDER BY (status='accepted') DESC, confidence DESC,id LIMIT $3`,
              [owner, captureId, pageSize],
            );
        const page = rows.slice(0, pageSize);
        // Advance past the queried rows even when an evidence check drops a row.
        const nextCursor =
          rows.length > pageSize ? page[pageSize - 1].id : null;
        if (!page.length)
          return {
            noteVersion: capture.note_version,
            relationships: [],
            nextCursor,
          };
        const relationships = await readEvidence(client, owner, page);
        return { noteVersion: capture.note_version, relationships, nextCursor };
      },
      this.deadline,
    );
  }

  async review(
    owner: string,
    captureId: string,
    relationshipId: string,
    input: NoteRelationshipReviewInput,
  ) {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      // This owner lock also serializes note edits, corrections, deletion and leased publication.
      await lockGithub(client, owner);
      const {
        rows: [replay],
      } = await client.query<ChoiceRow>(
        "SELECT * FROM note_relationship_reviews WHERE owner_id=$1 AND operation_id=$2",
        [owner, input.operationId],
      );
      if (replay) {
        if (
          replay.relationship_id !== relationshipId ||
          replay.capture_id !== captureId ||
          replay.note_version !== input.noteVersion ||
          replay.requested_basis !== input.basis ||
          replay.decision !== input.decision ||
          replay.version !== input.version + 1
        )
          throw new NoteRelationshipConflictError();
        await client.query("COMMIT");
        return reviewReceipt(replay);
      }
      // Passage reviews and organization changes share these capture locks.
      const locked = await client.query(
        `SELECT c.id FROM note_relationships n JOIN captures c
          ON c.owner_id=n.owner_id AND c.id IN (n.capture_low_id,n.capture_high_id)
         WHERE n.owner_id=$1 AND $2 IN (n.capture_low_id,n.capture_high_id) AND n.id=$3
         ORDER BY c.id FOR UPDATE OF c`,
        [owner, captureId, relationshipId],
      );
      if (!locked.rowCount) {
        await client.query("COMMIT");
        return null;
      }
      // A known inactive pair is stale. Unknown and foreign pairs look alike.
      const {
        rows: [link],
      } = await client.query<LinkRow>(`${viewEdges} AND id=$3`, [
        owner,
        captureId,
        relationshipId,
      ]);
      if (!link) throw new NoteRelationshipConflictError();
      const noteVersion =
        link.from_capture_id === captureId
          ? link.from_note_version
          : link.to_note_version;
      if (
        link.version !== input.version ||
        link.basis !== input.basis ||
        noteVersion !== input.noteVersion ||
        (link.status === "rejected" && input.decision !== "undo") ||
        (input.decision === "undo" &&
          !link.can_undo &&
          link.status !== "rejected")
      )
        throw new NoteRelationshipConflictError();

      let status: NoteRelationshipStatus =
        input.decision === "confirm" ? "accepted" : "rejected";
      if (input.decision === "undo") {
        // Older histories can end in an undo that restored a rejection. A new
        // explicit undo clears that rejection instead of undoing the undo.
        status = "suggested";
        if (link.can_undo) {
          const {
            rows: [prior],
          } = await client.query<ChoiceRow>(
            "SELECT * FROM note_relationship_reviews WHERE owner_id=$1 AND relationship_id=$2 AND version=$3",
            [owner, relationshipId, link.version - 1],
          );
          status =
            prior?.status === "rejected" ||
            (prior?.status === "accepted" && prior.basis === link.basis)
              ? prior.status
              : !prior && link.version > 0 && link.legacy_rejected
                ? "rejected"
                : "suggested";
        }
      }
      const {
        rows: [inserted],
      } = await client.query<ChoiceRow>(
        `INSERT INTO note_relationship_reviews(owner_id,relationship_id,version,operation_id,capture_id,note_version,requested_basis,decision,status,basis)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
        [
          owner,
          relationshipId,
          link.version + 1,
          input.operationId,
          captureId,
          noteVersion,
          link.basis,
          input.decision,
          status,
          status === "accepted" ? link.basis : null,
        ],
      );
      await client.query("COMMIT");
      return reviewReceipt(inserted);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }
}

type Candidate = MemoryEvidence & {
  collections: NoteCollection[];
  correctionVersion: number;
};
const eligiblePassages = `FROM memories m ${sourceJoin}
JOIN current_note_organization org ON (org.owner_id,org.capture_id,org.job_id)=(m.owner_id,m.capture_id,m.job_id)
WHERE m.owner_id=$1 AND m.is_current AND m.source_kind='capture' AND ${notRejectedSql}`;

export type AdjudicatedLink = {
  freshQuote: string;
  partnerId: string;
  partnerQuote: string;
  match: NonNullable<ReturnType<typeof classifyNoteRelationship>>;
};

export function validateAdjudicatedConnection(
  input: ConnectionAdjudicationInput,
  raw: unknown,
): AdjudicatedLink["match"] | null {
  if (
    !isRelationshipPassageEligible(input.left) ||
    !isRelationshipPassageEligible(input.right)
  )
    return null;
  if (!raw || typeof raw !== "object") return null;
  const response = raw as Partial<ConnectionAdjudication>;
  if (
    response.classification !== "inferred" ||
    response.objective !== input.objective ||
    ![
      "complementary_responsibilities",
      "dependency",
      "independent_verification",
    ].includes(response.type ?? "") ||
    (response.type === "complementary_responsibilities"
      ? response.direction !== "undirected"
      : response.direction !== "left_to_right" &&
        response.direction !== "right_to_left")
  )
    return null;
  for (const [quote, text] of [
    [response.leftEvidence, input.left],
    [response.rightEvidence, input.right],
  ] as const) {
    if (
      typeof quote !== "string" ||
      quote.trim().length < 28 ||
      !text.includes(quote)
    )
      return null;
  }
  return {
    type: response.type!,
    direction: response.direction!,
    provenance: "inferred",
    confidence: 0.73,
    rationale: `The passages suggest ${response.type!.replaceAll("_", " ")} within ${input.objective}. Review both passages to confirm the connection.`,
  };
}

/** Select at most one ambiguous pair before publication. The transaction
 * that saves a link revalidates both source passages and the worker lease. */
export async function adjudicateCandidatePair(
  pool: Pool,
  model: OwnerModel,
  owner: string,
  captureId: string,
  candidates: readonly {
    source: string;
    kind: string;
    temporal: string;
    attribution: string;
    quote: string;
    entities: string[];
  }[],
  vectors: number[][],
  collections: readonly { kind: string; label: string }[],
  canAdjudicate: () => Promise<boolean>,
  signal?: AbortSignal,
): Promise<AdjudicatedLink | undefined> {
  if (model.mode !== "remote" || !model.adjudicateConnection) return;
  const sharedObjective = (label: string) =>
    /[\p{L}\p{N}]{3,}[^\p{L}\p{N}]+[\p{L}\p{N}]{3,}/u.test(label) &&
    !/^(?:engineering|project|team|general|status|meeting|current) (?:work|update|notes|agenda|team)$/iu.test(
      label,
    );
  for (const [index, fresh] of candidates.entries()) {
    if (
      fresh.source !== "capture" ||
      fresh.temporal !== "current" ||
      fresh.attribution !== "owner" ||
      !["project", "relationship", "commitment", "decision", "goal"].includes(
        fresh.kind,
      ) ||
      fresh.quote.length > 750 ||
      !isRelationshipPassageEligible(fresh.quote) ||
      !vectors[index]
    )
      continue;
    const objectives = collections.filter(
      ({ kind, label }) =>
        (kind === "project" || kind === "topic") &&
        sharedObjective(label) &&
        fresh.quote.toLowerCase().includes(label.toLowerCase()),
    );
    if (!objectives.length) continue;
    const { rows } = await pool.query(
      `SELECT ${sourceFields},org.collections
       ${eligiblePassages}
       AND m.capture_id<>$2 AND m.attribution='owner' AND m.temporal_state='current'
       AND NOT EXISTS (
         SELECT 1 FROM reviewed_note_relationships n
         WHERE n.owner_id=$1 AND n.capture_low_id=least(m.capture_id,$2::uuid)
           AND n.capture_high_id=greatest(m.capture_id,$2::uuid)
       )
       AND m.memory_type IN ('project','relationship','commitment','decision','goal')
       AND EXISTS (SELECT 1 FROM jsonb_array_elements(org.collections) x
           WHERE x->>'kind' IN ('project','topic') AND lower(x->>'label')=ANY($6::text[]))
       AND m.id IN (
         SELECT memory_id FROM memory_embeddings e WHERE e.owner_id=$1 AND e.model=$3 AND e.dimensions=$4
           AND CASE WHEN e.dimensions=$4 THEN e.embedding <=> $5::vector END <= 0.25
       )
       ORDER BY (SELECT e.embedding <=> $5::vector FROM memory_embeddings e
                 WHERE e.owner_id=$1 AND e.memory_id=m.id AND e.model=$3 AND e.dimensions=$4 LIMIT 1),m.id
       LIMIT 6`,
      [
        owner,
        captureId,
        model.embeddingModel,
        model.dimensions,
        JSON.stringify(vectors[index]),
        objectives.map(({ label }) => label.toLowerCase()),
      ],
    );
    for (const row of rows) {
      const partner = await evidence(row);
      if (
        !partner ||
        partner.reviewState === "rejected" ||
        partner.temporalState !== "current" ||
        partner.quote.length > 750 ||
        !isRelationshipPassageEligible(partner.quote) ||
        partner.quote === fresh.quote
      )
        continue;
      const objective = objectives.find(
        ({ kind, label }) =>
          partner.quote.toLowerCase().includes(label.toLowerCase()) &&
          row.collections.some(
            (other: { kind: string; label: string }) =>
              other.kind === kind &&
              other.label.toLowerCase() === label.toLowerCase(),
          ),
      );
      if (!objective) continue;
      const existing = classifyNoteRelationship(
        { ...fresh, capturedAt: partner.capturedAt, collections },
        { ...partner, collections: row.collections },
      );
      if (existing && existing.type !== "shared_project") continue;
      const input = {
        objective: objective.label,
        left: fresh.quote,
        right: partner.quote,
      };
      if (!(await canAdjudicate())) return;
      signal?.throwIfAborted();
      const { assessment } = await model.adjudicateConnection(owner, input, {
        signal,
      });
      const match = validateAdjudicatedConnection(input, assessment);
      return match
        ? {
            freshQuote: fresh.quote,
            partnerId: partner.id,
            partnerQuote: partner.quote,
            match,
          }
        : undefined;
    }
  }
}

type StoredPassage = { id: string; capture_id: string; text: string };

/** Point a reviewed endpoint at a passage of the current note with exactly the judged words. */
async function anchorPassage(
  client: PoolClient,
  owner: string,
  stored: StoredPassage & { span_start: number; rejected: boolean },
  note: { text: string; job_id: string; source_revision: number },
): Promise<string | undefined> {
  const {
    rows: [existing],
  } = await client.query<{ id: string }>(
    `SELECT id FROM memories WHERE owner_id=$1 AND capture_id=$2 AND job_id=$3 AND is_current
       AND source_kind='capture' AND text=$4 ORDER BY (id=$5) DESC,id LIMIT 1`,
    [owner, stored.capture_id, note.job_id, stored.text, stored.id],
  );
  if (existing) return existing.id;
  // This extraction did not bound the passage the same way. Keep the judged one,
  // unless the owner rejected its interpretation.
  if (stored.rejected) return;
  const starts: number[] = [];
  for (
    let at = note.text.indexOf(stored.text);
    at >= 0;
    at = note.text.indexOf(stored.text, at + 1)
  )
    starts.push(Array.from(note.text.slice(0, at)).length);
  starts.sort(
    (a, b) => Math.abs(a - stored.span_start) - Math.abs(b - stored.span_start),
  );
  const id = crypto.randomUUID();
  await client.query(
    `INSERT INTO memories(id,owner_id,capture_id,kind,text,evidence_kind,span_start,span_end,source_sha256,model,prompt_version,version,confidence,review_state,memory_type,source_kind,subject,predicate,value,entities,temporal_state,attribution,processing_version,source_revision,job_id,is_current,candidate_key,has_rationale,claim_status)
     SELECT $3,owner_id,capture_id,kind,text,evidence_kind,$4,$5,$6,model,prompt_version,version,confidence,'unreviewed',memory_type,source_kind,subject,predicate,value,entities,temporal_state,attribution,processing_version,$7,$8,true,$9,has_rationale,claim_status
     FROM memories WHERE owner_id=$1 AND id=$2`,
    [
      owner,
      stored.id,
      id,
      starts[0],
      starts[0]! + Array.from(stored.text).length,
      await sourceHash(note.text),
      note.source_revision,
      note.job_id,
      `carried:${id}`,
    ],
  );
  await client.query(
    `INSERT INTO memory_embeddings(id,owner_id,memory_id,embedding,model,dimensions)
     SELECT gen_random_uuid(),owner_id,$3,embedding,model,dimensions FROM memory_embeddings
     WHERE owner_id=$1 AND memory_id=$2`,
    [owner, stored.id, id],
  );
  return id;
}

/**
 * A link the owner confirmed or rejected keeps its type, direction and basis for as long
 * as both judged quotes remain in the notes, whatever a later run would suggest. Returns
 * the other note of each pair that extraction must not overwrite.
 */
export async function keepReviewedLinks(
  client: PoolClient,
  owner: string,
  captureId: string,
): Promise<Set<string>> {
  const { rows: pairs } = await client.query<{
    id: string;
    other_id: string;
    from_memory_id: string;
    to_memory_id: string;
  }>(
    `SELECT id,from_memory_id,to_memory_id,
       CASE WHEN capture_low_id=$2 THEN capture_high_id ELSE capture_low_id END AS other_id
     FROM reviewed_note_relationships
     WHERE owner_id=$1 AND $2 IN (capture_low_id,capture_high_id)`,
    [owner, captureId],
  );
  const kept = new Set<string>();
  for (const pair of pairs) {
    const { rows: ends } = await client.query<
      StoredPassage & { span_start: number; rejected: boolean }
    >(
      `SELECT m.id,m.capture_id,m.text,m.span_start,NOT (${notRejectedSql}) AS rejected
       FROM memories m WHERE m.owner_id=$1 AND m.id=ANY($2::uuid[]) AND m.source_kind='capture'`,
      [owner, [pair.from_memory_id, pair.to_memory_id]],
    );
    const { rows: notes } = await client.query<{
      id: string;
      text: string;
      job_id: string | null;
      source_revision: number | null;
    }>(
      `SELECT c.id,coalesce(r.text,c.original_text) AS text,org.job_id,org.source_revision
       FROM captures c
       LEFT JOIN note_revisions r ON (r.owner_id,r.capture_id,r.version)=(c.owner_id,c.id,c.note_version)
       LEFT JOIN current_note_organization org ON (org.owner_id,org.capture_id)=(c.owner_id,c.id)
       WHERE c.owner_id=$1 AND c.id=ANY($2::uuid[])`,
      [owner, ends.map((end) => end.capture_id)],
    );
    const current = ends.map((end) => ({
      end,
      note: notes.find((note) => note.id === end.capture_id),
    }));
    if (
      current.length !== 2 ||
      current.some(({ end, note }) => !note?.text.includes(end.text))
    )
      continue;
    kept.add(pair.other_id);
    for (const { end, note } of current) {
      // An unprocessed edit is anchored when that note's own job publishes.
      if (!note!.job_id) continue;
      const id = await anchorPassage(client, owner, end, {
        text: note!.text,
        job_id: note!.job_id,
        source_revision: note!.source_revision!,
      });
      if (id && id !== end.id)
        await client.query(
          `UPDATE note_relationships SET
             from_memory_id=CASE WHEN from_memory_id=$3 THEN $4 ELSE from_memory_id END,
             to_memory_id=CASE WHEN to_memory_id=$3 THEN $4 ELSE to_memory_id END
           WHERE owner_id=$1 AND id=$2`,
          [owner, pair.id, end.id, id],
        );
    }
  }
  return kept;
}

/** A note whose labels are not yet final: no new link may be made to it. */
const unfiled = `EXISTS(SELECT 1 FROM note_organization f
  WHERE f.owner_id=m.owner_id AND f.capture_id=m.capture_id AND f.filing_job_id=m.job_id)`;

/** This note's passages and the other passages that could be linked to them. */
async function loadCandidates(
  client: Pool | PoolClient,
  owner: string,
  captureId: string,
  jobId: string,
  partnerId: string | null,
) {
  const { rows } = await client.query(
    `WITH fresh AS MATERIALIZED (
       SELECT m.id,m.capture_id,m.entities,org.collections ${eligiblePassages} AND m.capture_id=$2 AND org.job_id=$3
     ), candidates AS MATERIALIZED (
       SELECT m.id,m.entities,org.collections ${eligiblePassages} AND m.capture_id<>$2 AND NOT ${unfiled}
     ), shared AS (
       SELECT DISTINCT candidate.id FROM candidates candidate CROSS JOIN fresh f
       WHERE EXISTS (SELECT 1 FROM jsonb_array_elements(f.collections) a
         JOIN jsonb_array_elements(candidate.collections) b ON a->>'id'=b->>'id'
         WHERE a->>'kind' IN ('project','person')) OR candidate.entities && f.entities
       ORDER BY candidate.id LIMIT 64
     ), vector_matches AS (
       SELECT other.id FROM candidates other
       JOIN memory_embeddings e ON e.owner_id=$1 AND e.memory_id=other.id
       CROSS JOIN fresh f JOIN memory_embeddings source ON source.owner_id=$1 AND source.memory_id=f.id
       WHERE e.model=source.model AND e.dimensions=source.dimensions
       GROUP BY other.id ORDER BY min(CASE WHEN e.dimensions=source.dimensions THEN e.embedding <=> source.embedding END),other.id LIMIT 32
     ), selected AS (SELECT id FROM fresh UNION SELECT id FROM shared UNION SELECT id FROM vector_matches)
     SELECT ${sourceFields},org.collections ${eligiblePassages} AND (m.id IN (SELECT id FROM selected) OR m.id=$4::uuid)
       AND (m.capture_id=$2 OR NOT ${unfiled})
     ORDER BY m.capture_id,m.span_start,m.span_end,m.id`,
    [owner, captureId, jobId, partnerId],
  );
  const validated: Candidate[] = [];
  for (const row of rows) {
    const exact = await evidence(row);
    if (exact)
      validated.push({
        ...exact,
        collections: row.collections,
        correctionVersion: row.source_revision,
      });
  }
  return validated;
}

export type PairCandidate = { key: string; left: string; right: string };
const pairKey = (low: Candidate, high: Candidate) => `${low.id} ${high.id}`;

/**
 * Pairs that share a phrase and nothing that links them without a yes from the pair check, at most
 * one for each other note and eight in all. Passages are given earlier first.
 */
export async function pairCandidates(
  client: Pool | PoolClient,
  owner: string,
  captureId: string,
  jobId: string,
): Promise<PairCandidate[]> {
  const all = await loadCandidates(client, owner, captureId, jobId, null);
  const { rows: linked } = await client.query<{ other_id: string }>(
    // A row left by an earlier job is hidden, and may be granted again.
    `SELECT CASE WHEN capture_low_id=$2 THEN capture_high_id ELSE capture_low_id END AS other_id
     FROM (SELECT owner_id,capture_low_id,capture_high_id FROM current_note_relationships
       UNION SELECT owner_id,capture_low_id,capture_high_id FROM reviewed_note_relationships) linked
     WHERE owner_id=$1 AND $2 IN (capture_low_id,capture_high_id)`,
    [owner, captureId],
  );
  const done = new Set(linked.map((row) => row.other_id));
  const fresh = all.filter((m) => m.captureId === captureId);
  const others = all.filter((m) => m.captureId !== captureId);
  const { rows: distances } = await client.query<{
    id: string;
    distance: number;
  }>(
    `SELECT e.memory_id AS id,min(CASE WHEN e.dimensions=source.dimensions THEN e.embedding <=> source.embedding END) AS distance
     FROM memory_embeddings e JOIN memory_embeddings source ON source.owner_id=$1 AND source.memory_id=ANY($3::uuid[])
     WHERE e.owner_id=$1 AND e.memory_id=ANY($2::uuid[]) AND e.model=source.model AND e.dimensions=source.dimensions
     GROUP BY e.memory_id`,
    [owner, others.map((m) => m.id), fresh.map((m) => m.id)],
  );
  const distance = new Map(distances.map((row) => [row.id, row.distance]));
  const topics = (m: Candidate) =>
    (m.collections ?? [])
      .filter((c) => c.kind === "topic")
      .map((c) => c.label.toLowerCase());
  // Nearest first: a shared topic label, then meaning, then the newest.
  const pairs = fresh
    .flatMap((current) => others.map((other) => ({ current, other })))
    .map((pair) => ({
      ...pair,
      topic: topics(pair.other).some((t) => topics(pair.current).includes(t)),
      distance: distance.get(pair.other.id) ?? Infinity,
    }))
    .sort(
      (a, b) =>
        Number(b.topic) - Number(a.topic) ||
        (a.distance === b.distance ? 0 : a.distance - b.distance) ||
        +new Date(b.other.capturedAt) - +new Date(a.other.capturedAt),
    );
  const found: PairCandidate[] = [];
  for (const { current, other } of pairs) {
    if (done.has(other.captureId) || found.length >= 8) continue;
    const [low, high] =
      current.captureId < other.captureId ? [current, other] : [other, current];
    if (!needsPairCheck(low, high)) continue;
    const [first, second] =
      low.capturedAt <= high.capturedAt ? [low, high] : [high, low];
    found.push({
      key: pairKey(low, high),
      left: first.quote,
      right: second.quote,
    });
    done.add(other.captureId);
  }
  return found;
}

/** Exact evidence establishes a link. Collection and vector matches only nominate passages. */
export async function publishNoteRelationships(
  client: PoolClient,
  owner: string,
  captureId: string,
  jobId: string,
  adjudicated?: AdjudicatedLink,
  /** Where there is a pair check, the passage pairs it said report on one matter. */
  confirmed?: ReadonlySet<string>,
) {
  const validated = await loadCandidates(
    client,
    owner,
    captureId,
    jobId,
    adjudicated?.partnerId ?? null,
  );
  const support = new Map<
    string,
    {
      low: Candidate;
      high: Candidate;
      match: NonNullable<ReturnType<typeof classifyNoteRelationship>>;
    }
  >();
  const fresh = validated.filter((m) => m.captureId === captureId);
  const others = validated.filter((m) => m.captureId !== captureId);
  for (const current of fresh) {
    for (const other of others) {
      const [low, high] =
        current.captureId < other.captureId
          ? [current, other]
          : [other, current];
      const deterministic = classifyNoteRelationship(
        low,
        high,
        confirmed?.has(pairKey(low, high)),
      );
      const adjudicatedMatch =
        adjudicated &&
        other.id === adjudicated.partnerId &&
        other.quote === adjudicated.partnerQuote &&
        current.quote === adjudicated.freshQuote
          ? adjudicated.match
          : undefined;
      const direction = adjudicatedMatch?.direction;
      const flipped =
        low !== current && direction && direction !== "undirected"
          ? direction === "left_to_right"
            ? ("right_to_left" as const)
            : ("left_to_right" as const)
          : direction;
      const match =
        adjudicatedMatch &&
        flipped &&
        (!deterministic || deterministic.type === "shared_project")
          ? { ...adjudicatedMatch, direction: flipped }
          : deterministic;
      if (!match) continue;
      const prior = support.get(other.captureId);
      if (
        !prior ||
        match.confidence > prior.match.confidence ||
        (match.confidence === prior.match.confidence &&
          (low.spanStart < prior.low.spanStart ||
            (low.spanStart === prior.low.spanStart &&
              high.spanStart < prior.high.spanStart)))
      )
        support.set(other.captureId, { low, high, match });
    }
  }
  const kept = await keepReviewedLinks(client, owner, captureId);
  for (const [other, { low, high, match }] of support) {
    if (kept.has(other)) continue;
    const basis = await sourceHash(
      JSON.stringify([
        match.type,
        match.direction,
        ...[low, high].map((m) => [
          m.captureId,
          m.noteVersion ?? 0,
          m.correctionVersion,
          m.spanStart,
          m.spanEnd,
          m.quote,
        ]),
      ]),
    );
    const [from, to] =
      match.direction === "right_to_left" ? [high, low] : [low, high];
    await client.query(
      `INSERT INTO note_relationships(id,owner_id,capture_low_id,capture_high_id,from_memory_id,to_memory_id,type,rationale,confidence,basis,direction,provenance,legacy_rejected)
       VALUES(gen_random_uuid(),$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,EXISTS(
         SELECT 1 FROM memory_relationships r
         JOIN memories a ON (a.owner_id,a.id)=(r.owner_id,r.from_memory_id)
         JOIN memories b ON (b.owner_id,b.id)=(r.owner_id,r.to_memory_id)
         WHERE r.owner_id=$1 AND r.status='rejected'
           AND (least(a.capture_id,b.capture_id),greatest(a.capture_id,b.capture_id))=($2,$3)))
       ON CONFLICT(owner_id,capture_low_id,capture_high_id) DO UPDATE SET
       from_memory_id=EXCLUDED.from_memory_id,to_memory_id=EXCLUDED.to_memory_id,type=EXCLUDED.type,
       rationale=EXCLUDED.rationale,confidence=EXCLUDED.confidence,basis=EXCLUDED.basis,
       direction=EXCLUDED.direction,provenance=EXCLUDED.provenance,
       legacy_rejected=note_relationships.legacy_rejected OR EXCLUDED.legacy_rejected`,
      [
        owner,
        low.captureId,
        high.captureId,
        from.id,
        to.id,
        match.type,
        match.rationale,
        match.confidence,
        basis,
        match.direction === "undirected" ? "undirected" : "from_to",
        match.provenance,
      ],
    );
  }
  await client.query(
    "UPDATE note_organization SET related_job_id=$3 WHERE owner_id=$1 AND capture_id=$2 AND job_id=$3",
    [owner, captureId, jobId],
  );
}

/** Backfill one already processed note during an idle worker tick, without a provider call. */
export async function backfillNoteRelationships(
  client: PoolClient,
  owner: string,
  confirmed?: ReadonlySet<string>,
) {
  const {
    rows: [source],
  } = await client.query<{ capture_id: string; job_id: string }>(
    `SELECT org.capture_id,org.job_id FROM current_note_organization org
     JOIN note_organization n USING(owner_id,capture_id)
     WHERE org.owner_id=$1 AND n.related_job_id IS DISTINCT FROM org.job_id
       AND n.filing_job_id IS DISTINCT FROM org.job_id
     ORDER BY org.capture_id LIMIT 1`,
    [owner],
  );
  if (source)
    await publishNoteRelationships(
      client,
      owner,
      source.capture_id,
      source.job_id,
      undefined,
      confirmed,
    );
}
