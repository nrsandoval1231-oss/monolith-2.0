import type { MemoryConnection, MemoryEvidence } from "@monolith/contracts";

export interface MemoryConnectionRow {
  id: string;
  from_memory_id: string;
  to_memory_id: string;
  type: MemoryConnection["type"];
  rationale: string;
  confidence: number;
  status: MemoryConnection["status"];
  grounded: boolean;
  direction?: "undirected" | "from_to";
  provenance?: "explicit" | "inferred";
}

/** Only render a connection with two already validated source passages. */
export function toMemoryConnection(
  row: MemoryConnectionRow,
  evidenceById: ReadonlyMap<string, MemoryEvidence>,
): MemoryConnection | null {
  const from = evidenceById.get(row.from_memory_id);
  const to = evidenceById.get(row.to_memory_id);
  if (!from || !to) return null;
  return {
    id: row.id,
    fromMemoryId: from.id,
    toMemoryId: to.id,
    type: row.type,
    rationale: row.rationale,
    confidence: Number(row.confidence),
    status: row.status,
    direction: row.direction ?? "undirected",
    provenance: row.provenance ?? "inferred",
    ...(row.grounded ? { grounded: true } : {}),
    evidence: [from, to].map((memory) => ({
      memoryId: memory.id,
      captureId: memory.captureId,
      quote: memory.quote,
      ...(row.grounded
        ? {
            noteVersion: memory.noteVersion ?? 0,
            spanStart: memory.spanStart,
            spanEnd: memory.spanEnd,
          }
        : {}),
    })),
  };
}
