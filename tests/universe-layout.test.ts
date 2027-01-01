import { describe, expect, test } from "vitest";
import {
  PerspectiveCamera,
  Vector2,
  Vector3,
  type Mesh,
  type Scene,
  type ShaderMaterial,
  type WebGLRenderer,
} from "three";
import {
  hubness,
  layoutUniverse,
  universeRadius,
  unit,
  type LayoutInput,
} from "../apps/web/src/universe/layout";
import {
  drawnRadius,
  MAX_RADIUS,
  NoteState,
} from "../apps/web/src/universe/notes";
import {
  canvasRoom,
  createUniverse,
  linkCalm,
} from "../apps/web/src/universe/universe";
import {
  createQualityController,
  QUALITY_TIERS,
} from "../apps/web/src/universe/quality";

// Seven clusters of chained communities with a few bridges between them.
function topology(count: number, seed = 7): LayoutInput {
  const clusterNames = ["a", "b", "c", "d", "e", "f", "g"];
  const cluster = new Uint8Array(count);
  const community = new Uint32Array(count);
  const edges: number[] = [];
  const perCommunity = Math.max(1, Math.ceil(count / 70));
  for (let i = 0; i < count; i++) {
    community[i] = Math.floor(i / perCommunity);
    cluster[i] = community[i] % clusterNames.length;
    const inside = i % perCommunity;
    if (inside) edges.push(i - inside + Math.floor(inside / 3), i);
    if (i % 2) edges.push(Math.floor(i / 3), i);
  }
  return {
    count,
    seed,
    clusterNames,
    cluster,
    community,
    radius: new Float32Array(count).fill(0.1),
    edges: Uint32Array.from(edges),
  };
}

function extent(position: Float32Array) {
  let max = 0;
  for (let i = 0; i < position.length; i += 3)
    max = Math.max(
      max,
      Math.hypot(position[i], position[i + 1], position[i + 2]),
    );
  return max;
}

describe("layout", () => {
  const input = topology(2_000);
  const placed = layoutUniverse(input);

  test("is deterministic and responds to the seed", () => {
    expect(layoutUniverse(topology(2_000))).toEqual(placed);
    expect(layoutUniverse(topology(2_000, 8)).position).not.toEqual(
      placed.position,
    );
  });

  test("returns finite, bounded typed arrays", () => {
    expect(placed.position).toHaveLength(input.count * 3);
    expect(placed.drift).toHaveLength(input.count * 3);
    expect(placed.control).toHaveLength((input.edges.length / 2) * 3);
    for (const array of Object.values(placed))
      expect(array.every(Number.isFinite)).toBe(true);
    expect(extent(placed.position)).toBeLessThanOrEqual(30);
    for (let i = 0; i < input.count * 3; i += 3)
      expect(
        Math.hypot(...placed.drift.subarray(i, i + 3)),
      ).toBeLessThanOrEqual(0.15);
  });
});

test("clusters are separated in volume", () => {
  const input = topology(2_000);
  const { position } = layoutUniverse(input);
  let within = 0;
  let between = 0;
  const n = [0, 0];
  for (let a = 0; a < input.count; a += 7)
    for (let b = a + 1; b < input.count; b += 11) {
      const distance = Math.hypot(
        position[a * 3] - position[b * 3],
        position[a * 3 + 1] - position[b * 3 + 1],
        position[a * 3 + 2] - position[b * 3 + 2],
      );
      if (input.cluster[a] === input.cluster[b]) {
        within += distance;
        n[0]++;
      } else {
        between += distance;
        n[1]++;
      }
    }
  expect(within / n[0]).toBeLessThan((between / n[1]) * 0.55);
});

const span = (position: Float32Array, axis: number) => {
  const values = position.filter((_, i) => i % 3 === axis);
  return Math.max(...values) - Math.min(...values);
};

test("has depth, and turns upright for a portrait viewport", () => {
  const input = topology(2_000);
  const wide = layoutUniverse(input).position;
  expect(span(wide, 2)).toBeGreaterThan(span(wide, 1) * 0.6);
  expect(span(wide, 0)).toBeGreaterThan(span(wide, 1));
  const tall = layoutUniverse(input, { aspect: 390 / 844 }).position;
  expect(span(tall, 1)).toBeGreaterThan(span(tall, 0));
  expect(layoutUniverse(input, { aspect: 390 / 844 }).position).toEqual(tall);
  expect(extent(tall)).toBeLessThanOrEqual(30);
});

// Seven balanced clusters that only ever grow: note i and its links never
// change once written.
function growing(count: number): LayoutInput {
  const cluster = new Uint8Array(count);
  const community = new Uint32Array(count);
  const edges: number[] = [];
  for (let i = 0; i < count; i++) {
    const c = i % 7;
    const k = Math.floor(i / 7);
    const inside = k % 8;
    cluster[i] = c;
    community[i] = (k - inside) * 7 + c;
    if (inside)
      edges.push((k - 1 - Math.floor(unit(1, i, 1) * inside)) * 7 + c, i);
    if (inside > 1 && unit(1, i, 2) < 0.3) edges.push((k - inside) * 7 + c, i);
    const other = Math.floor(unit(1, i, 4) * i);
    if (i > 7 && unit(1, i, 3) < 0.2 && other !== i - 1) edges.push(other, i);
  }
  return {
    ...topology(0),
    count,
    cluster,
    community,
    radius: new Float32Array(count).fill(0.1),
    edges: Uint32Array.from(edges),
  };
}

test.each([20, 60, 120, 300, 1000])(
  "one more linked note barely moves a %i note archive",
  (count) => {
    let before = layoutUniverse(growing(count)).position;
    for (let next = count + 1; next <= count + 20; next++) {
      const after = layoutUniverse(growing(next)).position;
      const moved = Array.from(
        { length: next - 1 },
        (_, i) =>
          Math.hypot(
            after[i * 3] - before[i * 3],
            after[i * 3 + 1] - before[i * 3 + 1],
            after[i * 3 + 2] - before[i * 3 + 2],
          ) / universeRadius(next),
      ).sort((a, b) => a - b);
      expect(moved[moved.length >> 1]).toBeLessThan(0.03);
      expect(moved[Math.floor(moved.length * 0.95)]).toBeLessThan(0.08);
      before = after;
    }
  },
);

// Enough of a renderer to place notes and pick them without a GPU.
function host(ratio = 2) {
  let current = ratio;
  const renderer = {
    extensions: { has: () => false },
    info: { autoReset: true },
    getPixelRatio: () => current,
    setPixelRatio: (next: number) => (current = next),
    getSize: (target: Vector2) => target.set(1000, 1000),
  };
  return renderer as unknown as WebGLRenderer;
}

describe("pick", () => {
  const camera = new PerspectiveCamera(50, 1, 0.1, 100);
  // Far enough that only the largest of these notes reaches the size cap.
  camera.position.set(0, 0, 20);
  camera.updateMatrixWorld();
  // A universe of notes at the given x offsets in the focal plane.
  const universe = (xs: number[], states: number[]) => {
    const made = createUniverse(host());
    made.setData(
      { ...growing(xs.length), suggested: new Uint8Array(64) },
      { position: Float32Array.from(xs.flatMap((x) => [x, 0, 0])) },
    );
    made.setState(Uint8Array.from(states));
    return made;
  };
  const at = (x: number) => new Vector3(x, 0, 0).project(camera).x;

  test("covers the enlarged size a note is drawn at", () => {
    const { normal, focal, neighbour } = NoteState;
    expect(universe([0], [normal]).pick(at(0.5), 0, camera)).toBe(-1);
    expect(universe([0], [neighbour]).pick(at(0.43), 0, camera)).toBe(0);
    expect(universe([0], [focal]).pick(at(0.5), 0, camera)).toBe(0);
  });

  test("prefers a direct hit to a near miss, and active notes in a tie", () => {
    const { normal, neighbour } = NoteState;
    const apart = universe([0, 0.46], [normal, neighbour]);
    expect(apart.pick(at(0), 0, camera)).toBe(0);
    const stacked = universe([0, 0.2], [normal, neighbour]);
    expect(stacked.pick(at(0.1), 0, camera)).toBe(1);
  });
});

test("scales the host's pixel ratio and never restores a stale one", () => {
  const renderer = host(2);
  const universe = createUniverse(renderer);
  universe.setQuality(QUALITY_TIERS[1], 2);
  expect(renderer.getPixelRatio()).toBeCloseTo(1.7);
  universe.setQuality(QUALITY_TIERS[1], 1);
  expect(renderer.getPixelRatio()).toBeCloseTo(0.85);
  renderer.setPixelRatio(3);
  universe.dispose();
  expect(renderer.getPixelRatio()).toBe(3);
});

test.each([0, 1, 3, 50])("a sparse archive of %i stays legible", (count) => {
  const placed = layoutUniverse(topology(count));
  expect(placed.position).toHaveLength(count * 3);
  expect(placed.position.every(Number.isFinite)).toBe(true);
  expect(placed.control.every(Number.isFinite)).toBe(true);
  expect(extent(placed.position)).toBeLessThan(15);
  for (let a = 0; a < count; a++)
    for (let b = a + 1; b < count; b++)
      expect(
        Math.hypot(
          ...[0, 1, 2].map(
            (k) => placed.position[a * 3 + k] - placed.position[b * 3 + k],
          ),
        ),
      ).toBeGreaterThan(0.1);
});

test("places 100K notes within 5 s, a loose bound for a shared machine", () => {
  const input = topology(100_000);
  const start = performance.now();
  const placed = layoutUniverse(input);
  expect(performance.now() - start).toBeLessThan(5_000);
  expect(placed.position.every(Number.isFinite)).toBe(true);
}, 30_000);

describe("quality controller", () => {
  const feed = (
    quality: ReturnType<typeof createQualityController>,
    ms: number,
    windows: number,
  ) => {
    const changes: number[] = [];
    for (let i = 0; i < windows * 10; i++)
      if (quality.sample(ms)) changes.push(quality.index);
    return changes;
  };
  const controller = () => createQualityController({ target: 60, window: 10 });
  const last = QUALITY_TIERS.length - 1;
  // A GPU-bound device on which every tier saves some time.
  const bound = (
    quality: ReturnType<typeof createQualityController>,
    windows: number,
  ) => {
    const changes: number[] = [];
    for (let i = 0; i < windows * 10; i++)
      if (quality.sample(80 * 0.85 ** quality.index))
        changes.push(quality.index);
    return changes;
  };

  test("holds at target and ignores isolated stalls", () => {
    const quality = controller();
    expect(feed(quality, 16.7, 20)).toEqual([]);
    for (let i = 0; i < 300; i++)
      quality.sample(i % 10 ? 16.7 : i % 20 ? 60 : 900);
    expect(quality.index).toBe(0);
  });

  test.each([20, 33.3])("learns a display capped at %f ms", (ms) => {
    const quality = controller();
    expect(feed(quality, ms, 60)).toEqual([1, 2, 0]);
    expect(quality.index).toBe(0);
  });

  test("keeps cutting for a device that is simply slow", () => {
    const quality = controller();
    feed(quality, 300, 20);
    expect(quality.index).toBe(last);
  });

  test("steps down one tier at a time and reduces links last", () => {
    expect(bound(controller(), 30)).toEqual(
      QUALITY_TIERS.slice(1).map((_, i) => i + 1),
    );
    const reduced = QUALITY_TIERS.findIndex((t) => t.linkDensity < 1);
    expect(QUALITY_TIERS.slice(reduced).every((t) => t.linkDensity < 1)).toBe(
      true,
    );
    expect(QUALITY_TIERS[reduced - 1].glow).toBe(false);
  });

  test("recovers fully once frames are cheap again", () => {
    const quality = controller();
    bound(quality, 30);
    expect(quality.index).toBe(last);
    feed(quality, 16.7, 100);
    expect(quality.index).toBe(0);
  });

  test("backs off instead of oscillating", () => {
    const quality = controller();
    let upgrades = 0;
    let last = 0;
    // Only tier 2 and below can hold the target on this imaginary device.
    for (let i = 0; i < 20_000; i++) {
      quality.sample(quality.index < 2 ? 30 : 16.7);
      if (quality.index < last) upgrades++;
      last = quality.index;
    }
    expect(upgrades).toBeLessThanOrEqual(36);
    expect(quality.index).toBeLessThanOrEqual(2);
  });
});

describe("hubness", () => {
  const most = (degree: number[]) =>
    Math.max(...hubness(Uint32Array.from(degree)));

  test("makes no hubs where nearly every note has the same degree", () => {
    const flat = [
      ...Array<number>(24).fill(0),
      ...Array<number>(48).fill(2),
      ...Array<number>(472).fill(3),
    ];
    expect(most(flat)).toBeLessThan(64);
    expect(hubness(Uint32Array.from(flat))[0]).toBe(0);
  });

  test("lights the notes that stand out with many links", () => {
    const heavy = [...Array<number>(500).fill(2), 60, 80, 90, 100];
    const hub = hubness(Uint32Array.from(heavy));
    expect(hub[503]).toBe(255);
    expect(hub[0]).toBeLessThan(16);
  });

  test("needs an absolute link count, and copes with no links", () => {
    expect(most([1, 1, 1, 1, 4])).toBeLessThan(180);
    expect(most([0, 0, 0])).toBe(0);
    expect(most([])).toBe(-Infinity);
  });
});

test("a note is never drawn past the size cap, and small canvases take less light", () => {
  expect(drawnRadius(4, 2)).toBe(4);
  expect(drawnRadius(1, 2)).toBe(2);
  expect(drawnRadius(400, 2)).toBe(MAX_RADIUS);
  const camera = new PerspectiveCamera(50, 1, 0.01, 100);
  camera.position.set(0, 0, 0.5);
  camera.updateMatrixWorld();
  const made = createUniverse(host());
  made.setData(
    { ...growing(1), suggested: new Uint8Array(0) },
    { position: new Float32Array(3) },
  );
  // 40 px from the centre of a note that would otherwise fill the view.
  expect(made.pick(0.08, 0, camera, 0)).toBe(-1);
  expect(made.pick(0.04, 0, camera, 0)).toBe(0);
  expect(canvasRoom(1440, 800)).toBe(1);
  expect(canvasRoom(390, 640)).toBeLessThan(0.75);
  expect(canvasRoom(0, 0)).toBe(1);
});

test("pick reaches past the drawn note only as far as the slop", () => {
  const camera = new PerspectiveCamera(50, 1, 0.1, 100);
  camera.position.set(0, 0, 10);
  camera.updateMatrixWorld();
  const made = createUniverse(host());
  made.setData(
    { ...growing(1), suggested: new Uint8Array(0) },
    { position: new Float32Array(3) },
  );
  const x = new Vector3(0.5, 0, 0).project(camera).x;
  expect(made.pick(0, 0, camera, 0)).toBe(0);
  expect(made.pick(x, 0, camera)).toBe(-1);
  expect(made.pick(x, 0, camera, 60)).toBe(0);
  // Just outside the note: the default slop takes it, no slop does not.
  let edge = 0;
  while (made.pick(edge + 0.001, 0, camera, 0) === 0) edge += 0.001;
  expect(made.pick(edge + 0.008, 0, camera)).toBe(0);
  expect(made.pick(edge + 0.008, 0, camera, 0)).toBe(-1);
});

test.each([false, true])(
  "with allLinks %s the lowest tier keeps every link",
  (allLinks) => {
    let drawn: Scene | undefined;
    const renderer = Object.assign(host(), {
      info: { autoReset: true, reset: () => {}, render: {} },
      getDrawingBufferSize: (target: Vector2) => target.set(1000, 1000),
      getClearAlpha: () => 0,
      getClearColor: () => {},
      setClearColor: () => {},
      render: (scene: Scene) => (drawn = scene),
    });
    const made = createUniverse(renderer, { allLinks });
    made.setQuality(QUALITY_TIERS[QUALITY_TIERS.length - 1]);
    made.render(0, new PerspectiveCamera());
    const densities = drawn!.children.flatMap((child) => {
      const u = ((child as Mesh).material as ShaderMaterial).uniforms;
      return u.uDensity ? [u.uDensity.value as number] : [];
    });
    expect(densities).toEqual([
      allLinks ? 1 : QUALITY_TIERS.at(-1)!.linkDensity,
    ]);
  },
);

// A notebook as the app builds it: stable keys and community labels, linked
// chains in some clusters and one loose cloud for unlinked notes in each.
interface Note {
  key: number;
  cluster: number;
  community: number;
  links: number[];
}
function notebook(count: number, linked: boolean): Note[] {
  return Array.from({ length: count }, (_, i) => {
    const cluster = Math.floor(unit(3, i, 1) * 5);
    const chain = linked && unit(3, i, 2) < 0.8;
    const group = Math.floor(i / 12);
    const key = Math.floor(unit(3, i, 3) * 2 ** 32);
    return {
      key,
      cluster: chain ? group % 5 : cluster,
      community: chain
        ? Math.floor(unit(3, group, 4) * 2 ** 31)
        : 0xffff0000 + cluster,
      links: chain && i % 12 ? [Math.floor(unit(3, i - 1, 3) * 2 ** 32)] : [],
    };
  });
}
function place(notes: Note[]) {
  const index = new Map(notes.map((note, i) => [note.key, i]));
  const edges = notes.flatMap((note, i) =>
    note.links.flatMap((key) => (index.has(key) ? [index.get(key)!, i] : [])),
  );
  const { position } = layoutUniverse({
    count: notes.length,
    seed: 1,
    clusterNames: ["a", "b", "c", "d", "e"],
    cluster: Uint8Array.from(notes, (n) => n.cluster),
    community: Uint32Array.from(notes, (n) => n.community),
    key: Uint32Array.from(notes, (n) => n.key),
    radius: new Float32Array(notes.length),
    edges: Uint32Array.from(edges),
  });
  return new Map(
    notes.map((n, i) => [n.key, position.subarray(i * 3, i * 3 + 3)]),
  );
}
function disturbance(before: Note[], after: Note[]) {
  const a = place(before);
  const b = place(after);
  const moved = before
    .filter((n) => b.has(n.key))
    .map((n) => {
      const [p, q] = [a.get(n.key)!, b.get(n.key)!];
      return (
        Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]) /
        universeRadius(after.length)
      );
    })
    .sort((x, y) => x - y);
  return { median: moved[moved.length >> 1], max: moved.at(-1)! };
}

test.each([20, 544, 2500])(
  "removing or backdating an unlinked note among %i moves little",
  (count) => {
    for (const linked of [false, true]) {
      const notes = notebook(count, linked);
      const targets = new Set(notes.flatMap((n) => n.links));
      const loose = notes.findIndex(
        (n) => !n.links.length && !targets.has(n.key),
      );
      const removed = notes.filter((_, i) => i !== loose);
      for (const change of [
        disturbance(notes, removed),
        disturbance(removed, notes),
      ]) {
        expect(change.median).toBeLessThan(0.02);
        expect(change.max).toBeLessThan(0.08);
      }
    }
  },
);

test("links are calmed only when they are both crowded and long", () => {
  // The 1K benchmark scene, and a crowd of short links however dense.
  expect(linkCalm(0.039, 0.04)).toBe(1);
  expect(linkCalm(3.4, 0.03)).toBe(1);
  // Long links that hardly cover the canvas.
  expect(linkCalm(0.01, 0.4)).toBe(1);
  expect(linkCalm(0, 0)).toBe(1);
  const desktop = linkCalm(0.16, 0.22, 1.2);
  const phone = linkCalm(0.42, 0.29, 1.2);
  expect(desktop).toBeLessThan(0.3);
  expect(phone).toBeLessThan(desktop);
  expect(phone).toBeGreaterThan(0);
  // It falls smoothly, with no step at the threshold.
  expect(linkCalm(0.0401, 0.3)).toBeGreaterThan(0.99);
  expect(linkCalm(0.16, 0.071)).toBeGreaterThan(0.99);
});

test("with keys, a cluster's unlinked notes hold its middle", () => {
  const count = 400;
  const loose = Uint32Array.from({ length: count }, (_, i) => i % 5);
  const made = (key?: Uint32Array) =>
    layoutUniverse({
      count,
      seed: 1,
      clusterNames: ["a", "b", "c", "d", "e"],
      cluster: Uint8Array.from(loose),
      community: loose.map((c) => 0xffff0000 + c),
      key,
      radius: new Float32Array(count),
      edges: new Uint32Array(0),
    }).position;
  const centres = (position: Float32Array) =>
    [0, 1, 2, 3, 4].map((c) =>
      [0, 1, 2].map((k) => {
        let sum = 0;
        for (let i = c; i < count; i += 5) sum += position[i * 3 + k];
        return sum / (count / 5);
      }),
    );
  const keyed = centres(made(Uint32Array.from(loose, (_, i) => i * 7919)));
  centres(made()).forEach((plain, c) => {
    const apart = Math.hypot(...plain.map((v, k) => v - keyed[c][k]));
    expect(apart).toBeLessThan(0.05 * universeRadius(count));
  });
});
