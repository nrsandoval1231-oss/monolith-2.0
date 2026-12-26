import { readDirectPassages } from "./direct-passages";
import { recallEvidenceIntent } from "./recall-intent";
import {
  asksForIdentifierRecord,
  identifierStatusClaims,
  identifierTokensSql,
  recallIdentifiers,
} from "./recall-identifiers";
import {
  supportsDatedTopic,
  findPriorChangeEvidence,
  findExplicitDateReplacement,
  withdrawsDatedTopic,
} from "./recall-temporal-support";
import {
  matchRelationPassage,
  parseRelationRequest,
  supportsRecallLink,
  synthesizeDirectRelation,
} from "./recall-relations";
import { supportsPossessiveRole } from "./recall-roles";
import { declaredAliases } from "./recall-aliases";
import { matchesValueClaim, recallValueIntent } from "./recall-value-support";
import {
  findRelationshipPath,
  namesRelationshipEndpoint,
} from "./recall-graph-paths";
import { githubEligibleSql, githubEvidenceSql } from "./github-sql";
import { unindexedNotesSql } from "./jobs";
import {
  type MemoryConnectionRow,
  toMemoryConnection,
} from "./memory-connections";
import { withReadDeadline, type ReadDeadline } from "./deadline";
import type { Pool, PoolClient } from "pg";
import { isSearchText } from "@monolith/contracts";
import type {
  OwnerModel,
  MemoryEvidence,
  MemoryConnection,
  RecallResponse,
  CaptureIntelligence,
  MemoryReview,
  ReviewInput,
} from "@monolith/contracts";
import {
  asksAboutResponsibilityOverlap,
  splitGroundedRequests,
  synthesizeGroundedAnswer,
} from "./grounded-synthesis";

const reference =
  /\b(?:it|its|they|their|them|(?:these|those|this|that) (?:projects?|teams?|groups?))\b/iu;
const collectiveReference =
  /\b(?:they|their|them|(?:these|those) (?:projects|teams|groups))\b/iu;
const clarification = "Please clarify which project or projects you mean.";
type ProjectScope = {
  name: string;
  label: string;
  anchorEnds: Map<string, Set<number>>;
};

function scopeText(value: string): string {
  return (
    value
      .normalize("NFKC")
      .toLowerCase()
      .match(/[\p{L}\p{N}]+/gu) ?? []
  ).join(" ");
}

/** Only a direct object can transfer a leadership claim to the prior project. */
export function directRoleObject(anchor: string, following: string) {
  return (
    /^(?:it|them)$/u.test(anchor) &&
    /^(?:|at|in|for|since|from|until|on|during|as|with)$/u.test(following)
  );
}

function namesProject(text: string, label: string): boolean {
  return Boolean(label && ` ${scopeText(text)} `.includes(` ${label} `));
}

function evidenceRevision(item: MemoryEvidence): string {
  return `${item.captureId}:${item.noteVersion ?? 0}:${item.sourceKind}`;
}

function projectClauses(quote: string): string[] {
  return quote
    .split(/[.!?;,\n]+|\b(?:while|whereas|but|although|yet|and|or)\b/iu)
    .map((clause) => clause.trim())
    .filter(Boolean);
}

function needsAntecedent(question: string): boolean {
  return (
    reference.test(question.replace(/\b(?:is|was) it that\b/giu, "")) &&
    // A trailing coordinated verb may use the object of the preceding
    // clause within this same request, rather than an earlier conversation.
    !/,[^?]+\band\s+[\p{L}]+\s+it\b/iu.test(question)
  );
}

function scopedQuestion(question: string, scope: readonly ProjectScope[]) {
  const subject = scope.map(({ name }) => name).join(" and ");
  return question.replace(new RegExp(reference.source, "giu"), (pronoun) =>
    /^(?:its|their)$/iu.test(pronoun) ? `${subject}'s` : subject,
  );
}

export class MemoryReviewConflictError extends Error {
  name = "MemoryReviewConflictError";
}
export { MemoryReviewConflictError as ReviewConflictError };
// The latest correction invalidates all older extraction generations immediately.
export const eligibleSql = `m.is_current AND ${githubEligibleSql} AND m.source_revision=COALESCE((SELECT MAX(x.version) FROM corrections x WHERE x.owner_id=m.owner_id AND x.capture_id=m.capture_id),0)`;
// memories.review_state is never updated after insert; the owner's latest content
// decision lives only in memory_reviews, so rejection must be filtered from there.
export const notRejectedSql = `COALESCE((SELECT r.decision FROM memory_reviews r WHERE r.owner_id=m.owner_id AND r.memory_id=m.id AND r.decision IN ('accepted','rejected') ORDER BY r.version DESC LIMIT 1),m.review_state)<>'rejected'`;
export const sourceJoin = `JOIN captures c ON c.owner_id=m.owner_id AND c.id=m.capture_id LEFT JOIN corrections cr ON cr.owner_id=m.owner_id AND cr.capture_id=m.capture_id AND cr.id=m.correction_id LEFT JOIN processing_jobs j ON j.owner_id=m.owner_id AND j.id=m.job_id LEFT JOIN note_revisions nr ON nr.owner_id=m.owner_id AND nr.capture_id=m.capture_id AND nr.version=j.note_version`;
export const sourceFields = `m.*,${githubEvidenceSql} AS github,c.captured_at,COALESCE(nr.text,c.original_text) AS original_text,COALESCE(j.note_version,0) AS note_version,cr.text AS correction_text,cr.version AS correction_version, (SELECT decision FROM memory_reviews r WHERE r.owner_id=m.owner_id AND r.memory_id=m.id AND decision IN ('accepted','rejected') ORDER BY version DESC LIMIT 1) AS content_decision, (SELECT decision FROM memory_reviews r WHERE r.owner_id=m.owner_id AND r.memory_id=m.id AND decision IN ('active','superseded') ORDER BY version DESC LIMIT 1) AS temporal_decision, (SELECT origin FROM memory_reviews r WHERE r.owner_id=m.owner_id AND r.memory_id=m.id AND decision IN ('accepted','rejected') ORDER BY version DESC LIMIT 1) AS content_origin, (SELECT COALESCE(MAX(version),0) FROM memory_reviews r WHERE r.owner_id=m.owner_id AND r.memory_id=m.id) AS review_version`;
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
    ...(row.note_version > 0
      ? { noteVersion: row.note_version as number }
      : {}),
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
const recallStopWords = new Set([
  "a",
  "about",
  "an",
  "and",
  "are",
  "as",
  "at",
  "be",
  "because",
  "can",
  "did",
  "do",
  "does",
  "for",
  "from",
  "have",
  "has",
  "how",
  "i",
  "in",
  "is",
  "it",
  "me",
  "my",
  "of",
  "on",
  "or",
  "our",
  "should",
  "that",
  "the",
  "their",
  "them",
  "these",
  "this",
  "those",
  "to",
  "was",
  "we",
  "were",
  "what",
  "when",
  "where",
  "which",
  "who",
  "why",
  "with",
  "would",
  "may",
  "know",
  "facts",
  "remember",
]);
function recallTerms(value: string) {
  return (
    value
      .normalize("NFKC")
      .toLowerCase()
      .match(/[\p{L}\p{N}]+/gu) ?? []
  ).filter(
    (word) =>
      !/^\d{2,}$/.test(word) &&
      !recallStopWords.has(word) &&
      !intentWord.test(word),
  );
}
function recallStem(word: string) {
  if (word.length > 5 && word.endsWith("ies")) return word.slice(0, -3) + "y";
  if (word.length > 5 && word.endsWith("ing")) return word.slice(0, -3);
  if (word.length > 4 && word.endsWith("ed")) return word.slice(0, -2);
  if (word.length > 3 && word.endsWith("s") && !word.endsWith("ss"))
    return word.slice(0, -1);
  return word;
}
/** Missing embeddings contribute no rank. Equal scores must not inherit SQL row order. */
export function semanticRecallRanking(
  rows: readonly {
    row: { no_embedding: boolean; semantic_own: number };
    m: { id: string };
  }[],
) {
  return rows
    .filter(({ row }) => !row.no_embedding && Number(row.semantic_own) > 0)
    .sort(
      (a, b) =>
        Number(b.row.semantic_own) - Number(a.row.semantic_own) ||
        a.m.id.localeCompare(b.m.id),
    )
    .map(({ m }) => m.id);
}

/** Fuse bounded ranked candidate lists using one-based reciprocal ranks. */
export function reciprocalRankFusion(
  rankings: readonly (readonly string[])[],
  constant = 60,
): Map<string, number> {
  if (!Number.isInteger(constant) || constant < 1)
    throw new Error("invalid_rrf_constant");
  const scores = new Map<string, number>();
  for (const ranking of rankings) {
    const seen = new Set<string>();
    ranking.forEach((id, index) => {
      if (!id || seen.has(id)) return;
      seen.add(id);
      scores.set(id, (scores.get(id) ?? 0) + 1 / (constant + index + 1));
    });
  }
  return new Map(
    [...scores].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])),
  );
}

/** Split explicit conjunctions and line-separated clauses, preserving the full query. */
export function decomposeRecallQuestion(question: string): string[] {
  const parts = question
    .split(/\s*(?:\?|;|\n|,|\b(?:also|additionally)\b)\s*/i)
    .map((part) => part.replace(/^[\s,]+|[\s,?!.]+$/g, "").trim())
    .filter((part) => part.length >= 3)
    .slice(0, 4);
  return [...new Set([question.trim(), ...parts])].slice(0, 5);
}

// Words that ask for a date without saying what it is the date of.
const dateWords = new Set([
  "date",
  "day",
  "time",
  "latest",
  "newest",
  "recent",
  "current",
  "currently",
  "when",
]);
const recallAliases: Record<string, string[]> = {
  retrieval: ["retrieval", "retrieve", "retrieves", "search", "lookup"],
  semantic: ["semantic", "vector"],
  direction: [
    "direction",
    "become",
    "becomes",
    "becoming",
    "purpose",
    "vision",
  ],
  choose: [
    "choose",
    "chooses",
    "chosen",
    "select",
    "selected",
    "adopt",
    "adopted",
    "use",
    "used",
  ],
  lead: [
    "lead",
    "leads",
    "led",
    "head",
    "heads",
    "supervise",
    "supervises",
    "supervised",
    "manage",
    "manages",
  ],
  change: [
    "change",
    "changed",
    "changing",
    "revised",
    "revision",
    "instead",
    "replace",
    "replaces",
    "replaced",
    "correction",
    "updated",
  ],
  relate: [
    "relate",
    "related",
    "relationship",
    "depend",
    "depends",
    "dependent",
    "independent",
    "follow",
    "follows",
    "connect",
  ],
  maintain: [
    "maintain",
    "maintains",
    "maintainer",
    "manage",
    "manages",
    "owner",
  ],
  favor: [
    "favor",
    "favors",
    "favour",
    "prefer",
    "prefers",
    "preference",
    "like",
    "likes",
  ],
  preserve: [
    "preserve",
    "preserves",
    "include",
    "includes",
    "retain",
    "retains",
    "keep",
    "keeps",
  ],
  evidence: ["evidence", "support", "supports", "supporting", "proof"],
  delay: [
    "delay",
    "delayed",
    "postpone",
    "postponed",
    "defer",
    "deferred",
    "slip",
    "slipped",
  ],
  prerequisite: ["prerequisite", "precondition", "dependency", "requirement"],
  custodian: ["custodian", "caretaker", "maintainer"],
  expiry: ["expiry", "expiration", "expires", "expiring"],
};
const recallAliasStems = new Map<string, ReadonlySet<string>>();
for (const group of Object.values(recallAliases)) {
  const stems = new Set(group.map(recallStem));
  for (const stem of stems)
    if (!recallAliasStems.has(stem)) recallAliasStems.set(stem, stems);
}
/**
 * The short form of a descriptive name ("Atlas pilot" → "Atlas"), or null when the name stands for itself.
 * The short form must be in use as a name of its own, and only lowercase words may follow it: a longer
 * proper name ("Atlas Air", "Mira Chen") is a different thing, so it is never shortened.
 */
function shortName(name: string, known: ReadonlySet<string>) {
  const parts = name.trim().split(/\s+/);
  if (!/^\p{Lu}/u.test(parts[0]!)) return null;
  for (let length = parts.length - 1; length > 0; length--) {
    if (!/^\p{Ll}/u.test(parts[length]!)) return null;
    const base = parts.slice(0, length).join(" ");
    if (known.has(base.toLowerCase())) return base;
  }
  return null;
}
export type RecallTraceEvent = {
  stage:
    | "interpretation"
    | "embedding"
    | "shortlist"
    | "validation"
    | "lexical"
    | "semantic"
    | "ranking"
    | "support_filter"
    | "direct_retrieval"
    | "relationship_traversal"
    | "evidence_selection"
    | "temporal_resolution"
    | "answer"
    | "abstention";
  requestId: number;
  parentRequestId?: number;
  elapsedMs: number;
  captureIds: string[];
  counts?: Readonly<Record<string, number>>;
};

export class RecallRepository {
  private traceSequence = 0;

  constructor(
    private readonly pool: Pool,
    private readonly model: OwnerModel | null,
    private readonly readDeadline?: ReadDeadline,
    private readonly trace?: (event: RecallTraceEvent) => void,
  ) {}
  /**
   * Return only owner-scoped links whose two endpoints are among the already validated evidence set.
   * Links the owner rejected are left out unless the caller is the review surface itself.
   */
  private async connections(
    client: PoolClient,
    owner: string,
    memories: MemoryEvidence[],
    includeRejected = false,
    incidentIds?: string[],
  ): Promise<MemoryConnection[]> {
    if (!memories.length) return [];
    // Like the graph reader, avoid pairing all endpoints under cold statistics.
    // All callers hold a read transaction, so neither setting escapes the read.
    await client.query("SET LOCAL enable_nestloop=off; SET LOCAL jit=off");
    const byId = new Map(memories.map((m) => [m.id, m]));
    const rows = (
      await client.query<MemoryConnectionRow>(
        `SELECT * FROM memory_connection_projection
         WHERE owner_id=$1 AND from_memory_id=ANY($2::uuid[]) AND to_memory_id=ANY($2::uuid[])
           AND ($3::boolean OR status<>'rejected')
           AND ($4::uuid[] IS NULL OR from_memory_id=ANY($4::uuid[]) OR to_memory_id=ANY($4::uuid[]))
         ORDER BY grounded DESC,created_at,id LIMIT 100`,
        [owner, [...byId.keys()], includeRejected, incidentIds ?? null],
      )
    ).rows;
    return rows.flatMap((row) => toMemoryConnection(row, byId) ?? []);
  }

  private async antecedents(
    owner: string,
    prior: string,
    repositoryIds?: string[],
  ): Promise<ProjectScope[] | undefined> {
    if (!prior.trim()) return [];
    const { rows } = await this.pool.query(
      `SELECT ${sourceFields} FROM memories m ${sourceJoin}
       WHERE m.owner_id=$1 AND ${eligibleSql} AND ${notRejectedSql}
         AND coalesce(j.note_version,0)=c.note_version
         AND ($3::text[] IS NULL OR EXISTS(SELECT 1 FROM github_versions gv
           WHERE (gv.owner_id,gv.capture_id)=(m.owner_id,m.capture_id) AND gv.repository_id=ANY($3)))
         AND strpos(' '||$2||' ', ' '||trim(regexp_replace(lower(m.subject),'[^[:alnum:]]+',' ','g'))||' ')>0
       ORDER BY length(m.subject) DESC,m.id LIMIT 65`,
      [owner, scopeText(prior), repositoryIds ?? null],
    );
    if (rows.length > 64) return undefined;
    const matches = new Map<string, ProjectScope>();
    for (const row of rows) {
      const item = await evidence(row);
      if (
        !item ||
        item.temporalState !== "current" ||
        item.attribution !== "owner"
      )
        continue;
      const label = scopeText(item.subject);
      if (!namesProject(item.quote, label) || !namesProject(prior, label))
        continue;
      const scope = matches.get(label) ?? {
        name: item.subject,
        label,
        anchorEnds: new Map<string, Set<number>>(),
      };
      const finalClause = projectClauses(item.quote).at(-1);
      if (
        finalClause &&
        scopeText(finalClause).startsWith(`${label} `) &&
        item.entities.every((name) => scopeText(name) === label)
      ) {
        const revision = evidenceRevision(item);
        const ends = scope.anchorEnds.get(revision) ?? new Set<number>();
        ends.add(item.spanEnd);
        scope.anchorEnds.set(revision, ends);
      }
      matches.set(label, scope);
    }
    const labels = [...matches.keys()];
    const scopes = [...matches.values()].filter(
      ({ label }) =>
        !labels.some((other) => label !== other && namesProject(other, label)),
    );
    // Every member of a coordinated subject must resolve. A missing name
    // cannot narrow "A and B" to A just because only A has stored evidence.
    const members = prior
      .split(/,|\b(?:and|or|versus|vs)\b/iu)
      .filter((part) => part.trim());
    if (
      members.length > 1 &&
      members.some(
        (part) => !scopes.some(({ label }) => namesProject(part, label)),
      )
    )
      return undefined;
    return scopes;
  }

  private clarification(): RecallResponse {
    return {
      mode: this.model?.mode ?? "disabled",
      answer: clarification,
      parts: [
        {
          text: clarification,
          citations: [],
          supported: false,
          kind: "unknown",
        },
      ],
      evidence: [],
      directPassages: [],
      relationships: [],
      uncertainties: [],
      missingEvidence: true,
    };
  }

  private async resolveAntecedent(
    owner: string,
    question: string,
    prior: string,
    repositoryIds?: string[],
    inherited?: ProjectScope[],
  ) {
    // In "What budget does Cedar have for its work?", Cedar binds
    // "its" even if the previous question named another project.
    const prefix = question.slice(0, question.search(reference));
    const current = await this.antecedents(owner, prefix, repositoryIds);
    if (!current) return undefined;
    const scope = current.length
      ? current
      : (inherited ?? (await this.antecedents(owner, prior, repositoryIds)));
    if (!scope) return undefined;
    const isGroupComparison =
      collectiveReference.test(question) &&
      (asksAboutResponsibilityOverlap(question) ||
        /\b(?:relate|related|connected|differ|compare|in common)\b/iu.test(
          question,
        ));
    return scope.length === 1 || (isGroupComparison && scope.length > 1)
      ? scope
      : undefined;
  }

  /** Rank source-valid memories using semantic, keyword, entity, and bounded recency signals; cite evidence and uncertainty. */
  async recall(
    owner: string,
    question: string,
    limit = 8,
    repositoryIds?: string[],
    context?: string,
    separateRequests = true,
    projectScope?: ProjectScope[],
    parentTraceRequestId?: number,
  ): Promise<RecallResponse> {
    if (
      !question.trim() ||
      !isSearchText(question, 2000) ||
      (context !== undefined && !isSearchText(context.trim(), 350)) ||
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
    const requests = separateRequests ? splitGroundedRequests(q) : [q];
    const started = this.trace && performance.now();
    const requestId = this.trace && ++this.traceSequence;
    const trace = (
      stage: RecallTraceEvent["stage"],
      captureIds: string[],
      counts?: RecallTraceEvent["counts"],
    ) => {
      if (started !== undefined && requestId !== undefined)
        this.trace?.({
          stage,
          requestId,
          parentRequestId: parentTraceRequestId,
          elapsedMs: performance.now() - started,
          captureIds: [...new Set(captureIds)],
          counts,
        });
    };
    const traceAnswer = (
      evidence: MemoryEvidence[],
      parts: NonNullable<RecallResponse["parts"]>,
    ) => {
      if (!this.trace) return;
      const supported = parts.filter((part) => part.supported);
      trace(
        supported.length ? "answer" : "abstention",
        supported.flatMap(({ citations }) =>
          citations.flatMap((index) => evidence[index - 1]?.captureId ?? []),
        ),
        { supportedParts: supported.length, totalParts: parts.length },
      );
    };
    if (this.trace) trace("interpretation", [], { requests: requests.length });
    if (separateRequests && requests.length === 1 && needsAntecedent(q)) {
      const scope = await this.resolveAntecedent(
        owner,
        q,
        priorQuestion,
        repositoryIds,
      );
      if (!scope) {
        if (this.trace) trace("abstention", [], { unresolvedContext: 1 });
        return this.clarification();
      }
      const response = await this.recall(
        owner,
        scopedQuestion(q, scope),
        limit,
        repositoryIds,
        context,
        false,
        scope,
        requestId,
      );
      traceAnswer(response.evidence, response.parts ?? []);
      return response;
    }
    if (requests.length > 1) {
      const evidence: MemoryEvidence[] = [];
      const direct = new Map<
        string,
        NonNullable<RecallResponse["directPassages"]>[number]
      >();
      const links = new Map<string, MemoryConnection>();
      const observedLinks: MemoryConnection[] = [];
      const uncertainties = new Set<string>();
      const parts: NonNullable<RecallResponse["parts"]> = [];
      let missingEvidence = requests.length > 4;
      let inheritedScope: ProjectScope[] | undefined;
      for (const [index, request] of requests.slice(0, 4).entries()) {
        const anaphoric = needsAntecedent(request);
        const elliptical = /^(?:why|when|where|who|how|what)$/iu.test(request);
        const earlier =
          index > 0 && (anaphoric || elliptical)
            ? requests[index - 1]
            : undefined;
        const scope = anaphoric
          ? await this.resolveAntecedent(
              owner,
              request,
              earlier ?? priorQuestion,
              repositoryIds,
              inheritedScope,
            )
          : undefined;
        inheritedScope = scope;
        const prior =
          earlier === undefined ? context : [...earlier].slice(0, 350).join("");
        const available = Math.max(
          1,
          limit -
            evidence.length -
            Math.max(0, Math.min(requests.length, 4) - index - 1),
        );
        const result =
          anaphoric && !scope
            ? this.clarification()
            : await this.recall(
                owner,
                scope ? scopedQuestion(request, scope) : request,
                available,
                repositoryIds,
                prior,
                false,
                scope,
                requestId,
              );
        const references = result.evidence.map((item) => {
          const existing = evidence.findIndex(({ id }) => id === item.id);
          return existing >= 0
            ? existing + 1
            : evidence.length < limit
              ? evidence.push(item)
              : 0;
        });
        for (const passage of result.directPassages ?? [])
          direct.set(
            `${passage.captureId}:${passage.noteVersion}:${passage.spanStart}:${passage.correctionId ?? ""}`,
            passage,
          );
        for (const link of result.relationships) {
          links.set(link.id, link);
          observedLinks.push(link);
        }
        for (const warning of result.uncertainties) uncertainties.add(warning);
        const separate = result.parts?.length
          ? result.parts
          : [
              {
                text: result.answer,
                citations: [],
                supported: false,
                kind: "unknown" as const,
              },
            ];
        missingEvidence ||=
          result.missingEvidence || separate.some((part) => !part.supported);
        for (const [partIndex, part] of separate.entries()) {
          if (part.citations.some((citation) => !references[citation - 1])) {
            missingEvidence = true;
            parts.push({
              text: `${request}\nThe source limit left this request partially supported.`,
              citations: [],
              supported: false,
              kind: "unknown",
            });
            continue;
          }
          const citations = part.citations.flatMap((citation) =>
            references[citation - 1] ? [references[citation - 1]!] : [],
          );
          // Renumber only our own markers immediately following a validated
          // source quotation. Bracketed numbers inside notes remain intact.
          const text = part.text.replace(
            /\[(\d+)\](?=\n|$)/gu,
            (marker, number: string, offset: number) => {
              const old = Number(number);
              const quote = result.evidence[old - 1]?.quote;
              return references[old - 1] &&
                part.citations.includes(old) &&
                quote &&
                part.text.slice(0, offset).endsWith(`“${quote}” `)
                ? `[${references[old - 1]}]`
                : marker;
            },
          );
          parts.push({
            ...part,
            text: partIndex === 0 ? `${request}\n${text}` : text,
            citations,
          });
        }
      }
      if (requests.length > 4)
        parts.push({
          text: "Only the first four requests were evaluated. The remaining requests are unanswered.",
          citations: [],
          supported: false,
          kind: "unknown",
        });
      // Check the previously observed evidence and owner decisions together.
      // A later facet can wait on an embedding while the earlier sources change.
      const validation = await this.pool.connect();
      let valid: boolean;
      let eligibleDirect: { id: string; note_version: number }[] = [];
      try {
        await validation.query(
          "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY",
        );
        const { rows: reviewed } = await validation.query<{
          id: string;
          review_version: string;
        }>(
          `SELECT m.id, coalesce((SELECT max(r.version) FROM memory_reviews r
             WHERE r.owner_id=m.owner_id AND r.memory_id=m.id),0) AS review_version
           FROM memories m ${sourceJoin} WHERE m.owner_id=$1
           AND m.id=ANY($2::uuid[]) AND ${eligibleSql} AND ${notRejectedSql}
           AND coalesce(j.note_version,0)=c.note_version`,
          [owner, evidence.map(({ id }) => id)],
        );
        const versions = new Map(
          reviewed.map(({ id, review_version }) => [
            id,
            Number(review_version),
          ]),
        );
        valid = evidence.every(
          ({ id, reviewVersion }) => versions.get(id) === reviewVersion,
        );
        if (valid && observedLinks.length) {
          const current = new Map(
            (await this.connections(validation, owner, evidence)).map(
              (link) => [link.id, JSON.stringify(link)],
            ),
          );
          valid = observedLinks.every(
            (link) =>
              !versions.has(link.fromMemoryId) ||
              !versions.has(link.toMemoryId) ||
              current.get(link.id) === JSON.stringify(link),
          );
        }
        if (valid && direct.size) {
          eligibleDirect = (
            await validation.query<{ id: string; note_version: number }>(
              "SELECT id,note_version FROM captures WHERE owner_id=$1 AND id=ANY($2::uuid[])",
              [owner, [...direct.values()].map((passage) => passage.captureId)],
            )
          ).rows;
        }
      } finally {
        try {
          await validation.query("ROLLBACK");
        } finally {
          validation.release();
        }
      }
      if (!valid) {
        if (this.trace)
          trace("abstention", [], { ownerEvidenceInvalidated: 1 });
        return {
          mode: this.model?.mode ?? "disabled",
          evidence: [],
          relationships: [],
          uncertainties: ["Supporting evidence changed during retrieval."],
          answer:
            "A supporting note or owner decision changed during retrieval. Ask again for the current evidence.",
          missingEvidence: true,
        };
      }
      traceAnswer(evidence, parts);
      const activeDirect = new Set(
        eligibleDirect.map((note) => `${note.id}:${note.note_version}`),
      );
      return {
        mode: this.model?.mode ?? "disabled",
        answer: parts.map(({ text }) => text).join("\n"),
        evidence,
        directPassages: [...direct.values()]
          .filter((item) =>
            activeDirect.has(`${item.captureId}:${item.noteVersion}`),
          )
          .slice(0, limit),
        relationships: [...links.values()].filter(
          (link) =>
            evidence.some(({ id }) => id === link.fromMemoryId) &&
            evidence.some(({ id }) => id === link.toMemoryId),
        ),
        uncertainties: [...uncertainties],
        parts,
        missingEvidence,
      };
    }
    const hasSources = await this.pool.query(
      `SELECT 1 FROM memories m JOIN captures c ON c.owner_id=m.owner_id AND c.id=m.capture_id WHERE m.owner_id=$1 AND ${eligibleSql} AND ${notRejectedSql} AND ($2::text[] IS NULL OR EXISTS(SELECT 1 FROM github_versions gv WHERE gv.owner_id=m.owner_id AND gv.capture_id=m.capture_id AND gv.repository_id=ANY($2))) LIMIT 1`,
      [owner, repositoryIds ?? null],
    );
    const intent = recallEvidenceIntent(q);
    if (!hasSources.rowCount && !intent.givenName) {
      const directPassages = repositoryIds
        ? []
        : await readDirectPassages(this.pool, owner, q, limit);
      if (this.trace) {
        trace(
          "direct_retrieval",
          directPassages.map(({ captureId }) => captureId),
        );
        trace("abstention", [], { noEligibleMemories: 1 });
      }
      return {
        mode: this.model?.mode ?? "disabled",
        answer:
          "I could not find supporting memory evidence for that question.",
        evidence: [],
        directPassages,
        relationships: [],
        uncertainties: [],
        missingEvidence: true,
      };
    }
    // Intent words ("decide", "why") steer the decision filter and rationale check below; matching them as
    // keywords would let a generic verb alone pull in an unrelated decision. Keep them only when nothing else
    // remains, so "What have I decided?" still lists decisions.
    // Calendar years and numeric literals are weak OR terms: they let unrelated
    // records about the same year fill otherwise unsupported questions.
    const lexicalQuestion = q.replace(/\b\d+\b/g, " ");
    const questionWords = lexicalQuestion.match(/[\p{L}\p{N}]+/gu) ?? [];
    const contentWords = [
      ...questionWords.filter((w) => !intentWord.test(w)),
      ...intent.keywords,
    ];
    const contextQuery = (
      priorQuestion.replace(/\b\d+\b/g, " ").match(/[\p{L}\p{N}]+/gu) ?? []
    )
      .filter((w) => !intentWord.test(w))
      .join(" OR ");
    const keywordQuery = /^why\s*\??$/i.test(q)
      ? contextQuery
      : (contentWords.length ? contentWords : questionWords).join(" OR ");
    const identifiers = recallIdentifiers(
      recallTerms(q).length ? q : priorQuestion || q,
    );
    const pairedRelation = parseRelationRequest(
      recallTerms(q).length ? q : priorQuestion || q,
    );
    let vector: string | null = null;
    // Embedding of the current question alone: the only semantic evidence that may admit a candidate
    // when the question has searchable terms of its own (the combined vector only re-ranks).
    let ownVector: string | null = null;
    let semanticUnavailable = false;
    if (this.model && hasSources.rowCount) {
      try {
        const embedded = await this.model.embed(
          owner,
          priorQuestion ? [`${priorQuestion} ${q}`, q] : [q],
          "query",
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
      } catch {
        // Neither a provider failure nor an exhausted model budget may turn usable
        // keyword/entity evidence into an error: answer without semantic matching
        // and say so (captures still defer processing to the next budget period).
        semanticUnavailable = true;
      }
    }
    if (this.trace)
      trace("embedding", [], {
        queryVectorsAvailable: vector === null ? 0 : priorQuestion ? 2 : 1,
        semanticUnavailable: Number(semanticUnavailable),
        identifiers: identifiers.length,
      });
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
      const facets = decomposeRecallQuestion(q).slice(1);
      const facetQueries = facets
        .map((facet) => recallTerms(facet).join(" OR "))
        .filter(Boolean);
      const questionStems = new Set(recallTerms(q).map(recallStem));
      for (const label of ["delay", "prerequisite", "custodian", "expiry"]) {
        const synonyms = recallAliases[label]!;
        const tokens = synonyms.filter((term) => !term.includes(" "));
        if (tokens.some((term) => questionStems.has(recallStem(term)))) {
          facetQueries.push(tokens.join(" OR "));
        }
      }
      const expandGraph =
        pairedRelation !== undefined && pairedRelation.scope !== "independence";
      const ownSemanticColumn = priorQuestion ? "semantic_own" : "semantic";
      const seedGraph =
        expandGraph ||
        /\b(?:relate|related|relationship|connect(?:ed|ion)?|overlap|intersect|prerequisite|depend(?:s|ency)?|blocked|before|after)\b/iu.test(
          q,
        );
      const shortlisted = expandGraph
        ? `SELECT id,bool_or(graph_neighbor) AS graph_neighbor FROM (
            SELECT id,false AS graph_neighbor FROM channel_seeds
            UNION ALL SELECT id,true AS graph_neighbor FROM graph_seed
          ) sources GROUP BY id`
        : `SELECT id,false AS graph_neighbor FROM (
            SELECT id FROM channel_seeds UNION SELECT id FROM graph_seed
          ) sources`;
      const rows = (
        await client.query(
          `WITH scope AS MATERIALIZED (
             SELECT m.id,m.search_vector,m.entities,
                    ts_rank_cd(m.search_vector,websearch_to_tsquery('english',$2)) AS keyword,
                    ts_rank_cd(m.search_vector,websearch_to_tsquery('english',$7)) AS context_keyword,
                    NOT (numnode(websearch_to_tsquery('english',$2))>0) AS no_own_terms,
                    (e.memory_id IS NULL) AS no_embedding,
                    CASE WHEN cardinality($11::text[])>0 AND EXISTS (
                           SELECT 1 FROM unnest($11::text[]) AS identifier
                           WHERE strpos(lower(normalize(m.text,NFKC)),identifier)>0
                         )
                         THEN ${identifierTokensSql("m.text")} && $11::text[]
                         ELSE false END AS exact_identifier,
                    CASE WHEN $3::text IS NOT NULL AND e.embedding IS NOT NULL
                         THEN 1-(e.embedding <=> $3::vector) ELSE 0 END AS semantic,
                    CASE WHEN $8::text IS NOT NULL AND e.embedding IS NOT NULL
                         THEN 1-(e.embedding <=> $8::vector) ELSE 0 END AS semantic_own
             FROM memories m ${sourceJoin}
             LEFT JOIN memory_embeddings e
               ON (e.owner_id,e.memory_id,e.model,e.dimensions)=(m.owner_id,m.id,$4,$5)
             WHERE m.owner_id=$1 AND ${eligibleSql} AND ${notRejectedSql}
               AND ($6::text[] IS NULL OR EXISTS(SELECT 1 FROM github_versions gv
                    WHERE gv.owner_id=m.owner_id AND gv.capture_id=m.capture_id AND gv.repository_id=ANY($6)))
           ), existing_seed AS (
             SELECT id FROM scope
             ORDER BY keyword + CASE WHEN no_own_terms
               THEN greatest(semantic,${ownSemanticColumn})+0.2*context_keyword ELSE ${ownSemanticColumn} END DESC,id
             LIMIT 200
           ), facet_seed AS (
             SELECT candidate.id FROM unnest($9::text[]) facet(query)
             CROSS JOIN LATERAL (
               SELECT scope.id FROM scope
               WHERE scope.search_vector @@ websearch_to_tsquery('english',facet.query)
               ORDER BY ts_rank_cd(scope.search_vector,websearch_to_tsquery('english',facet.query)) DESC,scope.id
               LIMIT 24
             ) candidate
           ), channel_seeds AS (
             SELECT id FROM existing_seed
             UNION SELECT id FROM facet_seed
             UNION (SELECT id FROM scope WHERE exact_identifier ORDER BY keyword DESC,id LIMIT 64)
             UNION (SELECT id FROM scope WHERE ${ownSemanticColumn}>=0.55 ORDER BY ${ownSemanticColumn} DESC,id LIMIT 60)
             UNION (SELECT id FROM scope WHERE EXISTS (
               SELECT 1 FROM unnest(scope.entities) entity(label)
               WHERE length(entity.label)>=3 AND lower(entity.label)=ANY($10::text[])
             ) ORDER BY keyword DESC,id LIMIT 48)
           ), ${expandGraph ? "graph_first AS MATERIALIZED" : "graph_seed AS"} (
             ${
               seedGraph
                 ? `SELECT connected.id FROM (SELECT id FROM existing_seed LIMIT 8) seed
             CROSS JOIN LATERAL (
               SELECT CASE WHEN edge.from_memory_id=seed.id THEN edge.to_memory_id
                           ELSE edge.from_memory_id END AS id
               FROM memory_connection_projection edge
               WHERE edge.owner_id=$1 AND edge.grounded AND edge.status<>'rejected'
                 AND (edge.from_memory_id=seed.id OR edge.to_memory_id=seed.id)
               ORDER BY (edge.status='accepted') DESC,edge.confidence DESC,edge.id
               LIMIT 3
             ) connected`
                 : "SELECT id FROM scope WHERE false"
             }
           )
           ${
             expandGraph
               ? `, graph_seed AS (
             SELECT id FROM graph_first
             UNION
             SELECT connected.id FROM (
               SELECT DISTINCT id FROM graph_first
             ) seed
             CROSS JOIN LATERAL (
               SELECT CASE WHEN edge.from_memory_id=seed.id THEN edge.to_memory_id
                           ELSE edge.from_memory_id END AS id
               FROM memory_connection_projection edge
               WHERE edge.owner_id=$1 AND edge.grounded AND edge.status<>'rejected'
                 AND (edge.provenance='explicit' OR edge.status='accepted')
                 AND (edge.from_memory_id=seed.id OR edge.to_memory_id=seed.id)
               ORDER BY (edge.status='accepted') DESC,edge.confidence DESC,edge.id
               LIMIT 2
             ) connected
           )`
               : ""
           }
           SELECT ${sourceFields},s.keyword,s.context_keyword,s.no_own_terms,
                  s.no_embedding,s.semantic,s.${ownSemanticColumn} AS semantic_own,candidate.graph_neighbor
           FROM (${shortlisted}) candidate
           JOIN scope s ON s.id=candidate.id
           JOIN memories m ON m.id=s.id AND m.owner_id=$1 ${sourceJoin}`,
          [
            owner,
            keywordQuery,
            vector,
            this.model?.embeddingModel ?? "",
            this.model?.dimensions ?? 0,
            repositoryIds ?? null,
            contextQuery,
            priorQuestion ? ownVector : null,
            facetQueries,
            [...new Set(recallTerms(q))],
            identifiers,
          ],
        )
      ).rows;
      if (this.trace)
        trace(
          "shortlist",
          rows.map((row) => row.capture_id),
          { passages: rows.length },
        );
      const candidates: MemoryEvidence[] = [];
      const identifiersById = new Map<string, string[]>();
      const ownSimilarityById = new Map<string, number>();
      // Memories with no embedding row for the API's current model and dimensions.
      const noEmbedding = new Set<string>();
      const entityQuestion = recallTerms(q).length ? q : priorQuestion || q;
      const words = new Set(
        entityQuestion.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [],
      );
      const readable: Array<{ row: any; m: MemoryEvidence }> = [];
      const precedingSourceById = new Map<string, string>();
      for (const row of rows) {
        const m = await evidence(row);
        if (m && m.reviewState !== "rejected") {
          readable.push({ row, m });
          if (
            m.spanStart > 0 &&
            /\b(?:when|date|time|day|year)\b/iu.test(entityQuestion)
          ) {
            const source =
              m.sourceKind === "correction"
                ? row.correction_text
                : row.original_text;
            precedingSourceById.set(
              m.id,
              Array.from(source as string)
                .slice(Math.max(0, m.spanStart - 500), m.spanStart)
                .join(""),
            );
          }
        }
      }
      // Extraction may call one thing "Atlas" in one note and "Atlas pilot" in another. Matching therefore
      // reads a memory under every name that fits it; the stored entities are returned unchanged.
      const knownNames = new Set(
        readable.flatMap(({ m }) =>
          m.entities.map((x) => x.trim().toLowerCase()),
        ),
      );
      const shortNames = new Map<string, string>();
      for (const { m } of readable)
        for (const x of m.entities) {
          const base = shortName(x, knownNames);
          if (base) shortNames.set(x, base);
        }
      const namesById = new Map<string, string[]>();
      const aliasOf = declaredAliases(readable.map(({ m }) => m));
      for (const { m } of readable) {
        const names = new Set(m.entities);
        for (const x of m.entities) {
          if (shortNames.has(x)) names.add(shortNames.get(x)!);
          const alias = aliasOf(x);
          if (alias) names.add(alias);
        }
        const own = new Set([...names].map((x) => x.toLowerCase()));
        const text = new Set(
          recallTerms(`${m.quote} ${m.subject} ${m.predicate}`).map(recallStem),
        );
        // The reverse needs the rest of the longer name in the memory's own words.
        for (const [longer, base] of shortNames)
          if (
            own.has(base.toLowerCase()) &&
            recallTerms(longer.slice(base.length)).every((word) =>
              text.has(recallStem(word)),
            )
          )
            names.add(longer);
        namesById.set(m.id, [...names]);
      }
      const namesOf = (m: MemoryEvidence) => namesById.get(m.id) ?? m.entities;
      for (const { row, m } of readable) {
        const literalIds = identifiers.length ? recallIdentifiers(m.quote) : [];
        const exact = identifiers.filter((id) => literalIds.includes(id));
        if (exact.length) identifiersById.set(m.id, exact);
        const entity = namesOf(m).some((x) =>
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
        ownSimilarityById.set(m.id, semanticOwn);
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
            (exact.length ? 1 : 0) +
            0.05 * contextKeyword +
            recency) *
          confidenceFactor;
        if (
          exact.length > 0 ||
          keyword > 0 ||
          entity > 0 ||
          semanticOwn >= 0.55 ||
          (row.no_own_terms === true &&
            (contextKeyword > 0 || semantic >= 0.55))
        )
          candidates.push(m);
      }
      const lexicalRanking = readable
        .filter(({ row }) => Number(row.keyword) > 0)
        .sort(
          (a, b) =>
            Number(b.row.keyword) - Number(a.row.keyword) ||
            a.m.id.localeCompare(b.m.id),
        )
        .map(({ m }) => m.id);
      const denseRanking = ownVector ? semanticRecallRanking(readable) : [];
      if (this.trace) {
        trace(
          "validation",
          readable.map(({ m }) => m.captureId),
          { passages: readable.length },
        );
        const captureByMemory = new Map(
          readable.map(({ m }) => [m.id, m.captureId]),
        );
        trace(
          "lexical",
          lexicalRanking.map((id) => captureByMemory.get(id)!),
        );
        trace(
          "semantic",
          denseRanking.map((id) => captureByMemory.get(id)!),
        );
      }
      const fusedRanks = reciprocalRankFusion([
        lexicalRanking,
        denseRanking,
        ...facets.map((facet) => {
          const terms = new Set(recallTerms(facet).map(recallStem));
          return [...readable]
            .filter(({ m }) =>
              recallTerms(`${m.quote} ${m.subject} ${m.predicate}`).some(
                (term) => terms.has(recallStem(term)),
              ),
            )
            .sort(
              (a, b) =>
                Number(b.row.keyword) - Number(a.row.keyword) ||
                a.m.id.localeCompare(b.m.id),
            )
            .map(({ m }) => m.id);
        }),
      ]);
      for (const candidate of candidates)
        candidate.score += (fusedRanks.get(candidate.id) ?? 0) * 0.1;
      candidates.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
      if (this.trace)
        trace(
          "ranking",
          candidates.map(({ captureId }) => captureId),
          { passages: candidates.length },
        );
      // Prefer the most specific explicitly named entity over a shorter shared name.
      const matchedEntityLength = (m: MemoryEvidence) =>
        Math.max(
          0,
          ...namesOf(m)
            .filter((x) =>
              x
                .toLowerCase()
                .split(/\s+/)
                .every((w) => words.has(w)),
            )
            .map((x) => x.split(/\s+/).length),
        );
      const specificity = Math.max(0, ...candidates.map(matchedEntityLength));
      const normalizeEntity = (value: string) =>
        recallTerms(value).map(recallStem).join(" ");
      const knownProjectIdentities = new Set(
        candidates
          .filter((memory) => memory.kind === "project")
          .map((memory) => normalizeEntity(memory.subject))
          .filter(Boolean),
      );
      const activeQuestion = recallTerms(q).length ? q : priorQuestion || q;
      const valueIntent = recallValueIntent(activeQuestion);
      const activeWords = recallTerms(activeQuestion);
      const queryEntities = new Set(
        candidates
          .flatMap((m) => namesOf(m))
          .filter((entity) => {
            const entityWords = recallTerms(entity);
            return (
              entityWords.length > 0 &&
              entityWords.every((w) => activeWords.includes(w))
            );
          }),
      );
      for (const project of projectScope ?? []) queryEntities.add(project.name);
      const normalizedEntities = [
        ...new Set([...queryEntities].map(normalizeEntity)),
      ].filter(Boolean);
      const namedProjectCount = normalizedEntities.filter(
        (name) =>
          !normalizedEntities.some(
            (other) =>
              other !== name && (" " + other + " ").includes(" " + name + " "),
          ),
      ).length;
      const entityTerms = new Set(
        [...queryEntities].flatMap((entity) => recallTerms(entity)),
      );
      for (const id of identifiers) {
        for (const term of recallTerms(id)) entityTerms.add(term);
      }
      const focusTerms = activeWords.filter(
        (word) =>
          !entityTerms.has(word) &&
          (!projectScope || word !== "s") &&
          (!identifiers.length ||
            !/^(?:record|reference|entry|item|issue|ticket|incident|tag|code|id)$/u.test(
              word,
            )),
      );
      const identifierLookup = asksForIdentifierRecord(
        activeQuestion,
        identifiers,
      );
      const identifierStatus =
        identifiers.length > 0 &&
        focusTerms.length > 0 &&
        focusTerms.every((term) =>
          /^(?:status|statuses|state|states|current|latest|previous|historical|original)$/u.test(
            term,
          ),
        );
      const historicalIdentifierStatus =
        /\b(?:previous|historical|original)\b/iu.test(activeQuestion);
      const statusClaimsByMemory = new Map<
        string,
        ReturnType<typeof identifierStatusClaims>
      >();
      const dateQuestion =
        /\b(?:when|date|what day|what time)\b/i.test(activeQuestion) ||
        /\b(?:what|which) year\b/iu.test(activeQuestion);
      const yearQuestion = /\b(?:what|which) year\b/iu.test(activeQuestion);
      const historicalDateQuestion =
        /\b(?:previous|historical|original|cancelled|canceled|withdrawn)\b/iu.test(
          activeQuestion,
        );
      const dateScopes = [...queryEntities].flatMap((entity) =>
        [entity, aliasOf(entity)].flatMap((alias) =>
          alias ? [scopeText(alias)] : [],
        ),
      );
      // "When is the Atlas review meeting?": the longer name is the topic, so nothing else need match.
      const dateOfNamedThing =
        dateQuestion &&
        [...queryEntities].some((entity) => shortNames.has(entity)) &&
        focusTerms.every((word) => dateWords.has(word));
      const broadEntityQuestion =
        !dateOfNamedThing &&
        queryEntities.size > 0 &&
        focusTerms.every((word) =>
          new Set([
            "know",
            "tell",
            "list",
            "show",
            "project",
            "projects",
            "work",
            "working",
            "remember",
            "fact",
            "facts",
          ]).has(word),
        );
      const decisionListQuestion =
        /\bwhat (?:have i decided|did i decide|decisions? have i made)\b|\blist (?:my )?decisions\b/i.test(
          activeQuestion,
        );
      const purposeTarget =
        activeQuestion.match(/^what does\s+(.+?)\s+do[?.!]*$/iu)?.[1] ??
        activeQuestion.match(
          /^what (?:is|was) (?:the )?(?:main )?(?:purpose|function|mission) of\s+(.+?)[?.!]*$/iu,
        )?.[1] ??
        activeQuestion.match(
          /^what (?:is|was)\s+(.+?)\s+used for[?.!]*$/iu,
        )?.[1];
      const purposeQuestion = Boolean(purposeTarget);
      const latestQuestion =
        /\b(?:latest|newest|most recent|currently|current)\b/i.test(
          activeQuestion,
        );
      const countQuestion = /\b(?:how many|count|number of)\b/i.test(
        activeQuestion,
      );
      const emailQuestion = /\bemail\b/i.test(activeQuestion);
      const contactQuestion =
        /\b(?:phone|telephone|cell number|mobile number|email address|phone number)\b/i.test(
          activeQuestion,
        );
      const urlQuestion = /\b(?:url|website|web address|homepage)\b/i.test(
        activeQuestion,
      );
      const relationQuestion =
        asksAboutResponsibilityOverlap(activeQuestion) ||
        /\b(?:relate|related|relationship|depend|depends|dependency|connected|responsibilities)\b/i.test(
          activeQuestion,
        );
      const whoRole = activeQuestion.match(
        /\bwho\s+(?:is|was|does|did|has|have|)?\s*(lead(?:s)?|supervise(?:s|d)?|maintain(?:s)?|own(?:s)?|create(?:d|s)?|design(?:ed|s)?|manage(?:s|d)?|build(?:s|t)?|run(?:s)?)\b/i,
      )?.[1];
      // Preserve explicit requested subjects even when no stored entity recognizes
      // their name. This bounds typed-slot lookup; it is not general coreference.
      const typedQuestion =
        contactQuestion ||
        emailQuestion ||
        urlQuestion ||
        dateQuestion ||
        countQuestion;
      const possessiveSubject = activeQuestion
        .match(/^(.+?)['’]s\b/i)?.[1]
        ?.replace(
          /^(?:(?:what|which|when|where|who|how|did|does|do|has|have|should|can|is|was|are|were|the|a|an|phone|telephone|email|address|number|date|time|url|website|homepage)\s+)+/i,
          "",
        );
      const explicitSubject = typedQuestion
        ? (possessiveSubject ??
          activeQuestion.match(/\b(?:of|for)\s+(.+?)[?!.]*$/i)?.[1])
        : undefined;
      const requestedSubjectWords =
        (explicitSubject ?? "")
          .replace(/^(?:the|a|an|my|our)\s+/i, "")
          .normalize("NFKC")
          .toLowerCase()
          .match(/[\p{L}\p{N}]+/gu) ?? [];
      const isDateQuote = (quote: string) =>
        /\b20\d{2}-\d{2}-\d{2}\b/.test(quote) ||
        /\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+\d{1,2}\b/i.test(
          quote,
        ) ||
        /\b(?:mon|tue|wed|thu|fri|sat|sun)(?:day)?[,]?\s+[a-z]+\s+\d{1,2}\b/i.test(
          quote,
        ) ||
        (yearQuestion && /\b(?:19|20)\d{2}\b/.test(quote));
      const isScheduleQuote = (quote: string) =>
        (/\b(?:mon(?:day)?|tues?(?:day)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)\b/i.test(
          quote,
        ) &&
          /\b(?:mornings?|afternoons?|evenings?|nights?|weekly|daily|every)\b/i.test(
            quote,
          )) ||
        /\b\d{1,2}:\d{2}\b/i.test(quote) ||
        /\b(?:today|tomorrow|yesterday|(?:this|next|last) (?:week|month|monday|tuesday|wednesday|thursday|friday|saturday|sunday))\b/iu.test(
          quote,
        );
      const isNumberQuote = (quote: string) =>
        /\d+/.test(quote) ||
        /\b(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty)\b/i.test(
          quote,
        );
      const termsIn = (value: string) =>
        new Set(recallTerms(value).map(recallStem));
      const termMatches = (term: string, sourceTerms: Set<string>) => {
        const stem = recallStem(term);
        if (sourceTerms.has(stem)) return true;
        for (const alias of recallAliasStems.get(stem) ?? []) {
          if (sourceTerms.has(alias)) return true;
        }
        return false;
      };
      const scopedTopic = projectScope
        ? focusTerms.filter(
            (term) =>
              !/^(?:about|can|could|has|have|had|assigned|please|do|did|does)$/u.test(
                term,
              ),
          )
        : [];
      const roleObjectTerms = recallTerms(intent.roleObject);
      const roleIdentities = (quote: string) =>
        intent.identitiesOf(quote, (clause) => {
          const clauseTerms = termsIn(clause);
          return roleObjectTerms.every((term) =>
            termMatches(term, clauseTerms),
          );
        });
      const termInClause = (term: string, clause: string) =>
        termMatches(term, termsIn(clause));
      const dateClauseInScope = (item: MemoryEvidence, clause: string) => {
        const secondaryDocument =
          /\b(?:checklist|manual|wiki|documentation|minutes|runbook|handbook|memo)\b/iu;
        if (
          secondaryDocument.test(clause) &&
          /\b(?:written|published|edited|revised|updated|drafted|circulated|created|printed)\b/iu.test(
            clause,
          ) &&
          !focusTerms.some((term) => secondaryDocument.test(term))
        )
          return false;
        if (!dateScopes.length) return true;
        const competitor = (text: string) =>
          item.entities.some((entity) => {
            const label = scopeText(entity);
            return (
              !dateScopes.some((name) => namesProject(label, name)) &&
              namesProject(text, label)
            );
          });
        if (dateScopes.some((name) => namesProject(clause, name))) {
          if (!competitor(clause)) return true;
          const normalized = scopeText(clause).replace(
            /^(?:(?:the|for|updated|revised|correction to) )+/u,
            "",
          );
          return dateScopes.some((name) => {
            const start = ` ${normalized} `.indexOf(` ${name} `);
            if (start < 0) return false;
            const before = normalized.slice(0, start).trim().split(" ");
            const after = normalized
              .slice(start + name.length)
              .trim()
              .replace(/^s /u, "")
              .split(" ");
            const verb = /^(?:the|a|an)$/u.test(before.at(-1) ?? "")
              ? before.at(-2)
              : before.at(-1);
            return focusTerms.some(
              (topic) =>
                !dateWords.has(topic) &&
                ((start === 0 &&
                  termInClause(topic, after[0] ?? "") &&
                  /^(?:is|was|will|with|starts|begins|ends|opens|closes|falls|scheduled|takes)$/u.test(
                    after[1] ?? "",
                  )) ||
                  termInClause(topic, verb ?? "")),
            );
          });
        }
        // A short continuation may omit a subject only when the immediately
        // preceding assertion names it as its subject.
        if (
          !/^(?:the |its )[^.;!?]{0,100}\b(?:date|time|schedule)\b/iu.test(
            clause,
          ) ||
          /\b(?:for|of)\s+[\p{Lu}]/u.test(clause)
        )
          return false;
        const position = item.quote.indexOf(clause);
        const preceding = (
          (precedingSourceById.get(item.id) ?? "") +
          item.quote.slice(0, Math.max(0, position))
        ).trim();
        const prior = preceding.match(/[^.!?;\n]+[.!?;]?$/u)?.[0]?.trim() ?? "";
        const normalized = scopeText(prior);
        return (
          !prior.endsWith("?") &&
          dateScopes.some(
            (name) =>
              normalized.startsWith(name + " ") ||
              normalized.startsWith("the " + name + " "),
          ) &&
          !competitor(prior) &&
          !competitor(clause)
        );
      };
      const directRelationMatch = (item: MemoryEvidence) =>
        pairedRelation !== undefined &&
        item.temporalState !== "superseded" &&
        matchRelationPassage(pairedRelation, item.quote).length > 0;
      const sourceSupports = (m: MemoryEvidence) => {
        if (identifiers.length && !identifiersById.has(m.id)) return false;
        if (pairedRelation) return directRelationMatch(m);
        if (identifierLookup) return true;
        if (
          projectScope &&
          !projectScope.some(({ label, anchorEnds }) => {
            if (scopeText(m.subject) !== label) return false;
            const clauses = projectClauses(m.quote);
            const previous = anchorEnds.get(evidenceRevision(m));
            // A separate pronoun-only quote needs an immediately preceding,
            // verified antecedent in the same revision. An intervening project
            // can change the referent even within a single capture.
            const adjacentReference =
              clauses.length === 1 &&
              needsAntecedent(clauses[0]!) &&
              (previous?.has(m.spanStart) || previous?.has(m.spanStart - 1));
            return clauses.some((clause) => {
              if (!namesProject(clause, label) && !adjacentReference)
                return false;
              if (scopedTopic.length === 0 || relationQuestion) return true;
              // A project can track someone else's facts. Match only an
              // attribute of this project, not a topic anywhere in its clause.
              const normalized = scopeText(clause);
              const anchor = adjacentReference
                ? scopeText(clause.match(reference)![0])
                : label;
              const start = (" " + normalized + " ").indexOf(
                " " + anchor + " ",
              );
              if (start < 0) return false;
              const before = normalized.slice(0, start).trim().split(" ");
              const after = normalized
                .slice(start + anchor.length)
                .trim()
                .split(" ");
              const matches = (word: string) =>
                scopedTopic.some((term) => termMatches(term, termsIn(word)));
              // A direct object can name the project in "Rae leads it".
              if (
                whoRole &&
                adjacentReference &&
                directRoleObject(anchor, after[0] ?? "") &&
                termMatches(whoRole, termsIn(before.at(-1) ?? ""))
              )
                return true;
              for (const word of after) {
                if (matches(word)) return true;
                if (
                  !/^(?:s|has|have|had|is|was|uses|needs|requires|a|an|the|its|their|no|approved|current|proposed|estimated|final|confirmed|assigned)$/u.test(
                    word,
                  )
                )
                  break;
              }
              return (
                /^(?:for|of|to)$/u.test(before.at(-1) ?? "") &&
                matches(before.at(-2) ?? "")
              );
            });
          })
        )
          return false;
        if (intent.filter && !intent.filter(m.quote)) return false;
        if (intent.givenName && !roleIdentities(m.quote).length) return false;
        const source = `${m.quote} ${m.subject} ${m.predicate} ${m.value}`;
        const sourceTerms = termsIn(source);
        const directTerms = focusTerms.filter((term) =>
          termMatches(term, sourceTerms),
        );
        const matchedEntities = [...queryEntities].filter((entity) =>
          recallTerms(entity).every((word) =>
            sourceTerms.has(recallStem(word)),
          ),
        );
        const hasEntity =
          projectScope !== undefined || matchedEntityLength(m) > 0;
        if (queryEntities.size > 0 && !hasEntity) return false;
        if (identifierStatus) {
          if (
            m.attribution !== "owner" ||
            (!historicalIdentifierStatus && m.temporalState !== "current")
          )
            return false;
          const claims = identifierStatusClaims(
            m.quote,
            identifiers,
            historicalIdentifierStatus,
          );
          if (claims.length) statusClaimsByMemory.set(m.id, claims);
          return claims.length > 0;
        }
        // A relevant role can be cited even when the note gives no consequence
        // of its failure. Keep that limitation explicit in the answer.
        if (intent.consequence) return hasEntity || queryEntities.size === 0;
        const localIdentityWords = new Set(
          `${m.subject} ${m.quote}`
            .normalize("NFKC")
            .toLowerCase()
            .match(/[\p{L}\p{N}]+/gu) ?? [],
        );
        if (requestedSubjectWords.some((word) => !localIdentityWords.has(word)))
          return false;
        if (contactQuestion) {
          const hasRequestedContact = emailQuestion
            ? /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i.test(m.quote)
            : /\b(?:phone|telephone|cell|mobile)\b/i.test(m.quote) &&
              (m.quote.match(/\d/g) ?? []).length >= 7;
          if (!hasRequestedContact) return false;
        }
        if (
          emailQuestion &&
          !/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i.test(m.quote)
        )
          return false;
        if (
          urlQuestion &&
          !/(?:https?:\/\/|www\.)\S+|\b[a-z0-9-]+\.(?:com|org|net|io|gov|edu)\b/i.test(
            m.quote,
          )
        )
          return false;
        if (
          dateQuestion &&
          !supportsDatedTopic(
            m.quote,
            focusTerms,
            termInClause,
            (clause) => isDateQuote(clause) || isScheduleQuote(clause),
            {
              assertScope: (clause) => dateClauseInScope(m, clause),
              allowWithdrawn: historicalDateQuestion,
            },
          )
        )
          return false;
        if (
          valueIntent &&
          !matchesValueClaim(
            valueIntent,
            m.quote,
            [...queryEntities],
            m.entities,
          )
        )
          return false;
        if (valueIntent?.kind === "actor") return true;
        if (countQuestion && !isNumberQuote(m.quote)) return false;
        if (countQuestion) {
          const genericCountTerms = new Set([
            "count",
            "many",
            "number",
            "book",
            "booked",
            "total",
            "how",
            "change",
            "changed",
            "changing",
            "revised",
          ]);
          const requestedNouns = focusTerms.filter(
            (term) => !genericCountTerms.has(recallStem(term)),
          );
          if (
            requestedNouns.length &&
            !requestedNouns.some((term) => termMatches(term, sourceTerms))
          )
            return false;
        }
        if (whoRole) {
          const roleStem = recallStem(whoRole);
          const roleAliases = Object.values(recallAliases).find((group) =>
            group.some((role) => recallStem(role) === roleStem),
          ) ?? [whoRole];
          const affirmative = (m.quote.match(/[^.!?;\n]+[.!?;]?/gu) ?? []).some(
            (clause) =>
              !clause.endsWith("?") &&
              !/\b(?:not|never|no longer|no one|unassigned|TBD|unknown|pending|tentative|undecided|vacant|to be|could|might|would|if|unless)\b/iu.test(
                clause,
              ) &&
              roleAliases.some((role) => termsIn(clause).has(recallStem(role))),
          );
          if (!affirmative) return false;
          // A role match is not an answer about an unknown requested subject.
          // Keep the subject words even when no stored entity recognizes them.
          if (queryEntities.size === 0) {
            const roleTerms = termsIn(roleAliases.join(" "));
            const requestedSubjectTerms = focusTerms.filter(
              (term) => !termMatches(term, roleTerms),
            );
            if (
              requestedSubjectTerms.some(
                (term) => !termMatches(term, sourceTerms),
              )
            )
              return false;
          }
          const projectPurposeSource =
            purposeQuestion &&
            m.kind === "project" &&
            /\b(?:project|service|system|tool|application|platform)\b/i.test(
              m.quote,
            );
          const localProjectIdentities = namesOf(m)
            .map(normalizeEntity)
            .filter((entity) => knownProjectIdentities.has(entity));
          const localProjectGroups: string[][] = [];
          for (const identity of localProjectIdentities) {
            const group = localProjectGroups.find((values) =>
              values.some(
                (value) => value.includes(identity) || identity.includes(value),
              ),
            );
            if (group) group.push(identity);
            else localProjectGroups.push([identity]);
          }
          const requestedProjectLinked =
            localProjectGroups.length === 1 &&
            [...queryEntities].some((entity) =>
              localProjectGroups[0]!.some(
                (identity) => identity === normalizeEntity(entity),
              ),
            );
          // An explicit subject-role-object clause already establishes the local
          // link; it must not depend on a separate "project" classification.
          // Keep all words here so negation/modality cannot disappear as stopwords.
          const roleClauseText = (value: string) =>
            (
              value
                .normalize("NFKC")
                .toLowerCase()
                .match(/[\p{L}\p{N}]+/gu) ?? []
            )
              .map(recallStem)
              .join(" ");
          const explicitRoleLinked =
            Boolean(m.subject.trim()) &&
            m.quote
              .split(/[.!?;]/)
              .some((clause) =>
                [...queryEntities].some((entity) =>
                  roleAliases.some(
                    (role) =>
                      roleClauseText(clause) ===
                      `${roleClauseText(m.subject)} ${roleClauseText(role)} ${roleClauseText(entity)}`,
                  ),
                ),
              );
          const personSubjectRoleFact =
            namesOf(m).some((entity) =>
              [...queryEntities].some(
                (requested) =>
                  normalizeEntity(entity) === normalizeEntity(requested),
              ),
            ) &&
            (requestedProjectLinked || explicitRoleLinked) &&
            roleAliases.some((role) => sourceTerms.has(recallStem(role)));
          const roleSubjectScoped =
            queryEntities.size === 0 ||
            [...queryEntities].some((entity) =>
              recallTerms(entity).every((word) =>
                termsIn(m.subject).has(recallStem(word)),
              ),
            ) ||
            personSubjectRoleFact ||
            supportsPossessiveRole(
              m.quote,
              [...queryEntities],
              whoRole,
              /\b(?:originally|formerly|previously|used to)\b/iu.test(
                activeQuestion,
              ),
            );
          if (!roleSubjectScoped) return false;
          if (
            !projectPurposeSource &&
            !roleAliases.some((role) => sourceTerms.has(recallStem(role)))
          )
            return false;
        }
        // Retrieve each requested project source independently. A factual
        // relationship is established by the grounded connection projection.
        if (relationQuestion && namedProjectCount > 2) {
          const quoted = termsIn(m.quote);
          return (
            matchedEntities.some((entity) =>
              recallTerms(entity).every((term) => quoted.has(recallStem(term))),
            ) &&
            (m.kind === "project" ||
              m.kind === "relationship" ||
              matchedEntities.some(
                (entity) =>
                  normalizeEntity(m.subject) === normalizeEntity(entity),
              ))
          );
        }
        if (relationQuestion) {
          const entityMentions = matchedEntities;
          const relationWords = [
            "relate",
            "related",
            "relationship",
            "depend",
            "depends",
            "dependent",
            "independent",
            "follows",
            "connect",
          ];
          if (
            queryEntities.size > 1 &&
            (entityMentions.length < 2 ||
              !relationWords.some((word) => sourceTerms.has(recallStem(word))))
          )
            return false;
          if (
            queryEntities.size > 1 &&
            !entityMentions.some((entity) =>
              m.subject.toLowerCase().includes(entity.toLowerCase()),
            )
          )
            return false;
        }
        if (broadEntityQuestion)
          return (
            hasEntity &&
            matchedEntities.some((entity) =>
              m.subject.toLowerCase().includes(entity.toLowerCase()),
            )
          );
        // The date guard above passed, and the specificity filter below keeps only the thing named.
        if (dateOfNamedThing) return hasEntity;
        if (identifiersById.has(m.id) && focusTerms.length === 0) return true;
        if (decisionListQuestion && m.kind === "decision") return true;
        if (
          purposeQuestion &&
          m.kind === "project" &&
          hasEntity &&
          /\b(?:project|service|system|tool|application|platform)\b/i.test(
            m.quote,
          )
        )
          return true;
        if (directTerms.length) {
          const meaningfulTerms = focusTerms.filter(
            (word) =>
              !new Set([
                "must",
                "should",
                "can",
                "could",
                "would",
                "may",
                "happen",
                "do",
                "does",
                "did",
                "since",
                "earlier",
                "previous",
                "previously",
                "originally",
                "historical",
              ]).has(word),
          );
          const typedSlotQuestion =
            contactQuestion ||
            emailQuestion ||
            urlQuestion ||
            dateQuestion ||
            countQuestion;
          const minimumSupport = typedSlotQuestion
            ? 1
            : meaningfulTerms.length >= 3
              ? 2
              : 1;
          if (
            /\b(?:what|which)\s+fields?\b/i.test(activeQuestion) &&
            !/\b(?:fields?|schema)\b/i.test(m.predicate) &&
            !/\b(?:include|preserve|retain|original text|timestamps?|identifiers?)\b/i.test(
              m.quote,
            )
          )
            return false;
          if (
            /\b(?:must happen|what happens|before)\b/i.test(activeQuestion) &&
            !/\b(?:before|prior to|prerequisite|requirement)\b/i.test(m.quote)
          )
            return false;
          if (
            /\b(?:must happen|what happens)\b/i.test(activeQuestion) &&
            !/\b(?:prepare|complete|receive|obtain|consent|confirm|review|approve|submit|create|perform|finish)\b/i.test(
              m.quote,
            )
          )
            return false;
          // A weak lexical overlap must not suppress an otherwise supported
          // semantic paraphrase. The typed/facet rejection guards above still apply.
          if (directTerms.length >= minimumSupport) return true;
        }
        // A semantic paraphrase needs both a strong own-question match and a
        // matching interpretation type/entity; entity overlap alone never admits it.
        const preferenceParaphrase =
          (ownSimilarityById.get(m.id) ?? 0) >= 0.55 &&
          m.kind === "preference" &&
          /\b(?:favor|favour|prefer|preference|like|enjoy)\b/i.test(
            activeQuestion,
          );
        const focusedDecision =
          (ownSimilarityById.get(m.id) ?? 0) >= 0.65 &&
          hasEntity &&
          m.kind === "decision" &&
          /\b(?:database|storage|backend|search|retrieval)\b/i.test(
            activeQuestion,
          );
        return preferenceParaphrase || focusedDecision;
      };
      let relevant = candidates.filter(sourceSupports);
      if (this.trace)
        trace(
          "support_filter",
          relevant.map(({ captureId }) => captureId),
          { passages: relevant.length },
        );
      if (purposeQuestion && !whoRole) {
        const requestedPurpose = purposeTarget;
        const directDescriptions = relevant.filter(
          (item) =>
            item.kind === "project" &&
            (/\b(?:purpose|role|mission|function)\b/iu.test(item.predicate) ||
              (requestedPurpose &&
                ["a", "an", "the"].some((article) =>
                  scopeText(item.quote).startsWith(
                    scopeText(requestedPurpose) + " is " + article + " ",
                  ),
                ))) &&
            /\b(?:project|system|service|tool|platform|application)\b/iu.test(
              item.quote,
            ) &&
            (requestedPurpose
              ? scopeText(item.subject) === scopeText(requestedPurpose)
              : [...queryEntities].some(
                  (entity) =>
                    normalizeEntity(item.subject) === normalizeEntity(entity),
                )),
        );
        if (directDescriptions.length) relevant = directDescriptions;
      }
      const changeCandidates = relevant;
      if (!recallTerms(q).length && /^why\s*\??$/i.test(q))
        relevant = relevant.filter(
          (m) =>
            m.hasRationale ||
            /\b(?:because|so that|due to|in order to)\b/i.test(m.quote),
        );
      if (
        specificity > 1 &&
        !broadEntityQuestion &&
        !(relationQuestion && namedProjectCount > 2)
      )
        relevant = relevant.filter(
          (m) => matchedEntityLength(m) >= specificity,
        );
      if (
        /\b(decide|decided|decision|decisions)\b/i.test(q) &&
        relevant.some((m) => m.kind === "decision")
      )
        relevant = relevant.filter((m) => m.kind === "decision");
      const seenCaptures = new Set<string>();
      // A second owner-written identity can disprove uniqueness even when
      // extraction has not run or the display limit is one.
      const directCandidates =
        repositoryIds || projectScope
          ? []
          : await readDirectPassages(
              client,
              owner,
              q,
              intent.givenName ? 30 : limit,
            );
      if (this.trace)
        trace(
          "direct_retrieval",
          directCandidates.map(({ captureId }) => captureId),
        );
      const identities = new Set(
        [...relevant, ...directCandidates].flatMap((item) =>
          roleIdentities(item.quote),
        ),
      );
      const identityUnresolved = Boolean(
        intent.givenName && identities.size !== 1,
      );
      if (identityUnresolved) relevant = [];
      let selected =
        facets.length > 1 || (relationQuestion && namedProjectCount > 2)
          ? [
              ...relevant.filter((m) => {
                if (seenCaptures.has(m.captureId)) return false;
                seenCaptures.add(m.captureId);
                return true;
              }),
              ...relevant,
            ]
              .filter((m, index, ranked) => ranked.indexOf(m) === index)
              .slice(0, limit)
          : relevant.slice(0, limit);
      if (selected.length && selected.length < limit) {
        const prior = findPriorChangeEvidence({
          question: q,
          priorQuestion,
          entities: [...queryEntities],
          facetTerms: focusTerms,
          termInClause,
          rationale: selected,
          eligible: changeCandidates,
        });
        if (
          prior &&
          !selected.some(({ captureId }) => captureId === prior.captureId)
        )
          selected.push(prior);
      }
      const withdrawal =
        dateQuestion && !historicalDateQuestion
          ? candidates.find(
              (item) =>
                item.temporalState === "current" &&
                item.attribution === "owner" &&
                (!identifiers.length || identifiersById.has(item.id)) &&
                selected.every(
                  (source) => item.capturedAt >= source.capturedAt,
                ) &&
                withdrawsDatedTopic(
                  item.quote,
                  focusTerms,
                  termInClause,
                  (clause) => dateClauseInScope(item, clause),
                ),
            )
          : undefined;
      if (withdrawal) {
        selected = [
          withdrawal,
          ...selected.filter(({ id }) => id !== withdrawal.id),
        ].slice(0, limit);
      }
      const dateReplacement =
        dateQuestion && latestQuestion
          ? findExplicitDateReplacement({
              evidence: selected,
              entities: [...queryEntities],
              focusTerms,
              termInClause,
            })
          : undefined;
      const directRelation =
        pairedRelation && synthesizeDirectRelation(pairedRelation, selected);
      let path: ReturnType<typeof findRelationshipPath>;
      if (
        pairedRelation &&
        !selected.length &&
        pairedRelation.scope !== "independence"
      ) {
        const eligible = readable
          .map(({ m }) => m)
          .filter(
            ({ temporalState, attribution }) =>
              temporalState === "current" && attribution === "owner",
          )
          .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
        const left = eligible.filter((item) =>
          namesRelationshipEndpoint(item, pairedRelation.left),
        );
        const right = eligible.filter((item) =>
          namesRelationshipEndpoint(item, pairedRelation.right),
        );
        if (left.length && right.length) {
          const shortlist = [
            ...new Map(
              [
                ...left.slice(0, 8),
                ...right.slice(0, 8),
                ...readable
                  .filter(({ row }) => row.graph_neighbor)
                  .map(({ m }) => m),
                ...candidates.slice(0, 24),
              ].map((item) => [item.id, item]),
            ).values(),
          ].slice(0, 64);
          const links = await this.connections(client, owner, shortlist);
          path = findRelationshipPath(pairedRelation, shortlist, links, limit);
          if (path) selected = path.evidence;
        }
      }
      const identifierSourcesOnly =
        !selected.length &&
        identifiers.length > 0 &&
        !pairedRelation &&
        !identityUnresolved;
      if (identifierSourcesOnly) {
        const seen = new Set<string>();
        selected = candidates
          .filter((item) => {
            if (!identifiersById.has(item.id) || seen.has(item.captureId))
              return false;
            seen.add(item.captureId);
            return true;
          })
          .slice(0, limit);
      }
      const showRelations =
        !identifierSourcesOnly &&
        (Boolean(repositoryIds?.length) ||
          relationQuestion ||
          (queryEntities.size > 0 &&
            selected.some(({ quote }) =>
              /\b(?:update|follow[- ]?up|now expected|rescheduled|revised)\b/iu.test(
                quote,
              ),
            )) ||
          /\b(?:decide|decided|decision|changed|superseded|replaced|overlap)\b/iu.test(
            q,
          ));
      const selectedById = new Map(selected.map((item) => [item.id, item]));
      const relationships =
        path?.links ??
        (showRelations && selected.length > 1
          ? (await this.connections(client, owner, selected)).filter((edge) => {
              if (supportsRecallLink(edge, selectedById)) return true;
              const from = selectedById.get(edge.fromMemoryId);
              const to = selectedById.get(edge.toMemoryId);
              if (
                (edge.type === "potential_conflict" ||
                  edge.type === "potential_supersedes") &&
                edge.status !== "rejected" &&
                from?.github &&
                from.github.repositoryId === to?.github?.repositoryId
              )
                return true;
              if (
                edge.type !== "potential_supersedes" ||
                edge.status === "rejected" ||
                directRelation ||
                dateReplacement
              )
                return false;
              return Boolean(
                from &&
                to &&
                from.subject === to.subject &&
                from.predicate === to.predicate &&
                [from, to].some(
                  (item) =>
                    item.temporalState === "historical" &&
                    /\b(?:originally|previously|earlier)\b/iu.test(item.quote),
                ) &&
                [from, to].some(
                  (item) =>
                    item.temporalState === "current" &&
                    /\b(?:changed|instead|revised|replaced)\b/iu.test(
                      item.quote,
                    ),
                ),
              );
            })
          : []);
      if (this.trace) {
        trace(
          "relationship_traversal",
          relationships.flatMap(({ evidence }) =>
            evidence.map(({ captureId }) => captureId),
          ),
          {
            attempted: Number(Boolean(pairedRelation || showRelations)),
            returned: relationships.length,
          },
        );
        trace(
          "evidence_selection",
          selected.map(({ captureId }) => captureId),
          {
            passages: selected.length,
            unresolvedIdentity: Number(identityUnresolved),
            sourceLeadsOnly: Number(identifierSourcesOnly),
          },
        );
        trace(
          "temporal_resolution",
          selected
            .filter(({ temporalState }) => temporalState === "historical")
            .map(({ captureId }) => captureId),
          {
            historicalPassages: selected.filter(
              ({ temporalState }) => temporalState === "historical",
            ).length,
          },
        );
      }
      const citedCaptures = new Set(selected.map((memory) => memory.captureId));
      const directPassages = directCandidates
        .filter(
          (passage) =>
            !citedCaptures.has(passage.captureId) &&
            (intent.givenName
              ? roleIdentities(passage.quote).length > 0
              : !intent.filter || intent.filter(passage.quote)),
        )
        .slice(0, limit);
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
            set.add(shortNames.get(entity) ?? entity);
            firstNames.set(first, set);
          }
        }
      if ([...firstNames.values()].some((s) => s.size > 1))
        uncertainties.push(
          "The name may refer to different people or entities; inspect the sources.",
        );
      const ordered = [...selected].sort((a, b) => {
        const byTime =
          a.capturedAt.localeCompare(b.capturedAt) || a.id.localeCompare(b.id);
        if (!latestQuestion) return byTime;
        if (dateReplacement?.replacement === a.id) return -1;
        if (dateReplacement?.replacement === b.id) return 1;
        const temporalOrder = {
          current: 0,
          uncertain: 1,
          historical: 2,
          superseded: 3,
        };
        return (
          temporalOrder[a.temporalState] - temporalOrder[b.temporalState] ||
          -byTime
        );
      });
      if (
        latestQuestion &&
        ordered.length > 1 &&
        !dateReplacement &&
        !withdrawal
      )
        uncertainties.push(
          "Current interpretations are listed before historical or user-marked superseded sources; capture time alone does not establish supersession.",
        );
      let answer = ordered.length
        ? ordered
            .map(
              (m) =>
                `${m.github ? `Repository document (${m.github.repository}, ${m.claimStatus ?? "uncertain"})` : withdrawal?.id === m.id ? "Schedule withdrawal" : withdrawal ? "Other dated source" : dateReplacement?.replacement === m.id ? "Explicit date replacement" : dateReplacement?.superseded === m.id ? "Explicitly replaced schedule" : m.attribution === "uncertain" ? "Uncertain attribution source" : m.attribution === "third_party" ? "Third-party statement" : m.temporalState === "historical" ? "Historical source" : m.temporalState === "superseded" ? "User-marked superseded source" : "Owner source"}: “${m.quote}” [${selected.indexOf(m) + 1}]`,
            )
            .join("\n")
        : "I could not find supporting memory evidence for that question.";
      if (identifierSourcesOnly && selected.length)
        answer +=
          "\nI found the reference in these notes. The passages leave the requested detail unresolved.";
      const verificationMissing =
        (selected.some((m) => m.github) ||
          (selected.length === 0 && Boolean(repositoryIds?.length))) &&
        /\b(verify|verified|verification|prove|proven|actually|deployed|implemented|implementation)\b/i.test(
          q,
        );
      if (verificationMissing)
        answer += selected.some((m) => m.github)
          ? "\nThese repository documents are not independently verified; I cannot verify implementation from these sources."
          : "\nI cannot verify implementation without supporting, independently verified evidence.";
      const rationaleMissing =
        /\bwhy\b/i.test(q) &&
        !selected.some(
          (m) =>
            m.hasRationale ||
            /\b(because|so that|due to|in order to)\b/i.test(m.quote),
        );
      const confirmationQuestion =
        /\b(?:confirmed|final|actual|verified|settled)\b/i.test(q);
      const confirmationFacet = focusTerms.filter(
        (term) => !/^(?:confirmed|final|actual|verified|settled)$/.test(term),
      );
      const hasAffirmativeConfirmation = selected.some(
        (m) =>
          m.attribution === "owner" &&
          m.temporalState === "current" &&
          m.quote.split(/[.!?;]+/).some((clause) => {
            if (!/\b(?:confirmed|final|verified|settled)\b/i.test(clause))
              return false;
            // A report, an estimate, or a future/negated confirmation is not
            // affirmative confirmation of the requested value.
            if (
              /\b(?:unconfirmed|unverified|unresolved|estimate|estimated|tentative|proposed|pending|discrepancy)\b/i.test(
                clause,
              ) ||
              /\b(?:not|never|no|cannot|can't|isn't|wasn't|hasn't|haven't|hadn't|will|would|could|may|might|should|must|if|unless|once)\b[^.!?;]*\b(?:confirmed|final|verified|settled)\b/i.test(
                clause,
              )
            )
              return false;
            const clauseTerms = termsIn(clause);
            return confirmationFacet.every((term) =>
              termMatches(term, clauseTerms),
            );
          }),
      );
      const confirmationMissing =
        confirmationQuestion &&
        selected.length > 0 &&
        !hasAffirmativeConfirmation;
      if (confirmationMissing) {
        uncertainties.push(
          "The matching sources do not provide a current owner confirmation of the requested value.",
        );
        answer += "\nThe available sources do not establish a confirmed value.";
      }
      if (rationaleMissing)
        answer +=
          "\nThe available sources do not state why; I cannot supply a rationale.";
      if (personalEvidenceMissing)
        answer +=
          "\nThese sources cannot establish that as your own personal information.";
      const consequence = intent.consequence;
      const consequenceMissing =
        consequence !== undefined &&
        !selected.some((item) => consequence(item.quote));
      const missingConsequence = intent.outcome
        ? `The available passages do not establish what would happen if verification ${intent.outcome}.`
        : "The available passages do not establish the consequence of that condition.";
      if (identityUnresolved)
        answer = `I could not identify which ${intent.givenName} you mean for this role. Can you give a full name or another identifying detail?`;
      const synthesisBlocked =
        rationaleMissing ||
        confirmationMissing ||
        personalEvidenceMissing ||
        consequenceMissing ||
        identityUnresolved ||
        verificationMissing ||
        /\b(?:original|historical|as of|previous|superseded|changed|latest|current|when)\b/i.test(
          q,
        );
      const asksAboutConnections =
        asksAboutResponsibilityOverlap(q) ||
        /\b(?:relate|related|relationship|connect|connected|connection|compare|comparison)\b/i.test(
          q,
        );
      const compoundQuestion =
        (asksAboutConnections &&
          (namedProjectCount > 2 ||
            relationships.some((edge) => edge.grounded))) ||
        /\b(?:but|while|whereas|versus)\b/i.test(q) ||
        q.split("?").filter((part) => part.trim()).length > 1;
      const synthesized =
        (verificationMissing || personalEvidenceMissing || confirmationMissing
          ? undefined
          : (directRelation ?? path?.synthesis)) ??
        (!synthesisBlocked && compoundQuestion
          ? synthesizeGroundedAnswer(q, selected, relationships)
          : undefined);
      if (synthesized?.partial)
        uncertainties.push(
          "Some parts of the question have no supporting passage in the retrieved notes.",
        );
      const parts: NonNullable<RecallResponse["parts"]> =
        synthesized?.facets.map((part) => ({
          ...part,
          kind: part.supported ? ("evidence" as const) : ("unknown" as const),
        })) ?? [
          {
            text: answer,
            citations: selected.flatMap((item, index) =>
              answer.includes(`“${item.quote}” [${index + 1}]`)
                ? [index + 1]
                : [],
            ),
            supported: selected.length > 0 && !identifierSourcesOnly,
            kind:
              selected.length && !identifierSourcesOnly
                ? ("evidence" as const)
                : ("unknown" as const),
          },
        ];
      if (consequenceMissing) {
        parts.push({
          text: missingConsequence,
          citations: [],
          supported: false,
          kind: "unknown",
        });
        answer += `\n${missingConsequence}`;
      }
      const uncoveredIdentifiers = identifiers.filter(
        (id) =>
          !selected.some((item) =>
            identifierStatus
              ? statusClaimsByMemory
                  .get(item.id)
                  ?.some(({ identifier }) => identifier === id)
              : identifiersById.get(item.id)?.includes(id),
          ),
      );
      if (selected.length && uncoveredIdentifiers.length) {
        const unknown = `I could not find supporting evidence for ${uncoveredIdentifiers.join(", ")}.`;
        parts.push({
          text: unknown,
          citations: [],
          supported: false,
          kind: "unknown",
        });
        answer += `\n${unknown}`;
      }
      if (withdrawal) {
        const unknown =
          "The notes record a withdrawal. They leave the current date unresolved.";
        parts.push({
          text: unknown,
          citations: [],
          supported: false,
          kind: "unknown",
        });
        answer += `\n${unknown}`;
      }
      const disputedStatuses = identifierStatus
        ? identifiers.filter((identifier) => {
            const states = new Set(
              [...statusClaimsByMemory.values()].flatMap((claims) =>
                claims
                  .filter((claim) => claim.identifier === identifier)
                  .map((claim) => claim.state),
              ),
            );
            return states.size > 1;
          })
        : [];
      if (disputedStatuses.length) {
        const unknown = `The eligible notes give different statuses for ${disputedStatuses.join(", ")}. The requested status remains unresolved.`;
        parts.push({
          text: unknown,
          citations: [],
          supported: false,
          kind: "unknown",
        });
        answer += `\n${unknown}`;
      }
      await client.query("COMMIT");
      traceAnswer(selected, parts);
      return {
        mode: this.model?.mode ?? "disabled",
        answer: synthesized ? parts.map(({ text }) => text).join("\n") : answer,
        parts,
        evidence: selected,
        directPassages,
        relationships,
        uncertainties,
        missingEvidence:
          !selected.length ||
          identifierSourcesOnly ||
          uncoveredIdentifiers.length > 0 ||
          disputedStatuses.length > 0 ||
          Boolean(withdrawal) ||
          (relationQuestion &&
            namedProjectCount > 2 &&
            !relationships.some((edge) => edge.grounded)) ||
          rationaleMissing ||
          confirmationMissing ||
          personalEvidenceMissing ||
          verificationMissing ||
          consequenceMissing ||
          Boolean(synthesized?.partial),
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
    return withReadDeadline(
      this.pool,
      async (client) => {
        if (
          !(
            await client.query(
              "SELECT 1 FROM captures WHERE owner_id=$1 AND id=$2",
              [owner, captureId],
            )
          ).rowCount
        ) {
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
            `SELECT ${sourceFields} FROM memories m ${sourceJoin} WHERE m.owner_id=$1 AND ${eligibleSql} AND ${notRejectedSql} AND m.id IN (SELECT to_memory_id FROM memory_connection_projection WHERE owner_id=$1 AND from_memory_id=ANY($2::uuid[]) UNION SELECT from_memory_id FROM memory_connection_projection WHERE owner_id=$1 AND to_memory_id=ANY($2::uuid[])) ORDER BY m.created_at DESC,m.id LIMIT 60`,
            [owner, current.map((m) => m.id)],
          )
        ).rows;
        const related: MemoryEvidence[] = [];
        for (const row of relatedRows) {
          const m = await evidence(row);
          if (m && m.reviewState !== "rejected") related.push(m);
        }
        // The detail view is where a rejection is made and undone, so it still lists rejected links.
        const relationships = await this.connections(
          client,
          owner,
          [...current.filter((m) => m.reviewState !== "rejected"), ...related],
          true,
          current.map((m) => m.id),
        );
        const jobs = (
          await client.query(
            "SELECT * FROM processing_jobs j WHERE j.owner_id=$1 AND j.capture_id=$2 AND j.note_version=(SELECT c.note_version FROM captures c WHERE c.owner_id=$1 AND c.id=$2) ORDER BY j.source_revision DESC,j.generation DESC LIMIT 30",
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
          ...(r.status === "failed" && !r.finished_at
            ? { retrying: true }
            : {}),
        }));
        const {
          rows: [unindexed],
        } = await client.query<{ attempts: number }>(
          `${unindexedNotesSql} AND a.capture_id=$2 ORDER BY a.attempts DESC LIMIT 1`,
          [owner, captureId],
        );
        const reviews = (
          await client.query(
            "SELECT * FROM memory_reviews WHERE owner_id=$1 AND memory_id=ANY($2::uuid[]) ORDER BY created_at DESC LIMIT 30",
            [owner, [...current, ...history].map((m) => m.id)],
          )
        ).rows.map(reviewRow);
        return {
          mode: this.model?.mode ?? "disabled",
          jobs,
          ...(unindexed
            ? {
                // Zero attempts records a usage pause, not a failure of the note.
                answerIndex: unindexed.attempts
                  ? ("retrying" as const)
                  : ("paused" as const),
              }
            : {}),
          current: current.slice(0, 30),
          history: history.slice(0, 30),
          relationships,
          reviews,
        };
      },
      this.readDeadline,
    );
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
  /**
   * Record the owner's decision on one suggested connection. Setting a state is
   * naturally retry-safe. A rejected link stays stored (and exported) so the
   * decision can be undone, but recall and Explore no longer show it. Only the
   * status changes: rationale, endpoints and both sources are untouched.
   */
  async reviewConnection(
    owner: string,
    connectionId: string,
    decision: MemoryConnection["status"],
  ): Promise<Pick<MemoryConnection, "id" | "status"> | null> {
    if (!["suggested", "accepted", "rejected"].includes(decision))
      throw new Error("invalid_review_input");
    const row = (
      await this.pool.query(
        "UPDATE memory_relationships SET status=$3 WHERE owner_id=$1 AND id=$2 RETURNING id,status",
        [owner, connectionId, decision],
      )
    ).rows[0];
    return row ? { id: row.id, status: row.status } : null;
  }
}
