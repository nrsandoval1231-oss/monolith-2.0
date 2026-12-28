import type { Capture } from "./index";
import type {
  MemoryKind,
  MemoryEvidence,
  MemoryConnection,
  ModelMode,
} from "./intelligence";
/** Groups describe the bounded returned projection, never inferred relationships. */
export interface GraphCluster {
  id: MemoryKind | "captures";
  label: string;
  memoryIds: string[];
  captureCount: number;
}
export interface GraphNode {
  id: string;
  clusterId: MemoryKind;
  evidence: MemoryEvidence;
  /** Unicode code-point count of the full source note, not the extracted passage. */
  noteCharacters?: number;
}
export interface GraphResponse {
  mode: ModelMode;
  scope?: "universe";
  clusters: GraphCluster[];
  nodes: GraphNode[];
  edges: MemoryConnection[];
  captures: Capture[];
  bounds: { nodeLimit: number; edgeLimit: number; truncated: boolean };
}
