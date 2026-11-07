import type { Capture, Memory, ProcessingJob } from "@monolith/contracts";
/** Future adapter. No provider is configured and no extraction is claimed. */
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
  semanticRecall: false,
  extraction: false,
} as const;
