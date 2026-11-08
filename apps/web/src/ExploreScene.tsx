import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useThree } from "@react-three/fiber";
import { Html, OrbitControls, QuadraticBezierLine } from "@react-three/drei";
import { Vector3, CanvasTexture, AdditiveBlending } from "three";
import type { GraphResponse } from "@monolith/contracts";
import {
  clusterCenter,
  clusterColors,
  nodePosition,
  visibleEdges,
} from "./graph-layout";
export interface SceneProps {
  graph: GraphResponse;
  cluster: string | null;
  selected: string | null;
  matches: Set<string>;
  searchActive: boolean;
  recenter: number;
  zoom: number;
  handoffIds: string[];
  onContextLoss: () => void;
  onSelect: (id: string) => void;
  onCluster: (id: string) => void;
  reducedMotion: boolean;
}
function World(p: SceneProps) {
  const glowTexture = useMemo(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 64;
    canvas.height = 64;
    const context = canvas.getContext("2d")!;
    const gradient = context.createRadialGradient(32, 32, 0, 32, 32, 32);
    gradient.addColorStop(0, "rgba(255,255,255,1)");
    gradient.addColorStop(0.12, "rgba(255,255,255,.82)");
    gradient.addColorStop(0.32, "rgba(255,255,255,.24)");
    gradient.addColorStop(0.65, "rgba(255,255,255,.035)");
    gradient.addColorStop(1, "rgba(255,255,255,0)");
    context.fillStyle = gradient;
    context.fillRect(0, 0, 64, 64);
    return new CanvasTexture(canvas);
  }, []);
  useEffect(() => () => glowTexture.dispose(), [glowTexture]);
  const controls = useRef<any>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const lastZoom = useRef(p.zoom);
  const { camera, invalidate, size, gl } = useThree();
  useEffect(() => {
    const canvas = gl.domElement;
    let mounted = true;
    const lost = (event: Event) => {
      if (!mounted || !canvas.isConnected) return;
      event.preventDefault();
      p.onContextLoss();
    };
    canvas.addEventListener("webglcontextlost", lost);
    return () => {
      mounted = false;
      canvas.removeEventListener("webglcontextlost", lost);
    };
  }, [gl, p.onContextLoss]);
  const htmlPortal = useMemo(
    () => ({ current: gl.domElement.parentElement! }),
    [gl],
  );
  useEffect(
    () => () => {
      document.body.style.cursor = "";
    },
    [],
  );
  const positions = useMemo(
    () =>
      new Map([
        ...p.graph.nodes.map(
          (n) => [n.id, nodePosition(n.id, n.clusterId)] as const,
        ),
        ...p.graph.captures.map(
          (c) => [c.id, nodePosition(c.id, "captures")] as const,
        ),
      ]),
    [p.graph],
  );
  useEffect(() => {
    const delta = p.zoom - lastZoom.current;
    lastZoom.current = p.zoom;
    if (!delta) return;
    const target = controls.current?.target ?? new Vector3();
    camera.position
      .sub(target)
      .multiplyScalar(delta > 0 ? 0.8 : 1.25)
      .add(target);
    invalidate();
  }, [p.zoom]);
  const edges = useMemo(
    () => visibleEdges(p.graph.nodes, p.graph.edges),
    [p.graph],
  );
  useEffect(() => {
    const center = [...positions.values()]
      .reduce((sum, point) => sum.add(new Vector3(...point)), new Vector3())
      .divideScalar(Math.max(1, positions.size));
    const radius = Math.max(
      2,
      ...[...positions.values()].map((point) =>
        new Vector3(...point).distanceTo(center),
      ),
    );
    const overviewDistance = Math.max(
      9,
      (radius * 2.4) / Math.min(1, size.width / size.height),
    );
    const point = p.selected
      ? positions.get(p.selected)
      : p.cluster
        ? clusterCenter(p.cluster)
        : center.toArray();
    if (!point) return;
    const target = new Vector3(...point);
    const destination = target
      .clone()
      .add(
        new Vector3(0, 2, p.selected ? 7 : p.cluster ? 12 : overviewDistance),
      );
    let raf = 0;
    const step = () => {
      camera.position.lerp(destination, p.reducedMotion ? 1 : 0.13);
      controls.current?.target.lerp(target, p.reducedMotion ? 1 : 0.13);
      controls.current?.update();
      invalidate();
      if (camera.position.distanceTo(destination) > 0.02)
        raf = requestAnimationFrame(step);
    };
    step();
    return () => cancelAnimationFrame(raf);
  }, [
    p.selected,
    p.cluster,
    p.recenter,
    p.reducedMotion,
    positions,
    size.width,
    size.height,
    camera,
    invalidate,
  ]);
  return (
    <>
      <ambientLight intensity={1.6} />
      <OrbitControls
        ref={controls}
        enableDamping={!p.reducedMotion}
        minDistance={3}
        maxDistance={45}
        onChange={() => invalidate()}
      />
      {edges.map((e) => {
        const a = positions.get(e.fromMemoryId)!,
          b = positions.get(e.toMemoryId)!;
        return (
          <QuadraticBezierLine
            key={e.id}
            start={a}
            end={b}
            mid={[
              (a[0] + b[0]) / 2,
              (a[1] + b[1]) / 2 + 1.3,
              (a[2] + b[2]) / 2 - 1,
            ]}
            color="#bfc4d5"
            transparent
            opacity={
              p.selected &&
              (e.fromMemoryId === p.selected || e.toMemoryId === p.selected)
                ? 0.65
                : e.status === "suggested"
                  ? 0.3
                  : 0.45
            }
            dashed={e.status === "suggested"}
            dashScale={4}
            lineWidth={0.7}
          />
        );
      })}
      {p.graph.nodes.map((n) => {
        const active =
          n.id === p.selected ||
          p.handoffIds.includes(n.id) ||
          p.handoffIds.includes(n.evidence.captureId);
        const dim =
          (p.cluster && n.clusterId !== p.cluster) ||
          (p.searchActive && !p.matches.has(n.id));
        return (
          <group key={n.id} position={positions.get(n.id)}>
            <mesh
              onClick={(e) => {
                e.stopPropagation();
                p.onSelect(n.id);
              }}
              onPointerOver={(e) => {
                e.stopPropagation();
                document.body.style.cursor = "pointer";
                setHovered(n.id);
              }}
              onPointerOut={() => {
                document.body.style.cursor = "";
                setHovered(null);
              }}
            >
              <sphereGeometry args={[0.26, 12, 12]} />
              <meshBasicMaterial
                color={clusterColors[n.clusterId]}
                transparent
                opacity={0}
                depthWrite={false}
              />
            </mesh>
            <sprite scale={active ? [0.8, 0.8, 1] : [0.48, 0.48, 1]}>
              <spriteMaterial
                map={glowTexture}
                color={clusterColors[n.clusterId]}
                transparent
                opacity={dim ? 0.12 : 0.9}
                blending={AdditiveBlending}
                depthWrite={false}
              />
            </sprite>
            <mesh>
              <sphereGeometry args={[active ? 0.035 : 0.02, 10, 10]} />
              <meshBasicMaterial
                color="#f0eef9"
                transparent
                opacity={dim ? 0.15 : 1}
              />
            </mesh>
            {(active || hovered === n.id) && (
              <Html portal={htmlPortal} center position={[0, 0.4, 0]}>
                <span className="explore-node-label">{n.evidence.subject}</span>
              </Html>
            )}
          </group>
        );
      })}
      {p.graph.captures.map((c) => {
        const active = c.id === p.selected || p.handoffIds.includes(c.id);
        const dim =
          (p.cluster && p.cluster !== "captures") ||
          (p.searchActive && !p.matches.has(c.id));
        return (
          <group key={c.id} position={nodePosition(c.id, "captures")}>
            <mesh
              onClick={(e) => {
                e.stopPropagation();
                p.onSelect(c.id);
              }}
              onPointerOver={(e) => {
                e.stopPropagation();
                setHovered(c.id);
                document.body.style.cursor = "pointer";
              }}
              onPointerOut={() => {
                setHovered(null);
                document.body.style.cursor = "";
              }}
            >
              <sphereGeometry args={[0.26, 12, 12]} />
              <meshBasicMaterial transparent opacity={0} depthWrite={false} />
            </mesh>
            <sprite scale={active ? [0.8, 0.8, 1] : [0.5, 0.5, 1]}>
              <spriteMaterial
                map={glowTexture}
                color={clusterColors.captures}
                blending={AdditiveBlending}
                transparent
                opacity={dim ? 0.12 : 0.9}
                depthWrite={false}
              />
            </sprite>
            <mesh>
              <sphereGeometry args={[active ? 0.035 : 0.02, 10, 10]} />
              <meshBasicMaterial
                color="#f0eef9"
                transparent
                opacity={dim ? 0.15 : 1}
              />
            </mesh>
            {(active || hovered === c.id) && (
              <Html portal={htmlPortal} center position={[0, 0.4, 0]}>
                <span className="explore-node-label">
                  {c.originalText.slice(0, 60)}
                </span>
              </Html>
            )}
          </group>
        );
      })}
      {p.graph.clusters.map((c) => (
        <Html
          portal={htmlPortal}
          key={c.id}
          position={clusterCenter(c.id)}
          center
          zIndexRange={[5, 0]}
        >
          <button
            className={
              "explore-cluster " + (p.cluster === c.id ? "active" : "")
            }
            onClick={() => p.onCluster(c.id)}
          >
            {c.label}
            <small>{c.memoryIds.length || c.captureCount}</small>
          </button>
        </Html>
      ))}
    </>
  );
}
export default function ExploreScene(p: SceneProps) {
  return (
    <Canvas
      camera={{ position: [0, 2, 24], fov: 48 }}
      dpr={[1, 1.5]}
      frameloop="demand"
      gl={{ antialias: true, alpha: true }}
      onPointerMissed={() => p.onSelect("")}
    >
      <World {...p} />
    </Canvas>
  );
}
