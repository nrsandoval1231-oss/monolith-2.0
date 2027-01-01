import {
  Color,
  Scene,
  Vector2,
  Vector3,
  type InstancedBufferAttribute,
  type PerspectiveCamera,
  type WebGLRenderer,
} from "three";
import { createLight, supportsLight } from "./bloom";
import { boundsOf, fitDistance } from "./camera";
import { createFilaments, LinkState } from "./filaments";
import {
  adjacency,
  controlPoints,
  layoutUniverse,
  noteDegrees,
  unit,
  type LinkStyle,
  type UniversePlacement,
  type UniverseTopology,
  hubness,
} from "./layout";
import {
  createNotes,
  emphasis,
  leastPixels,
  drawnRadius,
  NoteState,
  sharedUniforms,
} from "./notes";
import { QUALITY_TIERS, type QualityTier } from "./quality";
import { canvasToken, clusterTones, srgb, type UniverseTheme } from "./theme";

/**
 * Night only: "bloom" accumulates HDR light and tone maps it; "halo" draws
 * straight to the canvas, which is also the fallback and low quality path.
 */
export type GlowStyle = "halo" | "bloom";

export interface UniverseOptions {
  theme?: UniverseTheme;
  links?: LinkStyle;
  glow?: GlowStyle;
  /** Draw every persisted link at every quality tier. */
  allLinks?: boolean;
  reducedMotion?: boolean;
  /** Viewport width / height for the layout; defaults to the canvas size. */
  aspect?: number;
  /** Paint the theme canvas before drawing. Disable to composite over DOM. */
  background?: boolean;
}

/** Field of view the host frames the universe with, in degrees. */
const FOV = 48;
/** No resting link of a calmed tangle is fainter than this, before dimming. */
export const LEAST_LIT = 0.012;
export const LEAST_GLOW = 0.028;
export const LEAST_INK = 0.045;
/** Link coverage of the 1K benchmark scene, which keeps its full light. */
const CLEAR_COVERAGE = 0.04;
/**
 * Gain on resting links. coverage is their total length times width over the
 * canvas area; length is the mean link length over the canvas's side. A tangle
 * needs both: many short links inside clusters read well however many.
 */
export function linkCalm(coverage: number, length: number, power = 0.7) {
  if (!(coverage > CLEAR_COVERAGE)) return 1;
  const t = Math.max(0, Math.min(1, (length - 0.07) / 0.07));
  const long = t * t * (3 - 2 * t);
  return 1 - long * (1 - (CLEAR_COVERAGE / coverage) ** power);
}
/** Share of full light a canvas of this CSS size has room for. */
export function canvasRoom(width: number, height: number) {
  const share = (width * height) / 700000;
  return share > 0 ? Math.max(0.55, Math.min(1, share ** 0.35)) : 1;
}
/** Display multiplier on note radius. Uniform, so length stays comparable. */
export function radiusScale(count: number) {
  if (count <= 6) return 3.2;
  return Math.max(0.42, Math.min(2.2, 1.6 * (1000 / count) ** 0.3));
}

/** Relative luminance of an sRGB colour under the given response curve. */
function luminance(color: readonly number[], power: number) {
  return (
    0.2126 * color[0] ** power +
    0.7152 * color[1] ** power +
    0.0722 * color[2] ** power
  );
}

export function createUniverse(
  renderer: WebGLRenderer,
  options: UniverseOptions = {},
) {
  let theme = options.theme ?? "night";
  let links = options.links ?? "bundled";
  let reducedMotion = options.reducedMotion ?? false;
  const glow = options.glow ?? "bloom";
  const capable = supportsLight(renderer);
  const background = options.background ?? true;
  // The host owns the pixel ratio; tiers only scale the base it supplies.
  let base = renderer.getPixelRatio();
  let applied: number | null = null;

  const shared = sharedUniforms();
  const notes = createNotes(shared);
  const filaments = createFilaments(shared);
  const scene = new Scene();
  scene.add(...notes.meshes, filaments.mesh);
  let light: ReturnType<typeof createLight> | null = null;

  let data: UniverseTopology | null = null;
  let graph = adjacency(0, new Uint32Array());
  let position: Float32Array = new Float32Array();
  let drift: Float32Array = new Float32Array();
  let bounds = boundsOf(position);
  let scale = 1;
  let quality: QualityTier = QUALITY_TIERS[0];
  let sway = 0;
  const size = new Vector2();
  const clear = new Color();
  const previousClear = new Color();
  const canvas = new Color();
  const linearCanvas = new Vector3();
  const linearCore = new Vector3();
  const lit = () =>
    theme === "night" && glow === "bloom" && quality.glow && capable;

  function applyTheme() {
    const night = theme === "night";
    shared.uNight.value = +night;
    shared.uCanvas.value.set(...srgb(canvasToken(theme)));
    notes.material.uniforms.uPaper.value.set(...srgb("paper"));
    notes.material.uniforms.uOutline.value.set(
      ...srgb(night ? "sand" : "olive"),
    );
    applyGlow();
    applyLinkWeight();
    applyEnergy();
    if (!data) return;
    const tones = clusterTones(theme);
    const lighter = srgb("ivory");
    const darker = srgb("charcoal");
    const color = notes.attribute("iColor");
    const out = color.array as Uint8Array;
    // Night light is raised to this power in the shaders; ink is plain sRGB.
    const power = night ? 2.9 : 2.2;
    for (let i = 0; i < data.count; i++) {
      const tone = data.cluster[i] % tones.length;
      const own = data.key?.[i] ?? i;
      // Some notes borrow a neighbouring tone, so a cluster reads as a
      // family of pigments and never as a flat category swatch.
      const pick =
        unit(data.seed, own, 91) < 0.18
          ? (tone + 1 + Math.floor(unit(data.seed, own, 92) * 3)) % tones.length
          : tone;
      // Shading mixes toward tokens too, so no colour leaves the family.
      const shade = 2 * unit(data.seed, own, 93) - 1;
      const toward = shade > 0 ? lighter : darker;
      const amount = Math.abs(shade) * (shade > 0 ? 0.35 : 0.12);
      const mixed = tones[pick].map((n, k) => n + (toward[k] - n) * amount);
      // Pigment varies hue only: brightness is kept for how linked a note is.
      const level =
        (luminance(tones[tone], power) / luminance(mixed, power)) **
        (1 / power);
      for (let k = 0; k < 3; k++)
        out[i * 3 + k] = Math.round(255 * Math.min(1, mixed[k] * level));
    }
    color.needsUpdate = true;
    const a = filaments.attribute("iColorA");
    const b = filaments.attribute("iColorB");
    for (let e = 0; e < data.edges.length / 2; e++) {
      const from = data.edges[e * 2] * 3;
      const to = data.edges[e * 2 + 1] * 3;
      for (let k = 0; k < 3; k++) {
        (a.array as Uint8Array)[e * 3 + k] = out[from + k];
        (b.array as Uint8Array)[e * 3 + k] = out[to + k];
      }
    }
    a.needsUpdate = b.needsUpdate = true;
  }

  // A small canvas stacks the same light into fewer pixels.
  let room = 1;
  const fitted = new Vector2();
  let energy = 1;
  // Gain on resting link light, from how much of the canvas the links cross.
  let crowd = { coverage: 0, length: 0 };
  function fitLight(width: number, height: number) {
    const area = width * height;
    fitted.set(width, height);
    room = canvasRoom(width, height);
    crowd = { coverage: 0, length: 0 };
    const edges = data?.edges;
    if (!edges?.length || !area) return;
    const tan = Math.tan((FOV * Math.PI) / 360);
    const away = fitDistance(bounds, FOV, Math.max(0.55, width / height));
    const pixels = height / (2 * tan * away * 1.1);
    let total = 0;
    for (let e = 0; e < edges.length; e += 2) {
      const a = edges[e] * 3;
      const b = edges[e + 1] * 3;
      total += Math.hypot(
        position[a] - position[b],
        position[a + 1] - position[b + 1],
      );
    }
    total *= pixels;
    const count = edges.length / 2;
    const stroke = Math.max(0.75, Math.min(1.35, (1800 / count) ** 0.1));
    crowd = {
      coverage: (total * stroke) / area,
      length: total / count / Math.sqrt(area),
    };
  }
  // Where links are calmed, every note gains the same little, so notes lead.
  function applyEnergy() {
    const calm = linkCalm(crowd.coverage, crowd.length, 1.2);
    notes.material.uniforms.uEnergy.value =
      energy * (lit() ? room * (1 + 0.35 * (1 - calm)) : 1);
  }

  function applyGlow() {
    const uniforms = notes.material.uniforms;
    // The light path makes its own halos.
    const inShader = !lit() && quality.glow;
    uniforms.uHalo.value = inShader ? 1.6 : 0;
    uniforms.uGlow.value = inShader ? 1 : 0;
    shared.uHdr.value = +lit();
    if (!lit()) {
      light?.dispose();
      light = null;
    }
  }

  function applyLinkWeight() {
    const count = Math.max(1, (data?.edges.length ?? 0) / 2);
    const night = theme === "night";
    const u = filaments.material.uniforms;
    u.uAlpha.value = Math.max(
      night ? 0.07 : 0.08,
      Math.min(0.62, 0.55 * (1800 / count) ** 0.4),
    );
    if (lit())
      u.uAlpha.value = Math.max(
        0.012,
        Math.min(0.34, 0.26 * (1800 / count) ** 0.68) * room,
      );
    // Additive light piles up faster than ink does.
    const calm = linkCalm(crowd.coverage, crowd.length, night ? 1.2 : 0.7);
    u.uCalm.value = calm;
    const least = lit() ? LEAST_LIT : night ? LEAST_GLOW : LEAST_INK;
    u.uLeast.value = calm < 1 ? least : 0;
    // A calmed tangle on a small canvas gives its ink the same room as light.
    const ink = calm < 1 && !lit() ? room : 1;
    u.uAlpha.value = Math.max(u.uLeast.value, u.uAlpha.value * calm * ink);
    u.uWidth.value = Math.max(0.75, Math.min(1.35, (1800 / count) ** 0.1));
    u.uDashBoost.value = night ? 1.6 : 1.8;
  }

  function canvasAspect() {
    renderer.getSize(size);
    return size.y ? size.x / size.y : undefined;
  }

  function setData(topology: UniverseTopology, placement?: UniversePlacement) {
    data = topology;
    const place =
      placement ??
      layoutUniverse(topology, {
        links,
        aspect: options.aspect ?? canvasAspect(),
      });
    position = new Float32Array(place.position);
    drift = place.drift
      ? new Float32Array(place.drift)
      : new Float32Array(topology.count * 3);
    graph = adjacency(topology.count, topology.edges);
    bounds = boundsOf(position);
    scale = radiusScale(topology.count);
    const degree = noteDegrees(topology.count, topology.edges);
    const hub = hubness(degree);
    notes.setData(position, drift, topology.radius, hub);
    notes.material.uniforms.uScale.value = scale;
    notes.material.uniforms.uMinPx.value = Math.max(
      0.5,
      Math.min(2.4, 1.5 * (1000 / Math.max(1, topology.count)) ** 0.24),
    );
    // Dense archives recede ordinary notes so that hubs keep the hierarchy.
    notes.material.uniforms.uRecede.value = Math.max(
      0,
      Math.min(0.62, 0.3 * Math.log10(topology.count / 1000)),
    );
    // Accumulated light grows with density, so each note carries less.
    energy = Math.max(
      0.16,
      Math.min(1.25, (1800 / Math.max(1, topology.count)) ** 0.45),
    );
    // In crowds ordinary notes fade to embers so hubs and shape stay legible.
    notes.material.uniforms.uFloor.value = Math.max(
      0.14,
      topology.count < 100
        ? 1.4
        : Math.min(0.65, 0.65 * (1000 / Math.max(1, topology.count)) ** 0.3),
    );
    // Depth of field is for crowds; a sparse archive stays crisp.
    notes.material.uniforms.uDof.value = Math.max(
      0.25,
      Math.min(1, topology.count / 600),
    );
    filaments.setData(
      topology.edges,
      topology.suggested,
      position,
      place.control,
      drift,
      (link) => unit(topology.seed, link, 95),
    );
    shared.uExtent.value = bounds.radius;
    renderer.getSize(size);
    fitLight(size.x, size.y);
    applyTheme();
    return place;
  }

  function writeStates(states: Uint8Array) {
    if (!data) return;
    const noteState = notes.attribute("iState");
    (noteState.array as Uint8Array).set(states);
    noteState.needsUpdate = true;
    const linkState = filaments.attribute("iState");
    const out = linkState.array as Uint8Array;
    for (let e = 0; e < out.length; e++) {
      const a = states[data.edges[e * 2]];
      const b = states[data.edges[e * 2 + 1]];
      out[e] =
        a === NoteState.hidden || b === NoteState.hidden
          ? LinkState.hidden
          : a === NoteState.focal || b === NoteState.focal
            ? LinkState.highlight
            : a === NoteState.dimmed || b === NoteState.dimmed
              ? LinkState.dimmed
              : LinkState.normal;
    }
    linkState.needsUpdate = true;
  }

  /** Mark one note and its persisted neighbours; -1 restores the overview. */
  function focus(index: number, hideOthers = false) {
    if (!data) return;
    const states = new Uint8Array(data.count);
    if (index >= 0) {
      states.fill(hideOthers ? NoteState.hidden : NoteState.dimmed);
      states[index] = NoteState.focal;
      for (let n = graph.start[index]; n < graph.start[index + 1]; n++)
        states[graph.list[n]] = NoteState.neighbour;
    }
    writeStates(states);
  }

  function update(
    attribute: InstancedBufferAttribute,
    index: number,
    x: number,
    y: number,
    z: number,
  ) {
    attribute.setXYZ(index, x, y, z);
    attribute.addUpdateRange(index * 3, 3);
    attribute.needsUpdate = true;
  }

  /** Move one note and the ends of its links, e.g. while dragging. */
  function setPositions(index: number, point: ArrayLike<number>) {
    if (!data) return;
    const [x, y, z] = [point[0], point[1], point[2]];
    position.set([x, y, z], index * 3);
    update(notes.attribute("iPosition"), index, x, y, z);
    for (let n = graph.start[index]; n < graph.start[index + 1]; n++) {
      const link = graph.link[n];
      const end = data.edges[link * 2] === index ? "iStart" : "iEnd";
      update(filaments.attribute(end), link, x, y, z);
    }
  }

  /** basePixelRatio is the host's current ratio before any tier scaling. */
  function setQuality(next: QualityTier, basePixelRatio?: number) {
    const scaled = next.pixelRatio !== quality.pixelRatio;
    if (basePixelRatio !== undefined) base = basePixelRatio;
    quality = next;
    if (scaled || basePixelRatio !== undefined) {
      applied = base * next.pixelRatio;
      if (renderer.getPixelRatio() !== applied) renderer.setPixelRatio(applied);
    }
    filaments.setSegments(next.segments);
    filaments.material.uniforms.uDensity.value = options.allLinks
      ? 1
      : next.linkDensity;
    const wasLit = shared.uHdr.value;
    applyGlow();
    if (shared.uHdr.value !== wasLit) applyTheme();
  }

  const projected = new Vector3();
  /** slop is CSS pixels beyond the drawn radius; 0 takes a direct hit only. */
  function pick(
    ndcX: number,
    ndcY: number,
    camera: PerspectiveCamera,
    slop = 7,
  ) {
    if (!data) return -1;
    camera.updateMatrixWorld();
    const m = projected;
    const view = camera.matrixWorldInverse.elements;
    const p = camera.projectionMatrix.elements;
    renderer.getSize(size);
    const halfW = size.x / 2;
    const halfH = size.y / 2;
    const states = notes.attribute("iState").array as Uint8Array;
    const radius = data.radius;
    let best = -1;
    let bestRank = -1;
    let bestScore = Infinity;
    for (let i = 0; i < data.count; i++) {
      const state = states[i];
      if (state === NoteState.hidden) continue;
      const o = i * 3;
      const x = position[o] + drift[o] * sway;
      const y = position[o + 1] + drift[o + 1] * sway;
      const z = position[o + 2] + drift[o + 2] * sway;
      const d = -(view[2] * x + view[6] * y + view[10] * z + view[14]);
      if (d < 0.2) continue;
      m.x = view[0] * x + view[4] * y + view[8] * z + view[12];
      m.y = view[1] * x + view[5] * y + view[9] * z + view[13];
      const dx = ((p[0] * m.x) / d - p[8] - ndcX) * halfW;
      const dy = ((p[5] * m.y) / d - p[9] - ndcY) * halfH;
      // The size on screen, as the shader draws it.
      const size2 = drawnRadius(
        (radius[i] * scale * emphasis(state) * p[5] * halfH) / d,
        leastPixels(notes.material.uniforms.uMinPx.value, state),
      );
      const limit = size2 + slop;
      const off = dx * dx + dy * dy;
      if (off > limit * limit) continue;
      // A note under the pointer beats a near miss; among equals the active
      // note and its neighbours win, then the nearest.
      const direct = off <= Math.max(size2, 2) ** 2;
      const group =
        state >= NoteState.neighbour ? 2 : state === NoteState.normal ? 1 : 0;
      const rank =
        (direct ? 8 : 0) + group * 2 + (state === NoteState.focal ? 1 : 0);
      const score = direct ? d : Math.sqrt(off) - size2;
      if (rank > bestRank || (rank === bestRank && score < bestScore)) {
        best = i;
        bestRank = rank;
        bestScore = score;
      }
    }
    return best;
  }

  function render(
    time: number,
    camera: PerspectiveCamera,
    focusDistance?: number,
  ) {
    renderer.getSize(size);
    if (!size.equals(fitted)) {
      fitLight(size.x, size.y);
      applyLinkWeight();
      applyEnergy();
    }
    renderer.getDrawingBufferSize(size);
    let pixelRatio = renderer.getPixelRatio();
    if (lit()) {
      light ??= createLight(renderer);
      const drawn = light.resize(size);
      pixelRatio *= drawn.x / size.x;
      shared.uViewport.value.copy(drawn);
    } else shared.uViewport.value.copy(size);
    shared.uDpr.value = pixelRatio;
    sway = reducedMotion ? 0 : Math.sin(time * 0.35);
    shared.uSway.value = sway;
    shared.uFocus.value = Math.max(
      0.5,
      focusDistance ?? camera.position.distanceTo(bounds.center),
    );
    // Count every pass of this frame, then hand the setting back.
    const autoReset = renderer.info.autoReset;
    renderer.info.autoReset = false;
    renderer.info.reset();
    const previousAlpha = renderer.getClearAlpha();
    renderer.getClearColor(previousClear);
    canvas.set(...srgb(canvasToken(theme)));
    if (light) {
      clear.copy(canvas).convertSRGBToLinear();
      linearCanvas.set(clear.r, clear.g, clear.b);
      clear.set(...srgb("paper")).convertSRGBToLinear();
      linearCore.set(clear.r, clear.g, clear.b);
      light.render(scene, camera, linearCanvas, linearCore, !background);
    } else {
      clear.copy(canvas).convertSRGBToLinear();
      if (background) renderer.setClearColor(clear, 1);
      renderer.render(scene, camera);
    }
    renderer.setClearColor(previousClear, previousAlpha);
    renderer.info.autoReset = autoReset;
  }

  function stats() {
    let bytes = light?.bytes() ?? 0;
    for (const geometry of [notes.geometry, filaments.geometry]) {
      for (const a of Object.values(geometry.attributes))
        bytes += (a as InstancedBufferAttribute).array.byteLength;
      bytes += geometry.index?.array.byteLength ?? 0;
    }
    return {
      drawCalls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      gpuBytes: bytes,
    };
  }

  applyTheme();
  return {
    setData,
    setTheme(next: UniverseTheme) {
      theme = next;
      applyTheme();
    },
    setLinks(next: LinkStyle) {
      links = next;
      if (!data) return;
      const control = controlPoints(data, position, next);
      const bend = filaments.attribute("iBend");
      const out = bend.array as Float32Array;
      for (let e = 0; e < control.length / 3; e++)
        for (let k = 0; k < 3; k++)
          out[e * 3 + k] =
            control[e * 3 + k] -
            (position[data.edges[e * 2] * 3 + k] +
              position[data.edges[e * 2 + 1] * 3 + k]) /
              2;
      bend.needsUpdate = true;
    },
    setReducedMotion(value: boolean) {
      reducedMotion = value;
    },
    setState: writeStates,
    focus,
    setPositions,
    setQuality,
    pick,
    render,
    stats,
    get bounds() {
      return bounds;
    },
    get position() {
      return position;
    },
    dispose() {
      scene.clear();
      notes.dispose();
      filaments.dispose();
      light?.dispose();
      light = null;
      data = null;
      position = drift = new Float32Array();
      // Undo only a ratio that is still ours; the host may have moved on.
      if (
        applied !== null &&
        applied !== base &&
        renderer.getPixelRatio() === applied
      )
        renderer.setPixelRatio(base);
    },
  };
}
export type Universe = ReturnType<typeof createUniverse>;
