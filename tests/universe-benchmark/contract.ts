/**
 * Shared contract for the Memory Universe comparison. Every arm receives the
 * same topology and camera path, and returns the same geometry description.
 * All benchmark content is synthetic.
 */

/** What exists: notes, their groups and their persisted links. No positions. */
export interface Topology {
  count: number;
  seed: number;
  clusterNames: string[];
  /** Semantic cluster per note (index into clusterNames). */
  cluster: Uint8Array;
  /** Finer neighbourhood per note, unique across clusters. */
  community: Uint32Array;
  /** World-space radius per note, from noteRadius(). */
  radius: Float32Array;
  /** Note index pairs: [a0, b0, a1, b1, ...]. Undirected, unique, a < b. */
  edges: Uint32Array;
  /** 1 when the link is only suggested, 0 when accepted. */
  suggested: Uint8Array;
}

/** Where things are, computed at runtime. */
export interface Placement3D {
  /** xyz per note. The whole universe fits a radius of about 30 units. */
  position: Float32Array;
  /** Quadratic Bezier control point (xyz) per link. Absent means straight. */
  control?: Float32Array;
  /** Coherent idle drift direction (xyz) per note, at most 0.15 units long. */
  drift?: Float32Array;
}

export type ArmId = "incumbent" | "three";
export const SCALES = [1_000, 10_000, 100_000] as const;
export const DATASET_SEED = 20261231;

/** Seconds -> pose. Every arm flies the same path, scaled to its extent. */
export interface CameraSample {
  /** Unit direction from target to camera. */
  direction: [number, number, number];
  /** Distance from target in multiples of the universe radius. */
  distance: number;
  /** Target offset in multiples of the universe radius. */
  target: [number, number, number];
}
