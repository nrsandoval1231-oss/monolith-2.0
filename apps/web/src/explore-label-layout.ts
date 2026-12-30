export type Box = { x: number; y: number; width: number; height: number };

type Label = Box & { id: string; centered?: boolean; leader?: boolean };

const edgeGap = 8;
const spacing = 8;
const edgeTolerance = 24;

function intersects(a: Box, b: Box) {
  return (
    a.x < b.x + b.width + spacing &&
    a.x + a.width + spacing > b.x &&
    a.y < b.y + b.height + spacing &&
    a.y + a.height + spacing > b.y
  );
}

/** Place labels in priority order, leaving the canvas unlabelled where space runs out. */
export function placeExploreLabels(
  visible: Box,
  obstacles: readonly Box[],
  labels: readonly Label[],
) {
  const left = visible.x + edgeGap;
  const top = visible.y + edgeGap;
  const right = visible.x + visible.width - edgeGap;
  const bottom = visible.y + visible.height - edgeGap;
  const used = [...obstacles];
  const placed = new Map<string, Box>();
  for (const { id, x, y, width, height, centered, leader } of labels) {
    if (
      !Number.isFinite(x) ||
      !Number.isFinite(y) ||
      x < visible.x - edgeTolerance ||
      x > visible.x + visible.width + edgeTolerance ||
      y < visible.y - edgeTolerance ||
      y > visible.y + visible.height + edgeTolerance ||
      width > right - left ||
      height > bottom - top
    )
      continue;

    const middle = x - width / 2;
    const line = y - height / 2;
    const anchors =
      id === "focal"
        ? [[middle, line]]
        : leader
          ? [
              [x + 26, y - height - 49],
              [x - width - 26, y - height - 49],
            ]
          : [
              ...(centered ? [[middle, line]] : []),
              [x + 12, line],
              [x - width - 12, line],
              [middle, y - height - spacing],
              [middle, y + spacing],
            ];
    for (const [preferredX, preferredY] of anchors) {
      const candidate = {
        x: Math.min(right - width, Math.max(left, Math.round(preferredX))),
        y: Math.min(bottom - height, Math.max(top, Math.round(preferredY))),
        width,
        height,
      };
      // A clamped label still needs to point to the part of the scene it describes.
      if (
        Math.abs(candidate.x - preferredX) >
          (leader || id === "focal" ? 2 : edgeTolerance) ||
        Math.abs(candidate.y - preferredY) >
          (leader || id === "focal" ? 2 : edgeTolerance) ||
        used.some((other) => intersects(candidate, other))
      )
        continue;
      placed.set(id, candidate);
      used.push(candidate);
      break;
    }
  }
  return placed;
}
