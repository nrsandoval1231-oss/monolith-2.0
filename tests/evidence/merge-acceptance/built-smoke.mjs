// Reproduce after npm run build. Static/CSP renderer smoke only; API replies are explicit stubs.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile, stat, writeFile } from "node:fs/promises";
import { resolve, sep, extname } from "node:path";
import { once } from "node:events";
import { chromium } from "@playwright/test";
const dist = resolve("apps/web/dist");
const headerLines = (await readFile("apps/web/public/_headers", "utf8"))
  .split("\n")
  .slice(1);
const headers = Object.fromEntries(
  headerLines
    .filter((line) => /^\s+\S/.test(line))
    .map((line) => {
      const split = line.indexOf(":");
      return [line.slice(0, split).trim(), line.slice(split + 1).trim()];
    }),
);
const mime = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".woff2": "font/woff2",
  ".png": "image/png",
  ".svg": "image/svg+xml",
};
const server = createServer(async (req, res) => {
  try {
    const path = new URL(req.url, "http://localhost").pathname;
    let file = resolve(dist, "." + (path === "/" ? "/index.html" : path));
    if (!file.startsWith(dist + sep)) {
      res.writeHead(403);
      res.end();
      return;
    }
    await stat(file);
    res.writeHead(200, {
      ...headers,
      "Content-Type": mime[extname(file)] ?? "application/octet-stream",
    });
    res.end(await readFile(file));
  } catch {
    res.writeHead(404);
    res.end();
  }
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
const origin = "http://127.0.0.1:" + server.address().port;
const browser = await chromium.launch({
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const errors = [],
  cspErrors = [],
  external = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => {
  if (/content security policy|refused to|violates.*directive/i.test(m.text()))
    cspErrors.push(m.text());
});
page.on("request", (r) => {
  if (
    !r.url().startsWith(origin) &&
    !r.url().startsWith("data:") &&
    !r.url().startsWith("blob:")
  )
    external.push(new URL(r.url()).origin);
});
const capture = {
  id: "11111111-1111-4111-8111-111111111111",
  type: "text",
  originalText:
    "Synthetic static-build smoke source. Not live memory or provider evidence.",
  capturedAt: "2026-11-08T00:00:00.000Z",
  createdAt: "2026-11-08T00:00:00.000Z",
  state: "stored",
  source: "web",
};
await page.route("**/api/**", async (route) => {
  const path = new URL(route.request().url()).pathname;
  let body = {};
  if (path === "/api/session")
    body = { id: "static-build-synthetic", mode: "development" };
  else if (path === "/api/intelligence/status") body = { mode: "disabled" };
  else if (path === "/api/captures")
    body = {
      captures: [capture],
      retrieval: "basic-keyword",
      nextCursor: null,
    };
  else if (path === "/api/graph")
    body = {
      mode: "disabled",
      clusters: [
        { id: "captures", label: "Originals", memoryIds: [], captureCount: 1 },
      ],
      nodes: [],
      edges: [],
      captures: [capture],
      bounds: { nodeLimit: 120, edgeLimit: 200, truncated: false },
    };
  await route.fulfill({ json: body });
});
try {
  const response = await page.goto(origin);
  assert.equal(response.status(), 200);
  assert.equal(
    response.headers()["content-security-policy"],
    headers["Content-Security-Policy"],
  );
  await page.getByLabel("Capture a thought", { exact: true }).waitFor();
  await page.evaluate(() => document.fonts.ready);
  const brandImages = await page
    .locator(".brand img")
    .evaluateAll(async (images) => {
      await Promise.all(images.map((img) => img.decode()));
      return images.map((img) => ({
        src: new URL(img.src).pathname,
        loaded: img.complete && img.naturalWidth > 0,
      }));
    });
  assert.equal(brandImages.length, 2);
  assert.ok(brandImages.every((img) => img.loaded));
  const icon = await page.request.get(
    origin + "/brand/monolith-app-icon-primary.svg",
  );
  assert.equal(icon.status(), 200);

  await page
    .getByRole("navigation", { name: "Main navigation", exact: true })
    .getByRole("button", { name: "Remember", exact: true })
    .click();
  await page.getByRole("heading", { name: /What would you like/ }).waitFor();
  await page
    .getByRole("navigation", { name: "Main navigation", exact: true })
    .getByRole("button", { name: "Explore", exact: true })
    .click();
  await page.locator(".explore-page canvas").waitFor();
  await page.screenshot({
    path: "tests/evidence/merge-acceptance/production-build-smoke.png",
  });
  assert.deepEqual(errors, []);
  assert.deepEqual(cspErrors, []);
  assert.deepEqual(external, []);
  // Controlled compositor comparison: one explicit mocked original, same camera actions, A/B/A order.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page
    .getByRole("button", { name: "Recenter constellation", exact: true })
    .scrollIntoViewIfNeeded();
  await page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
  );
  const atmosphereComparison = [];
  for (const hidden of [false, true, false]) {
    await page.locator(".atmosphere").evaluateAll((layers, hide) => {
      for (const layer of layers) layer.hidden = hide;
    }, hidden);
    const [frames] = await Promise.all([
      page.evaluate(
        () =>
          new Promise((resolve) => {
            const intervals = [];
            let last = performance.now(),
              done = false;
            const finish = (incomplete) => {
              if (done) return;
              done = true;
              const values = intervals.slice(1).sort((a, b) => a - b);
              resolve({
                samples: values.length,
                incomplete,
                medianMs: values[Math.floor(values.length / 2)] ?? null,
                p95Ms: values[Math.floor(values.length * 0.95)] ?? null,
                maxMs: values.length ? Math.max(...values) : null,
              });
            };
            const watchdog = setTimeout(() => finish(true), 30000);
            function next(now) {
              if (done) return;
              intervals.push(now - last);
              last = now;
              if (intervals.length < 30) requestAnimationFrame(next);
              else {
                clearTimeout(watchdog);
                finish(false);
              }
            }
            requestAnimationFrame(next);
          }),
      ),
      (async () => {
        await page
          .getByRole("button", { name: "Zoom in", exact: true })
          .click();
        await page
          .getByRole("button", { name: "Zoom out", exact: true })
          .click();
        await page
          .getByRole("button", { name: "Recenter constellation", exact: true })
          .click();
      })(),
    ]);
    atmosphereComparison.push({
      atmosphereHidden: hidden,
      reducedMotion: true,
      scrollY: await page.evaluate(() => scrollY),
      frames,
    });
  }
  await page.locator(".atmosphere").evaluateAll((layers) => {
    for (const layer of layers) layer.hidden = false;
  });
  assert.deepEqual(errors, []);
  assert.deepEqual(cspErrors, []);
  assert.deepEqual(external, []);
  const result = {
    passed: true,
    atmosphereComparison,
    atmosphereComparisonComplete: atmosphereComparison.every(
      (phase) => !phase.frames.incomplete,
    ),
    atmosphereComparisonScope:
      "A/B/A compositor sample with reduced motion, pre-scrolled toolbar, one mocked original and identical camera actions; not general performance or physical-device certification",
    browser: await browser.version(),
    headless: true,
    physicalDevice: false,
    servesViteProductionBundle: true,
    appliesActualPagesHeaders: true,
    apiData:
      "explicit synthetic renderer stubs; not authentication/provider/memory evidence",
    pages: ["Home", "Remember", "Explore"],
    brandImages,
    svgFaviconStatus: icon.status(),
    webgl: await page.locator("canvas").evaluate((el) => {
      const gl = el.getContext("webgl2") ?? el.getContext("webgl");
      return gl
        ? { version: gl.getParameter(gl.VERSION), lost: gl.isContextLost() }
        : null;
    }),
    cspErrors,
    externalOrigins: external,
    headers,
  };
  await writeFile(
    "tests/evidence/merge-acceptance/production-build-smoke.json",
    JSON.stringify(result, null, 2) + "\n",
  );
  console.log(
    "PASS: production bundle, actual Pages CSP/security headers, local fonts and lazy WebGL startup; synthetic API stubs only.",
  );
} finally {
  await browser.close();
  await new Promise((resolve) => server.close(resolve));
}
