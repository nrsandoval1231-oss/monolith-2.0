import { Color } from "three";
import palette from "../../../../brand/family-tokens.json";

export type UniverseTheme = "ivory" | "night";
type Token = keyof typeof palette;

/** sRGB components: the universe shaders blend in display space. */
export function srgb(token: Token) {
  const c = new Color(palette[token]).convertLinearToSRGB();
  return [c.r, c.g, c.b] as const;
}

const mix = (a: Token, b: Token, t: number) => {
  const from = srgb(a);
  const to = srgb(b);
  return from.map((v, i) => v + (to[i] - v) * t) as [number, number, number];
};

const luma = (c: readonly number[]) =>
  0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

// Ivory pigments are brought to a similar weight so that no cluster dominates.
function weigh(tone: readonly number[], goal: number) {
  const anchor = srgb(luma(tone) > goal ? "ink" : "ivory");
  const t = (goal - luma(tone)) / (luma(anchor) - luma(tone) || 1);
  return tone.map((v, i) => v + (anchor[i] - v) * t) as [
    number,
    number,
    number,
  ];
}

// One tone per cluster, every one a blend of family tokens. Night tones are
// the hues that accumulated light takes; ivory is ink-like pigment.
export function clusterTones(theme: UniverseTheme) {
  return theme === "night"
    ? [
        mix("sand", "ivory", 0.1),
        mix("sage", "ivory", 0.3),
        mix("sand", "olive", 0.12),
        mix("ivory", "sand", 0.35),
        mix("sage", "sand", 0.45),
        mix("sage", "ivory", 0.16),
        mix("sand", "sage", 0.4),
      ]
    : [
        weigh(mix("olive", "sage", 0.2), 0.37),
        weigh(mix("sand", "olive", 0.08), 0.56),
        weigh(mix("sage", "ink", 0.15), 0.44),
        weigh(mix("sage", "olive", 0.05), 0.51),
        weigh(mix("sand", "charcoal", 0.25), 0.5),
        weigh(mix("olive", "charcoal", 0.1), 0.34),
        weigh(mix("sage", "sand", 0.5), 0.58),
      ];
}

export const canvasToken = (theme: UniverseTheme): Token =>
  theme === "night" ? "night" : "ivory";
