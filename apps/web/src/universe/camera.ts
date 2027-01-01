import { Vector3, type PerspectiveCamera } from "three";

export interface CameraPose {
  position: [number, number, number];
  target: [number, number, number];
}

export const easeInOut = (t: number) =>
  t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;

/** Frame-rate independent approach toward a goal. */
export function damp(
  current: number,
  goal: number,
  rate: number,
  seconds: number,
  reducedMotion = false,
) {
  if (reducedMotion) return goal;
  return goal + (current - goal) * Math.exp(-rate * seconds);
}

export function boundsOf(position: Float32Array) {
  const count = position.length / 3;
  const low = new Vector3(Infinity, Infinity, Infinity);
  const high = low.clone().negate();
  const point = new Vector3();
  for (let i = 0; i < count; i++) {
    point.fromArray(position, i * 3);
    low.min(point);
    high.max(point);
  }
  const center = count ? low.add(high).multiplyScalar(0.5) : new Vector3();
  const half = count ? high.clone().sub(center) : new Vector3();
  // Near things loom larger, so centre the perspective image rather than the
  // world box, or a deep universe sits to one side of the frame.
  const eye = 2.4 * Math.max(half.x, half.y, half.z, 2);
  for (let pass = 0; count && pass < 3; pass++) {
    const min = [Infinity, Infinity];
    const max = [-Infinity, -Infinity];
    for (let i = 0; i < position.length; i += 3) {
      const depth = eye - (position[i + 2] - center.z);
      const x = (position[i] - center.x) / depth;
      const y = (position[i + 1] - center.y) / depth;
      min[0] = Math.min(min[0], x);
      max[0] = Math.max(max[0], x);
      min[1] = Math.min(min[1], y);
      max[1] = Math.max(max[1], y);
    }
    center.x += ((min[0] + max[0]) / 2) * eye;
    center.y += ((min[1] + max[1]) / 2) * eye;
  }
  let radius = 0;
  for (let i = 0; i < count; i++)
    radius = Math.max(
      radius,
      center.distanceTo(point.fromArray(position, i * 3)),
    );
  return { center, half, radius: Math.max(radius, 2) };
}
export type UniverseBounds = ReturnType<typeof boundsOf>;

/** Distance along +z at which the bounds fill the frame on both axes. */
export function fitDistance(
  bounds: UniverseBounds,
  fov: number,
  aspect: number,
) {
  const tan = Math.tan((fov * Math.PI) / 360);
  // The floor keeps one or three notes from filling the screen.
  const x = (Math.max(bounds.half.x, 6) + 0.8) / (tan * aspect);
  const y = (Math.max(bounds.half.y, 6) + 0.8) / tan;
  return Math.max(x, y) * 1.04 + bounds.half.z * 0.55;
}

interface Flight {
  from: { target: Vector3; direction: Vector3; distance: number };
  to: { target: Vector3; direction: Vector3; distance: number };
  lift: number;
  elapsed: number;
  duration: number;
}

export function createCameraRig(
  camera: PerspectiveCamera,
  options: { reducedMotion?: boolean } = {},
) {
  const target = new Vector3();
  let flight: Flight | null = null;
  let reducedMotion = options.reducedMotion ?? false;

  function place(direction: Vector3, distance: number) {
    camera.position.copy(target).addScaledVector(direction, distance);
    camera.lookAt(target);
    camera.updateMatrixWorld();
  }
  function current() {
    const offset = camera.position.clone().sub(target);
    const distance = offset.length() || 1;
    return {
      target: target.clone(),
      direction: offset.divideScalar(distance),
      distance,
    };
  }
  function apply(f: Flight, t: number) {
    const e = easeInOut(t);
    target.lerpVectors(f.from.target, f.to.target, e);
    const direction = f.from.direction
      .clone()
      .lerp(f.to.direction, e)
      .normalize();
    const distance =
      f.from.distance +
      (f.to.distance - f.from.distance) * e +
      Math.sin(Math.PI * e) * f.lift;
    place(direction, distance);
  }
  function start(
    from: Flight["from"],
    to: Flight["to"],
    duration: number,
    lift: number,
  ) {
    flight = { from, to, duration, lift, elapsed: 0 };
    if (reducedMotion || duration <= 0) {
      apply(flight, 1);
      flight = null;
    } else apply(flight, 0);
  }

  return {
    target,
    get flying() {
      return flight !== null;
    },
    set reducedMotion(value: boolean) {
      reducedMotion = value;
      if (value && flight) {
        apply(flight, 1);
        flight = null;
      }
    },
    jump(pose: CameraPose) {
      flight = null;
      target.fromArray(pose.target);
      camera.position.fromArray(pose.position);
      camera.lookAt(target);
      camera.updateMatrixWorld();
    },
    pose(): CameraPose {
      return {
        position: camera.position.toArray(),
        target: target.toArray(),
      };
    },
    /** Dolly in on a shallow arc toward the resting overview. */
    open(bounds: UniverseBounds, duration = 2.4) {
      const distance = fitDistance(bounds, camera.fov, camera.aspect);
      start(
        {
          target: bounds.center.clone(),
          direction: new Vector3(-0.48, 0.3, 0.82).normalize(),
          distance: distance * 1.55,
        },
        {
          target: bounds.center.clone(),
          direction: new Vector3(0, 0, 1),
          distance,
        },
        duration,
        0,
      );
    },
    /** Arc to a point, pulling back mid-flight in proportion to the trip. */
    flyTo(point: Vector3, distance: number, duration = 1.3) {
      const from = current();
      const travel = from.target.distanceTo(point);
      const direction = from.direction
        .clone()
        .applyAxisAngle(new Vector3(0, 1, 0), travel > 0.01 ? 0.22 : 0);
      start(
        from,
        { target: point.clone(), direction, distance },
        duration,
        travel * 0.22,
      );
    },
    /** Advance any flight. Returns true while the camera is still moving. */
    update(seconds: number) {
      if (!flight) return false;
      flight.elapsed += seconds;
      const t = Math.min(1, flight.elapsed / flight.duration);
      apply(flight, t);
      if (t === 1) flight = null;
      return flight !== null;
    },
    stop() {
      flight = null;
    },
  };
}
