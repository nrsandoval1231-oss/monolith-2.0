/** Shared by run.mjs and capture.mjs: arguments, server, browser and GPU. */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { build, preview } from "vite";

export const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const TMP = `${ROOT}.tmp/universe-benchmark`;
/** Each consumer builds into its own directory, never into another's. */
export const buildDir = (name) => `${TMP}/${name}`;
const CONFIG = fileURLToPath(new URL("vite.config.ts", import.meta.url));
/** Set CHROMIUM_EXE to use an installed browser instead of Playwright's own. */
const CHROMIUM = process.env.CHROMIUM_EXE;

export const HOUDINI_HELP = `
Arm B reads .tmp/universe-benchmark/houdini/<count>.placement.muv. Produce it with:
  npx tsx tests/universe-benchmark/export-topology.ts
  python tests/universe-benchmark/houdini/run.py .tmp/universe-benchmark/topology/1000.muv .tmp/universe-benchmark/topology/10000.muv .tmp/universe-benchmark/topology/100000.muv --out .tmp/universe-benchmark/houdini
Run both from the repository root. Without a valid file Arm B is recorded as unverified.`;

export function args(defaults) {
  const out = { ...defaults };
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i++) {
    const name = argv[i].replace(/^--/, "");
    if (!(name in out)) throw new Error(`Unknown option ${argv[i]}`);
    if (typeof defaults[name] === "boolean") out[name] = true;
    else out[name] = argv[++i];
  }
  return out;
}

export const list = (value) => String(value).split(",").filter(Boolean);

export async function serve(rebuild, outDir, overrides = {}) {
  const config = {
    configFile: CONFIG,
    logLevel: "warn",
    ...overrides,
    build: { ...overrides.build, outDir },
  };
  if (rebuild) await build(config);
  const server = await preview(config);
  return {
    url: "http://127.0.0.1:5492/",
    close: () => new Promise((done) => server.httpServer.close(done)),
  };
}

export function launch(uncapped) {
  return chromium.launch({
    executablePath: CHROMIUM,
    headless: true,
    args: [
      "--use-angle=d3d11",
      "--enable-gpu",
      "--ignore-gpu-blocklist",
      ...(uncapped
        ? ["--disable-gpu-vsync", "--disable-frame-rate-limit"]
        : []),
    ],
  });
}

export class SoftwareRendering extends Error {}

export function assertHardware(renderer) {
  if (!renderer || /swiftshader|llvmpipe|software|basic render/i.test(renderer))
    throw new SoftwareRendering(
      `Refusing to measure software rendering: ${renderer}`,
    );
}

/** Wait for the page to report an arm as ready, unverified or failed. */
export async function open(page, url, query) {
  await page.goto(`${url}?${new URLSearchParams(query)}`, {
    waitUntil: "commit",
  });
  await page.waitForFunction(() => window.__bench, null, { timeout: 300_000 });
  const state = await page.evaluate(() => ({
    status: window.__bench.status,
    reason: window.__bench.reason,
    renderer: window.__bench.renderer,
  }));
  if (state.status === "ok") assertHardware(state.renderer);
  return state;
}

export const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

export function smi(fields) {
  try {
    return execFileSync(
      "nvidia-smi",
      [`--query-gpu=${fields}`, "--format=csv,noheader,nounits"],
      { encoding: "utf8" },
    )
      .trim()
      .split("\n")[0]
      .split(",")
      .map((v) => v.trim());
  } catch {
    return null;
  }
}

/** The report the harness itself writes does not make the tree dirty. */
const GENERATED = /tests\/universe-benchmark\/results\.(json|md)$/;
export function git() {
  const run = (...a) =>
    execFileSync("git", ["-C", ROOT, ...a], { encoding: "utf8" }).trim();
  return {
    sha: run("rev-parse", "HEAD"),
    dirtyFiles: run("status", "--porcelain", "-uall")
      .split("\n")
      .filter((line) => line && !GENERATED.test(line)).length,
  };
}

/** One hash over a built page, so results from different builds never pool. */
export function buildHash(dir) {
  const hash = createHash("sha256");
  const files = readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => relative(dir, join(e.parentPath, e.name)).replaceAll("\\", "/"))
    .sort();
  for (const file of files)
    hash.update(file).update(readFileSync(join(dir, file)));
  return hash.digest("hex");
}

/** The real WebGL renderer, required to be the adapter nvidia-smi reports. */
export async function hardware() {
  const smiInfo = smi("name,driver_version");
  const browser = await launch(false);
  try {
    const page = await browser.newPage();
    const renderer = await page.evaluate(() => {
      const gl = document.createElement("canvas").getContext("webgl2");
      const info = gl?.getExtension("WEBGL_debug_renderer_info");
      return info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : "";
    });
    assertHardware(renderer);
    if (!smiInfo || !renderer.includes(smiInfo[0]))
      throw new SoftwareRendering(
        `WebGL renderer "${renderer}" does not match the nvidia-smi adapter "${smiInfo?.[0] ?? "unavailable"}"`,
      );
    return {
      renderer,
      gpu: smiInfo[0],
      driver: smiInfo[1],
      browser: browser.version(),
    };
  } finally {
    await browser.close();
  }
}
