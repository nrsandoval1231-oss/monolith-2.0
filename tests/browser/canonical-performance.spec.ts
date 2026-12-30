import { test, expect } from "@playwright/test";
import { writeFile } from "node:fs/promises";
const origin = "http://localhost:5273";
async function go(page: import("@playwright/test").Page, name: string) {
  const desktop = page.getByRole("navigation", {
    name: "Main navigation",
    exact: true,
  });
  await (
    (await desktop.isVisible())
      ? desktop
      : page.getByRole("navigation", { name: "Mobile navigation", exact: true })
  )
    .getByRole("button", { name, exact: true })
    .click();
}
test("scene cleanup, reduced motion and actual WebGL loss retain source access", async ({
  page,
}, info) => {
  test.setTimeout(90000);
  const ids: string[] = [];
  const measurements: Record<string, unknown> = {
    environment: "Chromium software WebGL; mobile emulation where named",
    fixtureOnly: true,
    project: info.project.name,
  };
  try {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    for (const originalText of [
      "We originally planned Monolith as a productivity dashboard.",
      "We changed direction. Monolith should focus on personal memory and continuity instead.",
      "We decided to keep the interface simple and capture-first.",
    ]) {
      const response = await page.request.post("/api/captures", {
        headers: { Origin: origin },
        data: {
          originalText,
          capturedAt: new Date().toISOString(),
          idempotencyKey: crypto.randomUUID(),
        },
      });
      expect(response.status()).toBe(201);
      ids.push((await response.json()).capture.id);
    }
    for (const id of ids)
      await expect
        .poll(
          async () =>
            (
              await (
                await page.request.get(`/api/captures/${id}/intelligence`)
              ).json()
            ).jobs.some(
              (job: { status: string }) => job.status === "completed",
            ),
          { timeout: 30000 },
        )
        .toBe(true);
    const cdp = await page.context().newCDPSession(page);
    const heaps: number[] = [];
    for (let cycle = 0; cycle < 3; cycle++) {
      await go(page, "Explore");
      await expect(page.locator(".explore-page canvas")).toBeVisible({
        timeout: 20000,
      });
      await expect(page.locator(".explore-page canvas")).toHaveAttribute(
        "data-note-spheres",
        /^[1-9]/,
      );
      await expect(page.locator(".explore-label")).toHaveCount(0);
      await go(page, "Home");
      await expect(page.locator("canvas")).toHaveCount(0);
      await cdp.send("HeapProfiler.collectGarbage");
      heaps.push((await cdp.send("Runtime.getHeapUsage")).usedSize);
    }
    measurements.heapBytesAfterUnmount = heaps;
    measurements.note =
      "Heap samples include lazy-module warmup. Three cycles and removed canvases do not certify GPU or long-session leak freedom.";
    await go(page, "Explore");
    const canvas = page.locator(".explore-page canvas");
    await expect(canvas).toBeVisible();
    await canvas.scrollIntoViewIfNeeded();
    const bounds = (await canvas.boundingBox())!;
    const x = bounds.x + bounds.width * 0.5;
    const y = Math.min(
      bounds.y + bounds.height * 0.5,
      page.viewportSize()!.height - 150,
    );
    const [frames] = await Promise.all([
      page.evaluate(
        () =>
          new Promise((resolve) => {
            const samples: number[] = [];
            let previous = performance.now();
            function sample(now: number) {
              samples.push(now - previous);
              previous = now;
              if (samples.length < 60) requestAnimationFrame(sample);
              else {
                const sorted = samples.slice(1).sort((a, b) => a - b);
                resolve({
                  samples: sorted.length,
                  medianMs: sorted[Math.floor(sorted.length * 0.5)],
                  p95Ms: sorted[Math.floor(sorted.length * 0.95)],
                  maxMs: Math.max(...sorted),
                });
              }
            }
            requestAnimationFrame(sample);
          }),
      ),
      (async () => {
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x + Math.min(100, bounds.width * 0.2), y + 30, {
          steps: 30,
        });
        await page.mouse.up();
      })(),
    ]);
    measurements.orbitFrameIntervals = frames;
    const extension = await canvas.evaluate((element: HTMLCanvasElement) => {
      const gl = element.getContext("webgl2") ?? element.getContext("webgl");
      const loss = gl?.getExtension("WEBGL_lose_context");
      if (loss) loss.loseContext();
      return !!loss;
    });
    expect(extension).toBe(true);
    await expect(
      page.locator(".explore-access-list button").first(),
    ).toBeVisible();
    await expect(page.locator(".explore-page canvas")).toHaveCount(0);
    await page.locator(".explore-access-list button").first().focus();
    await page.keyboard.press("Enter");
    await expect(
      page.getByRole("button", { name: /Open source memory/ }),
    ).toBeVisible();
    measurements.contextLossFallback = true;
    measurements.canvasesAfterHome = 0;
    await page.screenshot({
      path: `tests/evidence/canonical-ui/${info.project.name}-webgl-fallback.png`,
      fullPage: true,
    });
  } finally {
    const cleanupFailures: string[] = [];
    for (const id of ids) {
      try {
        const response = await page.request.delete(`/api/captures/${id}`, {
          headers: { Origin: origin },
          timeout: 5000,
        });
        if (!response.ok() && response.status() !== 404)
          cleanupFailures.push(id);
      } catch {
        cleanupFailures.push(id);
      }
    }
    measurements.cleanupFailures = cleanupFailures;
    await writeFile(
      `tests/evidence/canonical-ui/${info.project.name}-cleanup-performance.json`,
      JSON.stringify(measurements, null, 2),
    );
  }
});
