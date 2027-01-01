import { expect, test, type Locator, type Page } from "@playwright/test";
import type { Capture, GraphResponse } from "@monolith/contracts";

// Synthetic browser responses only: these cover the opt-in renderer's
// interaction contract, not the graph API or persisted provenance.
const capture = (i: number): Capture => ({
  id: "universe-fixture-" + i,
  type: "text",
  title: "Universe fixture " + i,
  originalText: `Synthetic universe source ${i}; never persisted.`,
  capturedAt: new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString(),
  createdAt: new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString(),
  source: "web",
  state: "stored",
});

function projection(count: number): GraphResponse {
  const captures = Array.from({ length: count }, (_, i) => capture(i));
  const nodes = captures.slice(0, count > 1 ? 40 : 0).map((source, i) => ({
    id: "universe-memory-" + i,
    clusterId: i < 20 ? ("project" as const) : ("person" as const),
    evidence: {
      id: "universe-memory-" + i,
      captureId: source.id,
      sourceKind: "capture" as const,
      correctionId: null,
      quote: source.originalText,
      spanStart: 0,
      spanEnd: source.originalText.length,
      sourceSha256: "0".repeat(64),
      text: source.originalText,
      kind: "fact" as const,
      confidence: 1,
      attribution: "owner" as const,
      hasRationale: false,
      reviewVersion: 1,
      reviewOrigin: "owner" as const,
      reviewState: "accepted" as const,
      temporalState: "current" as const,
      model: "browser-stub-only",
      processingVersion: "browser-stub-only",
      extractedAt: source.capturedAt,
      capturedAt: source.capturedAt,
      entities: [],
      subject: "Universe subject " + i,
      predicate: "fixture",
      value: String(i),
      score: 1,
      relevance: { semantic: 1, keyword: 1, entity: 0, recency: 1 },
    },
  }));
  return {
    mode: "fixture",
    nodes,
    captures,
    clusters: [],
    edges: nodes.slice(1).map((node, i) => ({
      id: "universe-edge-" + i,
      fromMemoryId: nodes[i].id,
      toMemoryId: node.id,
      type: "related" as const,
      status: i % 5 ? ("accepted" as const) : ("suggested" as const),
      confidence: 1,
      rationale: "Synthetic renderer-only link.",
      evidence: [nodes[i], node].map((end) => ({
        memoryId: end.id,
        captureId: end.evidence.captureId,
        quote: end.evidence.quote,
      })),
    })),
    bounds: { nodeLimit: 120, edgeLimit: 200, truncated: false },
  };
}

async function serve(page: Page, count: number) {
  await page.route("**/api/graph*", (route) =>
    route.fulfill({ json: projection(count) }),
  );
  await page.route("**/api/captures/universe-fixture-*", (route) => {
    const i = new URL(route.request().url()).pathname.split("-").at(-1);
    return route.fulfill({ json: { capture: capture(Number(i)) } });
  });
}

const scene = (page: Page) =>
  page.locator('.explore-page canvas[data-scene="universe"]');
async function settled(page: Page) {
  const canvas = scene(page);
  await expect(canvas).toHaveAttribute("data-camera-position", /./, {
    timeout: 30000,
  });
  // Layout changes reach the canvas a moment after the DOM does, so wait for a
  // pose that holds still rather than for the first idle frame.
  let last = "";
  await expect
    .poll(
      async () => {
        const pose = [
          await canvas.getAttribute("data-flying"),
          await canvas.getAttribute("data-camera-position"),
          await canvas.getAttribute("width"),
        ].join();
        const held = pose === last && pose.startsWith("false");
        last = pose;
        return held;
      },
      { intervals: [300] },
    )
    .toBe(true);
  return canvas;
}

// The camera pose and what is drawn are read from the canvas itself: the page's
// text and controls overlap it, so they would show up in its screenshots.
const pose = async (canvas: Locator) =>
  [
    await canvas.getAttribute("data-camera-position"),
    await canvas.getAttribute("data-camera-target"),
  ].join(" ");
const states = async (canvas: Locator) =>
  (await canvas.getAttribute("data-note-states"))!.split(",").map(Number);
const frames = async (canvas: Locator) =>
  Number(await canvas.getAttribute("data-frames"));
const picture = (canvas: Locator) =>
  canvas.screenshot({
    style:
      ".explore-page * { visibility: hidden !important } .explore-page canvas { visibility: visible !important }",
  });
const restoreLayout = (page: Page) =>
  page.getByLabel("Restore automatic layout");
async function centre(canvas: Locator) {
  const box = (await canvas.boundingBox())!;
  return { box, x: box.x + box.width / 2, y: box.y + box.height / 2 };
}
async function drag(page: Page, from: Point, to: Point) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 5 });
  await page.mouse.up();
}
type Point = { x: number; y: number };
async function listAndBack(page: Page) {
  await page.getByRole("button", { name: "List view" }).click();
  await page.getByRole("button", { name: /3D view/ }).click();
  return settled(page);
}

test("the universe scene is opt-in, remembered and reversible", async ({
  page,
}) => {
  test.setTimeout(90000);
  await serve(page, 60);
  await page.goto("/#explore");
  const any = page.locator(".explore-page canvas");
  await expect(any).toBeVisible({ timeout: 30000 });
  await expect(scene(page)).toHaveCount(0);
  await page.goto("/?scene=universe#explore");
  await expect(scene(page)).toHaveAttribute("data-note-spheres", "60", {
    timeout: 30000,
  });
  await expect(scene(page)).toHaveAttribute("data-note-links", "39");
  await page.goto("/#explore");
  await expect(scene(page)).toBeVisible({ timeout: 30000 });
  await page.goto("/?scene=classic#explore");
  await expect(any).toBeVisible({ timeout: 30000 });
  await expect(scene(page)).toHaveCount(0);
  await page.goto("/#explore");
  await expect(any).toBeVisible({ timeout: 30000 });
  await expect(scene(page)).toHaveCount(0);
});

test("search, follow, read, return, focus, zoom, recenter and context loss", async ({
  page,
}) => {
  test.setTimeout(90000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await serve(page, 60);
  await page.goto("/?scene=universe#explore");
  const canvas = await settled(page);
  const camera = () => canvas.getAttribute("data-camera-position");
  const overview = (await camera())!;
  expect(await states(canvas)).toEqual([60, 0, 0, 0, 0]);

  const search = page.getByLabel("Search this projection", { exact: true });
  await search.fill("Universe subject 7");
  await expect(page.locator(".explore-intro")).toContainText("1 match");
  await expect(canvas).toHaveAttribute("data-note-states", "0,59,1,0,0");
  await search.press("Enter");
  const preview = page.getByRole("region", { name: "Note preview" });
  await expect(preview.getByRole("heading")).toHaveText("Universe subject 7");
  await expect(canvas).not.toHaveAttribute("data-camera-position", overview);
  await preview.getByRole("button", { name: /2 connections/ }).click();
  await preview
    .getByRole("button", { name: /Universe subject 8/ })
    .first()
    .click();
  await expect(preview.getByRole("heading")).toHaveText("Universe subject 8");
  await preview.getByRole("button", { name: /Open memory/ }).click();
  const reader = page.getByRole("complementary", { name: "Reading panel" });
  await expect(reader.locator(".explore-original-text").first()).toContainText(
    "Synthetic universe source 8",
  );
  await settled(page);
  const reading = (await camera())!;
  const target = (await canvas.getAttribute("data-camera-target"))!;
  await reader
    .getByRole("region", { name: "Connected notes" })
    .getByRole("button", { name: /^Universe subject 9/ })
    .click();
  await expect(canvas).not.toHaveAttribute("data-camera-position", reading);
  await page.getByRole("button", { name: "Back to previous view" }).click();
  await expect(canvas).toHaveAttribute("data-camera-position", reading);
  await expect(canvas).toHaveAttribute("data-camera-target", target);

  // Focus isolates the linked notes. After Back the restored pose is held, as
  // in the approved scene.
  expect((await states(canvas))[4]).toBe(0);
  await page.getByRole("button", { name: "Focus", exact: true }).click();
  // The selected note and its two links stay; the other 57 are hidden.
  await expect(canvas).toHaveAttribute("data-note-states", "0,0,2,1,57");
  await reader.getByRole("button", { name: "Close memory" }).click();
  await page.getByRole("button", { name: "Recenter constellation" }).click();
  await expect(canvas).toHaveAttribute("data-camera-position", overview);
  await page.getByRole("button", { name: "Zoom in", exact: true }).click();
  await expect(canvas).not.toHaveAttribute("data-camera-position", overview);
  await page.getByRole("button", { name: "Recenter constellation" }).click();
  await expect(canvas).toHaveAttribute("data-camera-position", overview);

  // List and back returns to the same view, not to the overview.
  await page.getByRole("button", { name: "Zoom in", exact: true }).click();
  await expect(canvas).not.toHaveAttribute("data-camera-position", overview);
  await settled(page);
  const zoomed = await pose(canvas);
  await page.getByRole("button", { name: "List view" }).click();
  await expect(page.locator(".explore-access-list button")).toHaveCount(60);
  await page.getByRole("button", { name: /3D view/ }).click();
  await settled(page);
  expect(await pose(canvas)).toBe(zoomed);
  expect(
    await canvas.evaluate((element: HTMLCanvasElement) => {
      const lose = element
        .getContext("webgl2")
        ?.getExtension("WEBGL_lose_context");
      lose?.loseContext();
      return !!lose;
    }),
  ).toBe(true);
  await expect(canvas).toHaveCount(0);
  await expect(page.locator(".explore-access-list button")).toHaveCount(60);
  expect(errors).toEqual([]);
});

test("a dragged note stays pinned, and reload returns to the same view", async ({
  page,
}) => {
  test.setTimeout(90000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await serve(page, 1);
  await page.goto("/?scene=universe#explore");
  let canvas = await settled(page);
  const overview = await pose(canvas);
  await page.getByRole("button", { name: "Zoom in", exact: true }).click();
  await expect.poll(() => pose(canvas)).not.toBe(overview);
  await settled(page);
  const moved = await pose(canvas);
  const { box, x, y } = await centre(canvas);
  const end = { x: x + box.width * 0.2, y: y - box.height * 0.18 };
  const restore = restoreLayout(page);
  const label = page.locator(".explore-label");
  await page.mouse.move(x, y);
  await expect(label).toBeVisible();

  // Just beyond the note the label still shows, but there is nothing to drag.
  let beside = 0;
  for (let dx = 2; dx < 120 && !beside; dx += 2) {
    await page.mouse.move(x + dx, y);
    if ((await canvas.evaluate((e) => e.style.cursor)) === "") beside = dx;
  }
  expect(beside).toBeGreaterThan(0);
  await expect(label).toBeVisible();
  await drag(page, { x: x + beside, y }, end);
  await expect(restore).toHaveCount(0);
  await expect.poll(() => pose(canvas)).not.toBe(moved);
  await page.getByRole("button", { name: "Recenter constellation" }).click();
  await expect.poll(() => pose(canvas)).toBe(overview);
  await page.getByRole("button", { name: "Zoom in", exact: true }).click();
  await expect.poll(() => pose(canvas)).toBe(moved);

  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 4 });
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(restore).toHaveCount(0);
  await drag(page, { x, y }, end);
  await expect(restore).toBeVisible();
  await expect(canvas).toHaveAttribute("data-pins", "1");
  expect(await pose(canvas)).toBe(moved);
  await expect(page.locator(".explore-preview")).toHaveCount(0);
  const keys = await page.evaluate(() => Object.keys(localStorage));
  expect(keys.filter((key) => key.includes("placement"))).toEqual([
    expect.stringContaining("monolith:explore:universe-placement:1:"),
  ]);
  await page.reload();
  canvas = await settled(page);
  await expect(canvas).toHaveAttribute("data-pins", "1");
  expect(await pose(canvas)).toBe(moved);
  await page.mouse.click(end.x, end.y);
  await expect(page.locator(".explore-preview h2")).toHaveText(
    "Universe fixture 0",
  );
  // A click on empty space closes the preview.
  await page.mouse.click(box.x + 20, y);
  await expect(page.locator(".explore-preview")).toHaveCount(0);
  await restore.click();
  await expect(restore).toHaveCount(0);
  await expect(canvas).toHaveAttribute("data-pins", "0");
  await page.mouse.move(x, y);
  await expect(label).toBeVisible();
});

test("a swipe turns the view and a held finger drags", async ({
  page,
  hasTouch,
}) => {
  test.skip(!hasTouch, "touch only");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await serve(page, 1);
  await page.goto("/?scene=universe#explore");
  const canvas = await settled(page);
  const before = await pose(canvas);
  const { x, y } = await centre(canvas);
  const session = await page.context().newCDPSession(page);
  const touch = (type: string, points: Point[]) =>
    session.send("Input.dispatchTouchEvent", {
      type: type as "touchStart",
      touchPoints: points,
    });
  async function swipe(hold: number) {
    await touch("touchStart", [{ x, y }]);
    await page.waitForTimeout(hold);
    for (let step = 1; step <= 6; step++)
      await touch("touchMove", [{ x: x + step * 12, y: y - step * 10 }]);
    await touch("touchEnd", []);
  }
  await swipe(0);
  await expect.poll(() => pose(canvas)).not.toBe(before);
  await expect(canvas).toHaveAttribute("data-pins", "0");
  await page.getByRole("button", { name: "Recenter constellation" }).click();
  await expect.poll(() => pose(canvas)).toBe(before);
  await swipe(500);
  await expect(canvas).toHaveAttribute("data-pins", "1");
  expect(await pose(canvas)).toBe(before);
});

test("each orientation keeps its own pins and poses, and old values are ignored", async ({
  page,
}) => {
  test.setTimeout(90000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await serve(page, 1);
  await page.setViewportSize({ width: 1000, height: 700 });
  await page.goto("/?scene=universe#explore");
  const canvas = await settled(page);
  await expect(canvas).toHaveAttribute("data-layout", "wide");
  let at = await centre(canvas);
  await drag(page, at, { x: at.x + 90, y: at.y - 60 });
  await expect(canvas).toHaveAttribute("data-pins", "1");
  await page.getByRole("button", { name: "Zoom in", exact: true }).click();
  await settled(page);
  const wide = await pose(canvas);

  // The second step changes only the height, and still crosses 0.8.
  await page.setViewportSize({ width: 600, height: 700 });
  await expect(canvas).toHaveAttribute("data-layout", "wide");
  await page.setViewportSize({ width: 600, height: 800 });
  await expect(canvas).toHaveAttribute("data-layout", "tall");
  await expect(canvas).toHaveAttribute("data-pins", "0");
  await settled(page);
  expect(await pose(canvas)).not.toBe(wide);
  // A pose saved in the wide layout is not reused by the tall one.
  await listAndBack(page);
  const tall = await pose(canvas);
  at = await centre(canvas);
  await drag(page, at, { x: at.x - 70, y: at.y - 80 });
  await expect(canvas).toHaveAttribute("data-pins", "1");
  await page.setViewportSize({ width: 1000, height: 700 });
  await expect(canvas).toHaveAttribute("data-layout", "wide");
  await expect(canvas).toHaveAttribute("data-pins", "1");
  await settled(page);
  expect(await pose(canvas)).not.toBe(tall);

  // Values saved before poses and pins were tagged with an orientation.
  await page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) =>
      k.includes("universe-placement"),
    )!;
    localStorage.setItem(
      key,
      JSON.stringify({
        pins: [["universe-fixture-0", [1, 2, 3]]],
        pose: { position: [5, 6, 40], target: [1, 2, 3] },
      }),
    );
  });
  await page.reload();
  await settled(page);
  await expect(canvas).toHaveAttribute("data-pins", "1");
  expect(await pose(canvas)).not.toContain("5.0000,6.0000,40.0000");
  expect(errors).toEqual([]);
});

test("the loop rests when still or hidden, and follows the theme", async ({
  page,
}) => {
  test.setTimeout(90000);
  await serve(page, 60);
  await page.goto("/?scene=universe#explore");
  const canvas = page.locator('.explore-page canvas[data-scene="universe"]');
  await expect(canvas).toHaveAttribute("data-flying", "false", {
    timeout: 30000,
  });
  // Idle drift draws and moves the camera.
  const drawn = await frames(canvas);
  const position = await pose(canvas);
  await expect.poll(() => frames(canvas)).toBeGreaterThan(drawn + 5);
  expect(await pose(canvas)).not.toBe(position);
  const hide = (hidden: boolean) =>
    page.evaluate((value) => {
      Object.defineProperty(document, "hidden", {
        configurable: true,
        get: () => value,
      });
      document.dispatchEvent(new Event("visibilitychange"));
    }, hidden);
  const rests = async () => {
    await page.waitForTimeout(600);
    const from = await frames(canvas);
    await page.waitForTimeout(700);
    expect(await frames(canvas)).toBe(from);
  };
  await hide(true);
  await rests();
  await hide(false);
  const resumed = await frames(canvas);
  await expect.poll(() => frames(canvas)).toBeGreaterThan(resumed + 5);

  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.getByRole("button", { name: "Recenter constellation" }).click();
  await expect(canvas).toHaveAttribute("data-quality-tier", "0");
  await rests();
  const still = await picture(canvas);
  const held = await pose(canvas);
  await page.waitForTimeout(700);
  expect((await picture(canvas)).equals(still)).toBe(true);

  // A held pointer on empty space draws nothing either.
  const { box, y } = await centre(canvas);
  await page.mouse.move(box.x + 20, y);
  await page.mouse.down();
  await rests();
  await page.mouse.up();

  const theme = (await canvas.getAttribute("data-theme"))!;
  await page
    .locator("header")
    .getByRole("button", { name: /theme|sovereign|ivory/i })
    .click();
  await expect(canvas).not.toHaveAttribute("data-theme", theme);
  expect((await picture(canvas)).equals(still)).toBe(false);
  expect(await pose(canvas)).toBe(held);
});

test("repeated mounting releases each scene and keeps the view", async ({
  page,
}) => {
  test.setTimeout(90000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await serve(page, 60);
  await page.goto("/?scene=universe#explore");
  const canvas = await settled(page);
  await page.getByRole("button", { name: "Zoom in", exact: true }).click();
  await settled(page);
  const view = await pose(canvas);
  for (let round = 0; round < 4; round++) {
    const old = (await canvas.elementHandle())!;
    await page.getByRole("button", { name: "List view" }).click();
    await expect
      .poll(() => old.evaluate((e) => (e as HTMLElement).dataset.disposed))
      .toBe("true");
    await page.getByRole("button", { name: /3D view/ }).click();
    await settled(page);
    await expect(canvas).toHaveCount(1);
    expect(await pose(canvas)).toBe(view);
    expect(await states(canvas)).toEqual([60, 0, 0, 0, 0]);
  }
  expect(errors).toEqual([]);
});

test("an idle drift step before the first framing does not replace the view", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  // Take the first drift step before React frames the scene, as can happen
  // when a slow device leaves the 33 ms timer overdue.
  await page.addInitScript(() => {
    const original = window.setInterval.bind(window);
    const hooked = window as unknown as { earlyDrift?: number };
    window.setInterval = ((run: () => void, wait?: number) => {
      if (wait === 33) {
        hooked.earlyDrift = (hooked.earlyDrift ?? 0) + 1;
        run();
      }
      return original(run, wait);
    }) as typeof window.setInterval;
  });
  await serve(page, 60);
  await page.goto("/?scene=universe#explore");
  const canvas = page.locator('canvas[data-scene="universe"]');
  const landed = () =>
    expect(canvas).toHaveAttribute("data-flying", "false", { timeout: 30000 });
  await landed();
  // Without this the test would pass untested if the interval ever changed.
  expect(
    await page.evaluate(
      () => (window as unknown as { earlyDrift?: number }).earlyDrift ?? 0,
    ),
  ).toBeGreaterThan(0);
  await page.getByRole("button", { name: "Zoom in", exact: true }).click();
  await page.mouse.move(2, 2);
  await page.waitForTimeout(1200);
  await landed();
  // Drift only turns about the target, so distance and height stay put.
  const view = async () => {
    const [position, target] = await Promise.all(
      ["data-camera-position", "data-camera-target"].map(async (name) =>
        (await canvas.getAttribute(name))!.split(",").map(Number),
      ),
    );
    return {
      distance: Math.hypot(...position.map((n, k) => n - target[k])),
      height: position[1],
    };
  };
  const before = await view();
  await page.getByRole("button", { name: "List view" }).click();
  await page.getByRole("button", { name: /3D view/ }).click();
  await landed();
  const after = await view();
  expect(after.distance).toBeCloseTo(before.distance, 1);
  expect(after.height).toBeCloseTo(before.height, 1);
});

test("a projection arriving during a drag cancels it", async ({ page }) => {
  test.setTimeout(90000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.emulateMedia({ reducedMotion: "reduce" });
  const project = (count: number) => {
    const full = projection(2);
    const nodes = full.nodes.slice(0, count);
    return {
      ...full,
      nodes,
      edges: [],
      captures: full.captures.slice(0, count),
      clusters: [
        {
          id: "project" as const,
          label: "Projects",
          memoryIds: nodes.map((node) => node.id),
          captureCount: count,
        },
      ],
      bounds: { ...full.bounds, truncated: true },
    };
  };
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/api/graph*", async (route) => {
    if (!new URL(route.request().url()).searchParams.has("cluster"))
      return route.fulfill({ json: project(1) });
    await held;
    return route.fulfill({ json: project(2) });
  });
  await page.goto("/?scene=universe#explore");
  await settled(page);
  await page.getByRole("button", { name: "List view" }).click();
  await page
    .getByRole("navigation", { name: "Memory clusters" })
    .getByRole("button", { name: "Projects" })
    .click();
  await page.getByRole("button", { name: /3D view/ }).click();
  const canvas = await settled(page);
  await expect(canvas).toHaveAttribute("data-note-spheres", "1");
  const { x, y } = await centre(canvas);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 80, y - 60, { steps: 4 });
  await expect
    .poll(() => canvas.evaluate((e) => e.style.cursor))
    .toBe("grabbing");
  release();
  await expect(canvas).toHaveAttribute("data-note-spheres", "2");
  await page.mouse.move(x + 120, y - 90, { steps: 4 });
  await page.mouse.up();
  await expect(canvas).toHaveAttribute("data-pins", "0");
  await expect(restoreLayout(page)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("without WebGL2 the accessible list replaces the scene", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext;
    Object.defineProperty(HTMLCanvasElement.prototype, "getContext", {
      configurable: true,
      value: function (
        this: HTMLCanvasElement,
        id: string,
        ...args: unknown[]
      ) {
        if (id === "webgl2") return null;
        return Reflect.apply(getContext, this, [id, ...args]);
      },
    });
  });
  await serve(page, 3);
  await page.goto("/?scene=universe#explore");
  await expect(page.locator(".explore-fallback")).toContainText(
    "The 3D view is unavailable.",
  );
  await expect(page.locator(".explore-access-list button")).toHaveCount(3);
});
