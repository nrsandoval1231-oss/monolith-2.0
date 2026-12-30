import { expect, test, type Page } from "@playwright/test";
import type {
  Capture,
  GraphResponse,
  MemoryEvidence,
} from "@monolith/contracts";

const originalText = "Synthetic loading privacy source; never persisted.";
const capture: Capture = {
  id: "loading-fixture-source",
  type: "text",
  originalText,
  capturedAt: "2026-11-08T00:00:00.000Z",
  createdAt: "2026-11-08T00:00:00.000Z",
  source: "web",
  state: "stored",
};
const graph: GraphResponse = {
  mode: "disabled",
  nodes: [],
  edges: [],
  captures: [capture],
  clusters: [
    {
      id: "captures",
      label: "Source captures",
      memoryIds: [],
      captureCount: 1,
    },
  ],
  bounds: { nodeLimit: 120, edgeLimit: 200, truncated: false },
};
const evidence: MemoryEvidence = {
  id: capture.id,
  captureId: capture.id,
  sourceKind: "capture",
  correctionId: null,
  quote: originalText,
  spanStart: 0,
  spanEnd: originalText.length,
  sourceSha256: "0".repeat(64),
  text: originalText,
  kind: "fact",
  confidence: 1,
  attribution: "owner",
  hasRationale: false,
  reviewVersion: 0,
  reviewState: "unreviewed",
  reviewOrigin: null,
  temporalState: "current",
  model: "browser-stub-only",
  processingVersion: "browser-stub-only",
  extractedAt: capture.capturedAt,
  capturedAt: capture.capturedAt,
  entities: [],
  subject: "Synthetic loading privacy",
  predicate: "fixture",
  value: originalText,
  score: 1,
  relevance: { semantic: 1, keyword: 1, entity: 0, recency: 1 },
};
async function destination(page: Page, name: string) {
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

test("Explore retains the pending projection but removes all source data after session failure", async ({
  page,
}) => {
  // Privacy UI state coverage deliberately uses the supported readable fallback;
  // real software WebGL behavior is covered separately by renderer tests.
  await page.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext;
    Object.defineProperty(HTMLCanvasElement.prototype, "getContext", {
      configurable: true,
      value: function (
        this: HTMLCanvasElement,
        contextId: string,
        ...args: unknown[]
      ) {
        if (["webgl", "webgl2", "experimental-webgl"].includes(contextId))
          return null;
        return Reflect.apply(getContext, this, [contextId, ...args]);
      },
    });
  });
  let release = () => {};
  let pendingOverview = false;
  const overviewGate = new Promise<void>((resolve) => {
    release = resolve;
  });
  // Explicit synthetic browser responses test UI privacy transitions, not persisted
  // graph validation, provider output, authentication enforcement or answer quality.
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    let body: unknown = {};
    if (url.pathname === "/api/session")
      body = { id: "loading-browser-fixture", mode: "development" };
    else if (url.pathname === "/api/intelligence/status")
      body = { mode: "fixture" };
    else if (url.pathname === "/api/captures")
      body = { captures: [], retrieval: "basic-keyword", nextCursor: null };
    else if (url.pathname === "/api/recall")
      body = {
        mode: "fixture",
        answer: "Synthetic cited response.",
        evidence: [evidence],
        relationships: [],
        uncertainties: [],
        missingEvidence: false,
      };
    else if (url.pathname === "/api/graph") {
      if (!url.searchParams.has("focus") && !url.searchParams.has("ids")) {
        pendingOverview = true;
        await overviewGate;
        await route.fulfill({
          status: 401,
          json: { error: "Synthetic expired session" },
        });
        return;
      }
      body = graph;
    }
    await route.fulfill({ json: body });
  });
  try {
    await page.goto("/");
    await destination(page, "Remember");
    await page
      .locator(".remember-page input")
      .fill("Recall the synthetic loading privacy source");
    await page
      .locator(".remember-page form")
      .evaluate((form: HTMLFormElement) => form.requestSubmit());
    await expect(page.getByTestId("recall-answer")).toBeVisible();
    const handoff = page.getByRole("button", {
      name: /Explore these memories/,
    });
    if (!(await handoff.isVisible()))
      await page.locator(".remember-context-panel summary").first().click();
    await handoff.click();
    const explore = page.getByRole("region", { name: "Explore your memories" });
    await page.getByRole("button", { name: /List view/ }).click();
    const sources = explore.locator(".explore-access-list button");
    await expect(sources).toHaveCount(1);
    await expect(sources.first()).toHaveText(originalText);
    await sources.first().click();
    await expect(explore.locator("blockquote")).toContainText(originalText);
    await page
      .getByRole("button", { name: "Recenter constellation", exact: true })
      .click();
    await expect.poll(() => pendingOverview).toBe(true);
    await expect(explore).toHaveAttribute("aria-busy", "true");
    await expect(explore.getByRole("status")).toContainText(
      "Updating your view…",
    );
    await expect(sources).toHaveCount(1);
    await expect(sources.first()).toHaveText(originalText);
    await expect(explore.locator(".explore-list nav")).toContainText(
      "Source captures",
    );

    release();
    await expect(explore.getByRole("alert")).toContainText(
      "Your session has ended. Sign in again.",
    );
    await expect(explore).toHaveAttribute("aria-busy", "false");
    await expect(sources).toHaveCount(0);
    await expect(explore).not.toContainText(originalText);
    await expect(explore.locator(".explore-context blockquote")).toHaveCount(0);
    await expect(
      explore.getByRole("button", { name: /Open source memory/ }),
    ).toHaveCount(0);
    await expect(explore.locator(".explore-list nav button")).toHaveCount(0);
    await expect(explore.locator(".explore-projection")).toHaveCount(0);
  } finally {
    release();
  }
});

test("Arrange a sphere, retain its position after reload and restore the layout", async ({
  page,
  isMobile,
}) => {
  test.setTimeout(90000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.route("**/api/graph?*", (route) => route.fulfill({ json: graph }));
  await page.goto("/#explore");
  const canvas = page.locator('canvas[data-note-spheres="1"]');
  await expect(canvas).toBeVisible({ timeout: 30000 });
  const box = (await canvas.boundingBox())!;
  const x = box.x + box.width / 2,
    y = box.y + box.height / 2;
  const end = { x: x + box.width * 0.2, y: y - box.height * 0.18 };
  const restore = page.getByLabel("Restore automatic layout");
  const label = page.locator(".explore-label");
  const camera = await canvas.getAttribute("data-camera-position");
  await expect(label).toHaveCount(0);
  if (isMobile) {
    const cdp = await page.context().newCDPSession(page);
    const touch = (
      type: "touchStart" | "touchMove" | "touchEnd",
      touchPoints: { x: number; y: number; id: number }[],
    ) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints });
    await touch("touchStart", [{ x, y, id: 1 }]);
    await touch("touchStart", [
      { x, y, id: 1 },
      { x: x + 60, y, id: 2 },
    ]);
    await touch("touchMove", [
      { x: x - 20, y, id: 1 },
      { x: x + 80, y, id: 2 },
    ]);
    await touch("touchEnd", []);
    await expect(restore).toHaveCount(0);
    await expect(canvas).not.toHaveAttribute("data-camera-position", camera!);
    await page.getByLabel("Recenter constellation").click();
    await expect(canvas).toHaveAttribute("data-camera-position", camera!);
    await touch("touchStart", [{ x, y, id: 1 }]);
    await touch("touchMove", [{ ...end, id: 1 }]);
    await touch("touchEnd", []);
    await cdp.detach();
  } else {
    await page.mouse.move(x, y);
    await expect(label).toBeVisible();
    await page.mouse.down();
    await page.mouse.move(end.x, end.y, { steps: 4 });
    await page.keyboard.press("Escape");
    await page.mouse.up();
    await expect(restore).toHaveCount(0);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(end.x, end.y, { steps: 5 });
    await page.mouse.up();
  }
  await expect(restore).toBeVisible();
  await expect(canvas).toHaveAttribute("data-camera-position", camera!);
  await expect(page.locator(".explore-preview")).toHaveCount(0);
  await page.reload();
  await expect(canvas).toBeVisible({ timeout: 30000 });
  await expect(restore).toBeVisible();
  if (isMobile) await page.touchscreen.tap(end.x, end.y);
  else await page.mouse.click(end.x, end.y);
  await expect(page.locator(".explore-preview h2")).toHaveText(originalText);
  await restore.click();
  await expect(restore).toHaveCount(0);
  await expect(page.locator(".explore-preview")).toHaveCount(0);
  await page.mouse.move(x, y);
  await expect(label).toBeVisible();
});
