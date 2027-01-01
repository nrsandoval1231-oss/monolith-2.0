/** One deterministic camera flight, flown by every arm. */
import type { CameraSample } from "./contract";

export const PATH_SECONDS = 12;
export const FOV = 48;

// time, azimuth, elevation, ln(distance), target xyz
const keys = [
  // wide establishing orbit
  [0, 0, 0.3, Math.log(2.7), 0, 0, 0],
  [3, 0.9, 0.22, Math.log(2.35), 0, 0, 0],
  // dive into a cluster
  [5.5, 1.5, 0.12, Math.log(0.85), 0.3, 0.05, 0.1],
  // close pass among near spheres
  [7, 1.95, 0.06, Math.log(0.34), 0.34, 0.03, 0.14],
  [9, 2.6, 0.1, Math.log(0.36), 0.14, -0.04, 0.26],
  // pull back out
  [12, 3.4, 0.34, Math.log(2.5), 0, 0, 0],
];

// Monotone Hermite: continuous velocity without overshooting a key.
const tangents = keys.map((key, i) =>
  key.map((value, k) => {
    if (i === 0 || i === keys.length - 1 || k === 0) return 0;
    const a = (value - keys[i - 1][k]) / (key[0] - keys[i - 1][0]);
    const b = (keys[i + 1][k] - value) / (keys[i + 1][0] - key[0]);
    return a * b > 0 ? (2 * a * b) / (a + b) : 0;
  }),
);

export function cameraSample(seconds: number): CameraSample {
  const t = Math.min(PATH_SECONDS, Math.max(0, seconds));
  let i = 0;
  while (i < keys.length - 2 && t > keys[i + 1][0]) i++;
  const span = keys[i + 1][0] - keys[i][0];
  const u = (t - keys[i][0]) / span;
  const u2 = u * u;
  const u3 = u2 * u;
  const at = (k: number) =>
    (2 * u3 - 3 * u2 + 1) * keys[i][k] +
    (u3 - 2 * u2 + u) * span * tangents[i][k] +
    (-2 * u3 + 3 * u2) * keys[i + 1][k] +
    (u3 - u2) * span * tangents[i + 1][k];
  const azimuth = at(1);
  const elevation = at(2);
  return {
    direction: [
      Math.sin(azimuth) * Math.cos(elevation),
      Math.sin(elevation),
      Math.cos(azimuth) * Math.cos(elevation),
    ],
    distance: Math.exp(at(3)),
    target: [at(4), at(5), at(6)],
  };
}

export interface Extent {
  center: [number, number, number];
  radius: number;
}

/** 98th percentile radius, so a few outliers cannot shrink everything else. */
export function extentOf(position: Float32Array): Extent {
  const count = position.length / 3;
  const center: [number, number, number] = [0, 0, 0];
  for (let i = 0; i < position.length; i++)
    center[i % 3] += position[i] / count;
  const distance = new Float32Array(count);
  for (let i = 0; i < count; i++)
    distance[i] = Math.hypot(
      position[i * 3] - center[0],
      position[i * 3 + 1] - center[1],
      position[i * 3 + 2] - center[2],
    );
  distance.sort();
  return {
    center,
    radius: Math.max(3.5, distance[Math.floor((count - 1) * 0.98)] || 0),
  };
}

export function cameraPose(seconds: number, extent: Extent, aspect: number) {
  const sample = cameraSample(seconds);
  // Portrait screens need to stand further back to keep the same content.
  const back = 1 / Math.sqrt(Math.min(1, Math.max(0.42, aspect)));
  const target = sample.target.map(
    (v, k) => extent.center[k] + v * extent.radius,
  ) as [number, number, number];
  const position = sample.direction.map(
    (v, k) => target[k] + v * sample.distance * extent.radius * back,
  ) as [number, number, number];
  return { position, target };
}
