import { expect, test, vi } from "vitest";
import { BufferGeometry, Float32BufferAttribute } from "three";
import { moveEndpoints } from "../apps/web/src/useSphereDrag";
import {
  readPlacement,
  savePlacement,
} from "../apps/web/src/explore-placement";
test("a drag updates both incoming and outgoing edge endpoints and dash distances", () => {
  const g = new BufferGeometry();
  g.setAttribute(
    "position",
    new Float32BufferAttribute(
      [1, 0, 0, 0, 0, 0, 0, 0, 0, 4, 0, 0, 1, 0, 0, 2, 0, 0],
      3,
    ),
  );
  g.setAttribute(
    "lineDistance",
    new Float32BufferAttribute([0, 1, 0, 4, 0, 1], 1),
  );
  moveEndpoints(g, [1, 2], [1, 4, 0]);
  expect([...g.getAttribute("position").array]).toEqual([
    1, 0, 0, 1, 4, 0, 1, 4, 0, 4, 0, 0, 1, 0, 0, 2, 0, 0,
  ]);
  expect([...g.getAttribute("lineDistance").array]).toEqual([0, 4, 0, 5, 0, 1]);
});
test("placement is scoped to the notebook owner and can be reset", () => {
  const store = new Map();
  vi.stubGlobal("localStorage", {
    getItem: store.get.bind(store),
    setItem: store.set.bind(store),
    removeItem: store.delete.bind(store),
  });
  try {
    savePlacement("owner", {
      pins: new Map([["note", [1, 2, 3]]]),
      pose: null,
    });
    expect(readPlacement("owner").pins.get("note")).toEqual([1, 2, 3]);
    expect(readPlacement("other").pins.size).toBe(0);
    savePlacement("owner", { pins: new Map(), pose: null });
    expect(store.size).toBe(0);
  } finally {
    vi.unstubAllGlobals();
  }
});
