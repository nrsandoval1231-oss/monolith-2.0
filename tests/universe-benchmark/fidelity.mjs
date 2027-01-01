/**
 * Compare the reconstructed incumbent with the real ExploreScene component:
 * same GraphResponse, same camera pose, same viewport. Exits nonzero when any
 * case is over the threshold.
 * npx tsx tests/universe-benchmark/fidelity.mjs [--out dir] [--no-build]
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { DATASET_SEED } from "./contract";
import { createTopology } from "./dataset";
import { args, buildDir, launch, open, ROOT, serve } from "./lib.mjs";

const options = args({
  out: `${ROOT}.tmp/universe-benchmark/captures/fidelity`,
  "no-build": false,
});
mkdirSync(options.out, { recursive: true });

// Same GPU and the same draw calls should give the same pixels. Set before the
// 10K and selected-note cases were first run; do not raise it to pass a case.
const THRESHOLD = { changedPct: 0.1, meanAbsDifference: 0.1 };
const CASES = [
  { count: 1000, theme: "ivory", t: 0 },
  { count: 1000, theme: "ivory", t: 7 },
  { count: 1000, theme: "night", t: 0 },
  { count: 1000, theme: "night", t: 7 },
  { count: 10000, theme: "ivory", t: 0 },
  { count: 1000, theme: "ivory", t: 0, selected: true },
];
/** The most connected note, so selection changes as much as it can. */
function hub(count) {
  const degree = new Array(count).fill(0);
  for (const end of createTopology(count, DATASET_SEED).edges) degree[end]++;
  return degree.indexOf(Math.max(...degree));
}
// Its own output directories: no build here can touch a measured run's.
const reference = {
  build: {
    rollupOptions: {
      input: fileURLToPath(new URL("fidelity.html", import.meta.url)),
    },
  },
};
const viewport = { width: 1280, height: 800 };
const shots = [];
const browser = await launch(false);
const errors = [];
const watch = (page) => {
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  return page;
};
try {
  let server = await serve(
    !options["no-build"],
    buildDir("fidelity-harness-dist"),
  );
  try {
    const page = watch(await browser.newPage({ viewport }));
    for (const item of CASES) {
      const state = await open(page, server.url, {
        capture: "1",
        arm: "incumbent",
        count: item.count,
        theme: item.theme,
        quality: "0",
      });
      if (state.status !== "ok") throw new Error(state.reason);
      const selected = item.selected ? hub(item.count) : -1;
      const pose = await page.evaluate(
        ([t, index]) => {
          if (index >= 0) window.__bench.select(index);
          window.__bench.renderAt(t);
          return window.__bench.pose();
        },
        [item.t, selected],
      );
      const name = `${item.count}-${item.theme}-t${item.t}${item.selected ? "-selected" : ""}`;
      const path = `${options.out}/${name}-reconstruction.png`;
      await page.screenshot({ path });
      shots.push({ ...item, name, note: selected, pose, path });
    }
  } finally {
    await server.close();
  }

  server = await serve(
    !options["no-build"],
    buildDir("fidelity-dist"),
    reference,
  );
  try {
    for (const shot of shots) {
      const page = watch(await browser.newPage({ viewport }));
      const query = new URLSearchParams({
        theme: shot.theme,
        count: shot.count,
        pose: JSON.stringify(shot.pose),
        ...(shot.note >= 0 ? { selected: `m${shot.note}` } : {}),
      });
      await page.goto(`${server.url}fidelity.html?${query}`);
      await page.waitForFunction(
        () => document.querySelector("canvas")?.dataset.noteSpheres,
        null,
        { timeout: 120_000 },
      );
      await page.waitForTimeout(1500);
      shot.reference = `${options.out}/${shot.name}-shipping.png`;
      await page.screenshot({ path: shot.reference });
      await page.close();
    }
  } finally {
    await server.close();
  }

  const page = await browser.newPage();
  const results = [];
  for (const shot of shots) {
    const [a, b] = [shot.path, shot.reference].map(
      (f) => `data:image/png;base64,${readFileSync(f).toString("base64")}`,
    );
    const { diff, ...stats } = await page.evaluate(
      async ([first, second]) => {
        const load = async (src) => {
          const image = new Image();
          image.src = src;
          await image.decode();
          const canvas = new OffscreenCanvas(image.width, image.height);
          const context = canvas.getContext("2d");
          context.drawImage(image, 0, 0);
          return context.getImageData(0, 0, image.width, image.height);
        };
        const x = await load(first);
        const y = await load(second);
        const out = new ImageData(x.width, x.height);
        const corner = x.data.slice(0, 3);
        let sum = 0;
        let changed = 0;
        let content = 0;
        const pixels = x.width * x.height;
        for (let i = 0; i < x.data.length; i += 4) {
          let worst = 0;
          let ink = 0;
          for (let k = 0; k < 3; k++) {
            const d = Math.abs(x.data[i + k] - y.data[i + k]);
            sum += d;
            worst = Math.max(worst, d);
            ink = Math.max(ink, Math.abs(x.data[i + k] - corner[k]));
          }
          if (worst > 8) changed++;
          if (ink > 8) content++;
          const shade = 255 - Math.min(255, worst * 4);
          out.data.set([255, shade, shade, 255], i);
        }
        const canvas = document.createElement("canvas");
        canvas.width = x.width;
        canvas.height = x.height;
        canvas.getContext("2d").putImageData(out, 0, 0);
        return {
          meanAbsDifference: sum / (pixels * 3),
          changedPct: (100 * changed) / pixels,
          contentPct: (100 * content) / pixels,
          diff: canvas.toDataURL("image/png"),
        };
      },
      [a, b],
    );
    writeFileSync(
      `${options.out}/${shot.name}-diff.png`,
      Buffer.from(diff.split(",")[1], "base64"),
    );
    const pass =
      stats.changedPct <= THRESHOLD.changedPct &&
      stats.meanAbsDifference <= THRESHOLD.meanAbsDifference;
    results.push({ case: shot.name, pass, ...stats });
  }
  const lines = [
    `Synthetic data. Threshold: at most ${THRESHOLD.changedPct}% of pixels differing by more than 8/255, and mean |difference| at most ${THRESHOLD.meanAbsDifference}/255.`,
    ...results.map(
      (r) =>
        `${r.pass ? "PASS" : "FAIL"} ${r.case}: mean |difference| ${r.meanAbsDifference.toFixed(3)}/255, ${r.changedPct.toFixed(3)}% of pixels changed, content ${r.contentPct.toFixed(1)}%`,
    ),
    `${results.filter((r) => r.pass).length}/${CASES.length} cases pass, ${errors.length} page errors${errors.length ? `: ${errors[0]}` : ""}`,
  ];
  console.log(lines.join("\n"));
  writeFileSync(`${options.out}/fidelity.txt`, lines.join("\n") + "\n");
  writeFileSync(
    `${options.out}/fidelity.json`,
    JSON.stringify(
      { synthetic: true, threshold: THRESHOLD, errors, results },
      null,
      1,
    ),
  );
  if (errors.length || results.some((r) => !r.pass)) process.exitCode = 1;
} finally {
  await browser.close();
}
