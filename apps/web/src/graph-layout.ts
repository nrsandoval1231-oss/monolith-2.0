import palette from "../../../brand/family-tokens.json";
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
export function nodeColor(id: string) {
  const tone = random("pigment:" + id)();
  return tone < 0.25
    ? palette.olive
    : tone < 0.58
      ? palette.sage
      : palette.sand;
}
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
  const radius = Math.sqrt((slot + 1.6) / clusterOrder.length);
  return [
    Math.cos(angle) * radius * 10.7,
    Math.sin(angle) * radius * 5.3,
    (r() - 0.5) * 3.5,
  ];
}
export function nodePosition(id: string, cluster: string): Point3 {
  const r = random(id);
  const c = clusterCenter(cluster);
  const spread = 0.68 + r() ** 3;
  return [
    c[0] + (r() + r() + r() - 1.5) * 5.6 * spread,
    c[1] + (r() + r() + r() - 1.5) * 3.4 * spread,
    c[2] + (r() + r() + r() - 1.5) * 7 * spread,
  ];
}

// Seed dense neighbourhoods by the earliest adjacent source ID. Clusters
// occupy a loose ellipse; unrelated notes never acquire links via placement.
function neighbourhood(anchor: string, id: string): Point3 {
  const group = random("layout:" + anchor);
  const slot = Math.floor(group() * 7);
  const jitter = random("offset:" + id);
  const gaussian = (r: () => number) => r() + r() + r() - 1.5;
  const horizontal = slot === 6 ? 0 : ((slot % 3) - 1) * 7.6;
  const vertical =
    slot === 6 ? 0 : (slot < 3 ? 1 : -1) * (slot % 3 === 1 ? 3.1 : 3.45);
  const spread = 0.56 + jitter() ** 3;
  const x =
    horizontal + gaussian(group) * 2.4 + gaussian(jitter) * 3.5 * spread;
  const y = vertical + gaussian(group) * 1.3 + gaussian(jitter) * 2.6 * spread;
  const z = gaussian(group) * 3.4 + gaussian(jitter) * 5.8 * spread;
  // A small fraction of memories sit on the near and far surfaces
  // of the volume. Use angular coordinates so those remain navigable.
  if (jitter() < 0.018) {
    const angle = jitter() * Math.PI * 2;
    const depth = 1.25 + jitter() * 3;
    return [
      Math.cos(angle) * depth * 0.85,
      Math.sin(angle) * depth * 0.5,
      16 - depth,
    ];
  }
  return [x, y, z];
}

export const layoutDensity = (count: number) =>
  Math.max(0, Math.min(1, (count - 100) / 96));

export function layoutNotes(graph: GraphResponse) {
  const notes = noteGraphNodes(graph);
  const anchors = new Map<string, string>();
  const edges = noteGraphEdges(graph);
  for (const { from, to } of edges) {
    if (from < (anchors.get(to) ?? to)) anchors.set(to, from);
  }
  const density = layoutDensity(notes.length);
  const items = notes.map((note) => {
    const position = nodePosition(note.id, note.clusters[0]);
    if (density) {
      const dense = neighbourhood(anchors.get(note.id) ?? note.id, note.id);
      for (let i = 0; i < 3; i++)
        position[i] += (dense[i] - position[i]) * density;
    }
    return {
      ...note,
      sourceId: note.id,
      cluster: note.clusters[0],
      position,
      radius: noteRadius(note.characters),
    };
  });

  // Leave space for the selection ring and a visible segment of each
  // relationship in the opening view. Relax only actual neighbours in a
  // stable order so unrelated insertions cannot rearrange the archive.
  if (density) {
    const positions = new Map(items.map((item) => [item.id, item.position]));
    edges.sort(
      (a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to),
    );
    for (let pass = 0; pass < 3; pass++) {
      for (const { from, to } of edges) {
        const a = positions.get(from);
        const b = positions.get(to);
        if (!a || !b) continue;
        const dx = a[0] - b[0];
        const dy = a[1] - b[1];
        const distance = Math.hypot(dx, dy);
        if (!distance || distance >= 3.1) continue;
        const move = ((3.1 - distance) * density) / (2 * distance);
        a[0] += dx * move;
        a[1] += dy * move;
        b[0] -= dx * move;
        b[1] -= dy * move;
      }
    }
  }
  return items;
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
        [n.evidence.subject, n.evidence.text, n.evidence.quote]
          .join(" ")
          .toLocaleLowerCase()
          .includes(needle),
      )
      .map((n) => n.id),
    ...graph.captures
      .filter((c) =>
        [c.title, c.currentText ?? c.originalText]
          .join(" ")
          .toLocaleLowerCase()
          .includes(needle),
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
  return 0.038 + Math.min(0.68, 0.21 * Math.pow(length / 2000, 0.64));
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
