import { z } from "zod";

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
  id: string;
  type: "text";
  originalText: string;
  capturedAt: string;
  createdAt: string;
  source: "web";
  state: "stored";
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
