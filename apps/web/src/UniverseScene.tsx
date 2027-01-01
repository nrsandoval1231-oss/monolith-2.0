// The opt-in universe scene: the same contract as ExploreScene, drawn by the
// framework-free engine in ./universe. Only persisted links shape it.
import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Vector3, type PerspectiveCamera } from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { GraphResponse } from "@monolith/contracts";
import type { SceneProps } from "./ExploreScene";
import { ExploreLabels } from "./ExploreLabels";
import { useSphereDrag } from "./useSphereDrag";
import { noteLabels, previewTarget } from "./explore-placement";
import {
  noteGraphEdges,
  noteGraphNodes,
  noteRadius,
  representativeMemory,
  type Point3,
} from "./graph-layout";
import { boundsOf, easeInOut, fitDistance } from "./universe/camera";
import { layoutUniverse, type UniverseTopology } from "./universe/layout";
import { emphasis, MAX_RADIUS, NoteState } from "./universe/notes";
import {
  createQualityController,
  QUALITY_TIERS,
  type QualityTier,
} from "./universe/quality";
import {
  createUniverse,
  radiusScale,
  type Universe,
} from "./universe/universe";

// Fixed indices keep a cluster's place and pigment as others appear.
const kinds = [
  "captures",
  "project",
  "fact",
  "person",
  "commitment",
  "event",
  "decision",
  "goal",
  "relationship",
  "preference",
];
const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
// What the canvas owner's `dpr={[1, 1.35]}` resolves to on the current display.
const basePixelRatio = () =>
  Math.min(1.35, Math.max(1, window.devicePixelRatio));

// FNV-1a: a note keeps its place and community when others come and go.
function noteKey(id: string) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < id.length; i++)
    hash = Math.imul(hash ^ id.charCodeAt(i), 0x01000193);
  return hash >>> 0;
}

/**
 * Engine input from the projection. Notes are ordered by capture date and ID,
 * never by API order, so a newly written note is appended and the engine's
 * per-index placement of older notes stays put.
 */
export function universeTopology(graph: GraphResponse) {
  const notes = noteGraphNodes(graph).sort(
    (a, b) => compare(a.date, b.date) || compare(a.id, b.id),
  );
  const index = new Map(notes.map((note, i) => [note.id, i]));
  const primary = new Map<string, string>();
  for (const node of [...graph.nodes].sort((a, b) => compare(a.id, b.id)))
    if (!primary.has(node.evidence.captureId))
      primary.set(node.evidence.captureId, node.clusterId);
  const own = notes.map((note) => primary.get(note.id) ?? "captures");
  const clusterNames = [
    ...kinds,
    ...[...new Set(own)].filter((id) => !kinds.includes(id)).sort(),
  ];
  const cluster = Uint8Array.from(own, (id) => clusterNames.indexOf(id));
  const links = noteGraphEdges(graph)
    .map((edge) => {
      const a = index.get(edge.from)!;
      const b = index.get(edge.to)!;
      return [Math.min(a, b), Math.max(a, b), +edge.suggested];
    })
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);

  // Communities: label propagation along persisted links within a cluster,
  // visited in note order with the lowest label winning ties.
  const near: number[][] = notes.map(() => []);
  for (const [a, b] of links)
    if (cluster[a] === cluster[b]) {
      near[a].push(b);
      near[b].push(a);
    }
  const key = Uint32Array.from(notes, (note) => noteKey(note.id));
  const community = key.slice();
  for (let pass = 0, changed = true; changed && pass < 12; pass++) {
    changed = false;
    for (let i = 0; i < notes.length; i++) {
      const votes = new Map<number, number>();
      for (const n of near[i])
        votes.set(community[n], (votes.get(community[n]) ?? 0) + 1);
      let best = community[i];
      let most = votes.get(best) ?? 0;
      for (const [label, count] of votes)
        if (count > most || (count === most && label < best)) {
          best = label;
          most = count;
        }
      if (best !== community[i]) {
        community[i] = best;
        changed = true;
      }
    }
  }
  // Notes without a link in their cluster share one loose cloud.
  for (let i = 0; i < notes.length; i++)
    if (!near[i].length) community[i] = 0xffff0000 + cluster[i];

  const topology: UniverseTopology = {
    count: notes.length,
    seed: 1,
    clusterNames,
    cluster,
    community,
    key,
    radius: Float32Array.from(notes, (note) => noteRadius(note.characters)),
    edges: Uint32Array.from(links.flatMap(([a, b]) => [a, b])),
    suggested: Uint8Array.from(links, (link) => link[2]),
  };
  return { notes, topology };
}

interface Flight {
  start: number;
  duration: number;
  lift: number;
  fromTarget: Vector3;
  fromOffset: Vector3;
  target: Vector3;
  position: Vector3;
}

function World(p: SceneProps) {
  const camera = useThree((state) => state.camera) as PerspectiveCamera;
  const { gl, size, invalidate, setDpr } = useThree();
  const dpr = useThree((state) => state.viewport.dpr);
  const controls = useRef<OrbitControls>(null);
  const flight = useRef<Flight | null>(null);
  const interacting = useRef(false);
  const damping = useRef(false);
  const universe = useRef<Universe | null>(null);
  const [ready, setReady] = useState(0);
  const [hovered, setHovered] = useState<string | null>(null);
  const props = useRef(p);
  props.current = p;
  const time = useRef(0);
  const lastZoom = useRef(p.zoom);
  const mounted = useRef(false);
  const framed = useRef(false);
  const frames = useRef(0);

  const quality = useMemo(
    () =>
      createQualityController({
        target: matchMedia("(pointer: coarse)").matches ? 30 : 60,
      }),
    [],
  );
  const applied = useRef<QualityTier>(QUALITY_TIERS[0]);
  const chained = useRef(false);
  const still = useRef(0);
  function apply(tier: QualityTier, again = false) {
    if (!universe.current || (!again && applied.current === tier)) return;
    applied.current = tier;
    gl.domElement.dataset.qualityTier = String(QUALITY_TIERS.indexOf(tier));
    const base = basePixelRatio();
    universe.current.setQuality(tier, base);
    // One owner for the pixel ratio: the canvas is told what the tier needs.
    setDpr(base * tier.pixelRatio);
    invalidate();
  }
  // The canvas owner resets its ratio on reconfiguring or changing display.
  useEffect(() => {
    apply(applied.current, true);
  }, [ready, dpr, size.width, size.height]);

  // A tall window stacks the clusters. Judge the window, not the canvas, so the
  // reading sheet cannot rearrange the universe; while someone is typing, a
  // height change is most likely the on-screen keyboard.
  const view = useRef({ width: 0, height: 0, aspect: 1 });
  const typing = document.activeElement?.matches("input, textarea");
  if (
    view.current.width !== window.innerWidth ||
    (!typing && view.current.height !== window.innerHeight)
  )
    view.current = {
      width: window.innerWidth,
      height: window.innerHeight,
      aspect: window.innerWidth / window.innerHeight,
    };
  const portrait = view.current.aspect < 0.8;
  // Each layout has its own coordinates, so each keeps its own pins.
  const pinKey = (id: string) => (portrait ? "tall:" + id : id);
  const model = useMemo(() => {
    const { notes, topology } = universeTopology(p.graph);
    const placement = layoutUniverse(topology, {
      aspect: view.current.aspect,
    });
    const items = notes.map((note, i) => ({
      ...note,
      sourceId: note.id,
      position: [...placement.position.subarray(i * 3, i * 3 + 3)] as Point3,
    }));
    const sourceByMemory = new Map(
      items.flatMap((item) =>
        [item.id, ...item.memoryIds].map((id) => [id, item.id] as const),
      ),
    );
    return {
      topology,
      placement,
      items,
      sourceByMemory,
      bounds: boundsOf(placement.position),
      scale: radiusScale(topology.count),
      edges: noteGraphEdges(p.graph),
      memoryById: new Map(p.graph.nodes.map((node) => [node.id, node])),
    };
  }, [p.graph, portrait]);
  const { items, edges, memoryById, sourceByMemory, bounds } = model;
  const pinned = items.some((item) => p.layout.pins.has(pinKey(item.id)));
  const indexById = useMemo(
    () => new Map(items.map((item, i) => [item.id, i])),
    [items],
  );

  const focalId =
    sourceByMemory.get(p.selected ?? "") ??
    sourceByMemory.get(p.preview ?? "") ??
    null;
  const previewSource = sourceByMemory.get(p.preview ?? "");
  const nearby = useMemo(() => {
    const result = new Set<string>();
    for (const edge of edges) {
      if (edge.from === focalId) result.add(edge.to);
      if (edge.to === focalId) result.add(edge.from);
    }
    return result;
  }, [edges, focalId]);
  const handoff = useMemo(() => new Set(p.handoffIds), [p.handoffIds]);
  const has = (set: Set<string>, item: (typeof items)[number]) =>
    set.has(item.id) || item.memoryIds.some((id) => set.has(id));
  const states = useMemo(
    () =>
      Uint8Array.from(items, (item) => {
        if (item.id === focalId) return NoteState.focal;
        const muted = focalId
          ? !nearby.has(item.id)
          : (p.searchActive && !has(p.matches, item)) ||
            Boolean(p.cluster && !item.clusters.includes(p.cluster));
        if (muted) return p.focus ? NoteState.hidden : NoteState.dimmed;
        return nearby.has(item.id) || p.searchActive || has(handoff, item)
          ? NoteState.neighbour
          : NoteState.normal;
      }),
    [
      items,
      focalId,
      nearby,
      p.searchActive,
      p.matches,
      p.cluster,
      p.focus,
      handoff,
    ],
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
  const label = useMemo(
    () =>
      noteLabels(items, (item) => {
        const evidence = memoryById.get(openId(item))?.evidence;
        return evidence
          ? {
              subject: evidence.subject || evidence.kind,
              excerpt: evidence.quote,
            }
          : item;
      }),
    [
      items,
      p.selected,
      p.preview,
      p.matches,
      p.searchActive,
      p.cluster,
      handoff,
      memoryById,
    ],
  );

  /** The engine's idle sway, which it adds to every drawn position. */
  function offset(index: number): Point3 {
    const drift = model.placement.drift;
    const sway = props.current.reducedMotion
      ? 0
      : Math.sin(time.current * 0.35);
    return [0, 1, 2].map((k) => drift[index * 3 + k] * sway) as Point3;
  }
  function savePose() {
    const orbit = controls.current!;
    const pose = {
      position: camera.position.toArray() as Point3,
      target: orbit.target.toArray() as Point3,
      portrait: framed.current,
    };
    props.current.cameraPose.current = pose;
    const data = gl.domElement.dataset;
    data.cameraPosition = pose.position.map((n) => n.toFixed(4)).join(",");
    data.cameraTarget = pose.target.map((n) => n.toFixed(4)).join(",");
    invalidate();
  }
  function endFlight() {
    flight.current = null;
    gl.domElement.dataset.flying = "false";
    if (controls.current)
      controls.current.enableDamping = !props.current.reducedMotion;
  }
  function fly(target: Vector3, position: Vector3, duration: number) {
    const orbit = controls.current!;
    // Discard leftover damping so that the camera lands exactly.
    orbit.enableDamping = false;
    orbit.update();
    if (!duration || props.current.reducedMotion) {
      orbit.target.copy(target);
      camera.position.copy(position);
      orbit.update();
      endFlight();
      savePose();
      return;
    }
    flight.current = {
      start: performance.now(),
      duration,
      lift: orbit.target.distanceTo(target) * 0.16,
      fromTarget: orbit.target.clone(),
      fromOffset: camera.position.clone().sub(orbit.target),
      target: target.clone(),
      position: position.clone(),
    };
    gl.domElement.dataset.flying = "true";
    invalidate();
  }

  useEffect(() => {
    const canvas = gl.domElement;
    // A failure here reaches the page's boundary, which shows the list.
    universe.current = createUniverse(gl, {
      background: false,
      // Persisted links are never thinned away.
      allLinks: true,
    });
    applied.current = QUALITY_TIERS[0];
    delete canvas.dataset.disposed;
    canvas.dataset.qualityTier = "0";
    const orbit = new OrbitControls(camera, canvas);
    orbit.dampingFactor = 0.13;
    orbit.enableDamping = !props.current.reducedMotion;
    orbit.minDistance = 2;
    orbit.maxDistance = 400;
    orbit.minPolarAngle = 0.035;
    orbit.maxPolarAngle = Math.PI - 0.035;
    const start = () => {
      interacting.current = true;
      endFlight();
      setHovered(null);
      invalidate();
    };
    const end = () => {
      interacting.current = false;
      // Let the damping run out, however short the gesture was.
      damping.current = true;
      invalidate();
    };
    orbit.addEventListener("start", start);
    orbit.addEventListener("end", end);
    orbit.addEventListener("change", savePose);
    controls.current = orbit;
    const lost = (event: Event) => {
      if (!canvas.isConnected) return;
      event.preventDefault();
      props.current.onContextLoss();
    };
    const visible = () => invalidate();
    canvas.addEventListener("webglcontextlost", lost);
    document.addEventListener("visibilitychange", visible);
    canvas.dataset.scene = "universe";
    setReady((n) => n + 1);
    return () => {
      window.clearTimeout(still.current);
      still.current = 0;
      canvas.removeEventListener("webglcontextlost", lost);
      document.removeEventListener("visibilitychange", visible);
      orbit.dispose();
      controls.current = null;
      flight.current = null;
      universe.current?.dispose();
      universe.current = null;
      canvas.style.cursor = "";
      canvas.dataset.disposed = "true";
    };
  }, [gl, camera]);

  useEffect(() => {
    const engine = universe.current;
    if (!engine) return;
    engine.setData(model.topology, model.placement);
    gl.domElement.dataset.layout = portrait ? "tall" : "wide";
    gl.domElement.dataset.noteSpheres = String(items.length);
    gl.domElement.dataset.noteLinks = String(edges.length);
    invalidate();
  }, [ready, model]);
  useEffect(() => {
    universe.current?.setTheme(p.dark ? "night" : "ivory");
    gl.domElement.dataset.theme = p.dark ? "night" : "ivory";
    invalidate();
  }, [ready, p.dark]);
  useEffect(() => {
    universe.current?.setReducedMotion(p.reducedMotion);
    if (controls.current) controls.current.enableDamping = !p.reducedMotion;
    invalidate();
  }, [ready, p.reducedMotion]);
  // Pins override the automatic position; removing one restores it.
  useEffect(() => {
    items.forEach((item, i) => {
      const point =
        p.layout.pins.get(pinKey(item.id)) ??
        model.placement.position.subarray(i * 3, i * 3 + 3);
      item.position.splice(0, 3, point[0], point[1], point[2]);
      const drawn = universe.current?.position;
      if (
        drawn &&
        [0, 1, 2].some((k) => drawn[i * 3 + k] !== Math.fround(point[k]))
      )
        universe.current!.setPositions(i, point);
    });
    gl.domElement.dataset.pins = String(
      items.filter((item) => p.layout.pins.has(pinKey(item.id))).length,
    );
    invalidate();
  }, [ready, model, p.layout.pins]);
  useEffect(() => {
    universe.current?.setState(states);
    // How many notes are normal, dimmed, neighbouring, focal and hidden.
    const counts = [0, 0, 0, 0, 0];
    for (const state of states) counts[state]++;
    gl.domElement.dataset.noteStates = counts.join(",");
    invalidate();
  }, [ready, model, states]);

  useSphereDrag({
    controls,
    items,
    // Only a direct hit drags; the slop around a note is for taps and hover.
    pick: (pointer) => {
      const index =
        universe.current?.pick(pointer.x, pointer.y, camera, 0) ?? -1;
      return index < 0 ? undefined : index;
    },
    offset,
    // A finger rests before dragging, so that a swipe always turns the view.
    touchHold: 300,
    move: (index, point) => universe.current?.setPositions(index, point),
    start: () => {
      endFlight();
      interacting.current = true;
      setHovered(null);
    },
    stop: () => {
      interacting.current = false;
    },
    drop: (id, point) => p.onDrop(pinKey(id), point),
  });

  // Hover, click and click-away. The drag hook swallows clicks that moved.
  const act = useRef({ openId, previewSource });
  act.current = { openId, previewSource };
  useEffect(() => {
    const canvas = gl.domElement;
    let down = { x: 0, y: 0 };
    const under = (e: MouseEvent, slop?: number) => {
      const box = canvas.getBoundingClientRect();
      const index =
        universe.current?.pick(
          (2 * (e.clientX - box.left)) / box.width - 1,
          1 - (2 * (e.clientY - box.top)) / box.height,
          camera,
          slop,
        ) ?? -1;
      return items[index];
    };
    const press = (e: PointerEvent) => {
      if (e.isPrimary) down = { x: e.clientX, y: e.clientY };
    };
    const move = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" || e.buttons) return;
      const item = under(e);
      canvas.style.cursor = under(e, 0) ? "grab" : "";
      setHovered(item?.id ?? null);
    };
    const leave = () => {
      canvas.style.cursor = "";
      setHovered(null);
    };
    const click = (e: MouseEvent) => {
      const delta = Math.hypot(e.clientX - down.x, e.clientY - down.y);
      const item = under(e);
      const now = props.current;
      if (!item) {
        if (delta <= 2 && now.preview) now.onPreview(null);
        return;
      }
      if (delta > 5) return;
      setHovered(null);
      if (now.selected || item.id === act.current.previewSource)
        now.onOpen(act.current.openId(item));
      else now.onPreview(act.current.openId(item));
    };
    canvas.addEventListener("pointerdown", press, true);
    canvas.addEventListener("pointermove", move);
    canvas.addEventListener("pointerleave", leave);
    canvas.addEventListener("click", click);
    return () => {
      canvas.removeEventListener("pointerdown", press, true);
      canvas.removeEventListener("pointermove", move);
      canvas.removeEventListener("pointerleave", leave);
      canvas.removeEventListener("click", click);
    };
  }, [gl, camera, items]);

  const aspect = size.width / Math.max(1, size.height);
  // A narrow screen crops the sides a little rather than shrinking every note.
  // The margin keeps notes clear of the search field and the mode bar, which
  // cover more of a portrait screen.
  const overview = () =>
    fitDistance(bounds, camera.fov, Math.max(0.55, aspect)) *
    (portrait ? 1.22 : 1.1);

  useEffect(() => {
    const orbit = controls.current;
    // Before the engine exists there is no view to restore into.
    if (!orbit || !ready) return;
    const initial = !mounted.current;
    mounted.current = true;
    const previous = initial
      ? (p.cameraPose.current ??
        (!focalId && !p.cluster ? p.layout.pose : null))
      : null;
    // A pose saved in the other layout no longer frames anything.
    framed.current = portrait;
    const usable = (pose: SceneProps["restore"]) =>
      pose?.portrait === portrait ? pose : null;
    const restore = p.preview ? null : (usable(p.restore) ?? usable(previous));
    let target = bounds.center.clone();
    let destination: Vector3;
    const direction = camera.position.clone().sub(orbit.target).normalize();
    if (restore) {
      target.fromArray(restore.target);
      destination = new Vector3(...restore.position);
    } else if (focalId) {
      target = new Vector3(...items[indexById.get(focalId)!].position);
      // Back off far enough to keep the linked notes in frame, with the
      // selected one in the middle.
      const around = [...nearby].flatMap((id) => {
        const at = new Vector3(...items[indexById.get(id)!].position);
        return [
          ...at.toArray(),
          ...target.clone().multiplyScalar(2).sub(at).toArray(),
        ];
      });
      // Focus mode hides everything else, so it can move in closer.
      const isolated = p.focus && !p.preview;
      const distance =
        Math.min(
          // A note near the edge needs more room than the overview does.
          overview() * 1.5,
          Math.max(
            16 / Math.pow(Math.max(0.42, Math.min(1, aspect)), 0.32),
            around.length
              ? fitDistance(
                  boundsOf(Float32Array.from(around)),
                  camera.fov,
                  Math.max(0.55, aspect),
                )
              : 0,
          ),
        ) * (isolated ? 0.8 : 1);
      if (p.preview && !p.selected)
        previewTarget(camera.up, target, direction, distance, size);
      destination = target.clone().addScaledVector(direction, distance);
    } else if (p.cluster) {
      const members = items.filter((item) =>
        item.clusters.includes(p.cluster!),
      );
      const area = boundsOf(
        Float32Array.from(members.flatMap((item) => item.position)),
      );
      target = members.length ? area.center : target;
      destination = target
        .clone()
        .addScaledVector(
          direction,
          members.length
            ? fitDistance(area, camera.fov, Math.max(0.55, aspect))
            : overview(),
        );
    } else {
      destination = target.clone().add(new Vector3(0, 0, overview()));
    }
    // The first view arrives on a short dolly; a restored one is immediate.
    if (initial && !restore && !focalId && !p.reducedMotion) {
      const distance = destination.distanceTo(target);
      orbit.target.copy(target);
      camera.position
        .set(-0.42, 0.26, 0.87)
        .normalize()
        .multiplyScalar(distance * 1.4)
        .add(target);
      camera.lookAt(target);
      fly(target, destination, 1800);
    } else fly(target, destination, initial ? 0 : 900);
  }, [
    // A drop changes the target coordinates without asking the camera to fly.
    ready,
    focalId,
    model,
    p.preview,
    p.focus,
    size.width,
    size.height,
    p.selected,
    p.cluster,
    p.recenter,
    p.restore,
    p.reducedMotion,
  ]);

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
        .add(offset.setLength(Math.min(400, Math.max(2, distance)))),
      220,
    );
  }, [p.zoom]);

  // Idle drift: a slow turn and sway, paused while reading or inspecting.
  const paused =
    p.reducedMotion ||
    pinned ||
    !!focalId ||
    !!p.cluster ||
    p.searchActive ||
    !!hovered ||
    items.length < 2;
  const drifting = useRef(false);
  useEffect(() => {
    drifting.current = !paused;
    // One more frame, so that coming to rest can restore full quality.
    invalidate();
    if (paused) return;
    const axis = new Vector3(0, 1, 0);
    const timer = window.setInterval(() => {
      const orbit = controls.current;
      // Until the first framing, a drift step would save the default camera.
      if (
        !mounted.current ||
        document.hidden ||
        !orbit ||
        flight.current ||
        interacting.current
      )
        return;
      time.current += 0.033;
      camera.position
        .sub(orbit.target)
        .applyAxisAngle(axis, 0.00016)
        .add(orbit.target);
      orbit.update();
      invalidate();
    }, 33);
    return () => window.clearInterval(timer);
  }, [paused, camera]);

  useFrame(() => {
    const orbit = controls.current;
    if (!orbit) return;
    const f = flight.current;
    if (!f) {
      // A still camera is left alone: recomputing it can nudge the view.
      if (!damping.current && !interacting.current) return;
      damping.current = orbit.update();
      if (!damping.current && !interacting.current && orbit.enableDamping) {
        // Apply what damping has left over, rather than carrying it along.
        orbit.enableDamping = false;
        orbit.update();
        orbit.enableDamping = true;
      }
      return;
    }
    const t = Math.min(1, (performance.now() - f.start) / f.duration);
    const e = easeInOut(t);
    const to = f.position.clone().sub(f.target);
    const length = f.fromOffset.length();
    const distance =
      length + (to.length() - length) * e + Math.sin(Math.PI * e) * f.lift;
    orbit.target.lerpVectors(f.fromTarget, f.target, e);
    camera.position
      .copy(f.fromOffset)
      .normalize()
      .lerp(to.normalize(), e)
      .setLength(distance)
      .add(orbit.target);
    if (t === 1) {
      orbit.target.copy(f.target);
      camera.position.copy(f.position);
    }
    orbit.update();
    savePose();
    if (t === 1) endFlight();
  }, -1);

  // Draw on demand. Frames chain only while something is moving, and only
  // chained frames say anything about the GPU.
  useFrame((_, delta) => {
    const engine = universe.current;
    const orbit = controls.current;
    if (!engine || !orbit) return;
    if (flight.current || damping.current) {
      window.clearTimeout(still.current);
      still.current = 0;
      if (chained.current) quality.sample(delta * 1000);
      chained.current = true;
      apply(quality.tier);
      invalidate();
    } else if (drifting.current || interacting.current) {
      // Idle drift and a held pointer keep the tier learned in motion.
      window.clearTimeout(still.current);
      still.current = 0;
      chained.current = false;
      apply(quality.tier);
    } else {
      chained.current = false;
      if (applied.current !== QUALITY_TIERS[0] && !still.current)
        still.current = window.setTimeout(() => {
          still.current = 0;
          apply(QUALITY_TIERS[0]);
        }, 250);
    }
    engine.render(
      time.current,
      camera,
      camera.position.distanceTo(orbit.target),
    );
    gl.domElement.dataset.frames = String(++frames.current);
  }, 1);

  // World radius as drawn, so that labels and the preview card clear the note.
  const drawn = (item: (typeof items)[number]) => {
    const i = indexById.get(item.id)!;
    return model.topology.radius[i] * model.scale * emphasis(states[i]);
  };
  // Labels follow the drawn note, including its sway and any drag.
  const anchors = useRef<{ index: number; position: Point3 }[]>([]);
  anchors.current = [];
  function anchor(item: (typeof items)[number]) {
    const index = indexById.get(item.id)!;
    const shift = offset(index);
    const position = item.position.map((n, k) => n + shift[k]) as Point3;
    anchors.current.push({ index, position });
    return position;
  }
  useFrame(() => {
    for (const { index, position } of anchors.current) {
      const shift = offset(index);
      for (let k = 0; k < 3; k++)
        position[k] = items[index].position[k] + shift[k];
    }
  }, -0.5);
  const hoverItem = items[indexById.get(hovered ?? "") ?? -1];
  const focal = items[indexById.get(previewSource ? focalId! : "") ?? -1];
  return (
    <ExploreLabels
      largest={MAX_RADIUS}
      hover={
        hoverItem && states[indexById.get(hoverItem.id)!] !== NoteState.hidden
          ? {
              id: hoverItem.id,
              position: anchor(hoverItem),
              title: label(hoverItem),
              radius: drawn(hoverItem),
            }
          : null
      }
      preview={focal ? { position: anchor(focal), radius: drawn(focal) } : null}
    />
  );
}

function webgl2() {
  const gl = document.createElement("canvas").getContext("webgl2");
  gl?.getExtension("WEBGL_lose_context")?.loseContext();
  return !!gl;
}

export default function UniverseScene(p: SceneProps) {
  const [supported] = useState(webgl2);
  if (!supported) throw new Error("WebGL2 is unavailable");
  return (
    <Canvas
      camera={{ position: [0, 0, 60], fov: 48, far: 1000 }}
      dpr={[1, 1.35]}
      frameloop="demand"
      flat
      gl={{ antialias: true, alpha: true }}
    >
      <World {...p} />
    </Canvas>
  );
}
