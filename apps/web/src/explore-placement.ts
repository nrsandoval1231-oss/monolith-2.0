import type { Vector3 } from "three";
import { passageLabel, type Point3 } from "./graph-layout";
import type { CameraPose } from "./ExploreScene";

export type Placement = { pins: Map<string, Point3>; pose: CameraPose | null };

function isPoint(value: unknown): value is Point3 {
  return (
    Array.isArray(value) &&
    value.length === 3 &&
    value.every((n) => Number.isFinite(n) && Math.abs(n) < 1e5)
  );
}

/**
 * The opt-in universe scene is chosen per device with `?scene=universe` and
 * turned off with `?scene=classic`. Blocked storage leaves only the address.
 */
export function universeSceneEnabled(search: string): boolean {
  const key = "monolith:explore:scene";
  const asked = new URLSearchParams(search).get("scene");
  try {
    if (asked === "universe") localStorage.setItem(key, asked);
    else if (asked === "classic") localStorage.removeItem(key);
    else return localStorage.getItem(key) === "universe";
  } catch {
    /* Blocked storage. */
  }
  return asked === "universe";
}

// The two scenes have unrelated coordinates, so each keeps its own pins.
const placementKey = (owner: string, universe: boolean) =>
  `monolith:explore:${universe ? "universe-" : ""}placement:1:${owner}`;

export function readPlacement(owner: string, universe = false): Placement {
  try {
    const raw = localStorage.getItem(placementKey(owner, universe));
    if (raw) {
      const { pins, pose } = JSON.parse(raw);
      return {
        pins: new Map(
          pins.filter(
            (pair: unknown) =>
              Array.isArray(pair) &&
              typeof pair[0] === "string" &&
              isPoint(pair[1]),
          ),
        ),
        pose: isPoint(pose?.position) && isPoint(pose.target) ? pose : null,
      };
    }
  } catch {
    /* Blocked storage or an old, invalid layout. */
  }
  return { pins: new Map(), pose: null };
}

export function savePlacement(
  owner: string,
  layout: Placement,
  universe = false,
) {
  const key = placementKey(owner, universe);
  try {
    if (layout.pins.size)
      localStorage.setItem(
        key,
        JSON.stringify({ pins: [...layout.pins], pose: layout.pose }),
      );
    else localStorage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

/** Shift the camera target so that a previewed note sits clear of its card. */
export function previewTarget(
  up: Vector3,
  target: Vector3,
  direction: Vector3,
  distance: number,
  size: { width: number; height: number },
) {
  const right = up.clone().cross(direction).normalize();
  const above = direction.clone().cross(right);
  const units = (distance * 2 * Math.tan((24 * Math.PI) / 180)) / size.height;
  if (size.width >= 800) target.addScaledVector(right, units * 184);
  target.addScaledVector(
    above,
    -units * (size.width >= 800 ? 32 : Math.min(105, size.height * 0.15)),
  );
}

/** Label by subject, falling back to the passage where two notes share one. */
export function noteLabels<T extends { sourceId: string }>(
  items: readonly T[],
  display: (item: T) => { subject: string; excerpt: string },
) {
  const subjects = new Map<string, string>();
  const repeated = new Set<string>();
  for (const item of items) {
    const { subject } = display(item);
    const first = subjects.get(subject);
    if (first && first !== item.sourceId) repeated.add(subject);
    subjects.set(subject, item.sourceId);
  }
  return (item: T) => {
    const { subject, excerpt } = display(item);
    return repeated.has(subject) ? passageLabel(subject, excerpt) : subject;
  };
}
