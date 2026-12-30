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
  answer: string;
  citations: PassageAnswerCitation[];
  uncertainties?: string[];
  abstentionReason?: string;
}

/** One source sentence of an evidence record item. */
export interface EvidenceLine {
  text: string;
  /** Exact source whitespace after the preceding eligible line. */
  gap?: string;
  /** Whitespace before the first or after the last sentence of this source. */
  leading?: string;
  trailing?: string;
  /** A transcript continuation whose speaker label is outside the selected text. */
  speaker?: string;
  /** The preceding selected text is from a non-adjacent source span. */
  separated?: boolean;
  /** Set when the line comes from the owner's correction or a temporal review. */
  label?: "owner correction" | "marked outdated by owner";
  /** In an edited note, the day these words were first saved. */
  day?: string;
  /** Instead, for words changed in place: when first written and when changed. Their day is unknown. */
  changed?: [first: string, changed: string];
}
/** What the answer is written from: one item per note, numbered, each of two parts oldest first. */
export interface EvidenceRecord {
  question: string;
  context?: string;
  /** Present for budgeted, chronological evidence. Selected counts include unavailable candidates. */
  delivery?: {
    selected: number;
    omitted: number;
    partial: number;
    unavailable: number;
  };
  items: Array<{
    /** What the model cites. */
    n: number;
    /** Stays on the server: the model is never sent it. */
    noteId?: string;
    savedAt: string;
    /** The calendar day in the owner's time zone. Without it relative words are not resolved. */
    savedDay?: string;
    /** The day the note was written, when its text was changed on a later day. */
    writtenDay?: string;
    source?: "notebook" | "GitHub" | "ChatGPT" | "Claude" | "Gemini";
    omittedLines?: number;
    /** Listed compactly under "OTHER NOTES" rather than under "MOST LIKELY". */
    other?: boolean;
    passage: EvidenceLine[];
  }>;
}
export interface ModelCallOptions {
  /** Aborting it must abort the provider request. */
  signal?: AbortSignal;
}
export interface ImagineInput {
  question: string;
  context?: string;
}
export interface GatherInput {
  question: string;
  context?: string;
  /** A clipped line of each of the closest notes. */
  found: string[];
  /** A clipped line of each further candidate, best match first. */
  notes: Array<{ day: string; text: string }>;
  /** What a note holding the answer could say: imagined notes, or the terms still missing. */
  hint?: string[];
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
  /** Present with note answers: short notes that could have held the answer. Unvalidated model JSON. */
  imagineNotes?(
    owner: string,
    input: ImagineInput,
    options?: ModelCallOptions,
  ): Promise<{ output: unknown; usage: ModelUsage }>;
  /** Present with note answers: names listed notes worth reading. Returns unvalidated model JSON. */
  gatherNotes?(
    owner: string,
    input: GatherInput,
    options?: ModelCallOptions,
  ): Promise<{ output: unknown; usage: ModelUsage }>;
  /** How many `gatherNotes` calls may run at once. */
  readonly gatherConcurrency?: number;
  answerFromNotes?(
    owner: string,
    record: EvidenceRecord,
    /** `reasoning: false` is the retry after a cut-off or unreadable reply. */
    options?: ModelCallOptions & {
      reasoning?: boolean;
      intelligentReading?: boolean;
    },
  ): Promise<{ output: unknown; usage: ModelUsage }>;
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
  /** Set when the owner marked the quoted statement outdated. */
  markedOutdated?: boolean;
  /** When the quoted revision or correction was saved. */
  savedAt?: string;
  /** Set when the note is an imported GitHub document. */
  github?: boolean;
}
export type AnswerDisposition =
  "answered" | "partial" | "unknown" | "clarify" | "conflict";
/** Why the reader should not take a sentence of a written answer as it stands. */
export type AnswerWarning = "uncited" | "corrected" | "rejected" | "outdated";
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
    /** Names, numbers, dates and identifiers the sentence states that no cited note holds. */
    unverified?: string[];
    warnings?: AnswerWarning[];
  }>;
  /** "notes" when the answer was written from current original notes. */
  answerSource?: "notes";
  /** "changed": the notes kept changing while it was being answered. */
  disposition?: AnswerDisposition | "changed";
  evidence: MemoryEvidence[];
  directPassages?: DirectRecallPassage[];
  relationships: MemoryConnection[];
  uncertainties: string[];
  missingEvidence: boolean;
  /** Set when matching passages replace a written answer because the model could not be reached. */
  fallback?: "unavailable";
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
  /** Present and true only when questions are answered from notes. */
  noteAnswers?: boolean;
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
