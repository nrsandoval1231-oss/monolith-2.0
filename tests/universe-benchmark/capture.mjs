/**
 * Deterministic stills, side-by-side composites and frame-stepped recordings.
 * npx tsx tests/universe-benchmark/capture.mjs --help
 */
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import {
  args,
  buildDir,
  HOUDINI_HELP,
  launch,
  list,
  open,
  ROOT,
  serve,
  hardware,
} from "./lib.mjs";

const options = args({
  arms: "incumbent,three,houdini",
  scales: "1000,10000",
  themes: "ivory,night",
  times: "0,5.5,7,9,12",
  links: "bundled",
  glow: "bloom",
  size: "1920x1080",
  record: false,
  fps: "30",
  seconds: "12",
  out: `${ROOT}.tmp/universe-benchmark/captures`,
  "no-build": false,
  help: false,
});
if (options.help) {
  console.log(`npx tsx tests/universe-benchmark/capture.mjs [options]
  --arms --scales --themes --times 0,5.5,7,9,12 --size 1920x1080
  --links --glow  --record [--fps 30 --seconds 12]  --out <dir>  --no-build
${HOUDINI_HELP}`);
  process.exit(0);
}
const [width, height] = options.size.split("x").map(Number);
const arms = list(options.arms);
const stills = `${options.out}/stills`;
const composites = `${options.out}/composites`;
const videos = `${options.out}/recordings`;
for (const dir of [stills, composites, videos])
  mkdirSync(dir, { recursive: true });

function ffmpeg(parameters) {
  const child = spawn("ffmpeg", ["-y", "-loglevel", "error", ...parameters], {
    stdio: ["pipe", "ignore", "inherit"],
  });
  const done = once(child, "close").then(([code]) => {
    if (code) throw new Error(`ffmpeg exited ${code}`);
  });
  return { input: child.stdin, done };
}
const encoding = ["-c:v", "libx264", "-crf", "20", "-pix_fmt", "yuv420p"];

console.log(`Hardware: ${(await hardware()).renderer}`);
const server = await serve(!options["no-build"], buildDir("capture-dist"));
const browser = await launch(false);
const notes = [];
try {
  const context = await browser.newContext({ viewport: { width, height } });
  const page = await context.newPage();
  let errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  const board = await context.newPage();
  for (const count of list(options.scales))
    for (const theme of list(options.themes)) {
      const ready = [];
      const skipped = {};
      for (const arm of arms) {
        const query = {
          capture: "1",
          arm,
          count,
          theme,
          links: options.links,
          glow: options.glow,
          // A fixed tier: adaptive quality would make frames depend on timing.
          quality: "0",
        };
        await page.bringToFront();
        errors = [];
        const name = `${arm}-${count}-${theme}`;
        const state = await open(page, server.url, query).catch((error) => ({
          status: "error",
          reason: error.message,
        }));
        if (state.status !== "ok") {
          skipped[arm] = `${state.status}: ${state.reason}`;
          notes.push(`${name}: ${skipped[arm]}`);
          console.log(`${name}: ${skipped[arm]}`);
          // Unverified is an expected outcome; anything else is a failure.
          if (state.status !== "unverified") process.exitCode = 1;
          continue;
        }
        ready.push(arm);
        for (const t of list(options.times).map(Number)) {
          await page.evaluate((s) => window.__bench.renderAt(s), t);
          await page.screenshot({ path: `${stills}/${name}-t${t}.png` });
          const projected = await page.evaluate(() =>
            window.__bench.project(3000),
          );
          writeFileSync(
            `${stills}/${name}-t${t}.json`,
            JSON.stringify({
              synthetic: true,
              arm,
              count: Number(count),
              theme,
              t,
              notes: projected,
            }),
          );
          // A barely moved camera, for the shimmer metric. Earlier, not later:
          // the path ends at 12 s and a later sample there would be identical.
          await page.evaluate(
            (s) => window.__bench.renderAt(s),
            Math.abs(t - 1 / 240),
          );
          await page.screenshot({ path: `${stills}/${name}-t${t}-jitter.png` });
        }
        if (options.record) {
          await open(page, server.url, { ...query, label: "1" });
          const fps = Number(options.fps);
          const total = Math.round(fps * Number(options.seconds));
          const video = ffmpeg([
            "-f",
            "image2pipe",
            "-framerate",
            String(fps),
            "-c:v",
            "png",
            "-i",
            "-",
            ...encoding,
            `${videos}/${name}.mp4`,
          ]);
          for (let frame = 0; frame < total; frame++) {
            await page.evaluate(
              (s) => window.__bench.renderAt(s),
              (frame / (total - 1)) * 12,
            );
            if (!video.input.write(await page.screenshot()))
              await once(video.input, "drain");
          }
          video.input.end();
          await video.done;
          console.log(`recorded ${name}`);
        }
        if (errors.length) {
          notes.push(`${name}: ${errors.length} page errors: ${errors[0]}`);
          console.log(notes.at(-1));
          process.exitCode = 1;
        }
        console.log(`captured ${name}`);
      }
      if (!ready.length) continue;
      await board.bringToFront();
      for (const t of list(options.times).map(Number)) {
        const panels = arms.map((arm) => {
          const caption = `Synthetic data · ${arm}${arm === "incumbent" ? " (reconstruction)" : ""} · ${count} notes · ${theme} · t=${t}s`;
          const image = skipped[arm]
            ? `<div style="aspect-ratio:${width}/${height};display:grid;place-items:center;text-align:center;overflow-wrap:anywhere;padding:0 40px;box-sizing:border-box">${skipped[arm].replaceAll("&", "&amp;").replaceAll("<", "&lt;")}</div>`
            : `<img style="width:100%;display:block" src="data:image/png;base64,${readFileSync(`${stills}/${arm}-${count}-${theme}-t${t}.png`).toString("base64")}">`;
          return `<figure style="margin:0;width:960px">${image}<figcaption style="padding:6px">${caption}</figcaption></figure>`;
        });
        await board.setViewportSize({
          width: 960 * arms.length,
          height: Math.round((960 * height) / width) + 34,
        });
        await board.setContent(
          `<body style="margin:0;display:flex;background:#fff;color:#000;font:15px sans-serif">${panels.join("")}</body>`,
        );
        await board.screenshot({
          path: `${composites}/${count}-${theme}-t${t}.png`,
        });
      }
      if (options.record && ready.length > 1) {
        await ffmpeg([
          ...ready.flatMap((arm) => [
            "-i",
            `${videos}/${arm}-${count}-${theme}.mp4`,
          ]),
          "-filter_complex",
          `hstack=inputs=${ready.length},scale=1920:-2`,
          ...encoding,
          `${videos}/side-by-side-${ready.join("-")}-${count}-${theme}.mp4`,
        ]).done;
      }
    }
} finally {
  await browser.close();
  await server.close();
}

writeFileSync(
  `${options.out}/notes.txt`,
  ["All captures show synthetic data.", ...notes, ""].join("\n"),
);
const hashes = readdirSync(options.out, {
  recursive: true,
  withFileTypes: true,
})
  .filter((e) => e.isFile() && e.name !== "SHA256SUMS")
  .map((e) => {
    const path = `${e.parentPath}/${e.name}`.replaceAll("\\", "/");
    const relative = path.slice(options.out.replaceAll("\\", "/").length + 1);
    return `${createHash("sha256").update(readFileSync(path)).digest("hex")}  ${relative}`;
  })
  .sort((a, b) => a.slice(66).localeCompare(b.slice(66)));
writeFileSync(`${options.out}/SHA256SUMS`, hashes.join("\n") + "\n");
console.log(`${hashes.length} files in ${options.out}`);
