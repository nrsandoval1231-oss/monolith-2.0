import { expect, test, type Page } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import type { CaptureIntelligence, GraphResponse } from "@monolith/contracts";
import { riversideSources } from "@monolith/memory/fixtures";

async function destination(page: Page, name: string) {
  const desktop = page.getByRole("navigation", {
    name: "Main navigation",
    exact: true,
  });
  const nav = (await desktop.isVisible())
    ? desktop
    : page.getByRole("navigation", { name: "Mobile navigation", exact: true });
  await nav.getByRole("button", { name, exact: true }).click();
}

for (const previouslyOpened of [false, true]) {
  test(`a revision-zero Explore reader drops stale evidence after an edit on another device (${previouslyOpened ? "reopen" : "first open"})`, async ({
    page,
    browser,
  }) => {
    test.setTimeout(60000);
    const origin = "http://localhost:5273";
    // A separate browser context does not receive the Explore tab's BroadcastChannel.
    const device = await browser.newContext({ baseURL: origin });
    const ids: string[] = [];
    let releaseSource!: () => void;
    const holdSource = new Promise<void>((resolve) => {
      releaseSource = resolve;
    });
    try {
      for (const [originalText, capturedAt] of [
        [riversideSources.call, "2026-03-03T12:00:00.000Z"],
        [riversideSources.update, "2026-03-18T12:00:00.000Z"],
      ]) {
        const response = await device.request.post("/api/captures", {
          headers: { Origin: origin },
          data: {
            originalText,
            capturedAt,
            idempotencyKey: crypto.randomUUID(),
          },
        });
        expect(response.status()).toBe(201);
        ids.push((await response.json()).capture.id);
      }
      const [callId, editedId] = ids;
      for (const id of ids) {
        await expect
          .poll(
            async () => {
              const response = await device.request.get(
                `/api/captures/${id}/intelligence`,
              );
              expect(response.ok()).toBe(true);
              return ((await response.json()) as CaptureIntelligence).jobs[0]
                ?.status;
            },
            { timeout: 20000 },
          )
          .toBe("completed");
      }

      await page.goto("/");
      const loaded = page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname === "/api/graph" && response.ok(),
      );
      await destination(page, "Explore");
      const before = (await (await loaded).json()) as GraphResponse;
      const original = before.nodes.find(
        ({ evidence }) =>
          evidence.captureId === editedId && evidence.quote.includes("August"),
      );
      expect(original?.evidence.noteVersion).toBeUndefined();
      expect(original).toBeDefined();
      const priorEdge = before.edges.find(
        (edge) =>
          edge.evidence.some((passage) => passage.captureId === editedId) &&
          edge.evidence.some((passage) => passage.captureId === callId),
      );
      expect(priorEdge).toBeDefined();
      await page
        .getByRole("button", { name: "List view", exact: true })
        .click();
      // One row represents each note; searching a specific passage makes
      // that exact interpretation the representative instead of another
      // passage from the same source.
      await expect(page.locator(".explore-access-list button")).toHaveCount(2);
      await page.getByLabel("Search this projection").fill("August");
      const oldEntry = page
        .locator(".explore-access-list button")
        .filter({ hasText: original!.evidence.quote });
      await expect(oldEntry).toHaveCount(1);
      const panel = page.getByRole("complementary", { name: "Reading panel" });
      if (previouslyOpened) {
        await oldEntry.click();
        await expect(
          panel
            .locator(".explore-evidence > blockquote")
            .filter({ hasText: original!.evidence.quote }),
        ).toHaveText(original!.evidence.quote);
        await expect(
          panel.getByRole("region", { name: "Connected notes" }),
        ).toBeVisible();
        await panel.getByRole("button", { name: "Close memory" }).click();
        await expect(panel).toHaveCount(0);
      }

      const edit = await device.request.post(
        `/api/captures/${editedId}/revisions`,
        {
          headers: { Origin: origin },
          data: {
            text: riversideSources.garden,
            expectedVersion: 0,
            operationId: crypto.randomUUID(),
          },
        },
      );
      expect(edit.ok()).toBe(true);
      expect((await edit.json()).revision.version).toBe(1);
      await page.route(`**/api/captures/${editedId}`, async (route) => {
        await holdSource;
        await route.continue();
      });
      const opened = page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname === `/api/captures/${editedId}` &&
          response.ok(),
      );
      const refreshedResponse = page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname === "/api/graph" && response.ok(),
      );
      await oldEntry.click();
      await expect(panel.getByRole("status")).toHaveText("Loading note…");
      await expect(
        panel.getByText(original!.evidence.quote, { exact: true }),
      ).toHaveCount(0);
      await expect(
        panel.getByRole("region", { name: "Connected notes" }),
      ).toHaveCount(0);
      await expect(
        panel.getByRole("button", { name: "Ask Monolith" }),
      ).toBeDisabled();
      releaseSource();
      const { capture } = await (await opened).json();
      expect(capture.noteVersion).toBe(1);
      expect(capture.currentText).toBe(riversideSources.garden);
      await expect(
        page.getByText("The source changed. Showing your current notes."),
      ).toBeVisible();
      await expect(panel).toHaveCount(0);
      await expect(
        page.getByRole("region", { name: "Connected notes" }),
      ).toHaveCount(0);
      await expect(oldEntry).toHaveCount(0);
      const refreshed = (await (
        await refreshedResponse
      ).json()) as GraphResponse;
      expect(refreshed.nodes.some(({ id }) => id === original!.id)).toBe(false);
      expect(refreshed.edges.some(({ id }) => id === priorEdge!.id)).toBe(
        false,
      );
    } finally {
      releaseSource();
      for (const id of ids) {
        await device.request.delete(`/api/captures/${id}`, {
          headers: { Origin: origin },
        });
      }
      await device.close();
    }
  });
}

test("fixture handoff recovers after authenticated source deletion and remount", async ({
  page,
}) => {
  test.setTimeout(90000);
  await page.goto("/");
  expect((await (await page.request.get("/api/session")).json()).id).toBe(
    "intelligence-fixture",
  );
  const originals = [
    "We changed direction. Monolith should focus on personal memory and continuity instead.",
    "We decided to keep the interface simple and capture-first.",
  ];
  const previous = await page.request.get("/api/captures", { timeout: 5000 });
  expect(previous.ok()).toBe(true);
  // This verified development owner may retain these exact synthetic sources from prior runs.
  for (const capture of (await previous.json()).captures.filter(
    (capture: { originalText: string }) =>
      originals.includes(capture.originalText),
  )) {
    const removed = await page.request.delete(`/api/captures/${capture.id}`, {
      headers: { Origin: "http://localhost:5273" },
      timeout: 5000,
    });
    expect(removed.ok()).toBe(true);
  }
  const ids: string[] = [];
  try {
    // Synthetic persisted fixtures establish lifecycle behavior, not live answer quality.
    for (const originalText of originals) {
      const response = await page.request.post("/api/captures", {
        headers: { Origin: "http://localhost:5273" },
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
          async () => {
            const data = await (
              await page.request.get(`/api/captures/${id}/intelligence`)
            ).json();
            return data.jobs.some(
              (job: { status: string }) => job.status === "completed",
            );
          },
          { timeout: 30000 },
        )
        .toBe(true);
    await destination(page, "Remember");
    await page
      .locator(".remember-page input")
      .fill("What did we decide Monolith should become, and why?");
    await page
      .locator(".remember-page form")
      .evaluate((form: HTMLFormElement) => form.requestSubmit());
    await expect(page.getByTestId("recall-answer")).toBeVisible();
    const handoff = page.getByRole("button", {
      name: /Explore these memories/,
    });
    if (!(await handoff.isVisible()))
      await page.locator(".remember-context-panel summary").first().click();
    const graphRequests: string[] = [];
    page.on("request", (request) => {
      if (new URL(request.url()).pathname === "/api/graph")
        graphRequests.push(request.url());
    });
    const focusedResponse = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === "/api/graph" &&
        /(?:ids|focus)=/.test(response.url()) &&
        response.status() === 200,
    );
    await handoff.click();
    const focused = await (await focusedResponse).json();
    const initialGraphRequests = [...graphRequests];
    const target = focused.nodes.find(
      (node: { evidence: { captureId: string } }) =>
        ids.includes(node.evidence.captureId),
    );
    expect(target).toBeTruthy();
    await page.getByRole("button", { name: /List view/ }).click();
    await page
      .locator(".explore-access-list button")
      .filter({ hasText: target.evidence.text })
      .first()
      .click();
    await page.getByRole("button", { name: /Open source memory/ }).click();
    const deletedText = await page.getByTestId("original-text").textContent();
    await page
      .getByRole("button", { name: "Delete thought", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Delete permanently", exact: true })
      .click();
    await expect(page.getByTestId("original-text")).toHaveCount(0);
    await expect(
      page.getByText(
        "Some focused memories are no longer available. Showing your current world.",
        { exact: true },
      ),
    ).toBeVisible();
    await expect(page.locator(".explore-page [role=alert]")).toHaveCount(0);
    await expect(page.locator(".explore-page")).not.toContainText(deletedText!);
    const current = await (await page.request.get("/api/graph")).json();
    expect(
      current.nodes.some(
        (node: { evidence: { captureId: string } }) =>
          node.evidence.captureId === target.evidence.captureId,
      ),
    ).toBe(false);
    expect(
      initialGraphRequests.every((url) => /(?:ids|focus)=/.test(url)),
    ).toBe(true);
    await destination(page, "Home");
    // Fixture-tested transient failure of the fallback overview must remain retryable.
    let failOverview = true;
    await page.route("**/api/graph*", async (route) => {
      const url = new URL(route.request().url());
      if (
        failOverview &&
        !url.searchParams.has("ids") &&
        !url.searchParams.has("focus")
      ) {
        failOverview = false;
        await route.fulfill({
          status: 503,
          contentType: "application/json",
          body: "{}",
        });
      } else await route.continue();
    });
    await destination(page, "Explore");
    await expect(page.locator(".explore-page [role=alert]")).toContainText(
      "Your world could not be loaded.",
    );
    await expect(page.locator(".explore-page")).not.toContainText(deletedText!);
    const retriedOverview = page.waitForResponse((response) => {
      const url = new URL(response.url());
      return (
        url.pathname === "/api/graph" &&
        !url.searchParams.has("ids") &&
        !url.searchParams.has("focus") &&
        response.status() === 200
      );
    });
    await page.getByRole("button", { name: "Try again", exact: true }).click();
    await retriedOverview;
    await expect(
      page.getByText(
        "Some focused memories are no longer available. Showing your current world.",
        { exact: true },
      ),
    ).toBeVisible();
    await expect(page.locator(".explore-page [role=alert]")).toHaveCount(0);
    await expect(page.locator(".explore-page")).not.toContainText(deletedText!);
  } finally {
    await Promise.allSettled(
      ids.map((id) =>
        page.request.delete(`/api/captures/${id}`, {
          headers: { Origin: "http://localhost:5273" },
          timeout: 5000,
        }),
      ),
    );
  }
});

function rendererLimitFixture(): GraphResponse {
  const kinds = ["project", "person", "decision", "fact", "event"] as const;
  const nodes: GraphResponse["nodes"] = Array.from(
    { length: 120 },
    (_, index) => {
      const id = `renderer-memory-${index}`;
      const quote = `Synthetic renderer source ${index}; never persisted.`;
      return {
        id,
        clusterId: kinds[index % kinds.length],
        evidence: {
          id,
          captureId: `renderer-capture-${index}`,
          sourceKind: "capture",
          correctionId: null,
          quote,
          spanStart: 0,
          spanEnd: quote.length,
          sourceSha256: "0".repeat(64),
          text: `Synthetic renderer interpretation ${index}`,
          kind: kinds[index % kinds.length],
          confidence: 1,
          attribution: "owner",
          hasRationale: false,
          reviewVersion: 1,
          reviewOrigin: "owner",
          reviewState: "accepted",
          temporalState: "current",
          model: "renderer-fixture-only",
          processingVersion: "renderer-fixture-only",
          extractedAt: "2026-11-08T00:00:00.000Z",
          capturedAt: "2026-11-08T00:00:00.000Z",
          entities: [],
          subject: `Renderer subject ${index}`,
          predicate: "fixture",
          value: String(index),
          score: 1,
          relevance: { semantic: 1, keyword: 1, entity: 0, recency: 1 },
        },
      };
    },
  );
  return {
    mode: "fixture",
    nodes,
    captures: [],
    clusters: kinds.map((kind) => ({
      id: kind,
      label: `Renderer ${kind}`,
      memoryIds: nodes
        .filter((node) => node.clusterId === kind)
        .map((node) => node.id),
      captureCount: 24,
    })),
    edges: Array.from({ length: 200 }, (_, index) => {
      const from = nodes[index % nodes.length];
      const to = nodes[(index + (index < 120 ? 1 : 2)) % nodes.length];
      return {
        id: `renderer-edge-${index}`,
        fromMemoryId: from.id,
        toMemoryId: to.id,
        type: "related",
        status: "accepted",
        confidence: 1,
        rationale:
          "Synthetic renderer-only link; not API-validated provenance.",
        evidence: [from, to].map((node) => ({
          memoryId: node.id,
          captureId: node.evidence.captureId,
          quote: node.evidence.quote,
        })),
      };
    }),
    bounds: { nodeLimit: 120, edgeLimit: 200, truncated: false },
  };
}

test("mocked contract-limit renderer retains focus, search and accessible context-loss fallback", async ({
  page,
}, info) => {
  test.setTimeout(90000);
  const graph = rendererLimitFixture();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const measurements: Record<string, unknown> = {
    project: info.project.name,
    environment:
      "Headless Chromium software WebGL; emulated mobile where named",
    mockedRendererOnly: true,
    limits: { nodes: graph.nodes.length, edges: graph.edges.length },
    limitation:
      "Synthetic network projection exercises renderer capacity only; no graph API, persisted provenance, live provider, physical device, long-session GPU leak or FPS certification.",
  };
  await mkdir("tests/evidence/merge-acceptance", { recursive: true });
  try {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.route("**/api/graph*", (route) =>
      route.fulfill({ json: graph }),
    );
    await page.route("**/api/captures/renderer-capture-*", (route) => {
      const id = new URL(route.request().url()).pathname.split("/").at(-1);
      const evidence = graph.nodes.find(
        (node) => node.evidence.captureId === id,
      )?.evidence;
      return route.fulfill({
        json: {
          capture: {
            id,
            title: evidence?.subject,
            currentText: evidence?.quote,
            originalText: evidence?.quote,
            capturedAt: evidence?.capturedAt,
          },
        },
      });
    });
    await page.goto("/");
    const started = performance.now();
    await destination(page, "Explore");
    const canvas = page.locator(".explore-page canvas");
    await expect(canvas).toBeVisible({ timeout: 20000 });
    const projectLabel = page
      .locator(".explore-cluster")
      .filter({ hasText: "Renderer project" });
    await expect(projectLabel).toHaveCount(1);
    measurements.startupToCanvasAndLabelsMs = Math.round(
      performance.now() - started,
    );
    measurements.webgl = await canvas.evaluate((element: HTMLCanvasElement) => {
      const gl = element.getContext("webgl2") ?? element.getContext("webgl");
      return gl
        ? {
            version: gl.getParameter(gl.VERSION),
            renderer: gl.getParameter(gl.RENDERER),
            lost: gl.isContextLost(),
          }
        : null;
    });
    expect(measurements.webgl).not.toBeNull();
    const labelPosition = () =>
      projectLabel.evaluate((element) => {
        const label = element.getBoundingClientRect();
        const canvas = document
          .querySelector(".explore-page canvas")!
          .getBoundingClientRect();
        return {
          x: label.x - canvas.x,
          y: label.y - canvas.y,
          viewportX: label.x,
          viewportY: label.y,
          canvasViewportX: canvas.x,
          canvasViewportY: canvas.y,
          scrollX: window.scrollX,
          scrollY: window.scrollY,
        };
      });
    const overviewLabelPosition = await labelPosition();
    measurements.overviewLabelPosition = overviewLabelPosition;

    await page.getByRole("button", { name: /List view/ }).click();
    await expect(page.locator(".explore-access-list button")).toHaveCount(120);
    measurements.renderedAccessibleNodeCount = 120;
    await page.locator(".explore-access-list button").first().focus();
    await page.keyboard.press("Enter");
    await expect(
      page.locator(".explore-context blockquote").first(),
    ).toContainText(graph.nodes[0].evidence.quote);
    await page.getByRole("button", { name: /3D view/ }).click();
    await expect(canvas).toBeVisible();
    await expect(
      page
        .locator(".explore-node-label")
        .filter({ hasText: "Renderer subject 0" }),
    ).toBeVisible();
    await expect(canvas).toHaveAttribute("data-camera-position", /./);
    const initialCamera = await canvas.getAttribute("data-camera-position");
    const initialTarget = await canvas.getAttribute("data-camera-target");
    const reader = page.getByRole("complementary", { name: "Reading panel" });
    await reader
      .getByRole("region", { name: "Connected notes" })
      .getByRole("button", { name: /^Renderer subject 1 / })
      .click();
    await expect(
      reader.getByRole("heading", { name: "Renderer subject 1", exact: true }),
    ).toBeVisible();
    await expect(canvas).not.toHaveAttribute(
      "data-camera-position",
      initialCamera!,
    );
    await page.getByRole("button", { name: "Back to previous view" }).click();
    await expect(
      reader.getByRole("heading", { name: "Renderer subject 0", exact: true }),
    ).toBeVisible();
    await expect(canvas).toHaveAttribute(
      "data-camera-position",
      initialCamera!,
    );
    await expect(canvas).toHaveAttribute("data-camera-target", initialTarget!);
    measurements.connectedNoteCameraRestored = true;
    await page
      .getByRole("button", { name: "Close memory", exact: true })
      .click();
    const cluster = page
      .locator(".explore-cluster")
      .filter({ hasText: "Renderer project" });
    await cluster.click();
    await expect(cluster).toHaveClass(/active/);
    await page.getByRole("button", { name: "Recenter constellation" }).click();
    await expect(cluster).not.toHaveClass(/active/);
    await expect
      .poll(async () => {
        const current = await labelPosition();
        measurements.recenterLabelPosition = current;
        return Math.max(
          Math.abs(current.x - overviewLabelPosition.x),
          Math.abs(current.y - overviewLabelPosition.y),
        );
      })
      .toBeLessThan(2);
    measurements.recenterLabelDriftLimitCssPx = 2;
    // Synthetic renderer composition only; not canonical actual-data or provider evidence.
    await page.screenshot({
      path: `tests/evidence/merge-acceptance/${info.project.name}-mocked-limit-renderer.png`,
      fullPage: true,
    });

    const beforeSearch = await canvas.screenshot();
    await page
      .getByLabel("Search this projection", { exact: true })
      .fill("Renderer subject 119");
    await expect(page.locator(".explore-intro")).toContainText(
      "1 match in this projection",
    );
    const afterSearch = await canvas.screenshot();
    expect(beforeSearch.equals(afterSearch)).toBe(false);
    measurements.searchChangesCanvasPixels = true;
    await page.getByLabel("Search this projection", { exact: true }).fill("");
    const cdp = await page.context().newCDPSession(page);
    measurements.heapBytesBeforeShortInteraction = (
      await cdp.send("Runtime.getHeapUsage")
    ).usedSize;
    const [frames] = await Promise.all([
      page.evaluate(
        () =>
          new Promise((resolve) => {
            const samples: number[] = [];
            let previous = performance.now();
            function next(now: number) {
              samples.push(now - previous);
              previous = now;
              if (samples.length < 30) requestAnimationFrame(next);
              else {
                const sorted = samples.slice(1).sort((a, b) => a - b);
                resolve({
                  samples: sorted.length,
                  medianMs: sorted[Math.floor(sorted.length / 2)],
                  p95Ms: sorted[Math.floor(sorted.length * 0.95)],
                  maxMs: Math.max(...sorted),
                });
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
          .getByRole("button", { name: "Recenter constellation" })
          .click();
      })(),
    ]);
    measurements.shortInteractionFrameIntervals = frames;
    measurements.heapBytesAfterShortInteraction = (
      await cdp.send("Runtime.getHeapUsage")
    ).usedSize;
    await cdp.detach();
    const lost = await canvas.evaluate((element: HTMLCanvasElement) => {
      const gl = element.getContext("webgl2") ?? element.getContext("webgl");
      const extension = gl?.getExtension("WEBGL_lose_context");
      extension?.loseContext();
      return !!extension;
    });
    expect(lost).toBe(true);
    await expect(canvas).toHaveCount(0);
    await expect(page.locator(".explore-access-list button")).toHaveCount(120);
    await page.locator(".explore-access-list button").last().focus();
    await page.keyboard.press("Enter");
    await expect(
      page.locator(".explore-context blockquote").first(),
    ).toContainText(graph.nodes[119].evidence.quote);
    measurements.contextLossFallbackAccessible = true;
    expect(errors).toEqual([]);
    measurements.passed = true;
  } finally {
    measurements.pageErrors = errors;
    await writeFile(
      `tests/evidence/merge-acceptance/${info.project.name}-mocked-limit-renderer.json`,
      JSON.stringify(measurements, null, 2),
    );
  }
});
