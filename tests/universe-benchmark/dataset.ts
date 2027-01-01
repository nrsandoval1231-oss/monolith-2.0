/** Deterministic synthetic topology shared by every arm. No real note data. */
import { noteRadius } from "../../apps/web/src/graph-layout";
import {
  decodeMuv,
  encodeMuv,
  type SectionArray,
  type Topology,
} from "./contract";

export const CLUSTER_NAMES = [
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
const CLUSTER_WEIGHTS = [0.23, 0.18, 0.15, 0.12, 0.1, 0.08, 0.06, 0.05, 0.03];
export const ISOLATE_SHARE = 0.15;
export const LINKS_PER_NOTE = 1.5;

function random(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createTopology(count: number, seed: number): Topology {
  const rand = random(seed ^ Math.imul(count, 0x9e3779b1));
  const below = (n: number) => Math.floor(rand() * n);
  const shuffle = (a: Uint32Array) => {
    for (let i = a.length - 1; i > 0; i--) {
      const j = below(i + 1);
      const t = a[i];
      a[i] = a[j];
      a[j] = t;
    }
    return a;
  };
  const order = shuffle(Uint32Array.from({ length: count }, (_, i) => i));
  const isolated = new Uint8Array(count);
  for (const i of shuffle(order.slice()).subarray(
    0,
    Math.round(count * ISOLATE_SHARE),
  ))
    isolated[i] = 1;

  const cluster = new Uint8Array(count);
  const community = new Uint32Array(count);
  const members: number[][] = []; // linkable notes per community
  const clusterOf: number[] = []; // community -> cluster
  let at = 0;
  let total = 0;
  for (let c = 0; c < CLUSTER_NAMES.length; c++) {
    total += CLUSTER_WEIGHTS[c];
    const end =
      c === CLUSTER_NAMES.length - 1 ? count : Math.round(total * count);
    const largest = Math.max(12, Math.round((end - at) * 0.12));
    while (at < end) {
      // Pareto sizes: many small neighbourhoods and a few very large ones.
      const size = Math.min(
        end - at,
        largest,
        Math.floor(6 * Math.pow(1 - rand(), -1 / 1.25)),
      );
      const id = members.length;
      const list: number[] = [];
      for (let k = 0; k < size; k++) {
        const note = order[at++];
        cluster[note] = c;
        community[note] = id;
        if (!isolated[note]) list.push(note);
      }
      members.push(list);
      clusterOf.push(c);
    }
  }

  const target = Math.round(count * LINKS_PER_NOTE);
  const keys = new Set<number>();
  const edges: number[] = [];
  // Sampling from an endpoint pool is preferential attachment, which gives hubs.
  const pool: number[][] = members.map(() => []);
  const clusterPool: number[][] = CLUSTER_NAMES.map(() => []);
  const globalPool: number[] = [];
  const linkable: number[] = [];
  for (let i = 0; i < count; i++) if (!isolated[i]) linkable.push(i);
  const add = (a: number, b: number) => {
    if (a === b || isolated[a] || isolated[b]) return false;
    const lo = Math.min(a, b);
    const hi = Math.max(a, b);
    const key = lo * count + hi;
    if (keys.has(key)) return false;
    keys.add(key);
    edges.push(lo, hi);
    for (const n of [a, b]) {
      pool[community[n]].push(n);
      clusterPool[cluster[n]].push(n);
      globalPool.push(n);
    }
    return true;
  };
  const pick = (list: number[]) => list[below(list.length)];

  for (const list of members)
    for (let i = 1; i < list.length; i++) {
      const p = pool[community[list[i]]];
      const other = p.length && rand() < 0.75 ? pick(p) : list[below(i)];
      if (!add(list[i], other)) add(list[i], list[below(i)]);
    }
  // A lone linkable note still needs a neighbour, or the isolate share drifts.
  for (const list of members)
    if (list.length === 1) {
      const note = list[0];
      const peers = clusterPool[cluster[note]];
      while (!add(note, peers.length ? pick(peers) : pick(linkable)));
    }

  const fill = (wanted: number, next: () => [number, number] | null) => {
    for (let tries = 0; wanted > 0 && tries < target * 20; tries++) {
      const pair = next();
      if (pair && add(pair[0], pair[1])) wanted--;
    }
  };
  fill(Math.round(target * 0.025), () => {
    const a = pick(linkable);
    const b = pick(globalPool);
    return cluster[a] === cluster[b] ? null : [a, b];
  });
  fill(Math.round(target * 0.09), () => {
    const a = pick(linkable);
    const b = pick(clusterPool[cluster[a]]);
    return b === undefined || community[a] === community[b] ? null : [a, b];
  });
  fill(target - edges.length / 2, () => {
    const a = pick(linkable);
    const list = members[community[a]];
    return list.length < 2
      ? null
      : [a, rand() < 0.6 ? pick(pool[community[a]]) : pick(list)];
  });

  const radius = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const normal =
      Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
    radius[i] = noteRadius(Math.round(Math.exp(Math.log(700) + 1.15 * normal)));
  }
  const suggested = new Uint8Array(edges.length / 2);
  for (let i = 0; i < suggested.length; i++)
    suggested[i] = rand() < 0.5 ? 1 : 0;

  return {
    count,
    seed,
    clusterNames: [...CLUSTER_NAMES],
    cluster,
    community,
    radius,
    edges: Uint32Array.from(edges),
    suggested,
  };
}

const ADJECTIVES = [
  "Early",
  "Quiet",
  "Revised",
  "Northern",
  "Second",
  "Open",
  "Weekly",
  "Draft",
  "Shared",
  "Final",
  "Spring",
  "Lower",
];
const TOPICS = [
  ["workshop", "garden plan", "field survey", "kiln rebuild", "archive move"],
  ["soil reading", "tide table", "part number", "library rule", "measurement"],
  ["Ada", "Bram", "Celine", "Dario", "Edith"],
  ["promise", "follow-up", "delivery", "review date", "repair"],
  ["meeting", "walk", "storm", "open day", "visit"],
  ["choice", "trade-off", "vote", "approval", "change of course"],
  ["target", "ambition", "milestone", "practice", "season goal"],
  ["introduction", "partnership", "neighbour", "mentor", "collaboration"],
  ["habit", "tool", "ink", "schedule", "route"],
];
const SUFFIXES = [
  "notes",
  "outline",
  "questions",
  "summary",
  "sketch",
  "log",
  "list",
  "reflection",
];

/** A synthetic title, stable for (seed, index), used for search and labels. */
export function noteTitle(topology: Topology, index: number) {
  let h = Math.imul(index ^ topology.seed, 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  const words = TOPICS[topology.cluster[index]];
  return `${ADJECTIVES[h % ADJECTIVES.length]} ${words[(h >>> 8) % words.length]} ${SUFFIXES[(h >>> 16) % SUFFIXES.length]} ${index}`;
}

export function topologyToMuv(topology: Topology) {
  const { count, seed, clusterNames, ...arrays } = topology;
  return encodeMuv(
    { kind: "topology", synthetic: true, count, seed, clusterNames },
    arrays as Record<string, SectionArray>,
  );
}

export function topologyFromMuv(buffer: ArrayBuffer): Topology {
  const { meta, arrays } = decodeMuv(buffer);
  return {
    count: meta.count as number,
    seed: meta.seed as number,
    clusterNames: meta.clusterNames as string[],
    cluster: arrays.cluster as Uint8Array,
    community: arrays.community as Uint32Array,
    radius: arrays.radius as Float32Array,
    edges: arrays.edges as Uint32Array,
    suggested: arrays.suggested as Uint8Array,
  };
}
