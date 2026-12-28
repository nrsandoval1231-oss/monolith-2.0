import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentRef,
  type RefObject,
} from "react";
import { Canvas, useThree } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import {
  Vector3,
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  InstancedMesh,
  Object3D,
  QuadraticBezierCurve3,
} from "three";
import type { GraphResponse } from "@monolith/contracts";
import { ExploreLabels, type ExploreLabel } from "./ExploreLabels";
import {
  clusterCenter,
  nodeColor,
  nodePosition,
  passageLabel,
  visibleEdges,
  type Point3,
} from "./graph-layout";

export type CameraPose = { position: Point3; target: Point3 };
interface SceneProps {
  dark: boolean;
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
  onCluster: (id: string) => void;
  reducedMotion: boolean;
}

function World(p: SceneProps) {
  const chalk = p.dark ? "#21221D" : "#F7F0E7";
  const highlight = p.dark ? "#FFFDF9" : "#535641";
  const controls = useRef<ComponentRef<typeof OrbitControls>>(null);
  const mesh = useRef<InstancedMesh>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const [near, setNear] = useState(false);
  const lastZoom = useRef(p.zoom);
  const frame = useRef(0);
  const mounted = useRef(false);
  const { camera, invalidate, size, gl } = useThree();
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

  const items = useMemo(
    () => [
      ...p.graph.nodes.map((n) => ({
        id: n.id,
        sourceId: n.evidence.captureId,
        cluster: n.clusterId,
        subject: n.evidence.subject || n.evidence.kind,
        excerpt: n.evidence.quote,
        date: n.evidence.capturedAt,
        position: nodePosition(n.id, n.clusterId),
      })),
      ...p.graph.captures.map((c) => {
        const text = c.currentText ?? c.originalText;
        return {
          id: c.id,
          sourceId: c.id,
          cluster: "captures",
          subject:
            c.title ||
            text.trim().split("\n")[0].slice(0, 70) ||
            "Untitled note",
          excerpt: text,
          date: c.capturedAt,
          position: nodePosition(c.id, "captures"),
        };
      }),
    ],
    [p.graph],
  );
  const positions = useMemo(
    () => new Map(items.map((item) => [item.id, item.position])),
    [items],
  );
  const edges = useMemo(
    () => visibleEdges(p.graph.nodes, p.graph.edges),
    [p.graph],
  );
  const focalId = p.selected ?? p.preview;
  const { degree, nearby } = useMemo(() => {
    const degree = new Map<string, number>();
    const nearby = new Set<string>();
    for (const edge of edges) {
      degree.set(edge.fromMemoryId, (degree.get(edge.fromMemoryId) ?? 0) + 1);
      degree.set(edge.toMemoryId, (degree.get(edge.toMemoryId) ?? 0) + 1);
      if (edge.fromMemoryId === focalId) nearby.add(edge.toMemoryId);
      if (edge.toMemoryId === focalId) nearby.add(edge.fromMemoryId);
    }
    return { degree, nearby };
  }, [edges, focalId]);
  const handoff = new Set(p.handoffIds);
  const dimmed = (item: (typeof items)[number]) =>
    (p.searchActive && !p.matches.has(item.id)) ||
    (focalId
      ? item.id !== focalId && !nearby.has(item.id)
      : Boolean(p.cluster && item.cluster !== p.cluster));

  useLayoutEffect(() => {
    if (!mesh.current) return;
    const itemMatrix = new Object3D();
    const canvasColor = new Color(chalk);
    items.forEach((item, index) => {
      const active =
        item.id === focalId ||
        handoff.has(item.id) ||
        handoff.has(item.sourceId);
      const radius = 0.15 + Math.min(0.14, (degree.get(item.id) ?? 0) * 0.024);
      itemMatrix.position.fromArray(item.position);
      itemMatrix.scale.setScalar(active ? radius * 1.35 : radius);
      itemMatrix.updateMatrix();
      mesh.current!.setMatrixAt(index, itemMatrix.matrix);
      const color = new Color(active ? highlight : nodeColor(item.cluster));
      if (!active && dimmed(item)) color.lerp(canvasColor, 0.77);
      mesh.current!.setColorAt(index, color);
    });
    mesh.current.instanceMatrix.needsUpdate = true;
    if (mesh.current.instanceColor)
      mesh.current.instanceColor.needsUpdate = true;
    mesh.current.computeBoundingSphere();
    invalidate();
  }, [
    chalk,
    highlight,
    items,
    focalId,
    degree,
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
        vertices: number[];
        distances: number[];
      }
    >();
    for (const edge of edges) {
      const from = positions.get(edge.fromMemoryId);
      const to = positions.get(edge.toMemoryId);
      if (!from || !to) continue;
      const suggested = edge.status === "suggested";
      const highlighted =
        edge.fromMemoryId === focalId || edge.toMemoryId === focalId;
      const key = `${suggested}:${highlighted}`;
      let batch = batches.get(key);
      if (!batch) {
        batch = { suggested, highlighted, vertices: [], distances: [] };
        batches.set(key, batch);
      }
      const start = new Vector3(...from);
      const end = new Vector3(...to);
      const midpoint = start.clone().lerp(end, 0.5);
      midpoint.y += Math.min(0.35, start.distanceTo(end) * 0.08);
      const points = new QuadraticBezierCurve3(start, midpoint, end).getPoints(
        12,
      );
      let distance = 0;
      for (let index = 1; index < points.length; index++) {
        const previous = points[index - 1]!;
        const next = points[index]!;
        batch.vertices.push(
          previous.x,
          previous.y,
          previous.z,
          next.x,
          next.y,
          next.z,
        );
        const nextDistance = distance + previous.distanceTo(next);
        batch.distances.push(distance, nextDistance);
        distance = nextDistance;
      }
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
        suggested: batch.suggested,
        highlighted: batch.highlighted,
      };
    });
  }, [edges, positions, focalId]);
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
    setNear(camera.position.distanceToSquared(target) < 100);
    invalidate();
  }
  useEffect(() => {
    const delta = p.zoom - lastZoom.current;
    lastZoom.current = p.zoom;
    const orbit = controls.current;
    if (!delta || !orbit) return;
    cancelAnimationFrame(frame.current);
    const offset = camera.position.clone().sub(orbit.target);
    const distance = offset.length() * (delta > 0 ? 0.8 : 1.25);
    camera.position
      .copy(orbit.target)
      .add(offset.setLength(Math.min(90, Math.max(2, distance))));
    orbit.update();
    savePose();
  }, [p.zoom]);

  const overview = useMemo(() => {
    const points = [...positions.values()].map(
      (point) => new Vector3(...point),
    );
    const center = points
      .reduce((sum, point) => sum.add(point), new Vector3())
      .divideScalar(Math.max(1, points.length));
    return {
      center: center.toArray(),
      radius: Math.max(3.5, ...points.map((point) => point.distanceTo(center))),
    };
  }, [positions]);
  const aspect = Math.max(0.5, Math.min(1, size.width / size.height));
  const point = p.selected
    ? (positions.get(p.selected) ?? overview.center)
    : p.cluster
      ? clusterCenter(p.cluster)
      : overview.center;
  const [targetX, targetY, targetZ] = point;
  useEffect(() => {
    const orbit = controls.current;
    if (!orbit) return;
    const initial = !mounted.current;
    mounted.current = true;
    const previous = initial ? p.cameraPose.current : null;
    const restore = p.restore ?? previous;
    const target = new Vector3(targetX, targetY, targetZ);
    let destination: Vector3;
    if (restore) {
      target.fromArray(restore.target);
      destination = new Vector3(...restore.position);
    } else if (p.selected || p.cluster) {
      const direction = camera.position.clone().sub(orbit.target).normalize();
      if (direction.y > 0.97) direction.set(0.2, 0.86, 0.46).normalize();
      destination = target
        .clone()
        .addScaledVector(
          direction,
          (p.selected ? 6.6 : 9.5) / Math.sqrt(aspect),
        );
    } else {
      const distance = Math.min(
        88,
        (overview.radius * 2.55) / Math.sqrt(aspect),
      );
      destination = target
        .clone()
        .add(new Vector3(0, distance, distance * 0.048));
    }

    const immediate = initial || p.reducedMotion;
    const step = () => {
      if (
        immediate ||
        (camera.position.distanceToSquared(destination) < 0.0004 &&
          orbit.target.distanceToSquared(target) < 0.0004)
      ) {
        camera.position.copy(destination);
        orbit.target.copy(target);
        orbit.update();
        savePose();
        return;
      }
      camera.position.lerp(destination, 0.15);
      orbit.target.lerp(target, 0.15);
      orbit.update();
      savePose();
      frame.current = requestAnimationFrame(step);
    };
    step();
    return () => cancelAnimationFrame(frame.current);
  }, [
    targetX,
    targetY,
    targetZ,
    p.selected,
    p.cluster,
    p.recenter,
    p.restore,
    p.reducedMotion,
    overview.radius,
    aspect,
    camera,
    invalidate,
  ]);

  const subjects = new Map<string, string>();
  const repeated = new Set<string>();
  for (const item of items) {
    const firstSourceId = subjects.get(item.subject);
    if (firstSourceId && firstSourceId !== item.sourceId)
      repeated.add(item.subject);
    subjects.set(item.subject, item.sourceId);
  }
  const label = (item: (typeof items)[number]) =>
    repeated.has(item.subject)
      ? passageLabel(item.subject, item.excerpt)
      : item.subject;

  const hoverItem = items.find((item) => item.id === hovered);
  const selectedItem = items.find((item) => item.id === focalId);
  const prioritized = [
    selectedItem,
    hoverItem,
    ...items.filter(
      (item) => handoff.has(item.id) || handoff.has(item.sourceId),
    ),
  ];
  const progressive = items.filter((item) =>
    p.searchActive
      ? p.matches.has(item.id)
      : nearby.has(item.id) ||
        (near && p.cluster === item.cluster) ||
        (items.length <= 6 &&
          !focalId &&
          (!p.cluster || p.cluster === item.cluster)),
  );
  const seenSources = new Set<string>();
  const takeLabels = (
    candidates: Array<(typeof items)[number] | undefined>,
    limit: number,
  ) => {
    const result: typeof items = [];
    for (const item of candidates) {
      if (!item || seenSources.has(item.sourceId)) continue;
      seenSources.add(item.sourceId);
      result.push(item);
      if (result.length === limit) break;
    }
    return result;
  };
  const nodeLabels: ExploreLabel[] = [
    ...takeLabels(prioritized, 8),
    ...takeLabels(progressive, 6),
  ].map((item) => ({
    id: item.id,
    position: item.position,
    content: (
      <button
        className={
          items.length <= 6 ? "explore-node-label sparse" : "explore-node-label"
        }
        aria-current={p.selected === item.id ? "true" : undefined}
        onFocus={() => setHovered(item.id)}
        onBlur={() => setHovered(null)}
        onClick={() => p.onOpen(item.id)}
      >
        {label(item)}
      </button>
    ),
  }));
  const clusterLabels: ExploreLabel[] = p.graph.clusters
    .filter((cluster) => !focalId || cluster.id === p.cluster)
    .map((cluster) => {
      const [x, y, z] = clusterCenter(cluster.id);
      return {
        id: `cluster:${cluster.id}`,
        position: [x - 1.6, y, z - 0.8],
        centered: true,
        content: (
          <button
            className={
              "explore-cluster" + (p.cluster === cluster.id ? " active" : "")
            }
            aria-pressed={p.cluster === cluster.id}
            onClick={() => p.onCluster(cluster.id)}
          >
            {cluster.label}
          </button>
        ),
      };
    });
  const hoverLabel: ExploreLabel[] =
    hoverItem && hoverItem.id !== p.preview && hoverItem.id !== p.selected
      ? [
          {
            id: `hover:${hoverItem.id}`,
            position: hoverItem.position,
            content: (
              <div className="explore-hover-card" aria-hidden="true">
                <strong>{label(hoverItem)}</strong>
                <time>
                  {new Date(hoverItem.date).toLocaleDateString(undefined, {
                    dateStyle: "medium",
                  })}
                </time>
                <p>{hoverItem.excerpt.slice(0, 144)}</p>
              </div>
            ),
          },
        ]
      : [];
  const secondaryNodeLabels = nodeLabels.filter(
    (entry) => entry.id !== focalId && entry.id !== hovered,
  );
  const secondaryClusterLabels = clusterLabels.filter(
    (entry) => entry.id !== `cluster:${p.cluster}`,
  );
  const labels = [
    ...nodeLabels.filter(
      (entry) => entry.id === focalId || entry.id === hovered,
    ),
    ...clusterLabels.filter((entry) => entry.id === `cluster:${p.cluster}`),
    ...hoverLabel,
    ...(items.length <= 6 ? secondaryNodeLabels : secondaryClusterLabels),
    ...(items.length <= 6 ? secondaryClusterLabels : secondaryNodeLabels),
  ];
  return (
    <>
      <color attach="background" args={[chalk]} />
      <hemisphereLight args={["#fffaf0", "#9a9a87", 2.1]} />
      <directionalLight
        color="#fffaf0"
        intensity={1.8}
        position={[-4, 12, 5]}
      />
      <OrbitControls
        ref={controls}
        enableDamping={!p.reducedMotion}
        dampingFactor={0.13}
        minDistance={2}
        maxDistance={90}
        minPolarAngle={0.035}
        maxPolarAngle={Math.PI * 0.49}
        onStart={() => cancelAnimationFrame(frame.current)}
        onChange={savePose}
      />
      {edgeBatches.map((batch) => {
        const color = batch.highlighted ? highlight : "#898976";
        const opacity = batch.highlighted
          ? 0.86
          : focalId
            ? 0.15
            : batch.suggested
              ? 0.36
              : 0.48;
        return (
          <lineSegments key={batch.key} geometry={batch.geometry}>
            {batch.suggested ? (
              <lineDashedMaterial
                color={color}
                transparent
                opacity={opacity}
                dashSize={0.16}
                gapSize={0.13}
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
        ref={mesh}
        args={[undefined, undefined, items.length]}
        onClick={(event) => {
          event.stopPropagation();
          const item = items[event.instanceId ?? -1];
          if (!item || event.delta > 5) return;
          if (item.id === p.preview) p.onOpen(item.id);
          else p.onPreview(item.id);
        }}
        onPointerMove={(event) => {
          event.stopPropagation();
          if (event.pointerType !== "mouse") return;
          gl.domElement.style.cursor = "pointer";
          setHovered(items[event.instanceId ?? -1]?.id ?? null);
        }}
        onPointerOut={() => {
          gl.domElement.style.cursor = "";
          setHovered(null);
        }}
      >
        <sphereGeometry args={[1, 14, 10]} />
        <meshStandardMaterial roughness={0.96} metalness={0} />
      </instancedMesh>
      <ExploreLabels labels={labels} />
    </>
  );
}

export default function ExploreScene(p: SceneProps) {
  return (
    <Canvas
      camera={{ position: [0, 24, 1.2], fov: 48 }}
      dpr={[1, 1.35]}
      frameloop="demand"
      gl={{ antialias: true, alpha: false }}
      onPointerMissed={() => p.onPreview(null)}
    >
      <World {...p} />
    </Canvas>
  );
}
