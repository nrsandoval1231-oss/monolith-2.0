/** npx tsx tests/universe-benchmark/report.mjs --run <runId>[,<runId>] [--out dir] */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { FINAL } from "./gate";
import { args, list, ROOT } from "./lib.mjs";

const options = args({
  run: "",
  files: "",
  in: `${ROOT}.tmp/universe-benchmark/results`,
  out: fileURLToPath(new URL(".", import.meta.url)),
});
const files = [
  ...list(options.run).map((id) => `${options.in}/${id}.json`),
  ...list(options.files),
];
if (!files.length)
  throw new Error("Name the runs: --run <runId> or --files <path,...>");

// The environment includes the build hash, so different builds never pool.
const environments = new Map();
const groups = new Map();
const runs = [];
for (const file of files) {
  const run = JSON.parse(readFileSync(file, "utf8"));
  const env = JSON.stringify(run.environment);
  if (!environments.has(env)) environments.set(env, environments.size + 1);
  runs.push(run);
  for (const job of run.planned) {
    const key = JSON.stringify([
      environments.get(env),
      job.count,
      job.profile,
      job.pass,
      job.arm,
      { ...run.variant, quality: job.quality },
    ]);
    if (!groups.has(key)) groups.set(key, []);
    const attempts = run.rows.filter((r) => r.key === job.key);
    groups.get(key).push({
      job,
      row: attempts.find((r) => FINAL.has(r.status)),
      bad: attempts.filter((r) => !FINAL.has(r.status)),
      cap: run.attemptCap,
    });
  }
}

const median = (v) => {
  const s = [...v].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};
const round = (v) => Math.round(v * 100) / 100;

const rows = [...groups].map(([key, members]) => {
  const [environment, count, profile, pass, arm, variant] = JSON.parse(key);
  const present = members.map((m) => m.row).filter(Boolean);
  const bad = members.flatMap((m) => m.bad);
  const all = [...present, ...bad];
  const measured = present.filter((r) => r.metrics);
  const metrics = {};
  for (const name of new Set(measured.flatMap((r) => Object.keys(r.metrics)))) {
    const values = measured
      .map((r) => r.metrics[name])
      .filter((v) => typeof v === "number");
    metrics[name] = values.length
      ? {
          median: round(median(values)),
          min: round(Math.min(...values)),
          max: round(Math.max(...values)),
          n: values.length,
        }
      : null;
  }
  const missing = members.filter((m) => !m.row);
  return {
    environment,
    count,
    profile,
    pass,
    arm,
    variant,
    label: all.at(-1)?.label,
    status: measured.length
      ? "measured"
      : present.some((r) => r.status === "unverified")
        ? "unverified"
        : "missing",
    n: measured.length,
    expected: members.length,
    missing: missing.map((m) => m.job.repeat),
    atCap: missing
      .filter((m) => m.bad.length >= m.cap)
      .map((m) => m.job.repeat),
    failedAttempts: bad.filter((r) => r.status !== "contaminated").length,
    contaminatedAttempts: bad.filter((r) => r.status === "contaminated").length,
    reasons: [...new Set(all.flatMap((r) => (r.reason ? [r.reason] : [])))],
    pageErrors: all.reduce((n, r) => n + (r.errors?.length ?? 0), 0),
    pageErrorSamples: [...new Set(all.flatMap((r) => r.errors ?? []))].slice(
      0,
      5,
    ),
    commercialEligible:
      measured.find((r) => "commercialEligible" in r)?.commercialEligible ??
      null,
    metrics: measured.length ? metrics : null,
  };
});
// The recorded runs planned a Houdini arm, since removed; keep them readable.
const order = ["incumbent", "three", "houdini"];
rows.sort(
  (a, b) =>
    a.environment - b.environment ||
    a.count - b.count ||
    a.profile.localeCompare(b.profile) ||
    a.pass.localeCompare(b.pass) ||
    order.indexOf(a.arm) - order.indexOf(b.arm),
);

const cell = (v) =>
  !v
    ? "n/a"
    : v.min === v.max
      ? `${v.median}`
      : `${v.median} (${v.min}-${v.max})`;
const TABLES = [
  [
    "Frames",
    [
      ["FPS", "meanFps"],
      ["p50 ms", "frameP50"],
      ["p95 ms", "frameP95"],
      ["p99 ms", "frameP99"],
      [">16.7 %", "over16Pct"],
      [">25 %", "missedVsyncPct"],
      [">33.3 %", "over33Pct"],
      ["CPU p50", "cpuP50"],
      ["GPU p50 (render calls)", "gpuP50"],
      ["GPU p95 (render calls)", "gpuP95"],
    ],
  ],
  [
    "Workload actually drawn",
    [
      ["buffer w", "bufferWidth"],
      ["buffer h", "bufferHeight"],
      ["effective MPix", "effectiveMPix"],
      ["min ratio", "minPixelRatio"],
      ["mean ratio", "meanPixelRatio"],
      ["below full %", "belowFullPct"],
      ["worst tier", "maxTier"],
      ["min segments", "minSegments"],
      ["min link density", "minLinkDensity"],
      ["links drawn %", "linksDrawnPct"],
      ["calls", "drawCalls"],
      ["triangles", "triangles"],
    ],
  ],
  [
    "Load, memory, size and input",
    [
      ["graph to layout ms", "graphToLayoutMs"],
      ["data load ms", "dataLoadMs"],
      ["first frame ms", "firstFrameMs"],
      ["generation s", "generationSeconds"],
      ["heap +MB", "heapDeltaMB"],
      ["renderer +MB", "rendererDeltaMB"],
      ["buffers MB", "bufferMB"],
      ["tex+RT MB (est.)", "textureMB"],
      ["smi MB*", "nvidiaDeltaMB"],
      ["arm code gz KB", "armCodeGzKB"],
      ["data KB", "dataKB"],
      ["pick p95", "pickP95"],
      ["pick hits", "pickHits"],
      ["picks", "pickSamples"],
      ["select p50", "selectP50"],
      ["select p95", "selectP95"],
      ["selects", "selectSamples"],
      ["misses", "selectMisses"],
    ],
  ],
];
/** A p95 from fewer than 20 samples is little more than the maximum. */
const SAMPLES = {
  frameP95: "frames",
  frameP99: "frames",
  gpuP95: "gpuSamples",
  pickP95: "pickSamples",
  selectP95: "selectSamples",
};
const column = (r, metric) => {
  const text = cell(r.metrics[metric]);
  const samples = r.metrics[SAMPLES[metric]];
  return text !== "n/a" && samples?.min < 20 ? `${text} (n<20)` : text;
};
const attempts = (r) => {
  const parts = [
    r.failedAttempts ? `${r.failedAttempts} failed` : "",
    r.contaminatedAttempts ? `${r.contaminatedAttempts} contaminated` : "",
  ].filter(Boolean);
  return parts.length ? ` (${parts.join(", ")} attempts)` : "";
};
const name = (r) =>
  [
    r.arm,
    r.count,
    r.profile === "mobile" ? "mobile, emulated (not a phone)" : "desktop",
    r.pass === "uncapped"
      ? "uncapped, GPU-synchronised each frame"
      : "capped at vsync",
    Object.values(r.variant).join("/"),
    r.environment,
    `${r.n}/${r.expected}${attempts(r)}`,
  ].join(" | ");

function section(title, members) {
  if (!members.length) return [];
  return [
    `## ${title}`,
    "",
    ...TABLES.flatMap(([heading, columns]) => [
      `### ${heading}`,
      "",
      `| arm | nodes | profile | pass | theme/links/glow/s/quality | env | n/expected | ${columns.map((c) => c[0]).join(" | ")} |`,
      `|${" --- |".repeat(7 + columns.length)}`,
      ...members.map((r) => {
        const values = r.metrics
          ? columns.map(([, m]) => column(r, m))
          : [`**${r.status}**`, ...Array(columns.length - 1).fill("n/a")];
        return `| ${name(r)} | ${values.join(" | ")} |`;
      }),
      "",
    ]),
  ];
}

// Themes and quality policies are different workloads: one section each.
const THEMES = [
  ["ivory", "Ivory"],
  ["night", "Night (the shipped HDR path)"],
];
const KINDS = [
  ["primary, fixed full quality", (q) => q === "0"],
  [
    "secondary, adaptive (workload differs between arms)",
    (q) => q === "adaptive",
  ],
  ["other fixed tiers (no incumbent)", (q) => q !== "0" && q !== "adaptive"],
];
const sections = THEMES.flatMap(([theme, themeName]) =>
  KINDS.map(([kind, matches]) => ({
    title: `${themeName}: ${kind}`,
    primary: kind.startsWith("primary"),
    members: rows.filter(
      (r) => r.variant.theme === theme && matches(r.variant.quality),
    ),
  })),
);
/** Standard cells nobody asked for would otherwise be silently absent. */
const unplanned = sections
  .filter((s) => s.primary || s.members.length)
  .flatMap((s) => {
    if (!s.members.length) return [`- ${s.title}: nothing planned`];
    const absent = [1000, 10000, 100000].flatMap((count) =>
      ["desktop", "mobile"].flatMap((profile) =>
        ["capped", "uncapped"]
          .filter(
            (pass) =>
              !s.members.some(
                (r) =>
                  r.count === count && r.profile === profile && r.pass === pass,
              ),
          )
          .map((pass) => `${count} ${profile} ${pass}`),
      ),
    );
    return absent.length ? [`- ${s.title}: ${absent.join(", ")}`] : [];
  });

const environmentList = [...environments.keys()].map((e, i) => ({
  id: i + 1,
  ...JSON.parse(e),
}));
const problems = rows.filter(
  (r) => r.n < r.expected || r.pageErrors || r.reasons.length,
);
const markdown = [
  "# Memory universe benchmark",
  "",
  "Synthetic data. Values are the median of repeats, with (min-max). The incumbent is a reconstruction of the shipping Explore renderer.",
  "Uncapped frame rates are GPU-synchronised each frame (CPU and GPU do not overlap), so they are conservative.",
  "GPU time covers the render calls only: not the per-frame read-back, multisample resolve or compositing.",
  "In capped rows, vsync jitter straddles 16.7 ms, so read the >25 % column for missed refreshes.",
  "Graph to layout starts from the same prebuilt GraphResponse. For three it times the product adapter and layout, which derive their own communities; frames use the dataset's.",
  "JS heap excludes typed-array backing stores; those show only in renderer memory.",
  "First frame excludes dataset synthesis, the memory mark and loading the product adapter module (UniverseScene with React). Each arm's own chunks, the engine included, are counted.",
  "Heap and renderer growth for three and houdini still include that adapter module.",
  "Contaminated attempts (GPU busy or unreadable after the run) are excluded from every median.",
  "`+MB` is growth after the shared input was built. Texture and render-target sizes are estimates from dimensions.",
  "`*` The nvidia-smi delta is whole-GPU, noisy and not specific to this process.",
  "Arm code excludes three, the harness page and the React loaded only for the product adapter.",
  "`renderer +MB` is process memory and noisy.",
  "Input latency is measured in the uncapped pass only, to GPU completion; display scan-out is excluded.",
  "",
  ...environmentList.map(
    (e) =>
      `Environment ${e.id}: ${e.renderer}, driver ${e.driver}, ${e.cpu}, ${e.ramGB} GB, ${e.os}, Chromium ${e.browser}, git ${e.git.slice(0, 12)}, build ${e.buildHash.slice(0, 12)}.`,
  ),
  ...runs.map(
    (run) =>
      `Run ${run.runId}: ${run.dirtyFiles} dirty files` +
      (run.dirtyFiles
        ? ", so the git SHA does not contain the measured code."
        : "."),
  ),
  "",
  ...sections.flatMap((s) => section(s.title, s.members)),
  "## Standard cells not planned",
  "",
  ...(unplanned.length ? unplanned : ["None."]),
  "",
  "## Missing, failed and flagged",
  "",
  ...(problems.length
    ? problems.map(
        (r) =>
          `- ${r.arm} ${r.count} ${r.profile} ${r.pass} ${r.variant.theme} q=${r.variant.quality}: ${r.n}/${r.expected}${attempts(r)}` +
          (r.missing.length && r.status !== "unverified"
            ? `, missing repeats ${r.missing}`
            : "") +
          (r.atCap.length ? `, attempt cap reached for ${r.atCap}` : "") +
          (r.pageErrors
            ? `, ${r.pageErrors} page errors (${r.pageErrorSamples[0]})`
            : "") +
          (r.reasons.length ? `, ${r.reasons.join("; ")}` : ""),
      )
    : ["None."]),
  "",
  ...rows
    .filter((r) => r.commercialEligible !== null)
    .map(
      (r) =>
        `- ${r.arm} ${r.count}: commercialEligible ${r.commercialEligible}`,
    ),
  "",
].join("\n");

// Published results must not carry this machine's folder names.
const root = ROOT.replace(/[\\/]$/, "");
const publish = (text) =>
  [JSON.stringify(root).slice(1, -1), root, root.replaceAll("\\", "/")].reduce(
    (out, prefix) => out.replaceAll(prefix, "."),
    text,
  );

mkdirSync(options.out, { recursive: true });
writeFileSync(
  `${options.out}/results.json`,
  publish(
    JSON.stringify(
      {
        synthetic: true,
        sources: files.map((f) => f.split(/[\\/]/).pop()),
        environments: environmentList,
        rows,
      },
      null,
      2,
    ),
  ) + "\n",
);
writeFileSync(`${options.out}/results.md`, publish(markdown));
console.log(`${rows.length} rows from ${files.length} runs in ${options.out}`);
