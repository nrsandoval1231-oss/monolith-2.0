import { z } from "zod";

export type NoteRelationshipType =
  | "shared_project"
  | "shared_entity"
  | "temporal_follow_up"
  | "dependency"
  | "delegation"
  | "independent_verification"
  | "complementary_responsibilities"
  | "supporting_evidence"
  | "contradiction"
  | "supersession"
  | "conceptual_similarity";
export type NoteRelationshipStatus = "suggested" | "accepted" | "rejected";

export interface NoteRelationshipPassage {
  captureId: string;
  noteVersion: number;
  capturedAt: string;
  quote: string;
  /** Unicode code point offsets in the exact owner-written revision. */
  spanStart: number;
  spanEnd: number;
}

export interface NoteRelationshipReview {
  id: string;
  status: NoteRelationshipStatus;
  version: number;
  canUndo: boolean;
}

export interface NoteRelationship extends NoteRelationshipReview {
  type: NoteRelationshipType;
  rationale: string;
  confidence: number;
  basis: string;
  direction?: "undirected" | "from_to";
  provenance?: "explicit" | "inferred";
  from: NoteRelationshipPassage;
  to: NoteRelationshipPassage;
}

export interface NoteRelationshipList {
  noteVersion: number;
  relationships: NoteRelationship[];
}

/** Current, eligible rejections. The cursor is a stable relationship ID. */
export interface RejectedNoteRelationshipPage extends NoteRelationshipList {
  nextCursor: string | null;
}

export interface ContextualSuggestion {
  relationship: NoteRelationship;
  relatedTitle: string;
}

export interface ContextualRecall {
  noteVersion: number;
  state: "ready" | "pending" | "silent";
  contextKey: string | null;
  suggestions: ContextualSuggestion[];
  /** Present for pending jobs scheduled to be eligible in the future. */
  retryAfterMs?: number;
}

const version = z.number().int().min(0).max(2147483646);
export const noteRelationshipReviewSchema = z.strictObject({
  decision: z.enum(["confirm", "reject", "undo"]),
  noteVersion: version,
  version,
  basis: z.string().regex(/^[0-9a-f]{64}$/),
  operationId: z.uuid(),
});
export type NoteRelationshipReviewInput = z.infer<
  typeof noteRelationshipReviewSchema
>;
