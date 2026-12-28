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
export {
  validateCandidates,
  anchorCandidates,
  validateVectors,
  sourceHash,
  sourceText,
  sentences,
} from "./validation";
export type { Sentence } from "./validation";
export { configuration } from "./config";
export type { ModelEnv } from "./config";
export {
  classifyNoteRelationship,
  isRelationshipPassageEligible,
} from "./note-relationships";
export type {
  NoteRelationshipEvidence,
  RelationshipSupport,
} from "./note-relationships";
export {
  judgeNoteAnswer,
  noteAnswerMessage,
  itemText,
  noteAnswerPrompt,
  noteAnswerSchema,
  NOTE_ANSWER_PROMPT,
} from "./note-answer";
export type { JudgedClaim, JudgedNoteAnswer, JudgedQuote } from "./note-answer";
export {
  GATHER_PROMPT,
  gatherMessage,
  validateGathered,
  IMAGINE_PROMPT,
  validateImagined,
} from "./gather";
export { entitiesOf, shared, connected } from "./entities";
export { UNNAMED } from "./readable";
export { calendarNote, localDay, type CalendarNote } from "./calendar";
