import type { Point3 } from "./graph-layout";
import type { CameraPose } from "./ExploreScene";

export type Placement = { pins: Map<string, Point3>; pose: CameraPose | null };

function isPoint(value: unknown): value is Point3 {
  return (
    Array.isArray(value) &&
    value.length === 3 &&
    value.every((n) => Number.isFinite(n) && Math.abs(n) < 1e5)
  );
}

export function readPlacement(owner: string): Placement {
  try {
    const raw = localStorage.getItem("monolith:explore:placement:1:" + owner);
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

export function savePlacement(owner: string, layout: Placement) {
  const key = "monolith:explore:placement:1:" + owner;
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
