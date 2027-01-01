/** Benchmark page and interactive preview. All content is synthetic. */
import "@fontsource/inter/400.css";
import "@fontsource/inter/600.css";
import "@fontsource/jost/500.css";
import { PerspectiveCamera, Vector3, WebGLRenderer } from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import palette from "../../brand/family-tokens.json";
import type { Arm, ArmOptions } from "./arm";
import { cameraPose, extentOf, FOV, PATH_SECONDS } from "./camera-path";
import { DATASET_SEED, SCALES, type ArmId } from "./contract";
import { createTopology, noteTitle } from "./dataset";
import { trackGpuMemory } from "./gpu";
import { syntheticGraph } from "./graph";

const params = new URLSearchParams(location.search);
const flag = (name: string) => params.get(name) === "1";
const choice = <T extends string>(name: string, values: readonly T[]) =>
  (values as readonly string[]).includes(params.get(name)!)
    ? (params.get(name) as T)
    : values[0];
const options = {
  arm: choice<ArmId>("arm", ["three", "incumbent", "houdini"]),
  count: Number(params.get("count")) || SCALES[0],
  theme: choice("theme", ["ivory", "night"] as const),
  links: choice("links", ["bundled", "straight"] as const),
  glow: choice("glow", ["bloom", "halo"] as const),
  quality: /^\d$/.test(params.get("quality") ?? "")
    ? Number(params.get("quality"))
    : ("adaptive" as const),
  reducedMotion:
    flag("reduced") || matchMedia("(prefers-reduced-motion: reduce)").matches,
};
const capture = flag("capture");
const bench = flag("bench");
const interactive = !capture && !bench;

const $ = <T extends HTMLElement>(selector: string) =>
  document.querySelector(selector) as T;
const css = document.documentElement.style;
const night = options.theme === "night";
css.setProperty("--canvas", night ? palette.night : palette.ivory);
css.setProperty("--text", night ? palette.ivory : palette.ink);

const canvas = $<HTMLCanvasElement>("canvas");
const gl = canvas.getContext("webgl2", {
  antialias: true,
  alpha: true,
  powerPreference: "high-performance",
})!;
const memory = trackGpuMemory(gl);
const renderer = new WebGLRenderer({ canvas, context: gl });
// The shipping Explore cap, applied to every arm for a like-for-like buffer.
renderer.setPixelRatio(
  Math.min(devicePixelRatio, Number(params.get("dpr")) || 1.35),
);
renderer.setSize(innerWidth, innerHeight, false);
const camera = new PerspectiveCamera(FOV, innerWidth / innerHeight, 0.1, 600);
const target = new Vector3();

const pixel = new Uint8Array(4);
/** Blocks until the GPU has finished everything queued so far. */
const sync = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);

function populate() {
  const lists: Record<string, string[]> = {
    arm: ["three", "incumbent", "houdini"],
    count: SCALES.map(String),
    theme: ["ivory", "night"],
    links: ["bundled", "straight"],
    glow: ["bloom", "halo"],
  };
  for (const select of document.querySelectorAll<HTMLSelectElement>(
    "select[data-param]",
  )) {
    const name = select.dataset.param!;
    for (const value of lists[name]) select.add(new Option(value));
    select.value = String(options[name as keyof typeof options]);
    select.onchange = () => {
      params.set(name, select.value);
      location.search = String(params);
    };
  }
}

async function loadArm(armOptions: ArmOptions): Promise<Arm> {
  // Separate chunks, so each arm's transferred code can be measured.
  if (options.arm === "incumbent")
    return (await import("./arm-incumbent")).createIncumbent(armOptions);
  const { createThree } = await import("./arm-three");
  const { universeTopology } = await import("../../apps/web/src/UniverseScene");
  return createThree(
    armOptions,
    universeTopology,
    options.arm === "houdini" ? `/muv/${options.count}.muv` : undefined,
  );
}

function rendererName() {
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  return String(
    gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER),
  );
}

async function main() {
  if (interactive) {
    $("#bar").hidden = false;
    populate();
  }
  const label = `Synthetic data · ${options.arm} · ${options.count.toLocaleString("en")} notes`;
  if (capture && flag("label")) {
    $("#label").hidden = false;
    $("#label").textContent = label;
  }
  let started = performance.now();
  const topology = createTopology(options.count, DATASET_SEED);
  const graph = syntheticGraph(topology);
  // The runner reads memory here, so the shared input is in no arm's figure.
  await (window as { __mark?: () => Promise<void> }).__mark?.();
  // Dataset synthesis and the memory mark are harness work, not loading.
  let excludedMs = performance.now() - started;
  const fixtureMs = excludedMs;
  if (options.arm !== "incumbent") {
    // The arm and engine first, so loading them counts as the incumbent's does.
    await import("./arm-three");
    started = performance.now();
    await import("../../apps/web/src/UniverseScene");
    excludedMs += performance.now() - started;
  }
  const arm = await loadArm({
    ...options,
    renderer,
    topology,
    graph,
    targetFps: matchMedia("(pointer: coarse)").matches ? 30 : 60,
  });
  excludedMs += arm.untimedMs;
  const extent = extentOf(arm.position);

  function fly(seconds: number) {
    const pose = cameraPose(seconds, extent, camera.aspect);
    camera.position.fromArray(pose.position);
    target.fromArray(pose.target);
    camera.lookAt(target);
    camera.updateMatrixWorld();
  }
  const draw = (time: number) =>
    arm.render(options.reducedMotion ? 0 : time, camera, target);

  fly(0);
  draw(0);
  sync();
  const firstFrameMs = performance.now() - excludedMs;

  /** [x, y, cluster, distance, index] for notes in front of the camera. */
  function project(limit: number) {
    const step = Math.max(1, Math.floor(options.count / limit));
    const point = new Vector3();
    const notes: [number, number, number, number, number][] = [];
    for (let i = 0; i < options.count; i += step) {
      point.fromArray(arm.position, i * 3);
      const distance = point.distanceTo(camera.position);
      point.project(camera);
      if (Math.max(Math.abs(point.x), Math.abs(point.y), Math.abs(point.z)) > 1)
        continue;
      notes.push([
        ((point.x + 1) / 2) * innerWidth,
        ((1 - point.y) / 2) * innerHeight,
        topology.cluster[i],
        distance,
        i,
      ]);
    }
    return notes;
  }

  /**
   * Fly the path once. Every frame ends by reading one pixel into a buffer,
   * and the next frame is submitted only after that read has landed. CPU and
   * GPU therefore never overlap: with vsync off the interval cannot run ahead
   * of the GPU, and the resulting frame rate is a conservative one,
   * "GPU-synchronised each frame", not what an unsynchronised loop would show.
   * The timer query covers the arm's render calls only, not that read, the
   * multisample resolve or canvas compositing.
   */
  function run(seconds: number, warmup = 1) {
    const timer = gl.getExtension("EXT_disjoint_timer_query_webgl2");
    const ring = [0, 1].map(() => {
      const buffer = gl.createBuffer();
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
      gl.bufferData(gl.PIXEL_PACK_BUFFER, 4, gl.STREAM_READ);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      return buffer;
    });
    let issued = 0;
    const queries: WebGLQuery[] = [];
    const intervals: number[] = [];
    const cpu: number[] = [];
    const gpu: number[] = [];
    let disjoint = 0;
    /** Per interval: pixel ratio, tier, segments, link density, pixels. */
    const quality: number[][] = [];
    let drawn: number[] = [];
    const fullRatio = Math.min(devicePixelRatio, 1.35);
    let begin = 0;
    let last = 0;
    let drawCalls = 0;
    let triangles = 0;
    arm.reset();
    return new Promise((resolve) => {
      const frame = () => {
        const now = performance.now();
        begin ||= now;
        const elapsed = (now - begin) / 1000 - warmup;
        if (timer && gl.getParameter(timer.GPU_DISJOINT_EXT)) {
          disjoint += queries.length;
          for (const q of queries.splice(0)) gl.deleteQuery(q);
        }
        while (
          queries.length &&
          gl.getQueryParameter(queries[0], gl.QUERY_RESULT_AVAILABLE)
        ) {
          const q = queries.shift()!;
          gpu.push(gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6);
          gl.deleteQuery(q);
        }
        if (elapsed >= seconds)
          return resolve({
            intervals,
            quality,
            fullRatio,
            cpu,
            gpu,
            disjoint,
            timerAvailable: Boolean(timer),
            drawCalls,
            triangles,
            buffer: [gl.drawingBufferWidth, gl.drawingBufferHeight],
            pixelRatio: renderer.getPixelRatio(),
            engineBytes: arm.engineBytes(),
            ...memory(),
          });
        requestAnimationFrame(frame);
        if (issued) {
          gl.bindBuffer(gl.PIXEL_PACK_BUFFER, ring[(issued - 1) % 2]);
          gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, pixel);
          gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
        }
        const measuring = elapsed >= 0;
        fly((Math.max(0, elapsed) / seconds) * PATH_SECONDS);
        const query = measuring && timer ? gl.createQuery() : null;
        if (query) gl.beginQuery(timer!.TIME_ELAPSED_EXT, query);
        const using = arm.quality();
        const submit = performance.now();
        draw(Math.max(0, elapsed));
        const done = performance.now();
        if (query) {
          gl.endQuery(timer!.TIME_ELAPSED_EXT);
          queries.push(query);
        }
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, ring[issued++ % 2]);
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, 0);
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
        gl.flush();
        if (measuring && last) {
          intervals.push(submit - last);
          quality.push(drawn);
          cpu.push(done - submit);
          drawCalls = Math.max(drawCalls, renderer.info.render.calls);
          triangles = Math.max(triangles, renderer.info.render.triangles);
        }
        drawn = [
          renderer.getPixelRatio(),
          using.tier,
          using.segments,
          using.density,
          gl.drawingBufferWidth * gl.drawingBufferHeight,
        ];
        if (last) arm.sample(submit - last);
        last = submit;
      };
      requestAnimationFrame(frame);
    });
  }

  /** Synchronous pick cost, half aimed at notes and half anywhere. */
  function picks(samples: number) {
    const times: number[] = [];
    let hits = 0;
    for (const t of [0, 7]) {
      fly(t);
      draw(0);
      const notes = project(samples);
      for (let i = 0; i < samples / 2; i++) {
        const note = i % 2 ? notes[(i * 7) % notes.length] : undefined;
        const x = note
          ? (note[0] / innerWidth) * 2 - 1
          : (((i * 0.618) % 1) * 2 - 1) * 0.9;
        const y = note
          ? 1 - (note[1] / innerHeight) * 2
          : (((i * 0.414) % 1) * 2 - 1) * 0.9;
        const at = performance.now();
        const index = arm.pick(x, y, camera);
        times.push(performance.now() - at);
        if (index >= 0) hits++;
      }
    }
    return { times, hits };
  }

  // Selection: input event timestamp to the GPU finishing the highlighted
  // frame. Display scan-out is not included.
  const selectTimes: number[] = [];
  let selected = -1;
  let selectMisses = 0;
  function onSelect(index: number) {
    selected = index;
    arm.setState(index, null);
    if (interactive) panel(index);
    draw(0);
  }
  let down: [number, number] = [0, 0];
  canvas.addEventListener(
    "pointerdown",
    (e) => (down = [e.clientX, e.clientY]),
  );
  canvas.addEventListener("pointerup", (e) => {
    if (Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return;
    const index = arm.pick(
      (e.clientX / innerWidth) * 2 - 1,
      1 - (e.clientY / innerHeight) * 2,
      camera,
    );
    onSelect(index);
    if (!bench) return;
    sync();
    if (index >= 0) selectTimes.push(performance.now() - e.timeStamp);
    else selectMisses++;
  });

  let flight: { from: Vector3; to: Vector3; eye: Vector3; at: number } | null =
    null;
  function open(index: number) {
    onSelect(index);
    flight = {
      from: target.clone(),
      to: new Vector3().fromArray(arm.position, index * 3),
      eye: camera.position
        .clone()
        .sub(target)
        .setLength(extent.radius * 0.5),
      at: performance.now() - (options.reducedMotion ? 900 : 0),
    };
  }

  function panel(index: number) {
    const box = $("#panel");
    box.hidden = index < 0;
    if (index < 0) return;
    const heading = document.createElement("h2");
    heading.textContent = noteTitle(topology, index);
    const neighbours: number[] = [];
    for (let e = 0; e < topology.edges.length; e += 2) {
      if (topology.edges[e] === index) neighbours.push(topology.edges[e + 1]);
      if (topology.edges[e + 1] === index) neighbours.push(topology.edges[e]);
    }
    const detail = document.createElement("div");
    detail.textContent = `Synthetic note · ${topology.clusterNames[topology.cluster[index]]} · ${neighbours.length} links`;
    box.replaceChildren(heading, detail, ...neighbours.slice(0, 12).map(entry));
  }
  function entry(index: number) {
    const button = document.createElement("button");
    button.textContent = noteTitle(topology, index);
    button.onclick = () => open(index);
    return button;
  }

  const api = {
    status: "ok" as const,
    options,
    renderer: rendererName(),
    timings: { fixtureMs, firstFrameMs, ...arm.timings },
    // Held so the shared input stays alive in every arm's memory baseline.
    graph,
    extent,
    run,
    picks,
    project,
    /** Static overview for input tests; returns clickable note positions. */
    targets(count: number) {
      onSelect(-1);
      fly(0);
      draw(0);
      const visible = project(4000)
        .sort((a, b) => a[3] - b[3])
        .filter(([x, y]) => y > 20 && y < innerHeight - 20 && x > 10);
      const step = Math.max(1, Math.floor(visible.length / 2 / count));
      return Array.from({ length: count }, (_, i) => visible[i * step])
        .filter(Boolean)
        .map(([x, y]) => [x, y]);
    },
    selections: () => ({ times: selectTimes, misses: selectMisses }),
    pose() {
      return { position: camera.position.toArray(), target: target.toArray() };
    },
    select: onSelect,
    renderAt(t: number) {
      fly(t);
      draw(t);
      sync();
    },
    memory: () => ({ engineBytes: arm.engineBytes(), ...memory() }),
  };
  Object.assign(window, { __bench: api });

  addEventListener("resize", () => {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight, false);
    if (bench || capture) draw(0);
  });
  if (!interactive) return;

  const controls = new OrbitControls(camera, canvas);
  controls.target.copy(target);
  controls.enableDamping = !options.reducedMotion;
  controls.autoRotateSpeed = 0.25;
  let idleAt = 0;
  let playing = 0;
  controls.addEventListener("start", () => {
    flight = null;
    playing = 0;
    idleAt = Infinity;
  });
  controls.addEventListener("end", () => (idleAt = performance.now() + 4000));

  let pointer: PointerEvent | null = null;
  canvas.addEventListener("pointermove", (e) => (pointer = e));
  canvas.addEventListener("pointerleave", () => {
    pointer = null;
    $("#tip").hidden = true;
  });
  const search = $<HTMLInputElement>("input[type=search]");
  let titles: string[] | null = null;
  let found: number[] = [];
  search.oninput = () => {
    const needle = search.value.trim().toLowerCase();
    titles ??= Array.from({ length: options.count }, (_, i) =>
      noteTitle(topology, i).toLowerCase(),
    );
    found = [];
    if (needle)
      titles.forEach((title, i) => title.includes(needle) && found.push(i));
    selected = -1;
    arm.setState(-1, needle ? new Set(found) : null);
    const box = $("#panel");
    box.hidden = !needle;
    const count = document.createElement("div");
    count.textContent = `${found.length} synthetic matches`;
    box.replaceChildren(count, ...found.slice(0, 20).map(entry));
  };
  search.onkeydown = (e) => {
    if (e.key === "Enter" && found.length) open(found[0]);
  };
  addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    search.value = "";
    onSelect(-1);
  });
  $("#fly").onclick = () => (playing = performance.now());

  $("#status").hidden = false;
  let last = performance.now();
  let shown = last;
  let frames = 0;
  requestAnimationFrame(function frame(now) {
    requestAnimationFrame(frame);
    arm.sample(now - last);
    last = now;
    frames++;
    if (now - shown > 1000) {
      $("#status").textContent =
        `${label} · ${Math.round((frames * 1000) / (now - shown))} fps (rAF, indicative only)`;
      shown = now;
      frames = 0;
    }
    const tip = $("#tip");
    if (pointer && !pointer.buttons && pointer.pointerType === "mouse") {
      const index = arm.pick(
        (pointer.clientX / innerWidth) * 2 - 1,
        1 - (pointer.clientY / innerHeight) * 2,
        camera,
      );
      tip.hidden = index < 0;
      if (index >= 0) {
        tip.textContent = noteTitle(topology, index);
        tip.style.left = `${pointer.clientX + 14}px`;
        tip.style.top = `${pointer.clientY + 14}px`;
      }
      canvas.style.cursor = index < 0 ? "grab" : "pointer";
      pointer = null;
    }
    const seconds = playing ? (now - playing) / 1000 : Infinity;
    if (seconds <= PATH_SECONDS) {
      fly(seconds);
      controls.target.copy(target);
    } else {
      if (flight) {
        const t = Math.min(1, (now - flight.at) / 900);
        target.lerpVectors(flight.from, flight.to, t * t * (3 - 2 * t));
        controls.target.copy(target);
        camera.position.copy(target).add(flight.eye);
        if (t === 1) flight = null;
      }
      controls.autoRotate =
        !options.reducedMotion && selected < 0 && !search.value && now > idleAt;
      controls.update();
      target.copy(controls.target);
    }
    draw(now / 1000);
  });
}

main().catch((error: Error) => {
  const unverified = error.name === "Unverified";
  Object.assign(window, {
    __bench: {
      status: unverified ? "unverified" : "error",
      reason: error.message,
      options,
    },
  });
  $("#label").hidden = false;
  $("#label").textContent =
    `Synthetic data · ${options.arm} arm ${unverified ? "unverified" : "failed"}: ${error.message}`;
  if (!unverified) console.error(error);
});
