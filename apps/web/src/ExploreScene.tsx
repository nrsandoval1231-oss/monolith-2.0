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
  noteGraphNodes,
  noteGraphEdges,
  noteRadius,
  representativeMemory,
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
  const chalk = "#21221D";
  const highlight = "#FFFDF9";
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
    () =>
      noteGraphNodes(p.graph).map((note) => ({
        ...note,
        sourceId: note.id,
        cluster: note.clusters[0]!,
        position: nodePosition(note.id, note.clusters[0]!),
        radius: noteRadius(note.characters),
      })),
    [p.graph],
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
  const handoff = new Set(p.handoffIds);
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
    (p.searchActive && !isMatch(item)) ||
    (focalId
      ? item.id !== focalId && !nearby.has(item.id)
      : Boolean(p.cluster && !item.clusters.includes(p.cluster)));

  useEffect(() => {
    gl.domElement.dataset.noteSpheres = String(items.length);
    gl.domElement.dataset.noteLinks = String(edges.length);
  }, [gl, items.length, edges.length]);
  useLayoutEffect(() => {
    if (!mesh.current) return;
    const itemMatrix = new Object3D();
    const canvasColor = new Color(chalk);
    items.forEach((item, index) => {
      const active = item.id === focalId || isHandoff(item);
      itemMatrix.position.fromArray(item.position);
      itemMatrix.scale.setScalar(item.radius);
      itemMatrix.updateMatrix();
      mesh.current!.setMatrixAt(index, itemMatrix.matrix);
      const color = new Color(active ? highlight : nodeColor(item.cluster));
      if (!active && dimmed(item)) color.lerp(canvasColor, 0.74);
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
      const from = positions.get(edge.from);
      const to = positions.get(edge.to);
      if (!from || !to) continue;
      const suggested = edge.suggested;
      const highlighted =
        edge.from === focalId ||
        edge.to === focalId ||
        Boolean(
          p.cluster &&
          itemClusters.get(edge.from)?.includes(p.cluster) &&
          itemClusters.get(edge.to)?.includes(p.cluster),
        );
      const key = `${suggested}:${highlighted}`;
      let batch = batches.get(key);
      if (!batch) {
        batch = { suggested, highlighted, vertices: [], distances: [] };
        batches.set(key, batch);
      }
      const start = new Vector3(...from);
      const end = new Vector3(...to);
      const midpoint = start.clone().lerp(end, 0.5);
      midpoint.y += Math.min(1, start.distanceTo(end) * 0.16);
      const points = new QuadraticBezierCurve3(start, midpoint, end).getPoints(
        edges.length > 2000 ? 2 : edges.length > 500 ? 5 : 10,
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
  }, [edges, positions, focalId, p.cluster, itemClusters]);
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
  const aspect = Math.max(0.42, Math.min(1, size.width / size.height));
  const point = selectedSource
    ? (positions.get(selectedSource) ?? overview.center)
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
        items.length <= 6
          ? (overview.radius * 2.55) / Math.sqrt(aspect)
          : (overview.radius * (aspect < 1 ? 2.65 : 2.4)) /
              Math.pow(aspect, 0.8),
      );
      destination = target
        .clone()
        .add(new Vector3(-0.22 * distance, 0.77 * distance, 0.6 * distance));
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
    items.length,
    aspect,
    camera,
    invalidate,
  ]);

  const subjects = new Map<string, string>();
  const repeated = new Set<string>();
  for (const item of items) {
    const { subject } = display(item);
    const firstSourceId = subjects.get(subject);
    if (firstSourceId && firstSourceId !== item.sourceId) repeated.add(subject);
    subjects.set(subject, item.sourceId);
  }
  const label = (item: (typeof items)[number]) => {
    const { subject, excerpt } = display(item);
    return repeated.has(subject) ? passageLabel(subject, excerpt) : subject;
  };

  const hoverItem = items.find((item) => item.id === hovered);
  const selectedItem = items.find((item) => item.id === focalId);
  const prioritized = [selectedItem, hoverItem, ...items.filter(isHandoff)];
  const progressive = items.filter((item) =>
    p.searchActive
      ? isMatch(item)
      : nearby.has(item.id) ||
        (near && item.clusters.includes(p.cluster ?? "")) ||
        (items.length <= 6 &&
          !focalId &&
          (!p.cluster || item.clusters.includes(p.cluster ?? ""))),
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
        aria-current={selectedSource === item.id ? "true" : undefined}
        onFocus={() => setHovered(item.id)}
        onBlur={() => setHovered(null)}
        onClick={() => p.onOpen(openId(item))}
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
    hoverItem &&
    hoverItem.id !== previewSource &&
    hoverItem.id !== selectedSource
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
                <p>{display(hoverItem).excerpt.slice(0, 144)}</p>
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
  if (items.length <= 6)
    secondaryClusterLabels.sort((a, b) => a.id.localeCompare(b.id));
  const labels = [
    ...nodeLabels.filter(
      (entry) => entry.id === focalId || entry.id === hovered,
    ),
    ...clusterLabels.filter((entry) => entry.id === `cluster:${p.cluster}`),
    ...hoverLabel,
    // In the sparse overview, keep at least one cluster entry ahead of
    // general note labels so a phone can enter a cluster without collision.
    ...(items.length <= 6 && !focalId && !p.searchActive
      ? [
          ...secondaryClusterLabels.slice(0, 1),
          ...secondaryNodeLabels,
          ...secondaryClusterLabels.slice(1),
        ]
      : items.length <= 6
        ? [...secondaryNodeLabels, ...secondaryClusterLabels]
        : [...secondaryClusterLabels, ...secondaryNodeLabels]),
  ];
  return (
    <>
      <hemisphereLight args={["#F7F0E7", "#535641", 1.65]} />
      <directionalLight
        color="#FFFDF9"
        intensity={2.8}
        position={[-5, 12, 6]}
      />
      <directionalLight
        color="#D6C7AD"
        intensity={0.9}
        position={[7, -4, -5]}
      />
      <OrbitControls
        ref={controls}
        enableDamping={!p.reducedMotion}
        dampingFactor={0.13}
        minDistance={2}
        maxDistance={90}
        minPolarAngle={0.035}
        maxPolarAngle={Math.PI - 0.035}
        onStart={() => cancelAnimationFrame(frame.current)}
        onChange={savePose}
      />
      {edgeBatches.map((batch) => {
        const color = batch.highlighted
          ? highlight
          : batch.suggested
            ? "#A6A884"
            : "#D6C7AD";
        const opacity = batch.highlighted
          ? 0.95
          : focalId || p.cluster
            ? 0.1
            : batch.suggested
              ? 0.54
              : 0.7;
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
          if (item.id === previewSource) p.onOpen(openId(item));
          else p.onPreview(openId(item));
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
        <sphereGeometry args={[1, 24, 16]} />
        <meshStandardMaterial roughness={0.58} metalness={0.08} />
      </instancedMesh>
      <ExploreLabels labels={labels} />
    </>
  );
}

export default function ExploreScene(p: SceneProps) {
  return (
    <Canvas
      camera={{ position: [-6, 22, 18], fov: 48, far: 300 }}
      dpr={[1, 1.35]}
      frameloop="demand"
      gl={{ antialias: true, alpha: true }}
      onPointerMissed={() => p.onPreview(null)}
    >
      <World {...p} />
    </Canvas>
  );
}
