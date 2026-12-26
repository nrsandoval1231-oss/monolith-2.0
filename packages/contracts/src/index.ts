import { z } from "zod";

/** PostgreSQL text accepts Unicode scalar values other than NUL. */
export function isSearchText(value: string, maxCodePoints: number): boolean {
  return (
    !/[\u0000\uD800-\uDFFF]/u.test(value) && [...value].length <= maxCodePoints
  );
}

export const createCaptureSchema = z.strictObject({
  originalText: z
    .string()
    .max(10000)
    .refine((text) => text.trim().length > 0),
  capturedAt: z.iso.datetime({ offset: true, precision: 3 }),
  idempotencyKey: z.uuid(),
});
export type CreateCapture = z.infer<typeof createCaptureSchema>;
export interface Capture {
  github?: import("./intelligence").GithubEvidence;
  id: string;
  type: "text";
  originalText: string;
  currentText?: string;
  title?: string;
  noteVersion?: number;
  updatedAt?: string;
  /** Set on keyword search results: the whole query appears as written. */
  exactMatch?: boolean;
  capturedAt: string;
  createdAt: string;
  source: "web" | "github";
  state: "stored" | "queued" | "processing" | "failed" | "ready";
}
export interface Session {
  id: string;
  mode: "development" | "access";
}
export interface CaptureList {
  captures: Capture[];
  retrieval: "basic-keyword";
  nextCursor: string | null;
}

// Offsets are Unicode code points, half-open [start,end), in the immutable source.
export interface Provenance {
  captureId: string;
  sourceSha256: string;
  span: { start: number; end: number };
  evidenceKind: "quotation" | "inference";
}
export interface Memory {
  id: string;
  ownerId: string;
  kind: "idea" | "decision" | "claim" | "entity";
  text: string;
  provenance: Provenance;
  confidence: number;
  model: string;
  promptVersion: string;
  version: number;
  reviewState: "unreviewed" | "accepted" | "rejected" | "corrected";
}
export interface Artifact {
  id: string;
  ownerId: string;
  captureId: string;
  objectKey: string;
  mediaType: string;
  byteSize: number;
  sha256: string;
}
export interface ProcessingJob {
  id: string;
  ownerId: string;
  captureId: string;
  processorVersion: string;
  status: "pending" | "running" | "failed" | "completed";
  attempts: number;
  errorCode: string | null;
}

export const correctionSchema = z.strictObject({
  text: z.string().max(10000),
  expectedVersion: z.number().int().min(0).max(2147483646),
  idempotencyKey: z.uuid(),
  /** When given, the correction is recorded only if the note is still at this version. */
  noteVersion: z.number().int().min(0).max(2147483646).optional(),
});
export type CorrectionInput = z.infer<typeof correctionSchema>;
export interface Correction {
  id: string;
  captureId: string;
  version: number;
  text: string;
  createdAt: string;
  author: "user";
  /** The note version it was made for. Answers use it only while that is current. */
  noteVersion?: number;
}
export interface CorrectionHistory {
  /** The note's current version. */
  noteVersion?: number;
  corrections: Correction[];
  nextVersion: number | null;
}
export interface DeletionReceipt {
  captureId: string;
  submissionKey: string;
  deletedAt: string;
  activeDataDeleted: true;
  objectCleanup: "pending" | "not_applicable";
  backups: "operator_retention";
}

/** JSON v1 uses SQL field names deliberately; see docs/DATA_LIFECYCLE.md. */
export interface MemoryExportDocument {
  schemaVersion: "monolith.memory-export.v1";
  exportedAt: string;
  complete: true;
  capabilities: {
    semanticRecall: boolean;
    relationships: boolean;
    embeddings: "metadata";
  };
  captures: Array<{
    id: string;
    type: "text" | "image" | "audio";
    original_text: string | null;
    original_ref: string | null;
    captured_at: string;
    created_at: string;
    source: string;
    state: string;
  }>;
  noteRevisions?: Array<{
    capture_id: string;
    version: number;
    text: string;
    created_at: string;
  }>;
  noteOrganization?: Array<Record<string, unknown>>;
  noteOrganizationOverrides?: Array<Record<string, unknown>>;
  noteRelationships?: Array<Record<string, unknown>>;
  noteRelationshipReviews?: Array<Record<string, unknown>>;
  corrections: Array<{
    id: string;
    capture_id: string;
    version: number;
    text: string;
    base_version: number;
    created_at: string;
    author: "user";
  }>;
  memories: Array<Record<string, unknown>>;
  artifacts: Array<Record<string, unknown>>;
  processingJobs: Array<Record<string, unknown>>;
  auditEvents: Array<Record<string, unknown>>;
  deletions: Array<Record<string, unknown>>;
  objectDeletionTasks: Array<Record<string, unknown>>;
  relationships: Array<Record<string, unknown>>;
  embeddings: Array<Record<string, unknown>>;
  memoryReviews: Array<Record<string, unknown>>;
  modelUsage: Array<Record<string, unknown>>;
}

export type * from "./intelligence";

export type * from "./graph";

export const noteEditSchema = z.strictObject({
  text: createCaptureSchema.shape.originalText,
  expectedVersion: correctionSchema.shape.expectedVersion,
  operationId: z.uuid(),
});
export type NoteEdit = z.infer<typeof noteEditSchema>;
export interface NoteRevision {
  version: number;
  text: string;
  createdAt: string;
}

export * from "./organization";

export * from "./note-relationships";
