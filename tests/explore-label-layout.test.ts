import { expect, test } from "vitest";
import { placeExploreLabels } from "../apps/web/src/explore-label-layout";

const phone = { x: 0, y: 0, width: 320, height: 540 };

test("places whole labels near both sides of a narrow viewport", () => {
  const labels = placeExploreLabels(
    phone,
    [],
    [
      { id: "left", x: 4, y: 207, width: 104, height: 44, centered: true },
      { id: "right", x: 317, y: 325, width: 104, height: 44 },
      { id: "offscreen", x: -72, y: 150, width: 104, height: 44 },
    ],
  );
  expect(labels.get("left")).toEqual({ x: 16, y: 185, width: 104, height: 44 });
  expect(labels.get("right")).toEqual({
    x: 201,
    y: 303,
    width: 104,
    height: 44,
  });
  expect(labels.has("offscreen")).toBe(false);
});

test("avoids UI overlays and leaves lower-priority labels out when space runs out", () => {
  const viewport = { x: 0, y: 25, width: 320, height: 204 };
  const chrome = [
    { x: 0, y: 25, width: 320, height: 80 },
    { x: 222, y: 110, width: 98, height: 50 },
    { x: 0, y: 181, width: 320, height: 48 },
  ];
  const results = placeExploreLabels(viewport, chrome, [
    { id: "selected", x: 135, y: 143, width: 85, height: 44 },
    { id: "related", x: 135, y: 143, width: 85, height: 44 },
    { id: "crowded", x: 135, y: 143, width: 85, height: 44 },
    { id: "oversize", x: 160, y: 150, width: 330, height: 44 },
  ]);
  expect([...results.keys()]).toEqual(["selected"]);
  expect(results.get("selected")).toEqual({
    x: 38,
    y: 121,
    width: 85,
    height: 44,
  });
});

test("uses alternate sides to keep nearby labels independently targetable", () => {
  const labels = placeExploreLabels(
    phone,
    [],
    [
      { id: "a", x: 150, y: 230, width: 85, height: 44 },
      { id: "b", x: 150, y: 230, width: 85, height: 44 },
    ],
  );
  expect(labels.get("a")?.x).toBe(162);
  expect(labels.get("b")?.x).toBe(53);
});

test("a landmark near the right edge keeps its leader on the correct side", () => {
  const target = {
    id: "edge",
    x: 296,
    y: 205,
    width: 92,
    height: 44,
    leader: true,
  };
  const placed = placeExploreLabels(phone, [], [target]).get("edge");
  expect(placed).toEqual({ x: 178, y: 112, width: 92, height: 44 });
  expect(placeExploreLabels(phone, [placed!], [target]).size).toBe(0);
});
