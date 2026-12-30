import type { NoteRelationshipType } from "./note-relationships";

export interface GithubEvidence {
  repositoryId: string;
  repository: string;
  path: string;
  documentType: string;
  versionId: string;
  commitSha: string;
  url: string;
  importedAt: string;
  contentHash: string;
}
export type ClaimStatus = "proposed" | "reported_implemented" | "uncertain";
/** Shared PR #4 contracts. Source offsets are Unicode code points, [start,end). */
export type MemoryKind =
  | "fact"
  | "preference"
  | "person"
  | "project"
  | "decision"
  | "goal"
  | "commitment"
  | "event"
  | "relationship";
export type ModelMode = "disabled" | "fixture" | "remote";
export interface ProcessingSource {
  captureId: string;
  organizeNote?: boolean;
  github?: GithubEvidence;
  capturedAt: string;
  originalText: string;
  correction: null | {
    id: string;
    version: number;
    text: string;
    createdAt: string;
  };
}
export interface CandidateInput {
  kind: MemoryKind;
  source: "capture" | "correction";
  start: number;
  end: number;
  subject: string;
  predicate: string;
  value: string;
  entities: string[];
  temporal: "current" | "historical" | "uncertain";
  attribution: "owner" | "third_party" | "uncertain";
  confidence: number;
  durable: boolean;
  /** Model-classified: the quoted span itself states a reason. Absent means false. */
  rationale?: boolean;
  claimStatus?: ClaimStatus;
}
export interface ModelUsage {
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens?: number;
  cacheWriteTokens?: number;
  reasoningTokens?: number;
  embeddingTokens: number;
  costMicrousd: number | null;
}
export interface ExtractResult {
  candidates: CandidateInput[];
  organization?: unknown;
  usage: ModelUsage;
}
export interface EmbedResult {
  vectors: number[][];
  usage: ModelUsage;
}
export interface ConnectionAdjudicationInput {
  objective: string;
  left: string;
  right: string;
}
export interface ConnectionAdjudication {
  classification: "unsupported" | "speculative" | "inferred";
  type:
    | "complementary_responsibilities"
    | "dependency"
    | "independent_verification";
  direction: "undirected" | "left_to_right" | "right_to_left";
  objective: string;
  leftEvidence: string;
  rightEvidence: string;
}
/** Whether an embedded text is a question or stored writing; some models need to be told. */
export type EmbedRole = "query" | "document";

export interface PassageNoteInput {
  index: number;
  capturedAt: string;
  dayOfWeek: string;
  noteVersion: number;
  text: string;
  correction?: string | null;
}

export interface SearchExpansionInput {
  question: string;
  context?: string;
  hop1Notes: PassageNoteInput[];
}

export interface SearchExpansionOutput {
  needsMore: boolean;
  queries: string[];
}

export interface PassageAnswerInput {
  question: string;
  context?: string;
  notes: PassageNoteInput[];
}

export interface PassageAnswerCitation {
  noteIndex: number;
  quote: string;
}

export interface PassageAnswerOutput {
  answerable: boolean;
  reasoning?: string;
  answer: string;
  citations: PassageAnswerCitation[];
  uncertainties?: string[];
  abstentionReason?: string;
}

/** Calls require a verified owner. Implementations enforce persistent usage budgets. */
export interface OwnerModel {
  readonly mode: "fixture" | "remote";
  readonly model: string;
  readonly embeddingModel: string;
  readonly dimensions: number;
  readonly version: string;
  /** Explicit compatible predecessor job versions; never inferred by string ordering. */
  readonly compatibleVersions?: readonly string[];
  extract(owner: string, source: ProcessingSource): Promise<ExtractResult>;
  embed(
    owner: string,
    texts: string[],
    role?: EmbedRole,
    options?: { signal?: AbortSignal },
  ): Promise<EmbedResult>;
  adjudicateConnection?(
    owner: string,
    input: ConnectionAdjudicationInput,
  ): Promise<{
    assessment: unknown;
    usage: ModelUsage;
  }>;
  expandSearch?(
    owner: string,
    input: SearchExpansionInput,
    options?: { signal?: AbortSignal },
  ): Promise<{
    result: SearchExpansionOutput;
    usage: ModelUsage;
  }>;
  answerPassages?(
    owner: string,
    input: PassageAnswerInput,
    options?: { signal?: AbortSignal },
  ): Promise<{
    result: PassageAnswerOutput;
    usage: ModelUsage;
  }>;
}
export interface MemoryEvidence {
  github?: GithubEvidence;
  claimStatus?: ClaimStatus;
  id: string;
  captureId: string;
  sourceKind: "capture" | "correction";
  noteVersion?: number;
  correctionId: string | null;
  quote: string;
  spanStart: number;
  spanEnd: number;
  sourceSha256: string;
  text: string;
  kind: MemoryKind;
  confidence: number;
  attribution: "owner" | "third_party" | "uncertain";
  /** Model-classified, unverified: the quote states a reason. Legacy memories read false. */
  hasRationale: boolean;
  /** Latest persisted review version, independent of bounded review history. */
  reviewVersion: number;
  /** Origin of the latest accepted/rejected review, or null if there is none. */
  reviewOrigin: "owner" | "carried" | null;
  reviewState: "unreviewed" | "accepted" | "rejected" | "corrected";
  temporalState: "current" | "historical" | "uncertain" | "superseded";
  model: string;
  processingVersion: string;
  extractedAt: string;
  capturedAt: string;
  entities: string[];
  subject: string;
  predicate: string;
  value: string;
  score: number;
  relevance: {
    semantic: number;
    keyword: number;
    entity: number;
    recency: number;
  };
}
export type ConnectionType =
  | NoteRelationshipType
  | "related"
  | "potential_conflict"
  | "potential_supersedes";
export interface MemoryConnection {
  id: string;
  fromMemoryId: string;
  toMemoryId: string;
  type: ConnectionType;
  rationale: string;
  confidence: number;
  status: "suggested" | "accepted" | "rejected";
  grounded?: true;
  direction?: "undirected" | "from_to";
  provenance?: "explicit" | "inferred";
  evidence: Array<{
    memoryId: string;
    captureId: string;
    quote: string;
    noteVersion?: number;
    spanStart?: number;
    spanEnd?: number;
  }>;
}
export interface DirectRecallPassage {
  captureId: string;
  noteVersion: number;
  capturedAt: string;
  quote: string;
  spanStart: number;
  spanEnd: number;
  /** Set when the quote is from the owner's correction; the offsets then index that correction's text. */
  correctionId?: string;
  /** Set when the note is an imported GitHub document. */
  github?: boolean;
}
export interface RecallResponse {
  mode: ModelMode;
  answer: string;
  /** Extractive answer segments. Citation indexes are one-based positions in `evidence`. */
  parts?: Array<{
    text: string;
    citations: number[];
    supported: boolean;
    kind: "evidence" | "unknown";
  }>;
  evidence: MemoryEvidence[];
  directPassages?: DirectRecallPassage[];
  relationships: MemoryConnection[];
  uncertainties: string[];
  missingEvidence: boolean;
}
export interface MemoryReview {
  id: string;
  memoryId: string;
  version: number;
  decision: "accepted" | "rejected" | "active" | "superseded";
  /** 'owner' for a direct review; 'carried' for a decision copied by reprocessing. */
  origin: "owner" | "carried";
  createdAt: string;
}
export interface ReviewInput {
  decision: MemoryReview["decision"];
  expectedVersion: number;
  idempotencyKey: string;
}
export interface ProcessingStatus {
  id: string;
  status: "pending" | "running" | "failed" | "completed";
  attempts: number;
  processorVersion: string;
  sourceRevision: number;
  generation: number;
  errorCode: string | null;
}
/** Owner-scoped, content-free processing queue numbers. */
export interface QueueHealth {
  /** Captures whose newest request is pending or retryable. */
  waiting: number;
  oldestWaitingSeconds: number;
  /** Captures whose newest request ended terminally and are marked failed. */
  failed: number;
  /** Captures whose newest request failed on the daily model usage limit. */
  quotaFailed: number;
}
/** Response of GET /api/intelligence/status; queue is null if it could not be read. */
export interface IntelligenceStatus {
  mode: ModelMode;
  processingEnabled: boolean;
  semanticRecall: boolean;
  queue: QueueHealth | null;
  /** Processing version this API stamps on new captures; null when processing is disabled. */
  processingVersion: string | null;
}
export interface CaptureIntelligence {
  mode: ModelMode;
  jobs: ProcessingStatus[];
  current: MemoryEvidence[];
  history: MemoryEvidence[];
  relationships: MemoryConnection[];
  reviews: MemoryReview[];
}
