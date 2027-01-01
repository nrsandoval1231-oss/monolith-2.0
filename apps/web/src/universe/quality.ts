export interface QualityTier {
  /** Multiplier on the renderer's own pixel ratio. */
  pixelRatio: number;
  /** Segments per link ribbon. */
  segments: number;
  glow: boolean;
  /** Fraction of unfocused links drawn. Reduced only as a last resort. */
  linkDensity: number;
}

export const QUALITY_TIERS: readonly QualityTier[] = [
  { pixelRatio: 1, segments: 14, glow: true, linkDensity: 1 },
  { pixelRatio: 0.85, segments: 14, glow: true, linkDensity: 1 },
  { pixelRatio: 0.85, segments: 8, glow: true, linkDensity: 1 },
  { pixelRatio: 0.72, segments: 6, glow: true, linkDensity: 1 },
  { pixelRatio: 0.72, segments: 5, glow: false, linkDensity: 1 },
  { pixelRatio: 0.72, segments: 5, glow: false, linkDensity: 0.55 },
  { pixelRatio: 0.72, segments: 4, glow: false, linkDensity: 0.3 },
];

export interface QualityOptions {
  /** Frames per second to hold: 60 on desktop, 30 on mobile. */
  target: number;
  tiers?: readonly QualityTier[];
  initial?: number;
  window?: number;
}

export function createQualityController(options: QualityOptions) {
  const tiers = options.tiers ?? QUALITY_TIERS;
  const size = options.window ?? 30;
  const budget = 1000 / options.target;
  let index = options.initial ?? 0;
  let frames: number[] = [];
  let good = 0;
  // Vsync hides headroom, so recovery is a probe. A probe that fails doubles
  // the patience needed before the next one, which stops oscillation.
  let patience = 4;
  let probing = 0;
  let long = 0;
  // A step down must pay for itself. `held` is the tier it left and the time
  // there; `misses` counts the steps since that bought nothing.
  let held: { index: number; ms: number } | null = null;
  let misses = 0;
  // A refresh rate or frame cap slower than the budget, once discovered.
  let cadence = 0;
  return {
    get index() {
      return index;
    },
    get tier() {
      return tiers[index];
    },
    /** Feed one frame time in ms. Returns the new tier when it changes. */
    sample(ms: number): QualityTier | null {
      if (!(ms > 0)) return null;
      // A lone long frame is a hidden tab or a debugger pause. A run of them
      // is a slow device, which needs the help most.
      if (ms > 250) {
        if (++long < 3) return null;
      } else long = 0;
      frames.push(ms);
      if (frames.length < size) return null;
      frames.sort((a, b) => a - b);
      const typical = frames[Math.floor(size * 0.75)];
      frames = [];
      if (typical < cadence * 0.85) cadence = 0;
      const limit = Math.max(budget, cadence);
      if (typical > limit * 1.15) {
        good = 0;
        if (probing) patience = Math.min(64, patience * 2);
        probing = 0;
        if (held && typical > held.ms * 0.9) misses++;
        else {
          held = { index, ms: typical };
          misses = 0;
        }
        // Two tiers for no gain: no display caps slower than 20 fps, so below
        // that go back and accept the cadence; above it, keep cutting.
        if (
          held &&
          index > held.index &&
          (misses >= 2 || (misses && index === tiers.length - 1)) &&
          held.ms <= 50
        ) {
          cadence = held.ms;
          index = held.index;
          held = null;
          misses = 0;
          return tiers[index];
        }
        if (index === tiers.length - 1) return null;
        return tiers[++index];
      }
      held = null;
      misses = 0;
      if (probing) probing--;
      if (typical > limit * 1.05) {
        good = 0;
        return null;
      }
      if (++good < patience || !index) return null;
      good = 0;
      probing = 3;
      return tiers[--index];
    },
    reset() {
      index = options.initial ?? 0;
      frames = [];
      good = probing = long = misses = cadence = 0;
      held = null;
      patience = 4;
    },
  };
}
