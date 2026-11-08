import type { GraphNode, MemoryConnection } from "@monolith/contracts";
export type Point3 = [number, number, number];
export const clusterColors: Record<string, string> = {
  fact: "#a9a1ed",
  preference: "#bf96cf",
  person: "#71c9c1",
  project: "#7a9ee3",
  decision: "#d8ad71",
  goal: "#b6be86",
  commitment: "#b88cbd",
  event: "#83b4c4",
  relationship: "#99c6b2",
  captures: "#9999c7",
};
function random(seed: string) {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => {
    h += 0x6d2b79f5;
    let t = h;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function clusterCenter(id: string): Point3 {
  const r = random("cluster:" + id);
  return [(r() - 0.5) * 12, (r() - 0.5) * 8, (r() - 0.5) * 7];
}
export function nodePosition(id: string, cluster: string): Point3 {
  const r = random(id);
  const c = clusterCenter(cluster);
  return [
    c[0] + (r() + r() + r() - 1.5) * 3.1,
    c[1] + (r() + r() + r() - 1.5) * 2.5,
    c[2] + (r() + r() + r() - 1.5) * 2.8,
  ];
}
export function visibleEdges(
  nodes: Pick<GraphNode, "id">[],
  edges: MemoryConnection[],
) {
  const ids = new Set(nodes.map((n) => n.id));
  return edges
    .filter(
      (e) =>
        e.status !== "rejected" &&
        ids.has(e.fromMemoryId) &&
        ids.has(e.toMemoryId),
    )
    .slice(0, 200);
}

/** Expand a real cluster while retaining some overview context. No spatial link is an edge. */
export function mergeProjection(
  overview: import("@monolith/contracts").GraphResponse,
  expansion: import("@monolith/contracts").GraphResponse,
  clusterId: string,
): import("@monolith/contracts").GraphResponse {
  const background = overview.nodes
    .filter((n) => n.clusterId !== clusterId)
    .slice(0, 24);
  const focused = expansion.nodes
    .filter((n) => n.clusterId === clusterId)
    .slice(0, 120 - background.length);
  const unique = new Map([...focused, ...background].map((n) => [n.id, n]));
  for (const n of overview.nodes) {
    if (unique.size >= 120) break;
    if (!unique.has(n.id)) unique.set(n.id, n);
  }
  const nodes = [...unique.values()];
  const edges = visibleEdges(nodes, [
    ...new Map(
      [...expansion.edges, ...overview.edges].map((e) => [e.id, e]),
    ).values(),
  ]);
  const captures = nodes.length ? [] : expansion.captures.slice(0, 30);
  const clusterMap = new Map(
    [...overview.clusters, ...expansion.clusters].map((c) => [c.id, c]),
  );
  const clusters = [...clusterMap.values()]
    .map((c) => ({
      ...c,
      memoryIds: nodes.filter((n) => n.clusterId === c.id).map((n) => n.id),
      captureCount:
        c.id === "captures"
          ? captures.length
          : new Set(
              nodes
                .filter((n) => n.clusterId === c.id)
                .map((n) => n.evidence.captureId),
            ).size,
    }))
    .filter((c) => c.memoryIds.length || c.captureCount);
  return {
    ...overview,
    nodes,
    edges,
    captures,
    clusters,
    bounds: {
      nodeLimit: 120,
      edgeLimit: 200,
      truncated:
        overview.bounds.truncated ||
        expansion.bounds.truncated ||
        overview.nodes.length + expansion.nodes.length > nodes.length,
    },
  };
}

export function boundedFocusIds(ids: readonly string[]): string[] {
  return [...new Set(ids)].slice(0, 20);
}
export function projectionMatches(
  graph: Pick<
    import("@monolith/contracts").GraphResponse,
    "nodes" | "captures"
  >,
  query: string,
): Set<string> {
  const needle = query.trim().toLocaleLowerCase();
  return new Set([
    ...graph.nodes
      .filter((n) =>
        (n.evidence.text + " " + n.evidence.subject)
          .toLocaleLowerCase()
          .includes(needle),
      )
      .map((n) => n.id),
    ...graph.captures
      .filter((c) => c.originalText.toLocaleLowerCase().includes(needle))
      .map((c) => c.id),
  ]);
}
