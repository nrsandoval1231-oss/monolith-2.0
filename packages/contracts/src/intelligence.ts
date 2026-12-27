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
/** One numbered source sentence. Numbers are unique across the whole request. */
export interface NoteAnswerLine {
  n: number;
  text: string;
  /** Set when the line comes from the owner's correction or a temporal review. */
  label?: "owner correction" | "marked outdated by owner";
  /** In an edited note, the day these words were first saved. */
  day?: string;
  /** Instead, for words changed in place: when first written and when changed. Their day is unknown. */
  changed?: [first: string, changed: string];
}
/** Current owner-authored notes, oldest first, that an answer may rely on. */
export interface NoteAnswerInput {
  question: string;
  context?: string;
  notes: Array<{
    savedAt: string;
    /** The calendar day in the owner's time zone. Without it relative words are not resolved. */
    savedDay?: string;
    /** The day the note was written, when its text was changed on a later day. */
    writtenDay?: string;
    lines: NoteAnswerLine[];
  }>;
}
/** One claim of a written answer, with the notes it is checked against, oldest first. */
export interface ClaimCheckInput {
  notes: Array<{
    savedDay: string;
    writtenDay?: string;
    lines: Array<
      Omit<NoteAnswerLine, "n" | "day" | "changed"> & { mark?: string }
    >;
  }>;
  claim: string;
  calc: string;
  /** The server already recomputed the arithmetic. */
  verified?: boolean;
}
export interface PairCheckInput {
  left: string;
  right: string;
}
/** Body of POST /api/recall. */
export interface RecallRequest {
  question: string;
  context?: string;
  repositoryIds?: string[];
  /** The owner's IANA time zone, used to read relative words in notes. Never stored or logged. */
  timeZone?: string;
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
export interface ModelCallOptions {
  /** Aborting it must abort the provider request. */
  signal?: AbortSignal;
}
export interface SearchPlanInput {
  question: string;
  context?: string;
  /** The best notes found so far, oldest first. */
  notes: Array<{ savedAt: string; writtenDay?: string; text: string }>;
}
export interface NoteScanInput {
  question: string;
  context?: string;
  /** A clipped line of each of the best notes already read. */
  read: string[];
  /** A clipped line of each note further down the question's ranking, best match first. */
  notes: Array<{ day: string; text: string }>;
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
  /** How long one call may take when configured; callers bound their own wait by it. */
  readonly timeoutMs?: number;
  extract(
    owner: string,
    source: ProcessingSource,
    options?: ModelCallOptions,
  ): Promise<ExtractResult>;
  /** Present for a local runtime: labels chosen from the note's words. Returns unvalidated output. */
  organize?(
    owner: string,
    source: ProcessingSource,
    options?: ModelCallOptions,
  ): Promise<{ organization: unknown; usage: ModelUsage }>;
  embed(
    owner: string,
    texts: string[],
    role?: EmbedRole,
    options?: ModelCallOptions,
  ): Promise<EmbedResult>;
  /** Present with note answers: suggests follow-up searches. Returns unvalidated model JSON. */
  planSearch?(
    owner: string,
    input: SearchPlanInput,
    options?: ModelCallOptions,
  ): Promise<{ output: unknown; usage: ModelUsage }>;
  /** Present with note answers: names notes worth reading far down the ranking. Returns unvalidated model JSON. */
  scanNotes?(
    owner: string,
    input: NoteScanInput,
    options?: ModelCallOptions,
  ): Promise<{ output: unknown; usage: ModelUsage }>;
  /** How many `scanNotes` calls may run at once. */
  readonly scanConcurrency?: number;
  /** Present with note answers: judges each retrieved note. Returns unvalidated model JSON. */
  selectNotes?(
    owner: string,
    input: SearchPlanInput,
    options?: ModelCallOptions,
  ): Promise<{ output: unknown; usage: ModelUsage }>;
  answerFromNotes?(
    owner: string,
    input: NoteAnswerInput,
    /** `reasoning: false` is the retry after a cut-off or unreadable reply. */
    options?: ModelCallOptions & { reasoning?: boolean },
  ): Promise<{ output: unknown; usage: ModelUsage }>;
  /** Present with note answers: the probability that the notes say the claim. No claim is released without it. */
  checkClaim?(
    owner: string,
    input: ClaimCheckInput,
    options?: ModelCallOptions,
  ): Promise<{ p: number; usage: ModelUsage }>;
  /** Present for a local runtime: the probability that two passages report on one matter. */
  checkPair?(
    owner: string,
    input: PairCheckInput,
    options?: ModelCallOptions,
  ): Promise<{ p: number; usage: ModelUsage }>;
  adjudicateConnection?(
    owner: string,
    input: ConnectionAdjudicationInput,
    options?: ModelCallOptions,
  ): Promise<{
    assessment: unknown;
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
  /** Set when the passage quotes the owner's correction instead of the note. */
  correctionId?: string;
  /** Set when the owner marked the quoted statement outdated. */
  markedOutdated?: boolean;
  /** When the quoted revision or correction was saved. */
  savedAt?: string;
  /** Set on a note's own passage when the owner has a correction for this version. */
  hasOwnerCorrection?: boolean;
}
export type AnswerDisposition =
  "answered" | "partial" | "unknown" | "clarify" | "conflict";
export interface RecallResponse {
  mode: ModelMode;
  answer: string;
  /** Extractive answer segments. Citation indexes are one-based positions in `evidence`. */
  parts?: Array<{
    text: string;
    citations: number[];
    supported: boolean;
    kind: "evidence" | "unknown" | "claim";
    /** For `claim` parts: one-based positions in `directPassages`. */
    passages?: number[];
  }>;
  /** "notes" when the answer was written from current original notes. */
  answerSource?: "notes";
  disposition?: AnswerDisposition;
  evidence: MemoryEvidence[];
  directPassages?: DirectRecallPassage[];
  relationships: MemoryConnection[];
  uncertainties: string[];
  missingEvidence: boolean;
  /**
   * Set when matching passages replace a written answer: the model could not be reached, or nothing it
   * wrote could be verified.
   */
  fallback?: "unavailable" | "unverified";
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
  /** Present on a failed attempt that will run again without the owner doing anything. */
  retrying?: boolean;
}
/** Which configured model usage limit stopped processing. */
export type ModelQuotaCap = "daily" | "monthly" | "total";
/** Owner-scoped, content-free processing queue numbers. */
export interface QueueHealth {
  /** Captures whose newest request is pending or retryable. */
  waiting: number;
  oldestWaitingSeconds: number;
  /** Captures whose newest request ended terminally and are marked failed. */
  failed: number;
  /** Captures whose newest request failed on a model usage limit. */
  quotaFailed: number;
  /** The longest-lasting limit among them; present when quotaFailed is not zero. */
  quotaCap?: ModelQuotaCap;
  /** Current notes that could not yet be prepared for answers; omitted when none. */
  answerIndexFailed?: number;
}
/** Response of GET /api/intelligence/status; queue is null if it could not be read. */
export interface IntelligenceStatus {
  mode: ModelMode;
  processingEnabled: boolean;
  semanticRecall: boolean;
  /** Recall writes answers from current original notes. */
  noteAnswers: boolean;
  queue: QueueHealth | null;
  /** Processing version this API stamps on new captures; null when processing is disabled. */
  processingVersion: string | null;
}
export interface CaptureIntelligence {
  mode: ModelMode;
  /** Set while this note is not ready for answers: a failure to retry, or a usage pause. */
  answerIndex?: "retrying" | "paused";
  jobs: ProcessingStatus[];
  current: MemoryEvidence[];
  history: MemoryEvidence[];
  relationships: MemoryConnection[];
  reviews: MemoryReview[];
}
