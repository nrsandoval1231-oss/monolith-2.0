import type { Capture, Memory, ProcessingJob } from "@monolith/contracts";
/** Legacy processing contract; configured OwnerModel adapters implement extraction. */
export interface MemoryProcessor {
  readonly version: string;
  process(input: {
    ownerId: string;
    capture: Capture;
    job: ProcessingJob;
  }): Promise<Memory[]>;
}
/** A processor must verify source hashes/spans before persisting interpretations. */
export interface ProvenanceVerifier {
  verify(original: Capture, candidate: Memory): Promise<boolean>;
}
export const capabilities = {
  textCapture: true,
  keywordRetrieval: true,
  imageCapture: false,
  audioCapture: false,
  semanticRecall: true,
  extraction: true,
} as const;
export { createModel } from "./model";
export {
  fixtureModel,
  fixtureSources,
  fixtureVector,
  riversideSources,
} from "./fixtures";
export { validateOrganization } from "./organization";
export { mergeOrganization } from "./organization-choice";
export {
  validateCandidates,
  anchorCandidates,
  validateVectors,
  sourceHash,
  sourceText,
} from "./validation";
export {
  sentences,
  validateNoteAnswer,
  judgeNoteAnswer,
  noteAnswerMessage,
  searchPlanMessage,
  validateSearchPlan,
  SEARCH_PLAN_PROMPT,
  SEARCH_PLAN_SCHEMA,
  NOTE_SELECTION_PROMPT,
  noteSelectionMessage,
  noteSelectionSchema,
  validateNoteSelection,
  NOTE_ANSWER_PROMPT,
  NOTE_ANSWER_SCHEMA,
} from "./note-answer";
export {
  NOTE_SCAN_PROMPT,
  NOTE_SCAN_SCHEMA,
  noteScanMessage,
  validateNoteScan,
} from "./note-scan";
export type {
  Sentence,
  ValidatedNoteAnswer,
  JudgedClaim,
  JudgedNoteAnswer,
} from "./note-answer";
export {
  CLAIM_CHECK_PROMPT,
  claimCheckInput,
  claimCheckMessage,
  claimProbability,
} from "./claim-check";
export { configuration } from "./config";
export type { ModelEnv } from "./config";
export {
  classifyNoteRelationship,
  isRelationshipPassageEligible,
  needsPairCheck,
} from "./note-relationships";
export type {
  NoteRelationshipEvidence,
  RelationshipSupport,
} from "./note-relationships";
export { calendarNote, localDay, type CalendarNote } from "./calendar";
