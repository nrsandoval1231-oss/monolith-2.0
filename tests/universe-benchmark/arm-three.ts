/** Arm A, and Arm B when a Houdini placement is supplied to the same engine. */
import { layoutUniverse } from "../../apps/web/src/universe/layout";
import { NoteState } from "../../apps/web/src/universe/notes";
import {
  createQualityController,
  QUALITY_TIERS,
} from "../../apps/web/src/universe/quality";
import { createUniverse } from "../../apps/web/src/universe/universe";
import type { Arm, ArmOptions } from "./arm";
import { decodeMuv, type Placement3D } from "./contract";
import { placementProblem } from "./placement-meta";

export class Unverified extends Error {
  override name = "Unverified";
}

export async function createThree(
  options: ArmOptions,
  universeTopology: typeof import("../../apps/web/src/UniverseScene").universeTopology,
  houdiniUrl?: string,
): Promise<Arm> {
  const { renderer, topology, theme, links, glow } = options;
  const aspect =
    renderer.domElement.clientWidth / renderer.domElement.clientHeight;
  let placement: Placement3D;
  let dataLoadMs: number | null = null;
  let graphToLayoutMs: number;
  let untimedMs = 0;
  // Time what the product does with a GraphResponse. Its adapter derives its
  // own communities and note order, so the result is not what gets rendered:
  // rendering keeps the dataset topology that Houdini also receives.
  let started = performance.now();
  const derived = universeTopology(options.graph).topology;
  if (houdiniUrl) {
    const derivedMs = performance.now() - started;
    started = performance.now();
    const response = await fetch(houdiniUrl);
    if (!response.ok) throw new Unverified(await response.text());
    const { meta, arrays } = decodeMuv(await response.arrayBuffer());
    const problem = placementProblem(meta, {
      count: topology.count,
      links: topology.edges.length / 2,
    });
    if (problem) throw new Unverified(problem);
    placement = arrays as unknown as Placement3D;
    dataLoadMs = performance.now() - started;
    graphToLayoutMs = derivedMs + dataLoadMs;
  } else {
    layoutUniverse(derived, { links, aspect });
    graphToLayoutMs = performance.now() - started;
    started = performance.now();
    placement = layoutUniverse(topology, { links, aspect });
    untimedMs = performance.now() - started;
  }

  started = performance.now();
  const universe = createUniverse(renderer, {
    theme,
    links,
    glow,
    reducedMotion: options.reducedMotion,
    // As shipped in UniverseScene: transparent canvas over the page colour.
    background: false,
    // Also as shipped: no quality tier hides a link.
    allLinks: true,
  });
  universe.setData(topology, placement);
  const initial = options.quality === "adaptive" ? 0 : options.quality;
  universe.setQuality(QUALITY_TIERS[initial]);
  const controller = createQualityController({ target: options.targetFps });
  const setupMs = performance.now() - started;

  return {
    position: universe.position,
    timings: { graphToLayoutMs, dataLoadMs, setupMs },
    untimedMs,
    quality() {
      const tier =
        options.quality === "adaptive" ? controller.index : options.quality;
      return { tier, segments: QUALITY_TIERS[tier].segments, density: 1 };
    },
    setState(selected, matches) {
      if (selected >= 0 || !matches) return universe.focus(selected);
      const states = new Uint8Array(topology.count).fill(NoteState.dimmed);
      for (const i of matches) states[i] = NoteState.neighbour;
      universe.setState(states);
    },
    render(time, camera, target) {
      universe.render(time, camera, camera.position.distanceTo(target));
    },
    sample(ms) {
      if (options.quality !== "adaptive") return;
      const tier = controller.sample(ms);
      if (tier) universe.setQuality(tier);
    },
    reset() {
      controller.reset();
      universe.setQuality(QUALITY_TIERS[initial]);
    },
    pick: universe.pick,
    engineBytes: () => universe.stats().gpuBytes,
    dispose: universe.dispose,
  };
}
