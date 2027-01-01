// Deterministic volumetric placement. No DOM or three.js, so it can run in a
// worker. Positions only ever express real structure: cluster, community and
// persisted links.
//
// Spatial familiarity (PRD 8.4): nothing here is decided by ranking live counts
// or degrees. Places come from stable identity (cluster index, community label,
// note order), and sizes change continuously, so one more note moves little.
export type LinkStyle = "straight" | "bundled";

export interface UniverseTopology {
  count: number;
  seed: number;
  clusterNames: string[];
  cluster: Uint8Array;
  /** Notes with equal labels form a community. */
  community: Uint32Array;
  /**
   * A stable value per note for its random draws, so that adding or removing a
   * note leaves the others where they were. Defaults to the note's index.
   * With keys, community labels are read as stable values too: neither their
   * size nor their order decides anything.
   */
  key?: Uint32Array;
  radius: Float32Array;
  /** Note index pairs [a0, b0, a1, b1, ...]. */
  edges: Uint32Array;
  suggested: Uint8Array;
}
export type LayoutInput = Omit<UniverseTopology, "suggested">;

export interface UniversePlacement {
  position: Float32Array;
  control?: Float32Array;
  drift?: Float32Array;
}

export interface LayoutOptions {
  links?: LinkStyle;
  /** Viewport width / height. Below 0.8 the clusters stack for portrait. */
  aspect?: number;
}

type Vec = [number, number, number];
const GOLDEN = Math.PI * (3 - Math.sqrt(5));

function hash(a: number, b: number) {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ b;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  return (h ^ (h >>> 16)) >>> 0;
}
/** Uniform [0, 1) that depends only on its arguments, not on call order. */
export function unit(seed: number, index: number, channel: number) {
  return hash(hash(seed, channel), index) / 4294967296;
}

function direction(seed: number, index: number, channel: number): Vec {
  const z = unit(seed, index, channel) * 2 - 1;
  const a = unit(seed, index, channel + 1) * Math.PI * 2;
  const s = Math.sqrt(1 - z * z);
  return [Math.cos(a) * s, Math.sin(a) * s, z];
}

/** Radius of the whole universe. Sparse archives occupy a small one. */
export function universeRadius(count: number) {
  return Math.min(27, 3.2 * Math.cbrt(count) + 1);
}

export function noteDegrees(count: number, edges: Uint32Array) {
  const degree = new Uint32Array(count);
  for (let i = 0; i < edges.length; i++) degree[edges[i]]++;
  return degree;
}

/** Compressed adjacency: neighbours of i are list[start[i] .. start[i+1]]. */
export function adjacency(count: number, edges: Uint32Array) {
  const start = new Uint32Array(count + 1);
  for (let i = 0; i < edges.length; i++) start[edges[i] + 1]++;
  for (let i = 0; i < count; i++) start[i + 1] += start[i];
  const cursor = start.slice(0, count);
  const list = new Uint32Array(edges.length);
  const link = new Uint32Array(edges.length);
  for (let e = 0; e < edges.length; e += 2) {
    const a = edges[e];
    const b = edges[e + 1];
    link[cursor[a]] = link[cursor[b]] = e / 2;
    list[cursor[a]++] = b;
    list[cursor[b]++] = a;
  }
  return { start, list, link };
}

// One fixed direction per cluster index, deliberately uneven: some sit near
// the eye and read large, others recede. x right, y up, z toward the camera.
const SLOTS: Vec[] = [
  [0, 0, 0.05],
  [-0.78, -0.1, 0.46],
  [0.9, 0.16, -0.5],
  [0.4, 0.58, 0.16],
  [0.72, -0.34, 0.5],
  [-0.3, -0.6, -0.2],
  [-0.52, 0.48, -0.5],
  [-0.94, 0.3, 0],
  [1, -0.04, 0.02],
  [0.32, 0.26, -0.92],
  [-0.26, -0.3, 0.86],
  [0.56, 0.6, -0.4],
];

function clusterCentre(
  seed: number,
  c: number,
  R: number,
  portrait: boolean,
): Vec {
  const d = SLOTS[c] ?? direction(seed, c, 15);
  const [x, y, z] = portrait ? [d[1] * 0.76, d[0] * 1.15, d[2]] : d;
  const reach = R * 0.92 * (0.95 + 0.1 * unit(seed, c, 11));
  const jitter = direction(seed, c, 13);
  return [
    x * reach + jitter[0] * R * 0.04,
    y * reach + jitter[1] * R * 0.04,
    z * reach + jitter[2] * R * 0.04,
  ];
}

const frac = (v: number) => v - Math.floor(v);

export function layoutUniverse(
  t: LayoutInput,
  options: LayoutOptions = {},
): { position: Float32Array; control: Float32Array; drift: Float32Array } {
  const { count, seed, edges, cluster, community, key } = t;
  const own = (i: number) => (key ? key[i] : i);
  const portrait = (options.aspect ?? 1.6) < 0.8;
  const position = new Float32Array(count * 3);
  const drift = new Float32Array(count * 3);
  const R = universeRadius(count);
  let clusters = t.clusterNames.length;
  for (let i = 0; i < count; i++) clusters = Math.max(clusters, cluster[i] + 1);
  const population = new Array<number>(clusters).fill(0);
  for (let i = 0; i < count; i++) population[cluster[i]]++;
  const largest = Math.max(1, ...population);
  // A single dominant cluster may fill the space; the allowance fades away as
  // others grow, rather than switching off when a second one appears.
  const alone = Math.min(1, Math.max(0, (2 * largest) / (count || 1) - 1));
  // Cluster size follows population.
  const spreads = population.map(
    (n) =>
      R *
      (0.28 + 0.42 * alone) *
      (0.25 + 0.75 * ((n + 3) / (largest + 3)) ** 0.7),
  );
  const centres = population.map((_, c) => clusterCentre(seed, c, R, portrait));
  const { start, list } = adjacency(count, edges);

  // Communities, densely renumbered in order of first appearance.
  const index = new Map<number, number>();
  const of = new Uint32Array(count);
  const sizes: number[] = [];
  const labels: number[] = [];
  const parentCluster: number[] = [];
  for (let i = 0; i < count; i++) {
    let m = index.get(community[i]);
    if (m === undefined) {
      m = sizes.length;
      index.set(community[i], m);
      sizes.push(0);
      labels.push(community[i]);
      parentCluster.push(cluster[i]);
    }
    of[i] = m;
    sizes[m]++;
  }
  const communities = sizes.length;

  // Where each community is pulled by its links to other clusters.
  const pull = new Float64Array(communities * 3);
  const external = new Uint32Array(communities);
  for (let e = 0; e < edges.length; e += 2) {
    for (let side = 0; side < 2; side++) {
      const a = edges[e + side];
      const b = edges[e + (side ^ 1)];
      if (cluster[a] === cluster[b]) continue;
      const m = of[a];
      for (let k = 0; k < 3; k++)
        pull[m * 3 + k] += centres[cluster[b]][k] - centres[cluster[a]][k];
      external[m]++;
    }
  }

  // Each cluster's lowest label keeps its middle. Stable labels have no
  // meaningful order, and picking one would move a lobe when another appears.
  // With keys the middle belongs instead to the notes that link to nothing in
  // their community, which is a property of the community alone.
  const woven = new Uint8Array(communities);
  for (let e = 0; e < edges.length; e += 2)
    if (of[edges[e]] === of[edges[e + 1]]) woven[of[edges[e]]] = 1;
  const middle = new Array<number>(clusters).fill(Infinity);
  for (let i = 0; !key && i < count; i++)
    middle[cluster[i]] = Math.min(middle[cluster[i]], community[i]);

  // Large archives keep air between neighbourhoods.
  const tight = 1 / (1 + 0.42 * Math.max(0, Math.log10(count / 1000)));
  // Small archives need room for each sphere to stand apart.
  const small = Math.min(1, Math.max(0, (700 - count) / 400));
  const centre = new Float64Array(communities * 3);
  const reach = new Float64Array(communities);
  for (let m = 0; m < communities; m++) {
    const c = parentCluster[m];
    const label = labels[m];
    const Rc = spreads[c];
    // A low-discrepancy sequence on the label spreads the lobes evenly without
    // ever depending on how many there are.
    const y = 2 * frac(0.5 + label * 0.7548776662) - 1;
    const a = 2 * Math.PI * frac(label * 0.5698402909) + c;
    const ring = Math.sqrt(1 - y * y);
    let d: Vec = [Math.cos(a) * ring, y * 0.8, Math.sin(a) * ring];
    const length = Math.hypot(pull[m * 3], pull[m * 3 + 1], pull[m * 3 + 2]);
    if (length) {
      const bias = 0.9 * Math.min(1, (2 * external[m]) / (sizes[m] + 8));
      for (let k = 0; k < 3; k++) d[k] += (pull[m * 3 + k] / length) * bias;
    }
    const norm = Math.hypot(...d) || 1;
    d = [d[0] / norm, d[1] / norm, d[2] / norm];
    const distance = (key ? !woven[m] : label === middle[c])
      ? 0
      : Rc * (0.4 + 0.6 * Math.sqrt(frac(0.5 + label * 0.6180339887)));
    for (let k = 0; k < 3; k++)
      centre[m * 3 + k] = centres[c][k] + d[k] * distance;
    const rc = Rc * Math.min(1, 1.05 * Math.cbrt(sizes[m] / population[c]));
    reach[m] = Math.max(rc * tight, 1.25 * Math.cbrt(sizes[m]) * small);
  }

  // Grow each community as a tree in note order: a note hangs from the oldest
  // note it links to, so appending never re-parents an older one.
  const depth = new Uint16Array(count);
  const rooted = new Uint8Array(communities);
  for (let i = 0; i < count; i++) {
    const m = of[i];
    const rc = reach[m];
    const cx = centre[m * 3];
    const cy = centre[m * 3 + 1];
    const cz = centre[m * 3 + 2];
    let p = i;
    let kin = false;
    for (let n = start[i]; n < start[i + 1]; n++)
      if (of[list[n]] === m) {
        kin = true;
        p = Math.min(p, list[n]);
      }
    if (p === i) {
      const d = direction(seed, own(i), 31);
      // With keys, an unlinked note never takes the middle, which would pass to
      // another note when it was removed.
      const loose = !!key && !kin;
      const out =
        loose || rooted[m]
          ? rc * (0.25 + 1.05 * Math.sqrt(unit(seed, own(i), 33)))
          : 0;
      if (!loose) rooted[m] = 1;
      position[i * 3] = cx + d[0] * out;
      position[i * 3 + 1] = cy + d[1] * out;
      position[i * 3 + 2] = cz + d[2] * out;
      continue;
    }
    depth[i] = depth[p] + 1;
    const px = position[p * 3] - cx;
    const py = position[p * 3 + 1] - cy;
    const pz = position[p * 3 + 2] - cz;
    const pd = Math.hypot(px, py, pz);
    const u = unit(seed, own(i), 35);
    const step =
      depth[i] === 1
        ? rc * (0.22 + 1.05 * u * u)
        : rc * (0.2 + 0.4 * u) * Math.max(0.3, 0.74 ** (depth[i] - 2));
    const v = direction(seed, own(i), 37);
    const outward = pd > 0.001 ? 1.15 / pd : 0;
    let dx = v[0] + px * outward;
    let dy = v[1] + py * outward;
    let dz = v[2] + pz * outward;
    const norm = step / (Math.hypot(dx, dy, dz) || 1);
    dx = px + dx * norm;
    dy = py + dy * norm;
    dz = pz + dz * norm;
    // Compress outliers softly; a hard limit would draw a visible shell.
    const far = Math.hypot(dx, dy, dz);
    const soft = rc * (1 + 0.9 * unit(seed, own(i), 39));
    const keep =
      far > rc
        ? (rc + (soft - rc) * Math.tanh((far - rc) / (soft - rc || 1))) / far
        : 1;
    position[i * 3] = cx + dx * keep;
    position[i * 3 + 1] = cy + dy * keep;
    position[i * 3 + 2] = cz + dz * keep;
  }

  // Bridge notes reach toward the communities of older notes they link to;
  // leaf bridges furthest, which draws tendrils between neighbourhoods.
  const reachOut = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const m = of[i];
    let x = 0;
    let y = 0;
    let z = 0;
    let n = 0;
    let older = 0;
    for (let k = start[i]; k < start[i + 1]; k++) {
      if (list[k] > i) continue;
      older++;
      const other = of[list[k]];
      if (other === m) continue;
      x += centre[other * 3] - position[i * 3];
      y += centre[other * 3 + 1] - position[i * 3 + 1];
      z += centre[other * 3 + 2] - position[i * 3 + 2];
      n++;
    }
    if (!n) continue;
    const share = n / older;
    const u = unit(seed, own(i), 41);
    const amount = (share * (older <= 3 ? 0.08 + 0.4 * u * u : 0.07 * u)) / n;
    reachOut[i * 3] = x * amount;
    reachOut[i * 3 + 1] = y * amount;
    reachOut[i * 3 + 2] = z * amount;
  }

  const motion = count > 1 ? 1 : 0;
  for (let i = 0; i < count; i++) {
    const label = community[i];
    const d = direction(seed, label, 51);
    const amplitude = motion * (0.05 + 0.08 * unit(seed, label, 53));
    for (let k = 0; k < 3; k++) {
      position[i * 3 + k] += reachOut[i * 3 + k];
      drift[i * 3 + k] = d[k] * amplitude;
    }
  }
  contain(position);
  const control = controlPoints(t, position, options.links ?? "bundled");
  return { position, control, drift };
}

// Fit the universe with a fixed factor, then draw in only the rare stray, each
// on its own. Rescaling or re-centring the whole by its extremes would move
// every note at once.
function contain(position: Float32Array) {
  for (let i = 0; i < position.length; i += 3) {
    const far =
      Math.hypot(position[i], position[i + 1], position[i + 2]) * SCALE;
    const keep = far > 27 ? (27 + 2.8 * Math.tanh((far - 27) / 2.8)) / far : 1;
    for (let k = 0; k < 3; k++) position[i + k] *= SCALE * keep;
  }
}
const SCALE = 0.78;

export function controlPoints(
  t: Pick<LayoutInput, "count" | "cluster" | "community" | "edges">,
  position: Float32Array,
  style: LinkStyle,
) {
  const { edges, cluster, community } = t;
  const mean = new Float64Array(256 * 3);
  const size = new Uint32Array(256);
  for (let i = 0; i < t.count; i++) {
    const c = cluster[i];
    size[c]++;
    for (let k = 0; k < 3; k++) mean[c * 3 + k] += position[i * 3 + k];
  }
  for (let c = 0; c < 256; c++)
    for (let k = 0; k < 3; k++) mean[c * 3 + k] /= size[c] || 1;

  const control = new Float32Array((edges.length / 2) * 3);
  for (let e = 0; e < edges.length / 2; e++) {
    const a = edges[e * 2];
    const b = edges[e * 2 + 1];
    const ca = cluster[a] * 3;
    const cb = cluster[b] * 3;
    const ax = position[a * 3];
    const ay = position[a * 3 + 1];
    const az = position[a * 3 + 2];
    const bx = position[b * 3];
    const by = position[b * 3 + 1];
    const bz = position[b * 3 + 2];
    let x = (ax + bx) / 2;
    let y = (ay + by) / 2;
    let z = (az + bz) / 2;
    if (style === "bundled" && cluster[a] !== cluster[b]) {
      // Share a waist between the two clusters, slightly toward the centre.
      x += ((mean[ca] + mean[cb]) * 0.42 - x) * 0.62;
      y += ((mean[ca + 1] + mean[cb + 1]) * 0.42 - y) * 0.62;
      z += ((mean[ca + 2] + mean[cb + 2]) * 0.42 - z) * 0.62;
    } else if (style === "bundled" && community[a] !== community[b]) {
      x += (mean[ca] - x) * 0.45;
      y += (mean[ca + 1] - y) * 0.45;
      z += (mean[ca + 2] - z) * 0.45;
    } else if (style === "bundled") {
      const ox = x - mean[ca];
      const oy = y - mean[ca + 1];
      const oz = z - mean[ca + 2];
      const bow =
        (Math.hypot(bx - ax, by - ay, bz - az) * 0.07) /
        (Math.hypot(ox, oy, oz) || 1);
      x += ox * bow;
      y += oy * bow;
      z += oz * bow;
    }
    control[e * 3] = x;
    control[e * 3 + 1] = y;
    control[e * 3 + 2] = z;
  }
  return control;
}

/** Fewer links than this never makes a full hub, however quiet the notebook. */
const HUB_LINKS = 8;
/**
 * 0 for an isolated note, 255 for a hub. A hub has many links in absolute terms
 * and many more than this notebook's typical linked note; where nearly every
 * note has the same degree, none of them is one.
 */
export function hubness(degree: Uint32Array) {
  const sorted = degree.slice().sort();
  const linked = sorted.subarray(sorted.lastIndexOf(0) + 1);
  const typical = linked[(linked.length - 1) >> 1] ?? 1;
  const top = Math.log1p(
    Math.max(HUB_LINKS, sorted[Math.floor((sorted.length - 1) * 0.995)] ?? 0),
  );
  return Uint8Array.from(degree, (d) => {
    const t = Math.max(0, Math.min(1, (d / typical - 1) / 1.5));
    const stands = 0.35 + 0.65 * t * t * (3 - 2 * t);
    return Math.round(255 * stands * Math.min(1, Math.log1p(d) / top) ** 1.4);
  });
}
