import { githubEligibleSql, githubEvidenceSql } from "./github-sql";
import type { Pool, PoolClient } from "pg";
import type {
  OwnerModel,
  MemoryEvidence,
  MemoryConnection,
  RecallResponse,
  CaptureIntelligence,
  MemoryReview,
  ReviewInput,
} from "@monolith/contracts";

export class MemoryReviewConflictError extends Error {
  name = "MemoryReviewConflictError";
}
export { MemoryReviewConflictError as ReviewConflictError };
// The latest correction invalidates all older extraction generations immediately.
export const eligibleSql = `m.is_current AND ${githubEligibleSql} AND m.source_revision=COALESCE((SELECT MAX(x.version) FROM corrections x WHERE x.owner_id=m.owner_id AND x.capture_id=m.capture_id),0)`;
// memories.review_state is never updated after insert; the owner's latest content
// decision lives only in memory_reviews, so rejection must be filtered from there.
export const notRejectedSql = `COALESCE((SELECT r.decision FROM memory_reviews r WHERE r.owner_id=m.owner_id AND r.memory_id=m.id AND r.decision IN ('accepted','rejected') ORDER BY r.version DESC LIMIT 1),'')<>'rejected'`;
export const sourceJoin = `JOIN captures c ON c.owner_id=m.owner_id AND c.id=m.capture_id LEFT JOIN corrections cr ON cr.owner_id=m.owner_id AND cr.capture_id=m.capture_id AND cr.id=m.correction_id`;
export const sourceFields = `m.*,${githubEvidenceSql} AS github,c.captured_at,c.original_text,cr.text AS correction_text,cr.version AS correction_version, (SELECT decision FROM memory_reviews r WHERE r.owner_id=m.owner_id AND r.memory_id=m.id AND decision IN ('accepted','rejected') ORDER BY version DESC LIMIT 1) AS content_decision, (SELECT decision FROM memory_reviews r WHERE r.owner_id=m.owner_id AND r.memory_id=m.id AND decision IN ('active','superseded') ORDER BY version DESC LIMIT 1) AS temporal_decision, (SELECT origin FROM memory_reviews r WHERE r.owner_id=m.owner_id AND r.memory_id=m.id AND decision IN ('accepted','rejected') ORDER BY version DESC LIMIT 1) AS content_origin, (SELECT COALESCE(MAX(version),0) FROM memory_reviews r WHERE r.owner_id=m.owner_id AND r.memory_id=m.id) AS review_version`;
/** Revalidate source hash and exact span, then expose interpretation and independent human-review state. */
export async function evidence(row: any): Promise<MemoryEvidence | null> {
  const source =
    row.source_kind === "correction" ? row.correction_text : row.original_text;
  if (
    typeof source !== "string" ||
    (row.source_kind === "correction" &&
      row.correction_version !== row.source_revision)
  )
    return null;
  const points = Array.from(source);
  const quote = points.slice(row.span_start, row.span_end).join("");
  const hash = Array.from(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(source)),
    ),
  )
    .map((x) => x.toString(16).padStart(2, "0"))
    .join("");
  if (
    row.span_start < 0 ||
    row.span_end > points.length ||
    row.span_end <= row.span_start ||
    hash !== row.source_sha256 ||
    quote.normalize("NFKC").replace(/\s+/g, " ").trim() !==
      row.text.normalize("NFKC").replace(/\s+/g, " ").trim()
  )
    return null;
  return {
    ...(row.github
      ? { github: row.github, claimStatus: row.claim_status ?? "uncertain" }
      : {}),
    id: row.id,
    captureId: row.capture_id,
    sourceKind: row.source_kind,
    correctionId: row.correction_id,
    quote,
    spanStart: row.span_start,
    spanEnd: row.span_end,
    sourceSha256: hash,
    text: row.text,
    kind: row.memory_type,
    confidence: Number(row.confidence),
    attribution: row.attribution,
    hasRationale: row.has_rationale === true,
    reviewVersion: Number(row.review_version ?? 0),
    reviewOrigin: row.content_origin ?? null,
    reviewState:
      row.content_decision === "accepted"
        ? "accepted"
        : row.content_decision === "rejected"
          ? "rejected"
          : row.review_state,
    temporalState:
      row.temporal_decision === "superseded"
        ? "superseded"
        : row.temporal_decision === "active"
          ? "current"
          : row.temporal_state,
    model: row.model,
    processingVersion: row.processing_version,
    extractedAt: new Date(row.created_at).toISOString(),
    capturedAt: new Date(row.captured_at).toISOString(),
    entities: row.entities,
    subject: row.subject,
    predicate: row.predicate,
    value: row.value,
    score: 0,
    relevance: { semantic: 0, keyword: 0, entity: 0, recency: 0 },
  };
}
/** Map persisted review history to its public contract without owner or retry-key metadata. */
function reviewRow(r: any): MemoryReview {
  return {
    id: r.id,
    memoryId: r.memory_id,
    version: r.version,
    decision: r.decision,
    origin: r.origin,
    createdAt: new Date(r.created_at).toISOString(),
  };
}
// Intent words steer the decision filter and rationale check; they are not search keywords on their own.
const intentWord =
  /^(?:decide|decided|decides|deciding|decision|decisions|why)$/i;
export class RecallRepository {
  constructor(
    private readonly pool: Pool,
    private readonly model: OwnerModel | null,
  ) {}
  /** Return only owner-scoped links whose two endpoints are among the already validated evidence set. */
  private async connections(
    client: Pool | PoolClient,
    owner: string,
    memories: MemoryEvidence[],
  ): Promise<MemoryConnection[]> {
    if (!memories.length) return [];
    const byId = new Map(memories.map((m) => [m.id, m]));
    const rows = (
      await client.query(
        `SELECT * FROM memory_relationships WHERE owner_id=$1 AND from_memory_id=ANY($2::uuid[]) AND to_memory_id=ANY($2::uuid[]) ORDER BY created_at,id LIMIT 100`,
        [owner, [...byId.keys()]],
      )
    ).rows;
    return rows.map((r) => ({
      id: r.id,
      fromMemoryId: r.from_memory_id,
      toMemoryId: r.to_memory_id,
      type: r.type,
      rationale: r.rationale,
      confidence: Number(r.confidence),
      status: r.status,
      evidence: [byId.get(r.from_memory_id)!, byId.get(r.to_memory_id)!].map(
        (m) => ({ memoryId: m.id, captureId: m.captureId, quote: m.quote }),
      ),
    }));
  }
  /** Rank source-valid memories using semantic, keyword, entity, and bounded recency signals; cite evidence and uncertainty. */
  async recall(
    owner: string,
    question: string,
    limit = 8,
    repositoryIds?: string[],
    context?: string,
  ): Promise<RecallResponse> {
    if (
      !question.trim() ||
      question.length > 2000 ||
      (context !== undefined && context.trim().length > 350) ||
      !Number.isInteger(limit) ||
      limit < 1 ||
      limit > 20
    )
      throw new Error("invalid_recall_input");
    if (
      repositoryIds &&
      (repositoryIds.length > 5 ||
        repositoryIds.some((id) => !/^\d{1,20}$/.test(id)))
    )
      throw new Error("invalid_repository_scope");
    // `q` (the current question) alone drives keywords, entities and every intent check. The prior
    // question is only a weak ranking signal, an embedding aid, and a fallback for content-free follow-ups.
    const q = question.trim();
    const priorQuestion = context?.trim() || "";
    const hasSources = await this.pool.query(
      `SELECT 1 FROM memories m JOIN captures c ON c.owner_id=m.owner_id AND c.id=m.capture_id WHERE m.owner_id=$1 AND ${eligibleSql} AND ($2::text[] IS NULL OR EXISTS(SELECT 1 FROM github_versions gv WHERE gv.owner_id=m.owner_id AND gv.capture_id=m.capture_id AND gv.repository_id=ANY($2))) LIMIT 1`,
      [owner, repositoryIds ?? null],
    );
    if (!hasSources.rowCount)
      return {
        mode: this.model?.mode ?? "disabled",
        answer:
          "I could not find supporting memory evidence for that question.",
        evidence: [],
        relationships: [],
        uncertainties: [],
        missingEvidence: true,
      };
    // Intent words ("decide", "why") steer the decision filter and rationale check below; matching them as
    // keywords would let a generic verb alone pull in an unrelated decision. Keep them only when nothing else
    // remains, so "What have I decided?" still lists decisions.
    const questionWords = q.match(/[\p{L}\p{N}]+/gu) ?? [];
    const contentWords = questionWords.filter((w) => !intentWord.test(w));
    const keywordQuery = (
      contentWords.length ? contentWords : questionWords
    ).join(" OR ");
    const contextQuery = (priorQuestion.match(/[\p{L}\p{N}]+/gu) ?? [])
      .filter((w) => !intentWord.test(w))
      .join(" OR ");
    let vector: string | null = null;
    // Embedding of the current question alone: the only semantic evidence that may admit a candidate
    // when the question has searchable terms of its own (the combined vector only re-ranks).
    let ownVector: string | null = null;
    let semanticUnavailable = false;
    if (this.model) {
      try {
        const embedded = await this.model.embed(
          owner,
          priorQuestion ? [`${priorQuestion} ${q}`, q] : [q],
        );
        const valid = (v: unknown): string => {
          if (
            !Array.isArray(v) ||
            v.length !== this.model!.dimensions ||
            !v.every(Number.isFinite) ||
            !v.some((x) => x !== 0)
          )
            throw new Error("invalid_query_embedding");
          return JSON.stringify(v);
        };
        // Validate both before assigning either: a bad second vector must degrade to keyword-only.
        const combined = valid(embedded.vectors[0]);
        const own = priorQuestion ? valid(embedded.vectors[1]) : combined;
        vector = combined;
        ownVector = own;
      } catch (error) {
        // Keep the explicit owner budget contract (HTTP 429). Provider failures
        // must not turn usable keyword/entity evidence into a storage outage.
        if (error instanceof Error && error.message === "model_quota_exceeded")
          throw error;
        semanticUnavailable = true;
      }
    }
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
      // The LIMIT 200 pre-sort mirrors admission: when the current question has searchable terms, only its
      // own keywords and own-question similarity order the cutoff, so prior-topic matches (which cannot be
      // admitted) never crowd out current-question evidence. Context terms and the combined vector order
      // the cutoff only for content-free follow-ups, the one case where they may admit.
      // Match dimensions/model before cosine distance; owner filtering precedes evidence.
      const rows = (
        await client.query(
          `SELECT ${sourceFields},ts_rank_cd(m.search_vector,websearch_to_tsquery('english',$2)) AS keyword,
   ts_rank_cd(m.search_vector,websearch_to_tsquery('english',$7)) AS context_keyword,
   (numnode(websearch_to_tsquery('english',$2))=0) AS no_own_terms,
   (e.memory_id IS NULL) AS no_embedding,
   CASE WHEN $3::text IS NOT NULL AND e.embedding IS NOT NULL THEN 1-(e.embedding <=> $3::vector) ELSE 0 END AS semantic,
   CASE WHEN $8::text IS NOT NULL AND e.embedding IS NOT NULL THEN 1-(e.embedding <=> $8::vector) ELSE 0 END AS semantic_own
   FROM memories m ${sourceJoin}
   LEFT JOIN memory_embeddings e ON e.owner_id=m.owner_id AND e.memory_id=m.id AND e.model=$4 AND e.dimensions=$5
   WHERE m.owner_id=$1 AND ${eligibleSql} AND ${notRejectedSql} AND ($6::text[] IS NULL OR EXISTS(SELECT 1 FROM github_versions gv WHERE gv.owner_id=m.owner_id AND gv.capture_id=m.capture_id AND gv.repository_id=ANY($6)))
   ORDER BY (ts_rank_cd(m.search_vector,websearch_to_tsquery('english',$2)) + CASE WHEN numnode(websearch_to_tsquery('english',$2))=0 THEN GREATEST(CASE WHEN $3::text IS NOT NULL AND e.embedding IS NOT NULL THEN 1-(e.embedding <=> $3::vector) ELSE 0 END, CASE WHEN $8::text IS NOT NULL AND e.embedding IS NOT NULL THEN 1-(e.embedding <=> $8::vector) ELSE 0 END) + 0.2*ts_rank_cd(m.search_vector,websearch_to_tsquery('english',$7)) ELSE CASE WHEN $8::text IS NOT NULL AND e.embedding IS NOT NULL THEN 1-(e.embedding <=> $8::vector) ELSE 0 END END) DESC,m.id LIMIT 200`,
          [
            owner,
            keywordQuery,
            vector,
            this.model?.embeddingModel ?? "",
            this.model?.dimensions ?? 0,
            repositoryIds ?? null,
            contextQuery,
            ownVector,
          ],
        )
      ).rows;
      const candidates: MemoryEvidence[] = [];
      // Memories with no embedding row for the API's current model and dimensions.
      const noEmbedding = new Set<string>();
      const words = new Set(q.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []);
      for (const row of rows) {
        const m = await evidence(row);
        if (!m || m.reviewState === "rejected") continue;
        const entity = m.entities.some((x) =>
          x
            .toLowerCase()
            .split(/\s+/)
            .every((w) => words.has(w)),
        )
          ? 1
          : 0;
        const keyword = Math.min(1, Number(row.keyword) * 5);
        const semantic = Math.max(0, Number(row.semantic) || 0);
        const semanticOwn = Math.max(0, Number(row.semantic_own) || 0);
        const recency =
          /\b(latest|recent|now|current|changed|earlier|since)\b/i.test(q)
            ? Math.min(
                1,
                Math.max(
                  0,
                  1 -
                    (Date.now() - Date.parse(m.capturedAt)) / (365 * 86400000),
                ),
              ) * 0.05
            : 0;
        // Low-weight and never an admission signal unless the question itself has nothing searchable.
        const contextKeyword = Math.min(1, Number(row.context_keyword) * 5);
        if (row.no_embedding) noEmbedding.add(m.id);
        m.relevance = { semantic, keyword, entity, recency };
        // Confidence is an uncalibrated interpretation signal, never verification.
        const confidenceFactor =
          0.8 + 0.2 * Math.max(0, Math.min(1, m.confidence));
        m.score =
          (0.55 * semantic +
            0.25 * keyword +
            0.2 * entity +
            0.05 * contextKeyword +
            recency) *
          confidenceFactor;
        if (
          keyword > 0 ||
          entity > 0 ||
          semanticOwn >= 0.55 ||
          (row.no_own_terms === true &&
            (contextKeyword > 0 || semantic >= 0.55))
        )
          candidates.push(m);
      }
      candidates.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
      // Prefer the most specific explicitly named entity over a shorter shared name.
      const matchedEntityLength = (m: MemoryEvidence) =>
        Math.max(
          0,
          ...m.entities
            .filter((x) =>
              x
                .toLowerCase()
                .split(/\s+/)
                .every((w) => words.has(w)),
            )
            .map((x) => x.split(/\s+/).length),
        );
      const specificity = Math.max(0, ...candidates.map(matchedEntityLength));
      let relevant =
        specificity > 1
          ? candidates.filter((m) => matchedEntityLength(m) >= specificity)
          : specificity > 0
            ? candidates.filter(
                (m) => matchedEntityLength(m) > 0 || m.entities.length === 0,
              )
            : candidates;
      if (
        /\b(decide|decided|decision|decisions)\b/i.test(q) &&
        relevant.some((m) => m.kind === "decision")
      )
        relevant = relevant.filter((m) => m.kind === "decision");
      const selected = relevant.slice(0, limit);
      const relationships = await this.connections(client, owner, selected);
      const uncertainties: string[] = semanticUnavailable
        ? [
            "Semantic matching was unavailable; results use keyword and entity matching only.",
          ]
        : [];
      // A successful query embedding cannot match memories embedded by another model/dimensions (or never embedded).
      if (vector !== null && selected.some((m) => noEmbedding.has(m.id)))
        uncertainties.push(
          "Semantic matching was unavailable for some of these memories (they were processed with a different embedding model, or have no embedding); they match on keywords and entities only.",
        );
      if (specificity > 0 && selected.some((m) => m.entities.length === 0))
        uncertainties.push(
          "Some supporting sources do not explicitly name the requested entity; their project association is uncertain.",
        );
      if (selected.some((m) => m.github))
        uncertainties.push(
          "Repository documents report intentions or implementation claims; Monolith has not independently verified implementation.",
        );
      const attributionUncertain = selected.some(
        (m) => m.attribution !== "owner",
      );
      if (attributionUncertain)
        uncertainties.push(
          "Some quoted statements have third-party or uncertain attribution; they do not establish your own preferences or facts.",
        );
      const personalEvidenceMissing =
        /\b(i|my|me|mine)\b/i.test(q) &&
        selected.length > 0 &&
        !selected.some((m) => m.attribution === "owner");
      if (selected.some((m) => m.reviewState === "unreviewed"))
        uncertainties.push(
          "Extracted interpretations have not been confirmed by you.",
        );
      if (
        relationships.some(
          (r) =>
            r.type === "potential_conflict" ||
            r.type === "potential_supersedes",
        )
      )
        uncertainties.push(
          "Sources may conflict or describe a change; the relationship is a model suggestion, not a confirmed correction.",
        );
      const firstNames = new Map<string, Set<string>>();
      for (const m of selected)
        for (const entity of m.entities) {
          const first = entity.toLowerCase().split(" ")[0]!;
          if (words.has(first)) {
            const set = firstNames.get(first) ?? new Set();
            set.add(entity);
            firstNames.set(first, set);
          }
        }
      if ([...firstNames.values()].some((s) => s.size > 1))
        uncertainties.push(
          "The name may refer to different people or entities; inspect the sources.",
        );
      const ordered = [...selected].sort(
        (a, b) =>
          a.capturedAt.localeCompare(b.capturedAt) || a.id.localeCompare(b.id),
      );
      let answer = ordered.length
        ? ordered
            .map(
              (m) =>
                `${m.github ? `Repository document (${m.github.repository}, ${m.claimStatus ?? "uncertain"})` : m.attribution === "uncertain" ? "Uncertain attribution source" : m.attribution === "third_party" ? "Third-party statement" : m.temporalState === "historical" ? "Historical source" : m.temporalState === "superseded" ? "User-marked superseded source" : "Owner source"}: “${m.quote}” [${selected.indexOf(m) + 1}]`,
            )
            .join("\n")
        : "I could not find supporting memory evidence for that question.";
      const verificationMissing =
        selected.some((m) => m.github) &&
        /\b(verify|verified|verification|prove|proven|actually|deployed|implemented|implementation)\b/i.test(
          q,
        );
      if (verificationMissing)
        answer +=
          "\nThese repository documents are not independently verified; I cannot verify implementation from these sources.";
      const rationaleMissing =
        /\bwhy\b/i.test(q) &&
        !selected.some(
          (m) =>
            m.hasRationale ||
            /\b(because|so that|due to|in order to)\b/i.test(m.quote),
        );
      if (rationaleMissing)
        answer +=
          "\nThe available sources do not state why; I cannot supply a rationale.";
      if (personalEvidenceMissing)
        answer +=
          "\nThese sources cannot establish that as your own personal information.";
      await client.query("COMMIT");
      return {
        mode: this.model?.mode ?? "disabled",
        answer,
        evidence: selected,
        relationships,
        uncertainties,
        missingEvidence:
          !selected.length ||
          rationaleMissing ||
          personalEvidenceMissing ||
          verificationMissing,
      };
    } catch (e) {
      await client.query("ROLLBACK");
      throw e;
    } finally {
      client.release();
    }
  }
  /** Read current interpretations, bounded history, latest per-memory versions, and validated connections in one snapshot. */
  async detail(
    owner: string,
    captureId: string,
  ): Promise<CaptureIntelligence | null> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
      if (
        !(
          await client.query(
            "SELECT 1 FROM captures WHERE owner_id=$1 AND id=$2",
            [owner, captureId],
          )
        ).rowCount
      ) {
        await client.query("COMMIT");
        return null;
      }
      const rows = (
        await client.query(
          `SELECT ${sourceFields},(${eligibleSql}) AS eligible FROM memories m ${sourceJoin} WHERE m.owner_id=$1 AND m.capture_id=$2 ORDER BY m.created_at DESC,m.id LIMIT 60`,
          [owner, captureId],
        )
      ).rows;
      const current: MemoryEvidence[] = [];
      const history: MemoryEvidence[] = [];
      for (const row of rows) {
        const m = await evidence(row);
        if (m) (row.eligible ? current : history).push(m);
      }
      const relatedRows = (
        await client.query(
          `SELECT ${sourceFields} FROM memories m ${sourceJoin} WHERE m.owner_id=$1 AND ${eligibleSql} AND ${notRejectedSql} AND m.id IN (SELECT to_memory_id FROM memory_relationships WHERE owner_id=$1 AND from_memory_id=ANY($2::uuid[]) UNION SELECT from_memory_id FROM memory_relationships WHERE owner_id=$1 AND to_memory_id=ANY($2::uuid[])) ORDER BY m.created_at DESC,m.id LIMIT 60`,
          [owner, current.map((m) => m.id)],
        )
      ).rows;
      const related: MemoryEvidence[] = [];
      for (const row of relatedRows) {
        const m = await evidence(row);
        if (m && m.reviewState !== "rejected") related.push(m);
      }
      const relationships = await this.connections(client, owner, [
        ...current.filter((m) => m.reviewState !== "rejected"),
        ...related,
      ]);
      const jobs = (
        await client.query(
          "SELECT * FROM processing_jobs WHERE owner_id=$1 AND capture_id=$2 ORDER BY created_at DESC LIMIT 30",
          [owner, captureId],
        )
      ).rows.map((r) => ({
        id: r.id,
        status: r.status,
        attempts: r.attempts,
        processorVersion: r.processor_version,
        sourceRevision: r.source_revision,
        generation: r.generation,
        errorCode: r.error_code,
      }));
      const reviews = (
        await client.query(
          "SELECT * FROM memory_reviews WHERE owner_id=$1 AND memory_id=ANY($2::uuid[]) ORDER BY created_at DESC LIMIT 30",
          [owner, [...current, ...history].map((m) => m.id)],
        )
      ).rows.map(reviewRow);
      await client.query("COMMIT");
      return {
        mode: this.model?.mode ?? "disabled",
        jobs,
        current: current.slice(0, 30),
        history: history.slice(0, 30),
        relationships,
        reviews,
      };
    } catch (e) {
      await client.query("ROLLBACK");
      throw e;
    } finally {
      client.release();
    }
  }
  /**
   * Append a direct owner review (origin 'owner') using optimistic versions and
   * replay-safe keys, without rewriting source content. Reprocessing may later copy
   * qualifying decisions onto new memories as origin 'carried' rows; the new
   * memory's version then starts after them, so callers must use its reviewVersion.
   * Locks the capture before the memory, like publication, and refuses a memory
   * that reprocessing has already replaced (is_current=false). A retry of an
   * already-committed review is replayed first, so it still returns the original row.
   */
  async review(
    owner: string,
    memoryId: string,
    input: ReviewInput,
  ): Promise<MemoryReview | null> {
    if (
      !["accepted", "rejected", "active", "superseded"].includes(
        input.decision,
      ) ||
      !Number.isInteger(input.expectedVersion) ||
      input.expectedVersion < 0 ||
      !/^[0-9a-f-]{36}$/i.test(input.idempotencyKey)
    )
      throw new Error("invalid_review_input");
    const c = await this.pool.connect();
    try {
      await c.query("BEGIN");
      // Same lock order as publication: capture row first, then memory row.
      const owning = (
        await c.query(
          "SELECT capture_id FROM memories WHERE owner_id=$1 AND id=$2",
          [owner, memoryId],
        )
      ).rows[0];
      const locked = owning
        ? await c.query(
            "SELECT id FROM captures WHERE owner_id=$1 AND id=$2 FOR UPDATE",
            [owner, owning.capture_id],
          )
        : null;
      const memory = locked?.rowCount
        ? (
            await c.query(
              "SELECT id,is_current FROM memories WHERE owner_id=$1 AND id=$2 FOR UPDATE",
              [owner, memoryId],
            )
          ).rows[0]
        : undefined;
      if (!memory) {
        await c.query("COMMIT");
        return null;
      }
      const replay = (
        await c.query(
          "SELECT * FROM memory_reviews WHERE owner_id=$1 AND idempotency_key=$2",
          [owner, input.idempotencyKey],
        )
      ).rows[0];
      if (replay) {
        if (
          replay.memory_id !== memoryId ||
          replay.decision !== input.decision ||
          replay.version !== input.expectedVersion + 1
        )
          throw new MemoryReviewConflictError();
        await c.query("COMMIT");
        return reviewRow(replay);
      }
      // Checked after the replay so a committed retry keeps returning its row.
      if (!memory.is_current) throw new MemoryReviewConflictError();
      const version = Number(
        (
          await c.query(
            "SELECT COALESCE(MAX(version),0) AS version FROM memory_reviews WHERE owner_id=$1 AND memory_id=$2",
            [owner, memoryId],
          )
        ).rows[0].version,
      );
      if (version !== input.expectedVersion)
        throw new MemoryReviewConflictError();
      const row = (
        await c.query(
          `INSERT INTO memory_reviews(id,owner_id,memory_id,version,decision,idempotency_key,review_order)
           SELECT gen_random_uuid(),$1,$2,$3,$4,$5,COALESCE(MAX(r.review_order),0)+1
           FROM memory_reviews r JOIN memories m ON m.owner_id=r.owner_id AND m.id=r.memory_id
           WHERE r.owner_id=$1 AND m.capture_id=$6 RETURNING *`,
          [
            owner,
            memoryId,
            version + 1,
            input.decision,
            input.idempotencyKey,
            owning.capture_id,
          ],
        )
      ).rows[0];
      await c.query("COMMIT");
      return reviewRow(row);
    } catch (e) {
      await c.query("ROLLBACK");
      if ((e as any).code === "23505") throw new MemoryReviewConflictError();
      throw e;
    } finally {
      c.release();
    }
  }
}
