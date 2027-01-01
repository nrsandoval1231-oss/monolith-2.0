/** The synthetic GraphResponse both arms start from. Never timed. */
import type { GraphResponse } from "@monolith/contracts";
import type { Topology } from "./contract";
import { noteTitle } from "./dataset";

// Exceeds the product's 2,500-passage projection limit at the larger scales.
export function syntheticGraph(topology: Topology) {
  const nodes = Array.from({ length: topology.count }, (_, i) => ({
    id: `m${i}`,
    clusterId: topology.clusterNames[topology.cluster[i]],
    // Invert noteRadius so the real function yields the topology's radius.
    noteCharacters: Math.round(
      2000 * Math.pow((topology.radius[i] - 0.038) / 0.21, 1 / 0.64),
    ),
    evidence: {
      captureId: `c${i}`,
      subject: noteTitle(topology, i),
      kind: "fact",
      quote: "Synthetic passage.",
      text: "Synthetic passage.",
      capturedAt: "2026-12-31T00:00:00.000Z",
    },
  }));
  const edges = Array.from(topology.suggested, (suggested, e) => ({
    id: `e${e}`,
    fromMemoryId: `m${topology.edges[e * 2]}`,
    toMemoryId: `m${topology.edges[e * 2 + 1]}`,
    status: suggested ? "suggested" : "accepted",
  }));
  return { nodes, edges, captures: [] } as unknown as GraphResponse;
}
