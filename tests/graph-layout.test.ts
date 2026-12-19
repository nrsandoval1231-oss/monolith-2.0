import { describe, it, expect } from "vitest";
import {
  boundedFocusIds,
  connectedSources,
  mergeProjection,
  nodePosition,
  projectionMatches,
  visibleEdges,
} from "../apps/web/src/graph-layout";
import type {
  GraphNode,
  GraphResponse,
  MemoryConnection,
} from "@monolith/contracts";
describe("bounded graph projection layout", () => {
  it("keeps identity stable through additions and filters", () => {
    const before = nodePosition("memory-a", "project");
    nodePosition("memory-b", "person");
    expect(nodePosition("memory-a", "project")).toEqual(before);
    expect(before.every(Number.isFinite)).toBe(true);
    expect(before.every((v) => Math.abs(v) < 12)).toBe(true);
    expect(nodePosition("memory-b", "project")).not.toEqual(before);
  });
  it("only draws persisted visible non-rejected relationships", () => {
    const edge = (id: string, from: string, to: string, status = "accepted") =>
      ({ id, fromMemoryId: from, toMemoryId: to, status }) as MemoryConnection;
    expect(
      visibleEdges(
        [{ id: "a" }, { id: "b" }],
        [
          edge("yes", "a", "b"),
          edge("outside", "a", "c"),
          edge("rejected", "a", "b", "rejected"),
        ],
      ).map((e) => e.id),
    ).toEqual(["yes"]);
    expect(visibleEdges([{ id: "a" }, { id: "b" }], [])).toEqual([]);
  });
});

it("bounds progressive expansion and retains background without inventing edges", () => {
  const node = (id: string, clusterId: "project" | "person") =>
    ({ id, clusterId, evidence: { captureId: id } }) as GraphNode;
  const graph = (nodes: GraphNode[]) =>
    ({
      mode: "disabled",
      nodes,
      edges: [],
      captures: [],
      clusters: [
        { id: "project", label: "Projects", memoryIds: [], captureCount: 0 },
        { id: "person", label: "People", memoryIds: [], captureCount: 0 },
      ],
      bounds: { nodeLimit: 120, edgeLimit: 200, truncated: true },
    }) as GraphResponse;
  const overview = graph(
    Array.from({ length: 120 }, (_, i) => node("person" + i, "person")),
  );
  const expansion = graph(
    Array.from({ length: 120 }, (_, i) => node("project" + i, "project")),
  );
  const merged = mergeProjection(overview, expansion, "project");
  expect(merged.nodes).toHaveLength(120);
  expect(merged.nodes.filter((n) => n.clusterId === "person")).toHaveLength(24);
  expect(merged.nodes.filter((n) => n.clusterId === "project")).toHaveLength(
    96,
  );
  expect(merged.edges).toEqual([]);
  expect(new Set(merged.nodes.map((n) => n.id)).size).toBe(120);
  expect(overview.nodes[0]?.id).toBe("person0");
  expect(mergeProjection(overview, expansion, "project")).toEqual(merged);
});

it("groups visible, eligible connections by source note from either endpoint", () => {
  const node = (id: string, captureId: string) =>
    ({ id, clusterId: "project", evidence: { captureId } }) as GraphNode;
  const edge = (id: string, from: string, to: string, status = "accepted") =>
    ({ id, fromMemoryId: from, toMemoryId: to, status }) as MemoryConnection;
  const graph: GraphResponse = {
    mode: "fixture",
    nodes: [
      node("a1", "a"),
      node("a2", "a"),
      node("b1", "b"),
      node("b2", "b"),
      node("c1", "c"),
    ],
    edges: [
      edge("first", "a1", "b1"),
      edge("second", "b2", "a2", "suggested"),
      edge("same-note", "a1", "a2"),
      edge("rejected", "a2", "c1", "rejected"),
      edge("absent", "a2", "missing"),
    ],
    bounds: { nodeLimit: 120, edgeLimit: 200, truncated: false },
    clusters: [],
    captures: [],
  };
  const toB = connectedSources(graph, "a");
  expect(toB.map((entry) => entry.node.evidence.captureId)).toEqual(["b"]);
  expect(toB[0]?.edges.map((item) => item.id)).toEqual(["first", "second"]);
  expect(
    connectedSources(graph, "b").map((entry) => entry.node.evidence.captureId),
  ).toEqual(["a"]);
  expect(connectedSources(graph, "c")).toEqual([]);
});

it("retains distinct recalled identities within the API handoff limit", () => {
  const ids = Array.from({ length: 30 }, (_, i) => "id" + i);
  expect(boundedFocusIds(["id0", ...ids])).toEqual(ids.slice(0, 20));
  expect(boundedFocusIds([])).toEqual([]);
});
it("matches only actual source captures and memories in the projection", () => {
  const nodes = [
    { id: "memory", evidence: { text: "A garden plan", subject: "Orchard" } },
  ] as GraphNode[];
  const captures = [
    { id: "original", originalText: "A personal GARDEN sketch" },
    { id: "revised", originalText: "August", currentText: "September" },
  ] as GraphResponse["captures"];
  expect([...projectionMatches({ nodes, captures }, "garden")]).toEqual([
    "memory",
    "original",
  ]);
  expect([...projectionMatches({ nodes, captures }, "sketch")]).toEqual([
    "original",
  ]);
  expect([...projectionMatches({ nodes, captures }, "unrecorded")]).toEqual([]);
  expect([...projectionMatches({ nodes, captures }, "August")]).toEqual([]);
  expect([...projectionMatches({ nodes, captures }, "September")]).toEqual([
    "revised",
  ]);
});
