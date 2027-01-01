/**
 * The control: a RECONSTRUCTION of today's shipping Explore rendering
 * (apps/web/src/ExploreScene.tsx) in plain three.js. It calls the real
 * sphereMaterial, pickSphere, layoutNotes, noteGraphEdges and nodeColor on a
 * synthetic GraphResponse. It omits React, labels, dragging and pins.
 */
import {
  ACESFilmicToneMapping,
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  InstancedBufferAttribute,
  InstancedMesh,
  LineBasicMaterial,
  LineDashedMaterial,
  LineSegments,
  Object3D,
  PlaneGeometry,
  Raycaster,
  Scene,
  ShaderMaterial,
  Vector2,
  type Intersection,
} from "three";
import {
  layoutNotes,
  nodeColor,
  noteGraphEdges,
} from "../../apps/web/src/graph-layout";
import { pickSphere, sphereMaterial } from "../../apps/web/src/sphere-material";
import palette from "../../brand/family-tokens.json";
import type { Arm, ArmOptions } from "./arm";

export function createIncumbent(options: ArmOptions): Arm {
  const { renderer, graph } = options;
  let started = performance.now();
  const items = layoutNotes(graph);
  const edges = noteGraphEdges(graph);
  const graphToLayoutMs = performance.now() - started;

  started = performance.now();
  const dark = options.theme === "night";
  // The default React Three Fiber applies to the shipping canvas.
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.info.autoReset = false;
  const index = new Map(items.map((item, i) => [item.id, i]));
  const ends = edges.map((e) => [index.get(e.from)!, index.get(e.to)!]);
  const position = new Float32Array(items.length * 3);
  items.forEach((item, i) => position.set(item.position, i * 3));

  const scene = new Scene();
  const emphasis = new InstancedBufferAttribute(
    new Float32Array(items.length),
    1,
  );
  const plane = new PlaneGeometry(2, 2);
  plane.setAttribute("emphasis", emphasis);
  const material = new ShaderMaterial(sphereMaterial(dark));
  const mesh = new InstancedMesh(plane, material, items.length);
  mesh.frustumCulled = false;
  mesh.raycast = pickSphere;
  scene.add(mesh);

  let lines: LineSegments[] = [];
  const clearLines = () => {
    for (const line of lines) {
      scene.remove(line);
      line.geometry.dispose();
      (line.material as LineBasicMaterial).dispose();
    }
    lines = [];
  };

  function setState(selected: number, matches: Set<number> | null) {
    const nearby = new Set<number>();
    for (const [a, b] of ends) {
      if (a === selected) nearby.add(b);
      if (b === selected) nearby.add(a);
    }
    const object = new Object3D();
    items.forEach((item, i) => {
      const focal = i === selected;
      const muted =
        selected >= 0
          ? !focal && !nearby.has(i)
          : Boolean(matches && !matches.has(i));
      const active = focal || (!muted && nearby.has(i));
      object.position.fromArray(item.position);
      object.scale.setScalar(
        focal ? 1.27 + item.radius * 0.75 : item.radius * (active ? 1.6 : 1),
      );
      object.updateMatrix();
      mesh.setMatrixAt(i, object.matrix);
      emphasis.setX(i, focal ? 2 : active ? 1 : muted ? -1 : 0);
      mesh.setColorAt(
        i,
        new Color(
          focal ? palette.olive : nodeColor(item.id),
        ).convertLinearToSRGB(),
      );
    });
    emphasis.needsUpdate = true;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor!.needsUpdate = true;
    mesh.computeBoundingSphere();

    // Like the shipping scene, edge batches are rebuilt when focus changes.
    clearLines();
    const batches = new Map<
      string,
      {
        suggested: boolean;
        highlighted: boolean;
        vertices: number[];
        distances: number[];
      }
    >();
    edges.forEach((edge, e) => {
      const [a, b] = ends[e];
      const highlighted = a === selected || b === selected;
      const key = `${edge.suggested}:${highlighted}`;
      let batch = batches.get(key);
      if (!batch)
        batches.set(
          key,
          (batch = {
            suggested: edge.suggested,
            highlighted,
            vertices: [],
            distances: [],
          }),
        );
      const from = items[a].position;
      const to = items[b].position;
      batch.vertices.push(...from, ...to);
      batch.distances.push(
        0,
        Math.hypot(from[0] - to[0], from[1] - to[1], from[2] - to[2]),
      );
    });
    for (const batch of batches.values()) {
      const geometry = new BufferGeometry();
      geometry.setAttribute(
        "position",
        new Float32BufferAttribute(batch.vertices, 3),
      );
      geometry.setAttribute(
        "lineDistance",
        new Float32BufferAttribute(batch.distances, 1),
      );
      const style = {
        color: dark ? palette.sand : palette.olive,
        transparent: true,
        opacity: batch.highlighted
          ? 0.95
          : selected >= 0
            ? 0.105
            : edges.length > 2500
              ? 0.08
              : 0.21,
        depthWrite: false,
      };
      const line = new LineSegments(
        geometry,
        batch.suggested
          ? new LineDashedMaterial({ ...style, dashSize: 0.19, gapSize: 0.07 })
          : new LineBasicMaterial(style),
      );
      line.frustumCulled = false;
      // No renderOrder, as in ExploreScene: three sorts both transparent
      // objects itself, and fidelity.mjs checks the result pixel for pixel.
      lines.push(line);
      scene.add(line);
    }
  }
  setState(-1, null);
  const setupMs = performance.now() - started;

  // Shipping policy: lower pixel density on slow frames while moving.
  const initialDpr = renderer.getPixelRatio();
  let frames = 0;
  let seconds = 0;
  const raycaster = new Raycaster();
  const pointer = new Vector2();

  return {
    position,
    timings: { graphToLayoutMs, dataLoadMs: null, setupMs },
    untimedMs: 0,
    // Every persisted link is drawn, with one segment each.
    quality: () => ({ tier: 0, segments: 1, density: 1 }),
    setState,
    render(_time, camera, target) {
      material.uniforms.focusDistance.value =
        camera.position.distanceTo(target);
      material.uniforms.detail.value = renderer.getPixelRatio() >= initialDpr;
      renderer.info.reset();
      renderer.render(scene, camera);
    },
    // As shipping: every motion frame counts, slow ones included, and the
    // first of a window only starts the clock.
    sample(ms) {
      if (options.quality !== "adaptive" || !(ms > 0)) return;
      if (frames++ === 0) return;
      seconds += ms / 1000;
      if (frames < 6 && seconds <= 0.12) return;
      const mean = seconds / (frames - 1);
      const width = renderer.domElement.clientWidth;
      const floor = Math.min(0.72, Math.max(0.48, 560 / width));
      const ratio = renderer.getPixelRatio();
      const next = Math.max(floor, ratio * Math.sqrt(1 / (60 * mean)));
      if (mean > 1 / 40 && next < ratio * 0.85) renderer.setPixelRatio(next);
      frames = seconds = 0;
    },
    reset() {
      frames = seconds = 0;
      renderer.setPixelRatio(initialDpr);
    },
    pick(ndcX, ndcY, camera) {
      camera.updateMatrixWorld();
      raycaster.setFromCamera(pointer.set(ndcX, ndcY), camera);
      const hits: Intersection[] = [];
      mesh.raycast(raycaster, hits);
      return hits[0]?.instanceId ?? -1;
    },
    engineBytes() {
      let bytes =
        mesh.instanceMatrix.array.byteLength +
        (mesh.instanceColor?.array.byteLength ?? 0);
      for (const geometry of [plane, ...lines.map((l) => l.geometry)]) {
        for (const attribute of Object.values(geometry.attributes))
          bytes += (attribute as Float32BufferAttribute).array.byteLength;
        bytes += geometry.index?.array.byteLength ?? 0;
      }
      return bytes;
    },
    dispose() {
      clearLines();
      plane.dispose();
      material.dispose();
      mesh.dispose();
    },
  };
}
