// Geometric overdraw estimate for the same camera paths. CSS pixels, before
// depth/alpha discard and MSAA. WebGL throughput must be measured separately.
import assert from "node:assert/strict";
import type { GraphResponse } from "@monolith/contracts";
import { PerspectiveCamera, Vector3 } from "three";
import { layoutNotes } from "../apps/web/src/graph-layout";
const root = "http://localhost:3000/api/";
const session = await (await fetch(root + "session")).json();
assert.equal(session.id, "explore-preview");
const graph = (await (
  await fetch(root + "graph?scope=universe")
).json()) as GraphResponse;
const items = layoutNotes(graph);
assert.equal(items.length, 544);
const center = items
  .reduce((s, n) => s.add(new Vector3(...n.position)), new Vector3())
  .divideScalar(items.length);
const clamp = (x: number) => Math.min(1, Math.max(-1, x));
const smooth = (a: number, b: number, x: number) => {
  const r = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return r * r * (3 - 2 * r);
};
const camera = new PerspectiveCamera(48, 1280 / 737, 0.1, 300);
const sx = camera.projectionMatrix.elements[0],
  sy = camera.projectionMatrix.elements[5];
const output = [];
for (const distance of [16.2, 12, 8]) {
  const previous = [],
    current = [];
  for (let step = 0; step < 180; step++) {
    const angle = (step * Math.PI) / 90;
    camera.position
      .copy(center)
      .add(
        new Vector3(Math.sin(angle) * distance, 0, Math.cos(angle) * distance),
      );
    camera.lookAt(center);
    camera.updateMatrixWorld();
    let before = 0,
      after = 0;
    for (const { position, radius: r } of items) {
      const { x, y, z } = new Vector3(...position).applyMatrix4(
        camera.matrixWorldInverse,
      );
      const d = -z;
      if (d <= r) continue;
      // Original conservative square from cdcee6c.
      const span =
        r *
        (d / distance > 0.81 && d / distance < 1.06 ? 1.12 : 1.55) *
        Math.max(1, Math.hypot(x, y, z) / Math.max(0.1, d - r));
      const oldExtent = (c: number, p: number) =>
        clamp(((c + span) * p) / d) - clamp(((c - span) * p) / d);
      before += oldExtent(x, sx) * oldExtent(y, sy);
      // Projected tangent extents from 470fa19.
      const blur = Math.max(
        smooth(1.06, 1.37, d / distance),
        1 - smooth(0.45, 0.81, d / distance),
      );
      const b = r * (1.12 + 0.48 * blur);
      if (
        Math.abs(x) * sx - d > b * Math.sqrt(1 + sx * sx) ||
        Math.abs(y) * sy - d > b * Math.sqrt(1 + sy * sy)
      )
        continue;
      const k = (d - b) * (d + b);
      const extent = (c: number, p: number) => {
        if (k <= 0) return 2;
        const h = b * Math.sqrt(k + c * c);
        return clamp(((d * c + h) * p) / k) - clamp(((d * c - h) * p) / k);
      };
      after += extent(x, sx) * extent(y, sy);
    }
    previous.push((before * 1280 * 737) / 4);
    current.push((after * 1280 * 737) / 4);
  }
  const mean = (values: number[]) =>
    Math.round(values.reduce((a, b) => a + b, 0) / values.length);
  output.push({
    notes: items.length,
    distance,
    frames: current.length,
    previousMeanPixels: mean(previous),
    currentMeanPixels: mean(current),
    previousPeakPixels: Math.round(Math.max(...previous)),
    currentPeakPixels: Math.round(Math.max(...current)),
    reductionPercent:
      Math.round((1 - mean(current) / mean(previous)) * 1000) / 10,
  });
}
console.log(JSON.stringify(output, null, 2));
