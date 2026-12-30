import { useEffect, useRef, type RefObject } from "react";
import { useThree } from "@react-three/fiber";
import {
  Raycaster,
  Vector2,
  Vector3,
  type InstancedMesh,
  type BufferGeometry,
} from "three";
import type { Point3 } from "./graph-layout";

type Options = {
  mesh: RefObject<InstancedMesh | null>;
  controls: RefObject<{ enabled: boolean; enableRotate: boolean } | null>;
  items: { id: string; position: Point3 }[];
  batches: { geometry: BufferGeometry; endpoints: Map<string, number[]> }[];
  start: () => void;
  stop: () => void;
  drop: (id: string, point: Point3) => void;
};

// Update only the moved instance and its incident line endpoints. The other
// end of each segment is the adjacent vertex in the same geometry.
export function moveEndpoints(
  geometry: BufferGeometry,
  endpoints: number[],
  point: Point3,
) {
  const positions = geometry.getAttribute("position");
  const lengths = geometry.getAttribute("lineDistance");
  for (const i of endpoints) {
    const other = i ^ 1;
    positions.setXYZ(i, ...point);
    lengths.setX(
      i | 1,
      Math.hypot(
        point[0] - positions.getX(other),
        point[1] - positions.getY(other),
        point[2] - positions.getZ(other),
      ),
    );
  }
  positions.needsUpdate = lengths.needsUpdate = true;
}

export function useSphereDrag(options: Options) {
  const { gl, camera, invalidate } = useThree();
  const { mesh, controls, items, batches } = options;
  const actions = useRef(options);
  actions.current = options;
  const blockClick = useRef(false);
  useEffect(() => {
    const canvas = gl.domElement;
    const orbit = controls.current!;
    const spheres = mesh.current!;
    const caster = new Raycaster();
    let drag: {
      pointer: number;
      index: number;
      x: number;
      y: number;
      origin: Point3;
      projected: Vector3;
      moved: boolean;
    } | null = null;

    function move(index: number, point: Point3) {
      const item = items[index];
      item.position.splice(0, 3, ...point);
      spheres.instanceMatrix.array.set(point, index * 16 + 12);
      spheres.instanceMatrix.needsUpdate = true;
      for (const batch of batches) {
        const ends = batch.endpoints.get(item.id);
        if (ends) moveEndpoints(batch.geometry, ends, point);
      }
      invalidate();
    }
    function finish(commit: boolean) {
      if (!drag) return;
      const { index, origin, moved, pointer } = drag;
      drag = null;
      orbit.enableRotate = orbit.enabled = true;
      if (canvas.hasPointerCapture(pointer))
        canvas.releasePointerCapture(pointer);
      canvas.style.cursor = "";
      actions.current.stop();
      if (moved) {
        if (!commit) move(index, origin);
        else actions.current.drop(items[index].id, [...items[index].position]);
      }
      invalidate();
    }
    function down(e: PointerEvent) {
      if (drag) {
        // Hand multi-touch back to OrbitControls, which has tracked the
        // first pointer since pointerdown. Never pin during a pinch.
        blockClick.current = true;
        finish(false);
        return;
      }
      if (
        !e.isPrimary ||
        e.button !== 0 ||
        e.shiftKey ||
        e.metaKey ||
        e.ctrlKey
      )
        return;
      blockClick.current = false;
      const box = canvas.getBoundingClientRect();
      caster.setFromCamera(
        new Vector2(
          (2 * (e.clientX - box.left)) / box.width - 1,
          1 - (2 * (e.clientY - box.top)) / box.height,
        ),
        camera,
      );
      const index = caster.intersectObject(spheres, false)[0]?.instanceId;
      if (index === undefined) return;
      const origin: Point3 = [...items[index].position];
      drag = {
        pointer: e.pointerId,
        index,
        x: e.clientX,
        y: e.clientY,
        origin,
        projected: new Vector3(...origin).project(camera),
        moved: false,
      };
      orbit.enableRotate = false;
      actions.current.start();
      canvas.setPointerCapture(e.pointerId);
    }
    function motion(e: PointerEvent) {
      if (!drag || drag.pointer !== e.pointerId) return;
      const dx = e.clientX - drag.x,
        dy = e.clientY - drag.y;
      if (
        !drag.moved &&
        Math.hypot(dx, dy) <= (e.pointerType === "touch" ? 8 : 5)
      )
        return;
      drag.moved = blockClick.current = true;
      orbit.enabled = false;
      canvas.style.cursor = "grabbing";
      const box = canvas.getBoundingClientRect();
      // Keep the original grab offset and camera-space depth through zoom and rotation.
      const p = drag.projected.clone();
      const pad = 14;
      p.x = Math.max(
        -1 + (2 * pad) / box.width,
        Math.min(1 - (2 * pad) / box.width, p.x + (2 * dx) / box.width),
      );
      p.y = Math.max(
        -1 + (2 * pad) / box.height,
        Math.min(1 - (2 * pad) / box.height, p.y - (2 * dy) / box.height),
      );
      move(drag.index, p.unproject(camera).toArray());
    }
    function up(e: PointerEvent) {
      if (drag?.pointer === e.pointerId) finish(e.type === "pointerup");
    }
    function cancel() {
      if (drag) {
        blockClick.current = true;
        finish(false);
      }
    }
    function key(e: KeyboardEvent) {
      if (e.key === "Escape" && drag) {
        e.stopPropagation();
        cancel();
      }
    }
    function click(e: MouseEvent) {
      if (blockClick.current) {
        e.stopPropagation();
        blockClick.current = false;
      }
    }
    canvas.addEventListener("pointerdown", down, true);
    canvas.addEventListener("pointermove", motion, true);
    canvas.addEventListener("pointerup", up, true);
    canvas.addEventListener("pointercancel", up, true);
    canvas.addEventListener("lostpointercapture", up, true);
    canvas.addEventListener("click", click, true);
    window.addEventListener("blur", cancel);
    window.addEventListener("keydown", key, true);
    return () => {
      cancel();
      canvas.removeEventListener("pointerdown", down, true);
      canvas.removeEventListener("pointermove", motion, true);
      canvas.removeEventListener("pointerup", up, true);
      canvas.removeEventListener("pointercancel", up, true);
      canvas.removeEventListener("lostpointercapture", up, true);
      canvas.removeEventListener("click", click, true);
      window.removeEventListener("blur", cancel);
      window.removeEventListener("keydown", key, true);
    };
  }, [gl, camera, invalidate, mesh, controls, items, batches]);
}
