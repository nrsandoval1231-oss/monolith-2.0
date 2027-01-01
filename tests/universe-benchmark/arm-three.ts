/** The memory universe, drawn by the shipped engine. */
import { layoutUniverse } from "../../apps/web/src/universe/layout";
import { NoteState } from "../../apps/web/src/universe/notes";
import {
  createQualityController,
  QUALITY_TIERS,
} from "../../apps/web/src/universe/quality";
import { createUniverse } from "../../apps/web/src/universe/universe";
import type { Arm, ArmOptions } from "./arm";

export async function createThree(
  options: ArmOptions,
  universeTopology: typeof import("../../apps/web/src/UniverseScene").universeTopology,
): Promise<Arm> {
  const { renderer, topology, theme, links, glow } = options;
  const aspect =
    renderer.domElement.clientWidth / renderer.domElement.clientHeight;
  // Time what the product does with a GraphResponse. Its adapter derives its
  // own communities and note order, so the result is not what gets rendered:
  // rendering keeps the dataset topology that every arm receives.
  let started = performance.now();
  const derived = universeTopology(options.graph).topology;
  layoutUniverse(derived, { links, aspect });
  const graphToLayoutMs = performance.now() - started;
  started = performance.now();
  const placement = layoutUniverse(topology, { links, aspect });
  const untimedMs = performance.now() - started;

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
    timings: { graphToLayoutMs, dataLoadMs: null, setupMs },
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
