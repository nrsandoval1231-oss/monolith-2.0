/** Measured comparison on the physical GPU. Run with: npx tsx run.mjs --help */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import { gzipSync } from "node:zlib";
import {
  failedAttempts,
  FINAL,
  pendingJobs,
  planJobs,
  settle,
  waitForIdle,
} from "./gate";
import { houdiniStatus } from "./houdini-status";
import {
  args,
  buildDir,
  buildHash,
  git,
  hardware,
  HOUDINI_HELP,
  launch,
  list,
  open,
  ROOT,
  serve,
  sleep,
  smi,
  SoftwareRendering,
} from "./lib.mjs";

const options = args({
  arms: "incumbent,three,houdini",
  scales: "1000,10000,100000",
  profiles: "desktop,mobile",
  passes: "capped,uncapped",
  quality: "0",
  repeats: "4",
  seconds: "12",
  theme: "ivory",
  links: "bundled",
  glow: "bloom",
  picks: "60",
  selects: "40",
  resume: "",
  limit: "0",
  idle: "10",
  wait: "60",
  attempts: "3",
  out: `${ROOT}.tmp/universe-benchmark/results`,
  "plan-only": false,
  help: false,
});
if (options.help) {
  console.log(`npx tsx tests/universe-benchmark/run.mjs [options]
  --arms incumbent,three,houdini   --scales 1000,10000,100000
  --profiles desktop,mobile        --passes capped,uncapped
  --quality 0 (primary) | adaptive; N>0 only without the incumbent
  --repeats 4 (even, so arm order alternates)   --seconds 12
  --theme ivory|night  --links bundled|straight  --glow bloom|halo
  --picks 60  --selects 40 (input is measured in the uncapped pass only)
  --resume <runId>   add missing jobs to that run, creating it if needed
  --plan-only        record the planned jobs without running them
  --limit N          run at most N pending jobs, for short chunks
  --idle 10 --wait 60   GPU utilisation threshold (%) and longest wait (s)
  --attempts 3       failed or contaminated tries before a job is left missing
  --out <dir>
A new run id builds into .tmp/universe-benchmark/builds/<id> and resume reuses
that build. A job is not started while the GPU is busy or unreadable; the
invocation then ends with exit code 2 and the job stays pending.
${HOUDINI_HELP}
status.json from run.py must vouch for the exact placement bytes. That prevents
accidents, not deliberate forgery.`);
  process.exit(0);
}

const arms = list(options.arms);
const qualities = list(options.quality);
for (const q of qualities) {
  if (!/^(adaptive|[0-6])$/.test(q)) throw new Error(`Bad --quality ${q}`);
  if (arms.includes("incumbent") && q !== "0" && q !== "adaptive")
    throw new Error(
      `--quality ${q} has no meaning for the incumbent; use 0 or adaptive`,
    );
}
if (Number(options.repeats) % 2)
  console.warn("Odd --repeats: arm order will not be balanced.");

const percentile = (values, p) => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
};
const share = (values, limit) =>
  (100 * values.filter((v) => v > limit).length) / values.length;
const MB = 1024 * 1024;

const machine = await hardware();
console.log(`Hardware: ${machine.renderer}`);
const PROFILES = {
  desktop: {
    label: `physical GPU (${machine.gpu}), desktop 1920x1080 DPR 1`,
    context: { viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 },
    throttle: 1,
  },
  mobile: {
    label: `emulated on ${machine.gpu}, not a physical phone`,
    context: {
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
    },
    throttle: 4,
  },
};

/** Any figure that cannot be read is null, never zero. */
function processMemory(processes) {
  let rows = [];
  try {
    const ids = processes.map((p) => p.id).join(",");
    rows = execFileSync(
      "powershell.exe",
      [
        "-NoProfile",
        "-Command",
        `Get-Process -Id ${ids} -ErrorAction SilentlyContinue | ForEach-Object { "$($_.Id) $($_.WorkingSet64) $($_.PrivateMemorySize64)" }`,
      ],
      { encoding: "utf8" },
    )
      .trim()
      .split(/\r?\n/)
      .map((line) => line.split(" ").map(Number));
  } catch (error) {
    console.warn(`process memory unavailable: ${error.message}`);
  }
  const of = (type, column) => {
    const values = rows
      .filter(([id]) => processes.find((p) => p.id === id)?.type === type)
      .map((row) => row[column])
      .filter((v) => v > 0);
    return values.length ? Math.max(...values) / MB : null;
  };
  return {
    rendererWorkingSetMB: of("renderer", 1),
    rendererPrivateMB: of("renderer", 2),
    gpuProcessPrivateMB: of("GPU", 2),
  };
}

// "armCode" is what differs between arms: their own chunks, without three,
// the harness page, or the React that only the product adapter pulls in. Each
// arm's full download is in assetFiles.
function assets(paths, dist) {
  let armCode = 0;
  let fontBytes = 0;
  let dataBytes = 0;
  const files = {};
  for (const path of paths) {
    if (/\.(js|css)$/.test(path)) {
      files[path] = gzipSync(readFileSync(dist + path)).length;
      if (/\/(arm-|engine-|shared-)/.test(path)) armCode += files[path];
    } else if (/\.woff2?$/.test(path))
      fontBytes += readFileSync(dist + path).length;
    else if (path.startsWith("/muv/")) {
      const status = houdiniStatus(Number(/\d+/.exec(path)[0]));
      if (status.status === "ok") dataBytes += readFileSync(status.file).length;
    }
  }
  return {
    metrics: {
      armCodeGzKB: armCode / 1024,
      fontKB: fontBytes / 1024,
      dataKB: dataBytes / 1024,
    },
    files,
  };
}

/** What the frames were actually drawn with, weighted by how long they took. */
function workload({ intervals, quality, fullRatio }) {
  const total = intervals.reduce((a, b) => a + b, 0);
  if (!total) return {};
  const mean = (column) =>
    quality.reduce((sum, q, i) => sum + q[column] * intervals[i], 0) / total;
  const min = (column) =>
    quality.reduce((m, q) => Math.min(m, q[column]), 1e12);
  const below = quality.reduce(
    (sum, [ratio, tier], i) =>
      sum + (tier > 0 || ratio < fullRatio - 1e-6 ? intervals[i] : 0),
    0,
  );
  return {
    minPixelRatio: min(0),
    meanPixelRatio: mean(0),
    belowFullPct: (100 * below) / total,
    maxTier: quality.reduce((m, q) => Math.max(m, q[1]), 0),
    minSegments: min(2),
    meanSegments: mean(2),
    minLinkDensity: min(3),
    // Links submitted past the density cull; off-screen ones still count.
    linksDrawnPct: 100 * mean(3),
    effectiveMPix: mean(4) / 1e6,
  };
}

const utilisation = () => {
  const value = smi("utilization.gpu");
  return value && Number.isFinite(Number(value[0])) ? Number(value[0]) : null;
};

async function measure(url, job, dist) {
  const profile = PROFILES[job.profile];
  const memoryBefore = smi("memory.used");
  const browser = await launch(job.pass === "uncapped");
  const errors = [];
  let result;
  try {
    const context = await browser.newContext(profile.context);
    const page = await context.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    const paths = new Set();
    page.on("response", (r) => paths.add(new URL(r.url()).pathname));
    const cdp = await context.newCDPSession(page);
    const browserCdp = await browser.newBrowserCDPSession();
    const memory = async () => {
      await cdp.send("HeapProfiler.collectGarbage");
      await cdp.send("HeapProfiler.collectGarbage");
      const heap = await cdp.send("Runtime.getHeapUsage");
      const { processInfo } = await browserCdp.send(
        "SystemInfo.getProcessInfo",
      );
      return { jsHeapMB: heap.usedSize / MB, ...processMemory(processInfo) };
    };
    // Called by the page once the shared input exists, before any arm code.
    let baseline = null;
    await page.exposeFunction("__mark", async () => {
      baseline = await memory();
    });
    await cdp.send("Emulation.setCPUThrottlingRate", {
      rate: profile.throttle,
    });
    const state = await open(page, url, {
      bench: "1",
      arm: job.arm,
      count: job.count,
      theme: options.theme,
      links: options.links,
      glow: options.glow,
      quality: job.quality,
    });
    // Not a return: the page's errors belong to this attempt too.
    if (state.status !== "ok")
      throw Object.assign(new Error(state.reason), { status: state.status });

    const timings = await page.evaluate(() => window.__bench.timings);
    const frames = await page.evaluate(
      (seconds) => window.__bench.run(seconds),
      Number(options.seconds),
    );
    const memoryAfter = smi("memory.used");
    // Input latency is taken to GPU completion, so one pass is enough.
    let picks = { times: [], hits: null };
    let selections = { times: [], misses: null };
    if (job.pass === "uncapped") {
      picks = await page.evaluate(
        (n) => window.__bench.picks(n),
        Number(options.picks),
      );
      const wanted = Number(options.selects);
      const targets = await page.evaluate(
        (n) => window.__bench.targets(n),
        wanted * 2,
      );
      for (const [x, y] of targets) {
        if (profile.context.hasTouch) await page.touchscreen.tap(x, y);
        else await page.mouse.click(x, y);
        selections = await page.evaluate(() => window.__bench.selections());
        if (selections.times.length >= wanted) break;
      }
    }

    const after = await memory();
    const delta = (name) =>
      after[name] == null || baseline?.[name] == null
        ? null
        : after[name] - baseline[name];
    const asset = assets(paths, dist);
    const { intervals, cpu, gpu } = frames;
    const total = intervals.reduce((a, b) => a + b, 0);
    result = {
      status: "ok",
      renderer: state.renderer,
      buffer: frames.buffer,
      assetFiles: asset.files,
      metrics: {
        ...timings,
        frames: intervals.length,
        meanFps: total ? (1000 * intervals.length) / total : null,
        frameP50: percentile(intervals, 0.5),
        frameP95: percentile(intervals, 0.95),
        frameP99: percentile(intervals, 0.99),
        frameMax: percentile(intervals, 1),
        over16Pct: share(intervals, 16.7),
        over33Pct: share(intervals, 33.3),
        // Vsync jitter straddles 16.7 ms; this counts real missed refreshes.
        missedVsyncPct: share(intervals, 25),
        cpuP50: percentile(cpu, 0.5),
        cpuP95: percentile(cpu, 0.95),
        gpuP50: percentile(gpu, 0.5),
        gpuP95: percentile(gpu, 0.95),
        gpuSamples: gpu.length,
        gpuDisjoint: frames.disjoint,
        ...workload(frames),
        bufferWidth: frames.buffer[0],
        bufferHeight: frames.buffer[1],
        heapDeltaMB: delta("jsHeapMB"),
        rendererDeltaMB: delta("rendererPrivateMB"),
        rendererPrivateMB: after.rendererPrivateMB,
        rendererWorkingSetMB: after.rendererWorkingSetMB,
        gpuProcessPrivateMB: after.gpuProcessPrivateMB,
        bufferMB: frames.bufferBytes / MB,
        textureMB: frames.textureBytes / MB,
        engineBufferMB: frames.engineBytes / MB,
        nvidiaDeltaMB:
          memoryBefore && memoryAfter
            ? Number(memoryAfter[0]) - Number(memoryBefore[0])
            : null,
        ...asset.metrics,
        pickP50: percentile(picks.times, 0.5),
        pickP95: percentile(picks.times, 0.95),
        pickHits: picks.hits,
        pickSamples: picks.times.length || null,
        selectP50: percentile(selections.times, 0.5),
        selectP95: percentile(selections.times, 0.95),
        selectSamples: selections.times.length || null,
        selectMisses: selections.misses,
        drawCalls: frames.drawCalls,
        triangles: frames.triangles,
      },
    };
  } catch (error) {
    if (error instanceof SoftwareRendering) throw error;
    result = {
      status: error.status ?? "error",
      reason: error.message,
      metrics: null,
    };
  } finally {
    await browser.close();
  }
  // Long enough that our own frames have left the utilisation window.
  await sleep(2000);
  return { ...result, errors };
}

const variant = {
  theme: options.theme,
  links: options.links,
  glow: options.glow,
  seconds: Number(options.seconds),
};
const runId = options.resume || new Date().toISOString().replace(/[:.]/g, "-");
const file = `${options.out}/${runId}.json`;
mkdirSync(options.out, { recursive: true });

// Anything here changing between chunks would mix different measurements.
const settings = {
  picks: Number(options.picks),
  selects: Number(options.selects),
  idle: Number(options.idle),
  wait: Number(options.wait),
  runner: ["run.mjs", "lib.mjs", "gate.ts", "houdini-status.ts"]
    .reduce(
      (hash, name) => hash.update(readFileSync(new URL(name, import.meta.url))),
      createHash("sha256"),
    )
    .digest("hex"),
};

const dist = buildDir(`builds/${runId}`);
const previous = existsSync(file)
  ? JSON.parse(readFileSync(file, "utf8"))
  : null;
// A run keeps the build it started with.
const server = await serve(!previous, dist);
try {
  const { sha, dirtyFiles } = git();
  console.log(
    `git ${sha.slice(0, 12)}, ${dirtyFiles} dirty files` +
      (dirtyFiles
        ? ": this SHA does not contain the measured code (the build hash identifies it)"
        : ""),
  );
  const environment = {
    ...machine,
    cpu: os.cpus()[0].model,
    threads: os.cpus().length,
    ramGB: Math.round(os.totalmem() / MB / 1024),
    os: `${os.platform()} ${os.release()}`,
    git: sha,
    buildHash: buildHash(dist),
  };
  const assertBuild = (when) => {
    if (buildHash(dist) !== environment.buildHash)
      throw new Error(
        `Aborted: the build in ${dist} changed ${when}. Nothing was recorded for that job.`,
      );
  };
  let report = {
    synthetic: true,
    runId,
    startedAt: new Date().toISOString(),
    environment,
    dirtyFiles,
    variant,
    settings,
    planned: [],
    rows: [],
  };
  if (previous) {
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const differs = [
      ["build, machine or commit", previous.environment, environment],
      ["variant", previous.variant, variant],
      ["picks, selects, idle, wait or runner", previous.settings, settings],
    ].filter(([, a, b]) => !same(a, b));
    if (differs.length)
      throw new Error(
        `${file} was started with a different ${differs.map((d) => d[0]).join("; ")}. Use a new --resume id.`,
      );
    report = previous;
    report.dirtyFiles = Math.max(report.dirtyFiles, dirtyFiles);
  }
  const cap = Number(options.attempts);
  report.attemptCap = cap;

  const houdini = new Map();
  const arm = (count) => {
    if (!houdini.has(count)) houdini.set(count, houdiniStatus(count));
    return houdini.get(count);
  };
  const jobs = planJobs({
    arms,
    scales: list(options.scales).map(Number),
    profiles: list(options.profiles),
    passes: list(options.passes),
    qualities,
    repeats: Number(options.repeats),
    houdiniReal: (count) => arm(count).status === "ok",
  });
  const known = new Set(report.planned.map((j) => j.key));
  report.planned.push(...jobs.filter((j) => !known.has(j.key)));
  const save = () => writeFileSync(file, JSON.stringify(report, null, 1));
  save();

  const requested = new Set(jobs.map((j) => j.key));
  let pending = pendingJobs(report.planned, report.rows, cap).filter((j) =>
    requested.has(j.key),
  );
  if (Number(options.limit)) pending = pending.slice(0, Number(options.limit));
  if (options["plan-only"]) pending = [];

  for (const job of pending) {
    const row = {
      ...job,
      label: PROFILES[job.profile].label,
      variant: { ...variant, quality: job.quality },
    };
    const name = `${job.arm} ${job.count} ${job.profile} ${job.pass} q=${job.quality} #${job.repeat}`;
    const b = job.arm === "houdini" ? arm(job.count) : null;
    let result;
    if (b && b.status !== "ok")
      result = { status: b.status, reason: b.reason, metrics: null };
    else {
      const before = await waitForIdle(
        utilisation,
        settings.idle,
        settings.wait,
        sleep,
      );
      if (!before.idle) {
        // Stop here rather than skip ahead, which would break the arm order.
        console.log(
          `${name}: left pending, GPU ${before.utilisation === null ? "utilisation unknown" : `at ${before.utilisation}%`} after ${before.waitedS.toFixed(0)} s`,
        );
        process.exitCode = 2;
        break;
      }
      assertBuild("before this job");
      result = await measure(server.url, job, dist);
      assertBuild("while this job ran");
      const gpuAfter = utilisation();
      result = settle(
        { ...result, gpuBefore: before, gpuAfter },
        gpuAfter,
        settings.idle,
      );
      if (b && result.metrics) {
        result.commercialEligible = b.commercialEligible;
        result.metrics.generationSeconds = b.generationSeconds;
      }
    }
    // Every attempt is kept; only a final one counts.
    report.rows.push({ ...row, ...result });
    save();
    const m = result.metrics;
    console.log(
      `${name}: ` +
        (m
          ? `${m.meanFps?.toFixed(1)} fps, p95 ${m.frameP95?.toFixed(1)} ms, layout ${m.graphToLayoutMs.toFixed(0)} ms`
          : `${result.status}`) +
        (result.reason ? `, ${result.status}: ${result.reason}` : "") +
        (result.errors?.length
          ? `, ${result.errors.length} page errors: ${result.errors[0]}`
          : ""),
    );
    if (
      !FINAL.has(result.status) &&
      failedAttempts(report.rows, job.key) >= cap
    )
      console.log(`${name}: ${cap} attempts used, reported as missing`);
  }
  const done = report.planned.filter((j) =>
    report.rows.some((r) => r.key === j.key && FINAL.has(r.status)),
  ).length;
  const left = pendingJobs(report.planned, report.rows, cap).length;
  console.log(
    `run ${runId}: ${done}/${report.planned.length} jobs done, ${left} pending, ${report.planned.length - done - left} at the attempt cap, ${file}`,
  );
} finally {
  await server.close();
}
