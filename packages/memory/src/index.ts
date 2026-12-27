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
  judgeNoteAnswer,
  noteAnswerMessage,
  NOTE_ANSWER_PROMPT,
  LOCAL_NOTE_ANSWER_SCHEMA,
  NOTE_ANSWER_SCHEMA,
} from "./note-answer";
export type { Sentence, JudgedNoteAnswer, Removed } from "./note-answer";
export {
  GATHER_PROMPT,
  gatherMessage,
  validateGathered,
  IMAGINE_PROMPT,
  validateImagined,
} from "./gather";
export { entitiesOf, shared, connected } from "./entities";
export { UNNAMED } from "./readable";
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
