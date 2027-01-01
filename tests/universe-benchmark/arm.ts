import type { PerspectiveCamera, Vector3, WebGLRenderer } from "three";
import type { GraphResponse } from "@monolith/contracts";
import type { Topology } from "./contract";

export interface ArmOptions {
  renderer: WebGLRenderer;
  topology: Topology;
  /** Prebuilt synthetic input, identical for every arm. */
  graph: GraphResponse;
  theme: "ivory" | "night";
  links: "straight" | "bundled";
  glow: "halo" | "bloom";
  reducedMotion: boolean;
  /** A fixed quality tier, or adaptive. */
  quality: number | "adaptive";
  targetFps: number;
}

export interface Arm {
  position: Float32Array;
  timings: {
    /** The product's path from a GraphResponse to positions. */
    graphToLayoutMs: number;
    dataLoadMs: number | null;
    setupMs: number;
  };
  /** Harness-only work done while creating the arm, excluded from timings. */
  untimedMs: number;
  /** What the next frame will be drawn with. */
  quality(): { tier: number; segments: number; density: number };
  /** selected < 0 and matches null restores the overview. */
  setState(selected: number, matches: Set<number> | null): void;
  render(time: number, camera: PerspectiveCamera, target: Vector3): void;
  /** Feed a measured frame interval to the adaptive quality policy. */
  sample(ms: number): void;
  /** Return adaptive quality to its starting point. */
  reset(): void;
  pick(ndcX: number, ndcY: number, camera: PerspectiveCamera): number;
  /** The arm's own accounting of its vertex buffer bytes. */
  engineBytes(): number;
  dispose(): void;
}
