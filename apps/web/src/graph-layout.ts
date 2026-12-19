import type {
  GraphNode,
  GraphResponse,
  MemoryConnection,
} from "@monolith/contracts";
const sentenceBoundaries = new Intl.Segmenter(undefined, {
  granularity: "sentence",
});

export function passageLabel(subject: string, passage: string) {
  const first = sentenceBoundaries
    .segment(passage.trim())
    [Symbol.iterator]()
    .next().value;
  return first?.segment.trim().slice(0, 86) || subject;
}
export type Point3 = [number, number, number];
const clusterOrder = [
  "project",
  "fact",
  "person",
  "commitment",
  "event",
  "decision",
  "goal",
  "relationship",
  "preference",
];
const sageClusters = new Set([
  "project",
  "person",
  "goal",
  "relationship",
  "decision",
]);
export const nodeColor = (cluster: string) =>
  sageClusters.has(cluster) ? "#91A08F" : "#C7C4B9";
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
  if (id === "captures") return [0, 0, 0];
  const index = clusterOrder.indexOf(id);
  const angle =
    ((index === -1 ? r() : index / clusterOrder.length) + (r() - 0.5) * 0.05) *
    Math.PI *
    2;
  const radius = 5.5 + r() * 2;
  return [
    Math.cos(angle) * radius,
    (r() - 0.5) * 2.8,
    Math.sin(angle) * radius * 0.8,
  ];
}
export function nodePosition(id: string, cluster: string): Point3 {
  const r = random(id);
  const c = clusterCenter(cluster);
  return [
    c[0] + (r() + r() + r() - 1.5) * 3.4,
    c[1] + (r() + r() + r() - 1.5) * 2.7,
    c[2] + (r() + r() + r() - 1.5) * 3.1,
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

/** One connected-note entry per source, with all of its in-view persisted edges. */
export function connectedSources(graph: GraphResponse, sourceId: string) {
  const byId = new Map(graph.nodes.map((node) => [node.id, node]));
  const connected = new Map<
    string,
    { node: GraphNode; edges: MemoryConnection[] }
  >();
  for (const edge of visibleEdges(graph.nodes, graph.edges)) {
    const from = byId.get(edge.fromMemoryId)!;
    const to = byId.get(edge.toMemoryId)!;
    const other =
      from.evidence.captureId === sourceId
        ? to
        : to.evidence.captureId === sourceId
          ? from
          : null;
    if (!other || other.evidence.captureId === sourceId) continue;
    const key = other.evidence.captureId;
    const existing = connected.get(key);
    if (existing) existing.edges.push(edge);
    else connected.set(key, { node: other, edges: [edge] });
  }
  return [...connected.values()];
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
      .filter((c) =>
        (c.currentText ?? c.originalText).toLocaleLowerCase().includes(needle),
      )
      .map((c) => c.id),
  ]);
}
