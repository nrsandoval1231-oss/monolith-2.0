import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentRef,
  type RefObject,
} from "react";
import { Canvas, useThree, useFrame } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import {
  Vector3,
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  InstancedBufferAttribute,
  ShaderMaterial,
  InstancedMesh,
  Object3D,
} from "three";
import type { GraphResponse } from "@monolith/contracts";
import { ExploreLabels } from "./ExploreLabels";
import { useSphereDrag } from "./useSphereDrag";
import type { Placement } from "./explore-placement";
import {
  clusterCenter,
  nodeColor,
  layoutNotes,
  layoutDensity,
  passageLabel,
  noteGraphEdges,
  representativeMemory,
  type Point3,
} from "./graph-layout";

import { pickSphere, sphereMaterial } from "./sphere-material";
import palette from "../../../brand/family-tokens.json";

export type CameraPose = { position: Point3; target: Point3 };
interface SceneProps {
  dark: boolean;
  focus: boolean;
  graph: GraphResponse;
  cluster: string | null;
  selected: string | null;
  preview: string | null;
  matches: Set<string>;
  searchActive: boolean;
  recenter: number;
  zoom: number;
  handoffIds: string[];
  cameraPose: RefObject<CameraPose | null>;
  restore: CameraPose | null;
  onContextLoss: () => void;
  onPreview: (id: string | null) => void;
  onOpen: (id: string) => void;
  layout: Placement;
  onDrop: (id: string, position: Point3) => void;
  reducedMotion: boolean;
}

function selectedRadius(radius: number) {
  return 1.27 + radius * 0.75;
}

function World(p: SceneProps) {
  const material = useMemo(() => sphereMaterial(p.dark), [p.dark]);
  const shader = useRef<ShaderMaterial>(null);
  const interacting = useRef(false);
  const controls = useRef<ComponentRef<typeof OrbitControls>>(null);
  const mesh = useRef<InstancedMesh>(null);
  const [hovered, setHovered] = useState<string | null>(null);

  const lastZoom = useRef(p.zoom);
  const frame = useRef(0);
  const mounted = useRef(false);
  const { camera, invalidate, size, gl, setDpr, viewport } = useThree();
  const restoreQuality = useRef(0);
  const timing = useRef({ frames: 0, seconds: 0 });
  useEffect(() => () => window.clearTimeout(restoreQuality.current), []);
  // Sample actual motion, excluding the gap before the first demand frame.
  // Keep the UI and type at native resolution. Only lower the scene's pixel
  // budget while dragging or flying, and never discard notes or edges.
  useFrame(({ viewport }, delta) => {
    const sample = timing.current;
    if (interacting.current || frame.current) {
      if (restoreQuality.current) {
        window.clearTimeout(restoreQuality.current);
        restoreQuality.current = 0;
      }
      if (sample.frames++ === 0) return;
      sample.seconds += delta;
      if (sample.frames >= 6 || sample.seconds > 0.12) {
        const mean = sample.seconds / (sample.frames - 1);
        const floor = Math.min(0.72, Math.max(0.48, 560 / size.width));
        const next = Math.max(floor, viewport.dpr * Math.sqrt(1 / (60 * mean)));
        if (mean > 1 / 40 && next < viewport.dpr * 0.85) setDpr(next);
        sample.frames = 0;
        sample.seconds = 0;
      }
      return;
    }
    sample.frames = 0;
    sample.seconds = 0;
    if (viewport.dpr < viewport.initialDpr && !restoreQuality.current) {
      restoreQuality.current = window.setTimeout(() => {
        restoreQuality.current = 0;
        setDpr(viewport.initialDpr);
      }, 250);
    }
  });
  useEffect(() => {
    const canvas = gl.domElement;
    const lost = (event: Event) => {
      if (!canvas.isConnected) return;
      event.preventDefault();
      p.onContextLoss();
    };
    canvas.addEventListener("webglcontextlost", lost);
    return () => {
      canvas.removeEventListener("webglcontextlost", lost);
      canvas.style.cursor = "";
    };
  }, [gl, p.onContextLoss]);

  const automatic = useMemo(() => layoutNotes(p.graph), [p.graph]);
  const items = useMemo(
    () =>
      automatic.map((item) => ({
        ...item,
        position: [...(p.layout.pins.get(item.id) ?? item.position)] as Point3,
      })),
    [automatic, p.layout.pins],
  );
  const emphasis = useMemo(
    () => new InstancedBufferAttribute(new Float32Array(items.length), 1),
    [items],
  );
  const positions = useMemo(
    () => new Map(items.map((item) => [item.id, item.position])),
    [items],
  );
  const sourceByMemory = useMemo(
    () =>
      new Map(
        items.flatMap((item) =>
          [item.id, ...item.memoryIds].map((id) => [id, item.id] as const),
        ),
      ),
    [items],
  );
  const itemClusters = useMemo(
    () => new Map(items.map((item) => [item.id, item.clusters])),
    [items],
  );
  const edges = useMemo(() => noteGraphEdges(p.graph), [p.graph]);
  const selectedSource = sourceByMemory.get(p.selected ?? "");
  const previewSource = sourceByMemory.get(p.preview ?? "");
  const focalId = selectedSource ?? previewSource ?? null;
  const nearby = useMemo(() => {
    const result = new Set<string>();
    for (const edge of edges) {
      if (edge.from === focalId) result.add(edge.to);
      if (edge.to === focalId) result.add(edge.from);
    }
    return result;
  }, [edges, focalId]);
  const handoff = useMemo(() => new Set(p.handoffIds), [p.handoffIds]);
  const isHandoff = (item: (typeof items)[number]) =>
    handoff.has(item.id) || item.memoryIds.some((id) => handoff.has(id));
  const isMatch = (item: (typeof items)[number]) =>
    p.matches.has(item.id) || item.memoryIds.some((id) => p.matches.has(id));
  const memoryById = useMemo(
    () => new Map(p.graph.nodes.map((node) => [node.id, node])),
    [p.graph],
  );
  const openId = (item: (typeof items)[number]) =>
    representativeMemory(item, memoryById, {
      selected: p.selected,
      preview: p.preview,
      matches: p.matches,
      searchActive: p.searchActive,
      cluster: p.cluster,
      handoff,
    });
  const display = (item: (typeof items)[number]) => {
    const evidence = memoryById.get(openId(item))?.evidence;
    return evidence
      ? { subject: evidence.subject || evidence.kind, excerpt: evidence.quote }
      : item;
  };
  const dimmed = (item: (typeof items)[number]) =>
    focalId
      ? item.id !== focalId && !nearby.has(item.id)
      : (p.searchActive && !isMatch(item)) ||
        Boolean(p.cluster && !item.clusters.includes(p.cluster));

  useEffect(() => {
    gl.domElement.dataset.noteSpheres = String(items.length);
    gl.domElement.dataset.noteLinks = String(edges.length);
  }, [gl, items.length, edges.length]);
  useLayoutEffect(() => {
    if (!mesh.current) return;
    const itemMatrix = new Object3D();

    items.forEach((item, index) => {
      const focal = item.id === focalId;
      const muted = dimmed(item);
      const hidden = p.focus && muted;
      const active =
        focal || (!muted && (nearby.has(item.id) || isHandoff(item)));
      const scale = items.length <= 6 ? 4.5 : active ? 1.6 : 1;
      itemMatrix.position.fromArray(item.position);
      itemMatrix.scale.setScalar(
        hidden ? 0 : focal ? selectedRadius(item.radius) : item.radius * scale,
      );
      itemMatrix.updateMatrix();
      mesh.current!.setMatrixAt(index, itemMatrix.matrix);
      emphasis.setX(index, focal ? 2 : active ? 1 : muted ? -1 : 0);
      const color = new Color(
        focal ? palette.olive : nodeColor(item.id),
      ).convertLinearToSRGB();
      mesh.current!.setColorAt(index, color);
    });
    emphasis.needsUpdate = true;
    mesh.current.instanceMatrix.needsUpdate = true;
    if (mesh.current.instanceColor)
      mesh.current.instanceColor.needsUpdate = true;
    mesh.current.computeBoundingSphere();
    invalidate();
  }, [
    emphasis,
    p.focus,
    items,
    focalId,
    nearby,
    p.cluster,
    p.searchActive,
    p.matches,
    p.handoffIds,
    invalidate,
  ]);

  // Four batches preserve real edges and style their review state without a draw call per edge.
  const edgeBatches = useMemo(() => {
    const batches = new Map<
      string,
      {
        suggested: boolean;
        highlighted: boolean;
        endpoints: Map<string, number[]>;
        vertices: number[];
        distances: number[];
      }
    >();
    for (const edge of edges) {
      const from = positions.get(edge.from);
      const to = positions.get(edge.to);
      if (!from || !to) continue;
      const suggested = edge.suggested;
      const highlighted =
        edge.from === focalId ||
        edge.to === focalId ||
        Boolean(
          !focalId &&
          p.cluster &&
          itemClusters.get(edge.from)?.includes(p.cluster) &&
          itemClusters.get(edge.to)?.includes(p.cluster),
        );
      if (p.focus && !highlighted) continue;
      const key = `${suggested}:${highlighted}`;
      let batch = batches.get(key);
      if (!batch) {
        batch = {
          suggested,
          highlighted,
          endpoints: new Map(),
          vertices: [],
          distances: [],
        };
        batches.set(key, batch);
      }
      const start = new Vector3(...from);
      const end = new Vector3(...to);
      for (const id of [edge.from, edge.to]) {
        const indices = batch.endpoints.get(id) ?? [];
        indices.push(batch.vertices.length / 3 + (id === edge.to ? 1 : 0));
        batch.endpoints.set(id, indices);
      }
      batch.vertices.push(...from, ...to);
      batch.distances.push(0, start.distanceTo(end));
    }
    return [...batches].map(([key, batch]) => {
      const geometry = new BufferGeometry();
      geometry.setAttribute(
        "position",
        new Float32BufferAttribute(batch.vertices, 3),
      );
      geometry.setAttribute(
        "lineDistance",
        new Float32BufferAttribute(batch.distances, 1),
      );
      geometry.computeBoundingSphere();
      return {
        key,
        geometry,
        endpoints: batch.endpoints,
        suggested: batch.suggested,
        highlighted: batch.highlighted,
      };
    });
  }, [edges, positions, focalId, p.cluster, itemClusters, p.focus]);
  useEffect(
    () => () => {
      for (const batch of edgeBatches) batch.geometry.dispose();
    },
    [edgeBatches],
  );

  function savePose() {
    const target = controls.current?.target;
    if (!target) return;
    const pose = {
      position: camera.position.toArray(),
      target: target.toArray(),
    };
    p.cameraPose.current = pose;
    gl.domElement.dataset.cameraPosition = pose.position
      .map((n) => n.toFixed(4))
      .join(",");
    gl.domElement.dataset.cameraTarget = pose.target
      .map((n) => n.toFixed(4))
      .join(",");

    invalidate();
  }
  function fly(target: Vector3, destination: Vector3, duration: number) {
    const orbit = controls.current!;
    cancelAnimationFrame(frame.current);
    const start = performance.now();
    const from = camera.position.clone();
    const origin = orbit.target.clone();
    function step() {
      const t =
        duration === 0 || p.reducedMotion
          ? 1
          : Math.min(1, (performance.now() - start) / duration);
      const ease = t * t * (3 - 2 * t);
      camera.position.lerpVectors(from, destination, ease);
      orbit.target.lerpVectors(origin, target, ease);
      orbit.update();
      savePose();
      frame.current = t === 1 ? 0 : requestAnimationFrame(step);
    }
    step();
  }
  function cancelFlight() {
    cancelAnimationFrame(frame.current);
    frame.current = 0;
  }
  useEffect(() => {
    const delta = p.zoom - lastZoom.current;
    lastZoom.current = p.zoom;
    const orbit = controls.current;
    if (!delta || !orbit) return;
    const offset = camera.position.clone().sub(orbit.target);
    const distance = offset.length() * (delta > 0 ? 0.8 : 1.25);
    fly(
      orbit.target.clone(),
      orbit.target
        .clone()
        .add(offset.setLength(Math.min(90, Math.max(2, distance)))),
      220,
    );
  }, [p.zoom]);

  useSphereDrag({
    mesh,
    controls,
    items,
    batches: edgeBatches,
    start: () => {
      cancelFlight();
      interacting.current = true;
      setHovered(null);
    },
    stop: () => {
      interacting.current = false;
    },
    drop: p.onDrop,
  });

  // Render on demand while reading or inspecting, and pause drift on input.
  useEffect(() => {
    if (
      p.reducedMotion ||
      p.layout.pins.size ||
      focalId ||
      p.cluster ||
      p.searchActive ||
      hovered ||
      items.length < 2
    )
      return;
    const axis = new Vector3(0, 1, 0);
    const timer = window.setInterval(() => {
      const orbit = controls.current;
      if (document.hidden || !orbit || frame.current || interacting.current)
        return;
      camera.position
        .sub(orbit.target)
        .applyAxisAngle(axis, 0.00024)
        .add(orbit.target);
      orbit.update();
    }, 50);
    return () => window.clearInterval(timer);
  }, [
    p.reducedMotion,
    p.layout.pins.size,
    focalId,
    p.cluster,
    p.searchActive,
    hovered,
    items.length,
    camera,
  ]);
  useFrame(() => {
    if (shader.current && controls.current) {
      shader.current.uniforms.focusDistance.value = camera.position.distanceTo(
        controls.current.target,
      );
      shader.current.uniforms.detail.value =
        viewport.dpr >= viewport.initialDpr;
    }
  });

  const overview = useMemo(() => {
    const points = automatic.map((item) => new Vector3(...item.position));
    const center = points
      .reduce((sum, point) => sum.add(point), new Vector3())
      .divideScalar(Math.max(1, points.length));
    return {
      center: center.toArray(),
      radius: Math.max(3.5, ...points.map((point) => point.distanceTo(center))),
    };
  }, [automatic]);
  const aspect = Math.max(0.42, Math.min(1, size.width / size.height));
  const point = focalId
    ? (positions.get(focalId) ?? overview.center)
    : p.cluster
      ? clusterCenter(p.cluster)
      : overview.center;
  const [targetX, targetY, targetZ] = point;
  useEffect(() => {
    const orbit = controls.current;
    if (!orbit) return;
    const initial = !mounted.current;
    mounted.current = true;
    const previous = initial
      ? (p.cameraPose.current ??
        (!focalId && !p.cluster ? p.layout.pose : null))
      : null;
    const restore = p.preview ? null : (p.restore ?? previous);
    const target = new Vector3(targetX, targetY, targetZ);
    let destination: Vector3;
    if (restore) {
      target.fromArray(restore.target);
      destination = new Vector3(...restore.position);
    } else if (focalId || p.cluster) {
      const direction = camera.position.clone().sub(orbit.target).normalize();
      const distance =
        (focalId ? (p.focus && !p.preview ? 10 : 14.6) : 10) /
        Math.pow(aspect, 0.32);
      if (p.preview && !p.selected) {
        const right = new Vector3()
          .crossVectors(camera.up, direction)
          .normalize();
        const up = new Vector3().crossVectors(direction, right);
        const units =
          (distance * 2 * Math.tan((24 * Math.PI) / 180)) / size.height;
        if (size.width >= 800) target.addScaledVector(right, units * 184);
        target.addScaledVector(
          up,
          -units * (size.width >= 800 ? 32 : Math.min(105, size.height * 0.15)),
        );
      }
      destination = target.clone().addScaledVector(direction, distance);
    } else {
      const sparse = (overview.radius * 2.6) / Math.pow(aspect, 0.68);
      const distance =
        sparse +
        (16.2 / Math.pow(aspect, 0.36) - sparse) * layoutDensity(items.length);
      destination = target.clone().add(new Vector3(0, 0, distance));
    }
    fly(target, destination, initial ? 0 : 700);
    return cancelFlight;
  }, [
    // A drop changes the target coordinates without asking the camera to fly.
    focalId,
    automatic,
    p.preview,
    p.focus,
    size.width,
    size.height,
    p.selected,
    p.cluster,
    p.recenter,
    p.restore,
    p.reducedMotion,
    overview.radius,
    items.length,
    aspect,
    camera,
    invalidate,
  ]);

  const repeated = useMemo(() => {
    const subjects = new Map<string, string>();
    const repeated = new Set<string>();
    for (const item of items) {
      const { subject } = display(item);
      const firstSourceId = subjects.get(subject);
      if (firstSourceId && firstSourceId !== item.sourceId)
        repeated.add(subject);
      subjects.set(subject, item.sourceId);
    }
    return repeated;
  }, [
    items,
    p.selected,
    p.preview,
    p.matches,
    p.searchActive,
    p.cluster,
    handoff,
    memoryById,
  ]);
  const label = (item: (typeof items)[number]) => {
    const { subject, excerpt } = display(item);
    return repeated.has(subject) ? passageLabel(subject, excerpt) : subject;
  };

  const hoverItem = items.find((item) => item.id === hovered);
  const selectedItem = items.find((item) => item.id === focalId);
  const hover =
    hoverItem && !(p.focus && dimmed(hoverItem))
      ? {
          id: hoverItem.id,
          position: hoverItem.position,
          title: label(hoverItem),
          radius:
            hoverItem.id === focalId
              ? selectedRadius(hoverItem.radius)
              : hoverItem.radius *
                (items.length <= 6
                  ? 4.5
                  : nearby.has(hoverItem.id) || isHandoff(hoverItem)
                    ? 1.6
                    : 1),
        }
      : null;
  return (
    <>
      <OrbitControls
        ref={controls}
        enableDamping={!p.reducedMotion}
        dampingFactor={0.13}
        minDistance={2}
        maxDistance={90}
        minPolarAngle={0.035}
        maxPolarAngle={Math.PI - 0.035}
        onStart={() => {
          interacting.current = true;
          cancelFlight();
          setHovered(null);
        }}
        onEnd={() => {
          interacting.current = false;
          invalidate();
        }}
        onChange={savePose}
      />
      {edgeBatches.map((batch) => {
        const color = p.dark ? palette.sand : palette.olive;
        const opacity = batch.highlighted
          ? 0.95
          : focalId || p.cluster
            ? 0.105
            : edges.length > 2500
              ? 0.08
              : 0.21;
        return (
          <lineSegments
            frustumCulled={false}
            key={batch.key}
            geometry={batch.geometry}
          >
            {batch.suggested ? (
              <lineDashedMaterial
                color={color}
                transparent
                opacity={opacity}
                dashSize={0.19}
                gapSize={0.07}
                depthWrite={false}
              />
            ) : (
              <lineBasicMaterial
                color={color}
                transparent
                opacity={opacity}
                depthWrite={false}
              />
            )}
          </lineSegments>
        );
      })}
      <instancedMesh
        frustumCulled={false}
        ref={mesh}
        raycast={pickSphere}
        args={[undefined, undefined, items.length]}
        onClick={(event) => {
          event.stopPropagation();
          const item = items[event.instanceId ?? -1];
          if (!item || event.delta > 5) return;
          setHovered(null);
          if (p.selected || item.id === previewSource) p.onOpen(openId(item));
          else p.onPreview(openId(item));
        }}
        onPointerMove={(event) => {
          event.stopPropagation();
          if (event.pointerType !== "mouse" || event.buttons) return;
          gl.domElement.style.cursor = "grab";
          setHovered(items[event.instanceId ?? -1]?.id ?? null);
        }}
        onPointerOut={() => {
          gl.domElement.style.cursor = "";
          setHovered(null);
        }}
      >
        <planeGeometry args={[2, 2]}>
          <primitive object={emphasis} attach="attributes-emphasis" />
        </planeGeometry>
        <shaderMaterial ref={shader} {...material} />
      </instancedMesh>
      <ExploreLabels
        hover={hover}
        preview={
          previewSource && selectedItem
            ? {
                position: selectedItem.position,
                radius: selectedRadius(selectedItem.radius),
              }
            : null
        }
      />
    </>
  );
}

export default function ExploreScene(p: SceneProps) {
  return (
    <Canvas
      camera={{ position: [0, 0, 18], fov: 48, far: 300 }}
      dpr={[1, 1.35]}
      frameloop="demand"
      gl={{ antialias: true, alpha: true }}
      onPointerMissed={() => {
        if (p.preview) p.onPreview(null);
      }}
    >
      <World {...p} />
    </Canvas>
  );
}
