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
  sageClusters.has(cluster) ? "#A6A884" : "#D6C7AD";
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
  const slot = index === -1 ? Math.floor(r() * clusterOrder.length) : index;
  const angle = slot * Math.PI * (3 - Math.sqrt(5)) + (r() - 0.5) * 0.12;
  const radius = 8.1 * Math.sqrt((slot + 0.65) / clusterOrder.length);
  return [
    Math.cos(angle) * radius,
    (r() - 0.5) * 5.4,
    Math.sin(angle) * radius * 0.88,
  ];
}
export function nodePosition(id: string, cluster: string): Point3 {
  const r = random(id);
  const c = clusterCenter(cluster);
  return [
    c[0] + (r() + r() + r() - 1.5) * 4.2,
    c[1] + (r() + r() + r() - 1.5) * 3.8,
    c[2] + (r() + r() + r() - 1.5) * 3.8,
  ];
}
export function visibleEdges(
  nodes: Pick<GraphNode, "id">[],
  edges: MemoryConnection[],
) {
  const ids = new Set(nodes.map((n) => n.id));
  return edges.filter(
    (e) =>
      e.status !== "rejected" &&
      ids.has(e.fromMemoryId) &&
      ids.has(e.toMemoryId),
  );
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
  ]).slice(0, 200);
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

export interface NoteGraphNode {
  id: string;
  memoryIds: string[];
  clusters: string[];
  subject: string;
  excerpt: string;
  date: string;
  characters: number;
}
export function noteGraphNodes(graph: GraphResponse): NoteGraphNode[] {
  const grouped = new Map<string, NoteGraphNode>();
  for (const n of graph.nodes) {
    const e = n.evidence;
    const length =
      n.noteCharacters ?? Array.from(e.quote || e.text || "").length;
    const note = grouped.get(e.captureId);
    if (note) {
      note.memoryIds.push(n.id);
      if (!note.clusters.includes(n.clusterId)) note.clusters.push(n.clusterId);
      note.characters = Math.max(note.characters, length);
    } else {
      grouped.set(e.captureId, {
        id: e.captureId,
        memoryIds: [n.id],
        clusters: [n.clusterId],
        subject: e.subject || e.kind,
        excerpt: e.quote,
        date: e.capturedAt,
        characters: length,
      });
    }
  }
  for (const c of graph.captures) {
    const text = c.currentText ?? c.originalText;
    const length = Array.from(text).length;
    const note = grouped.get(c.id);
    if (note) note.characters = length;
    else
      grouped.set(c.id, {
        id: c.id,
        memoryIds: [],
        clusters: ["captures"],
        subject:
          c.title ||
          text.trim().split("\n")[0]!.slice(0, 70) ||
          "Untitled note",
        excerpt: text,
        date: c.capturedAt,
        characters: length,
      });
  }
  return [...grouped.values()];
}
export function noteRadius(characters: number): number {
  const length = Math.max(0, Number.isFinite(characters) ? characters : 0);
  return 0.12 + Math.min(0.48, 0.46 * Math.cbrt(length / 10000));
}
export function noteGraphEdges(graph: GraphResponse) {
  const source = new Map(graph.nodes.map((n) => [n.id, n.evidence.captureId]));
  const pairs = new Map<
    string,
    {
      from: string;
      to: string;
      suggested: boolean;
      records: MemoryConnection[];
    }
  >();
  for (const record of visibleEdges(graph.nodes, graph.edges)) {
    const a = source.get(record.fromMemoryId)!;
    const b = source.get(record.toMemoryId)!;
    if (a === b) continue;
    const [from, to] = a < b ? [a, b] : [b, a];
    const key = JSON.stringify([from, to]);
    const pair = pairs.get(key);
    if (pair) {
      pair.records.push(record);
      pair.suggested &&= record.status === "suggested";
    } else
      pairs.set(key, {
        from,
        to,
        records: [record],
        suggested: record.status === "suggested",
      });
  }
  return [...pairs.values()];
}

/** Use one passage selection rule across the sphere, preview and accessible list. */
export function representativeMemory(
  note: NoteGraphNode,
  byId: ReadonlyMap<string, GraphNode>,
  options: {
    selected?: string | null;
    preview?: string | null;
    matches: ReadonlySet<string>;
    searchActive: boolean;
    cluster: string | null;
    handoff: ReadonlySet<string>;
  },
): string {
  const eligible = note.memoryIds.filter(
    (id) => !options.searchActive || options.matches.has(id),
  );
  const candidates = eligible.length ? eligible : note.memoryIds;
  return (
    candidates.find(
      (id) => id === options.selected || id === options.preview,
    ) ??
    candidates.find((id) => options.handoff.has(id)) ??
    candidates.find((id) => byId.get(id)?.clusterId === options.cluster) ??
    candidates[0] ??
    note.id
  );
}
