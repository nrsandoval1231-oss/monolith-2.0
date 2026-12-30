// Run with node --import tsx tests/explore-acceptance.ts against the isolated
// seed-explore fixture. Never capture an owner notebook as evidence.
import { chromium, expect as check, type Page } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { PerspectiveCamera, Vector3 } from "three";
import { layoutNotes, noteGraphEdges } from "../apps/web/src/graph-layout";
import type { GraphResponse } from "@monolith/contracts";

const baseURL = "http://localhost:3000/";
const directory = ".tmp/explore";
await mkdir(directory, { recursive: true });
const browser = await chromium.launch({
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
const errors: string[] = [];
const expect = check.configure({ timeout: 15000 });
const metrics: Record<string, unknown> = {
  chromium: browser.version(),
  renderer: "SwiftShader",
  dataset: "local disposable seed-explore",
};
async function verify(page: Page, mobile: boolean) {
  const platform = mobile ? "mobile" : "desktop";
  const snap = async (state: string) => {
    await page.waitForTimeout(950);
    await page.screenshot({
      path: directory + "/" + platform + "-" + state + ".png",
    });
  };
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const scene = page.locator("canvas[data-note-spheres]");
  const position = () => scene.getAttribute("data-camera-position");
  const target = () => scene.getAttribute("data-camera-target");
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  const session = await (
    await page.request.get(baseURL + "api/session")
  ).json();
  expect(session.id).toBe("explore-preview");
  const start = Date.now();
  const request = page.waitForResponse((r) =>
    r.url().includes("/api/graph?scope=universe"),
  );
  await page.goto(baseURL + "#explore");
  const graph = (await (await request).json()) as GraphResponse;
  const responseMs = Date.now() - start;
  const notes = layoutNotes(graph);
  const edges = noteGraphEdges(graph);
  expect(notes.length).toBeGreaterThanOrEqual(500);
  expect(graph.edges.every((e) => e.grounded && e.status !== "rejected")).toBe(
    true,
  );
  await expect(scene).toHaveAttribute(
    "data-note-spheres",
    String(notes.length),
    { timeout: 40000 },
  );
  await expect(scene).toHaveAttribute("data-note-links", String(edges.length));
  const readyMs = Date.now() - start;
  await snap("universe");
  const initialBuffer = await scene.evaluate(
    (node) => (node as HTMLCanvasElement).width,
  );
  console.log(platform, "ready", readyMs);
  const initial = await position();
  await page.waitForTimeout(480);
  expect(await position()).not.toBe(initial);
  const box = (await scene.boundingBox())!;
  const cx = box.width / 2,
    cy = box.y + box.height / 2;
  const cdp = await page.context().newCDPSession(page);
  const gesture = async (count: number) => {
    const touch = async (
      type: string,
      touchPoints: { x: number; y: number; id: number }[],
    ) =>
      cdp.send("Input.dispatchTouchEvent", {
        type: type as "touchStart" | "touchMove" | "touchEnd",
        touchPoints,
      });
    for (let i = 0; i <= 10; i++) {
      const points = [
        { x: cx - 72 + i * 5, y: cy + i * 4, id: 1 },
        { x: cx + 45 + i * 10, y: cy - i * 2, id: 2 },
      ];
      await touch(i === 0 ? "touchStart" : "touchMove", points.slice(0, count));
    }
    await touch("touchEnd", []);
  };
  const distance = async () => {
    const targetPoint = (await target())!.split(",").map(Number);
    return Math.hypot(
      ...(await position())!
        .split(",")
        .map((v, i) => Number(v) - targetPoint[i]),
    );
  };
  const before = await target();
  const originalDistance = await distance();
  if (mobile) {
    const latitude = Number((await position())!.split(",")[1]);
    await gesture(1);
    expect(
      Math.abs(Number((await position())!.split(",")[1]) - latitude),
    ).toBeGreaterThan(0.1);
    await gesture(2);
  } else {
    await page.mouse.move(cx, cy);
    await page.mouse.down({ button: "right" });
    await page.mouse.move(cx + 55, cy + 38, { steps: 5 });
    await page.mouse.up({ button: "right" });
    await page.mouse.wheel(0, -190);
  }
  await expect.poll(target).not.toBe(before);
  await expect.poll(distance).toBeLessThan(originalDistance - 0.05);
  const preZoom = await distance();
  await button("Zoom in").click();
  await expect.poll(distance).toBeLessThan(preZoom * 0.89);
  const closer = await distance();
  await button("Zoom out").click();
  await expect.poll(distance).toBeGreaterThan(closer * 1.1);
  await button("Recenter constellation").click();
  await page.waitForTimeout(1200);
  // Measure real frames during rotation using camera updates, not idle rAF.
  const frames = await page.evaluate(
    async ({ x, y }) => {
      const canvas = document.querySelector("canvas")!;
      const intervals: number[] = [];
      let last = performance.now(),
        previous = "";
      for (let i = 0; i <= 41; i++) {
        const type =
          i === 0 ? "pointerdown" : i === 41 ? "pointerup" : "pointermove";
        canvas.dispatchEvent(
          new PointerEvent(type, {
            pointerId: 1,
            clientX: x + i * 2,
            clientY: y,
            pointerType: "mouse",
            button: 0,
            buttons: type === "pointerup" ? 0 : 1,
            bubbles: true,
          }),
        );
        const t = await new Promise<number>((resolve) =>
          requestAnimationFrame(resolve),
        );
        if (previous !== canvas.dataset.cameraPosition) {
          if (i > 2 && i <= 40) intervals.push(t - last);
          previous = canvas.dataset.cameraPosition!;
          last = t;
        }
      }
      intervals.sort((a, b) => a - b);
      return {
        samples: intervals.length,
        meanFps:
          (1000 * intervals.length) / intervals.reduce((sum, t) => sum + t, 0),
        medianMs: intervals[Math.floor(intervals.length * 0.5)],
        p95Ms: intervals[Math.floor(intervals.length * 0.95)],
      };
    },
    { x: cx, y: cy },
  );
  expect(frames.samples).toBeGreaterThan(15);
  metrics[platform] = {
    viewport: page.viewportSize(),
    notes: notes.length,
    links: edges.length,
    responseMs,
    readyMs,
    frames,
  };
  console.log(platform, metrics[platform]);
  await snap("rotated");
  await expect
    .poll(() => scene.evaluate((node) => (node as HTMLCanvasElement).width))
    .toBe(initialBuffer);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await button("Recenter constellation").click();
  await page.waitForTimeout(400);
  const eye = (await position())!.split(",").map(Number);
  const center = (await target())!.split(",").map(Number);
  const camera = new PerspectiveCamera(48, box.width / box.height, 0.1, 300);
  camera.position.fromArray(eye);
  camera.lookAt(new Vector3(...center));
  camera.updateMatrixWorld();
  // Hit a real projected sphere with a mouse or a native touch event.
  for (const item of notes.filter((n) => n.characters > 600)) {
    const p = new Vector3(...item.position).project(camera);
    if (Math.abs(p.x) > 0.8 || Math.abs(p.y) > 0.55 || p.z > 1) continue;
    const x = cx * (1 + p.x),
      y = cy - (box.height * p.y) / 2;
    if (
      !(await page.evaluate(
        ({ x, y }) => document.elementFromPoint(x, y)?.tagName === "CANVAS",
        { x, y },
      ))
    )
      continue;
    if (mobile) await page.touchscreen.tap(x, y);
    else await page.mouse.click(x, y);
    await page.waitForTimeout(250);
    if (await page.locator(".explore-preview").isVisible()) break;
  }
  await expect(page.locator(".explore-preview")).toBeVisible();
  await button("Close preview").click();
  await page.mouse.move(4, 4);
  await page.keyboard.press("Control+k");
  const search = page.locator("#explore-search");
  await expect(search).toBeFocused();
  await search.fill("GridLens design rules");
  await search.press("Enter");
  await expect(page.locator(".explore-preview h2")).toHaveText(
    "GridLens design rules",
  );
  await snap("preview");
  await button("Switch to dark theme").click();
  await snap("sovereign");
  await button("Switch to light theme").click();
  await button("Focus").click();
  await expect(button("Focus")).toHaveAttribute("aria-pressed", "true");
  await snap("focus");
  const prior = await target();
  await button("3 connections").click();
  const related = page.locator(".preview-links button").first();
  const title = await related.locator("span").innerText();
  await related.click();
  await expect(page.locator(".explore-preview h2")).toHaveText(title);
  await expect.poll(target).not.toBe(prior);
  await button("Open memory").click();
  await expect(page.locator(".explore-original-text")).toBeVisible();
  await page.locator(".explore-connected").first().click();
  await expect(button("Back to previous view")).toBeVisible();
  await button("Back to previous view").click();
  await button("Close memory").click();
  // A short note should appear once. Reasons and source pairs stay available
  // on demand, one disclosure at a time.
  await search.fill("Foxglove review");
  await search.press("Enter");
  await button("Open memory").click();
  const panel = page.getByRole("complementary", { name: "Reading panel" });
  await expect(panel.locator("h2")).toHaveText("Foxglove review");
  const original = await panel.locator(".explore-original-text").innerText();
  const rows = panel.locator(".explore-related li");
  await expect(rows).toHaveCount(3);
  await expect(panel.locator("details[open]")).toHaveCount(0);
  expect((await panel.innerText()).split(original)).toHaveLength(2);
  await page.mouse.move(1, 1);
  await snap("reader");
  await panel.getByText("Note details", { exact: true }).click();
  await expect(panel.locator(".note-details")).toHaveAttribute("open", "");
  expect((await panel.innerText()).split(original)).toHaveLength(2);
  await rows.first().locator("summary").click();
  await expect(panel.locator(".explore-passage:visible")).toHaveCount(2);
  await expect(panel.locator("details[open]")).toHaveCount(1);
  await snap("evidence");
  await rows.nth(1).locator("summary").focus();
  await page.keyboard.press("Enter");
  await expect(rows.nth(1).locator(".explore-passage:visible")).toHaveCount(2);
  await expect(panel.locator("details[open]")).toHaveCount(1);
  await button("Close memory").click();
  await button("List view").click();
  await expect(page.locator(".explore-access-list button")).toHaveCount(
    notes.length,
  );
  await button("Originals").click();
  await expect(page.locator(".explore-access-list button")).toHaveCount(8);
  await search.fill("GridLens design rules");
  await search.press("Enter");
  await expect(page.locator(".explore-no-results")).toBeVisible();
  await expect(page.locator(".explore-projection")).toContainText("0 matches");
  await expect(button("Focus")).toBeDisabled();
  await button("Originals").click();
  await expect(
    page.locator(".explore-access-list button").first(),
  ).toBeVisible();
  await search.fill("no such passage 947321");
  await expect(page.locator(".explore-no-results")).toBeVisible();
  await button("Clear projection search").click();
  await button("Universe · 3D view").click();
  await expect(scene).toBeVisible();
  await button("Connections").click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await button("Remember").click();
  await expect(page.locator(".explore-page")).toHaveCount(0);
  await button("Home").click();
  await expect(page.locator(".notebook-home")).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  console.log(platform, "complete");
}
try {
  for (const mobile of [false, true]) {
    const page = await browser.newPage({
      viewport: mobile
        ? { width: 390, height: 844 }
        : { width: 1280, height: 800 },
      isMobile: mobile,
      hasTouch: mobile,
    });
    try {
      await verify(page, mobile);
    } finally {
      await page.close();
    }
  }
  expect(errors).toEqual([]);
} finally {
  await browser.close();
  await writeFile(
    directory + "/performance.json",
    JSON.stringify({ ...metrics, errors }, null, 2) + "\n",
  );
}
