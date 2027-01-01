import { afterEach, expect, test, vi } from "vitest";
import { Vector3 } from "three";
import type { Capture, GraphResponse } from "@monolith/contracts";
import {
  noteLabels,
  previewTarget,
  readPlacement,
  savePlacement,
  universeSceneEnabled,
} from "../apps/web/src/explore-placement";
import { layoutUniverse } from "../apps/web/src/universe/layout";
import { universeTopology } from "../apps/web/src/UniverseScene";

afterEach(() => vi.unstubAllGlobals());

function storage() {
  const store = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
    removeItem: (key: string) => store.delete(key),
  });
  return store;
}

const pad = (i: number) => String(i).padStart(4, "0");
function capture(i: number): Capture {
  const date = new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString();
  return {
    id: "note-" + pad(i),
    type: "text",
    originalText: "Synthetic note " + i + " ".repeat(i % 50),
    capturedAt: date,
    createdAt: date,
    source: "web",
    state: "stored",
  };
}
// Notes 0-59 have one memory each; three chains of linked memories. The rest
// are unprocessed originals.
function graph(count: number): GraphResponse {
  const nodes = Array.from({ length: 60 }, (_, i) => ({
    id: "memory-" + pad(i),
    clusterId: i < 40 ? "project" : "person",
    evidence: {
      captureId: "note-" + pad(i),
      capturedAt: capture(i).capturedAt,
      subject: "Subject " + i,
      kind: "fact",
      quote: "Quote " + i,
    },
  }));
  const edges = Array.from({ length: 60 }, (_, i) => i)
    .filter((i) => i % 20 !== 19)
    .map((i) => ({
      id: "edge-" + pad(i),
      fromMemoryId: "memory-" + pad(i),
      toMemoryId: "memory-" + pad(i + 1),
      status: i % 7 ? "accepted" : "suggested",
    }));
  return {
    mode: "fixture",
    nodes,
    edges,
    captures: Array.from({ length: count }, (_, i) => capture(i)),
    clusters: [],
    bounds: { nodeLimit: 120, edgeLimit: 200, truncated: false },
  } as unknown as GraphResponse;
}

test("the engine input does not depend on API order and invents no links", () => {
  const source = graph(200);
  const { notes, topology } = universeTopology(source);
  const shuffled = universeTopology({
    ...source,
    nodes: [...source.nodes].reverse(),
    edges: [...source.edges].reverse(),
    captures: [...source.captures].reverse(),
  });
  expect(shuffled.topology).toEqual(topology);
  expect(shuffled.notes.map((n) => n.id)).toEqual(notes.map((n) => n.id));
  expect(topology.count).toBe(200);
  expect(topology.edges.length / 2).toBe(source.edges.length);
  expect([...topology.suggested].filter(Boolean)).toHaveLength(
    source.edges.filter((e) => e.status === "suggested").length,
  );
  // Notes share a community only when a path of persisted links joins them;
  // unlinked notes fall in one loose community per cluster.
  const loose = topology.community.filter((c) => c >= 0xffff0000);
  expect(loose).toHaveLength(140);
  // Labels are arbitrary; each names notes of one chain only.
  const chains = new Map<number, number>();
  for (let i = 0; i < 60; i++) {
    const chain = Math.floor(i / 20);
    expect(chains.get(topology.community[i]) ?? chain).toBe(chain);
    chains.set(topology.community[i], chain);
  }
  expect(topology.clusterNames[topology.cluster[0]]).toBe("project");
  expect(topology.clusterNames[topology.cluster[199]]).toBe("captures");
});

test("one unrelated new note barely disturbs the layout", () => {
  const before = universeTopology(graph(544));
  const after = universeTopology(graph(545));
  expect(after.topology.community.slice(0, 544)).toEqual(
    before.topology.community,
  );
  const a = layoutUniverse(before.topology).position;
  const b = layoutUniverse(after.topology).position;
  const moved = Array.from({ length: 544 }, (_, i) =>
    new Vector3()
      .fromArray(a, i * 3)
      .distanceTo(new Vector3().fromArray(b, i * 3)),
  ).sort((x, y) => x - y);
  console.log(
    "displacement median/p95/max",
    moved[272],
    moved[516],
    moved[543],
  );
  expect(moved[516]).toBeLessThan(1);
});

test("the scene preference persists until turned off and survives blocked storage", () => {
  storage();
  expect(universeSceneEnabled("")).toBe(false);
  expect(universeSceneEnabled("?scene=universe")).toBe(true);
  expect(universeSceneEnabled("")).toBe(true);
  expect(universeSceneEnabled("?scene=other")).toBe(true);
  expect(universeSceneEnabled("?scene=classic")).toBe(false);
  expect(universeSceneEnabled("")).toBe(false);
  vi.stubGlobal("localStorage", {
    getItem() {
      throw new Error("blocked");
    },
    setItem() {
      throw new Error("blocked");
    },
    removeItem() {
      throw new Error("blocked");
    },
  });
  expect(universeSceneEnabled("?scene=universe")).toBe(true);
  expect(universeSceneEnabled("?scene=classic")).toBe(false);
  expect(universeSceneEnabled("")).toBe(false);
});

test("universe pins never overwrite the approved scene's pins", () => {
  const store = storage();
  const pins = (x: number) => ({
    pins: new Map([["n", [x, 0, 0]]]),
    pose: null,
  });
  savePlacement("owner", pins(1) as never);
  savePlacement("owner", pins(2) as never, true);
  expect(readPlacement("owner").pins.get("n")).toEqual([1, 0, 0]);
  expect(readPlacement("owner", true).pins.get("n")).toEqual([2, 0, 0]);
  expect([...store.keys()]).toContain("monolith:explore:placement:1:owner");
});

test("shared labels and the preview offset", () => {
  const items = [
    { sourceId: "a", subject: "Same", excerpt: "First sentence. More." },
    { sourceId: "b", subject: "Same", excerpt: "Second sentence." },
    { sourceId: "c", subject: "Other", excerpt: "Third." },
  ];
  const label = noteLabels(items, (item) => item);
  expect(items.map(label)).toEqual([
    "First sentence.",
    "Second sentence.",
    "Other",
  ]);
  const target = new Vector3();
  previewTarget(new Vector3(0, 1, 0), target, new Vector3(0, 0, 1), 10, {
    width: 1000,
    height: 800,
  });
  expect(target.x).toBeGreaterThan(0);
  expect(target.y).toBeLessThan(0);
});

test("one linked new note leaves clusters where they were", () => {
  const source = graph(544);
  const added = graph(545);
  const id = "note-" + pad(544);
  added.nodes = [
    ...source.nodes,
    {
      id: "memory-new",
      clusterId: "project",
      evidence: {
        captureId: id,
        capturedAt: capture(544).capturedAt,
        subject: "New",
        kind: "fact",
        quote: "New",
      },
    } as GraphResponse["nodes"][number],
  ];
  added.edges = [
    ...source.edges,
    {
      id: "edge-new",
      fromMemoryId: "memory-" + pad(45),
      toMemoryId: "memory-new",
      status: "accepted",
    } as GraphResponse["edges"][number],
  ];
  const before = universeTopology(source);
  const after = universeTopology(added);
  expect(after.topology.edges.length).toBe(before.topology.edges.length + 2);
  expect(after.topology.clusterNames).toEqual(before.topology.clusterNames);
  expect(after.topology.cluster.slice(0, 544)).toEqual(before.topology.cluster);
  const a = layoutUniverse(before.topology).position;
  const b = layoutUniverse(after.topology).position;
  const moved = Array.from({ length: 544 }, (_, i) =>
    new Vector3()
      .fromArray(a, i * 3)
      .distanceTo(new Vector3().fromArray(b, i * 3)),
  ).sort((x, y) => x - y);
  // No cluster swaps places: nothing travels a cluster's width.
  expect(moved[516]).toBeLessThan(3);
});

// Where each note lands, by ID, so that differing indices can be compared.
function placed(source: GraphResponse) {
  const { notes, topology } = universeTopology(source);
  const { position } = layoutUniverse(topology);
  return new Map(
    notes.map((note, i) => [
      note.id,
      {
        at: new Vector3().fromArray(position, i * 3),
        community: topology.community[i],
      },
    ]),
  );
}

test.each([
  "deleting an old unlinked note",
  "inserting a backdated unlinked note",
])("%s does not rearrange the others", (change) => {
  const source = graph(545);
  const without = {
    ...source,
    captures: source.captures.filter((_, i) => i !== 100),
  };
  const [before, after] =
    change === "deleting an old unlinked note"
      ? [placed(source), placed(without)]
      : [placed(without), placed(source)];
  const shared = [...before.keys()].filter((id) => after.has(id));
  expect(shared).toHaveLength(544);
  const moved = shared
    .map((id) => before.get(id)!.at.distanceTo(after.get(id)!.at))
    .sort((x, y) => x - y);
  expect(moved[516]).toBeLessThan(0.5);
  expect(moved[543]).toBeLessThan(3);
  for (const id of shared)
    expect(after.get(id)!.community).toBe(before.get(id)!.community);
});
