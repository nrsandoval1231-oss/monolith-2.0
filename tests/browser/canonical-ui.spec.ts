import { test, expect } from "@playwright/test";
import { writeFile } from "node:fs/promises";
const originals = [
  "We originally planned Monolith as a productivity dashboard.",
  "We changed direction. Monolith should focus on personal memory and continuity instead.",
  "We decided to keep the interface simple and capture-first.",
];
const evidence = "tests/evidence/canonical-ui";
async function destination(
  page: import("@playwright/test").Page,
  name: string,
) {
  const nav = page.getByRole("navigation", {
    name: "Main navigation",
    exact: true,
  });
  const mobile = page.getByRole("navigation", {
    name: "Mobile navigation",
    exact: true,
  });
  await ((await nav.isVisible()) ? nav : mobile)
    .getByRole("button", { name, exact: true })
    .click();
}
test("canonical pages use persisted evidence, accessible exploration and lifecycle reconciliation", async ({
  page,
}, info) => {
  // The measured mobile SwiftShader trial spent 68.6s in screenshots; its
  // original 89-interval probe began 88.2s into 180s, leaving 91.8s to sample
  // and finish lifecycle checks. This one bounded harness budget preserves
  // the measurement/assertions; it is not a performance acceptance threshold.
  test.setTimeout(info.project.name === "mobile" ? 300000 : 180000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  const created: string[] = [];
  const origin = "http://localhost:5273";
  const metrics: Record<string, unknown> = {
    project: info.project.name,
    fixtureOnly: true,
    browser:
      "headless Chromium, software WebGL, emulated mobile where applicable",
  };
  try {
    const fixtureSession = await (
      await page.request.get("/api/session")
    ).json();
    expect(fixtureSession.id).toBe("intelligence-fixture");
    const previousCaptures = await (
      await page.request.get("/api/captures")
    ).json();
    for (const prior of previousCaptures.captures.filter(
      (item: { originalText: string }) => originals.includes(item.originalText),
    ))
      await page.request.delete(`/api/captures/${prior.id}`, {
        headers: { Origin: origin },
      });
    // Explicit development-only synthetic corpus, persisted through the authenticated API.
    for (const originalText of originals) {
      const response = await page.request.post("/api/captures", {
        headers: { Origin: origin },
        data: {
          originalText,
          capturedAt: new Date().toISOString(),
          idempotencyKey: crypto.randomUUID(),
        },
      });
      expect(response.status()).toBe(201);
      created.push((await response.json()).capture.id);
    }
    for (const id of created)
      await expect
        .poll(
          async () => {
            const response = await page.request.get(
              `/api/captures/${id}/intelligence`,
            );
            return (await response.json()).jobs.some(
              (j: { status: string }) => j.status === "completed",
            );
          },
          { timeout: 30000 },
        )
        .toBe(true);
    await page.reload();
    await expect(
      page.getByRole("heading", { name: "Recent notes", exact: true }),
    ).toBeVisible();
    await page.screenshot({
      path: `${evidence}/${info.project.name}-home.png`,
      fullPage: true,
    });
    await expect(
      page.getByRole("textbox", { name: "Note text" }),
    ).toBeInViewport();
    await expect(
      page.getByRole("button", { name: "Add File", exact: true }),
    ).toHaveCount(0);
    await destination(page, "Remember");
    await expect(
      page.getByRole("heading", { name: "Remember", exact: true }),
    ).toBeVisible();
    await expect(page.locator(".remember-page canvas")).toHaveCount(0);
    await page.screenshot({
      path: `${evidence}/${info.project.name}-remember-ready.png`,
      fullPage: true,
    });
    const question = page.getByLabel("Your memory question", { exact: true });
    await question.fill("What did we decide Monolith should become, and why?");
    const rememberStart = performance.now();
    await page
      .locator(".remember-question-form")
      .evaluate((form: HTMLFormElement) => form.requestSubmit());
    await expect(
      page.locator('.remember-page [data-testid="recall-answer"]'),
    ).toContainText("personal memory");
    metrics.recallRenderMs = Math.round(performance.now() - rememberStart);
    await page.screenshot({
      path: `${evidence}/${info.project.name}-remember-active.png`,
      fullPage: true,
    });
    const followup = "What did we decide about the interface?";
    await page
      .getByLabel("Your follow-up question", { exact: true })
      .fill(followup);
    // Context is opt-in: it stays off until the user turns it on, even after an answer.
    const contextChoice = page.getByLabel(/Include the previous question/);
    await expect(contextChoice).not.toBeChecked();
    await contextChoice.check();
    const followupRequest = page.waitForRequest(
      (request) =>
        request.url().endsWith("/api/recall") && request.method() === "POST",
    );
    await page
      .getByRole("button", { name: "Submit follow-up question", exact: true })
      .click();
    const followedRequest = await followupRequest;
    const submitted = followedRequest.postDataJSON();
    const followedResponse = await followedRequest.response();
    const recallIds: string[] = (await followedResponse!.json()).evidence.map(
      (item: { id: string }) => item.id,
    );
    expect(submitted).toEqual({
      question: followup,
      context: "What did we decide Monolith should become, and why?",
    });
    await expect(
      page.locator('.remember-page [data-testid="recall-answer"]'),
    ).toContainText("capture-first");
    await expect(
      page.getByRole("button", { name: "Open cited passage 1", exact: true }),
    ).toBeVisible();
    const inspectSource = page
      .locator(".remember-page")
      .getByRole("button", { name: "Inspect source 1", exact: true });
    if (!(await inspectSource.isVisible()))
      await page.locator(".remember-context-panel summary").first().click();
    await expect(inspectSource).toHaveAccessibleDescription(
      /Original capture|Note revision|Interpretation source/i,
    );
    await inspectSource.click();
    await expect(
      page.getByRole("dialog").getByRole("textbox", { name: "Note text" }),
    ).toBeVisible();
    await page.screenshot({
      path: `${evidence}/${info.project.name}-memory-detail.png`,
      fullPage: true,
    });
    await page.getByRole("button", { name: "Close", exact: true }).click();
    const exploreStart = performance.now();
    const handoff = page.getByRole("button", {
      name: /Explore these memories/,
    });
    if (!(await handoff.isVisible()))
      await page.locator(".remember-context-panel summary").first().click();
    const handoffResponse = page.waitForResponse(
      (response) =>
        response.url().includes("/api/graph?") &&
        /(?:ids|focus)=/.test(response.url()) &&
        response.status() === 200,
    );
    await handoff.scrollIntoViewIfNeeded();
    if (info.project.name === "mobile")
      await page.screenshot({
        path: `${evidence}/mobile-sources-sheet.png`,
        fullPage: false,
      });
    await handoff.click();
    const focusedGraph = await (await handoffResponse).json();
    for (const id of recallIds)
      expect(
        focusedGraph.nodes.map((node: { id: string }) => node.id),
      ).toContain(id);
    await expect(
      page.getByRole("region", { name: "Explore your memories" }),
    ).toBeVisible();
    await expect(page.locator(".explore-page canvas")).toBeVisible({
      timeout: 20000,
    });
    await expect(page.getByRole("button", { name: /List view/ })).toBeVisible();
    metrics.exploreRenderMs = Math.round(performance.now() - exploreStart);
    metrics.webgl = await page
      .locator(".explore-page canvas")
      .evaluate((el: HTMLCanvasElement) => {
        const gl = el.getContext("webgl2") ?? el.getContext("webgl");
        return gl
          ? {
              version: gl.getParameter(gl.VERSION),
              renderer: gl.getParameter(gl.RENDERER),
              lost: gl.isContextLost(),
            }
          : null;
      });
    expect(metrics.webgl).not.toBeNull();
    const mountedCanvas = await page
      .locator(".explore-page canvas")
      .elementHandle();
    expect(mountedCanvas).not.toBeNull();
    const fullWorld = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === "/api/graph" &&
        new URL(response.url()).search === "?scope=universe" &&
        response.status() === 200,
    );
    await page.getByRole("button", { name: "Recenter constellation" }).click();
    await fullWorld;
    const projection = await (
      await page.request.get("/api/graph?scope=universe")
    ).json();
    expect(projection.scope).toBe("universe");
    expect(projection.bounds).toMatchObject({
      nodeLimit: 2500,
      edgeLimit: 20000,
    });
    expect(projection.nodes.length).toBeGreaterThan(0);
    expect(projection.nodes.length).toBeLessThanOrEqual(
      projection.bounds.nodeLimit,
    );
    expect(projection.edges.length).toBeLessThanOrEqual(
      projection.bounds.edgeLimit,
    );
    for (const edge of projection.edges)
      expect(edge.status).not.toBe("rejected");
    metrics.projection = {
      nodes: projection.nodes.length,
      edges: projection.edges.length,
    };
    // HTTP completion alone does not establish that React installed the new projection.
    await expect(page.locator(".explore-page canvas")).toHaveAttribute(
      "data-note-spheres",
      /^[1-9]/,
    );
    await expect(page.locator(".explore-label")).toHaveCount(0);
    await expect(page.locator(".explore-page")).toHaveAttribute(
      "aria-busy",
      "false",
    );
    expect(await mountedCanvas!.evaluate((canvas) => canvas.isConnected)).toBe(
      true,
    );
    await expect(page.locator(".explore-page canvas")).toBeVisible();
    await expect(page.locator(".explore-page [role=alert]")).toHaveCount(0);
    await page.screenshot({
      path: `${evidence}/${info.project.name}-explore-universe.png`,
      fullPage: true,
    });
    await page.getByRole("button", { name: "List view" }).click();
    const cluster = page
      .getByRole("navigation", { name: "Memory clusters" })
      .getByRole("button")
      .first();
    await cluster.click();
    await expect(cluster).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("button", { name: /3D view/ }).click();
    await expect(page.locator(".explore-trail")).toBeVisible();

    await page.screenshot({
      path: `${evidence}/${info.project.name}-explore-focused.png`,
      fullPage: true,
    });
    await page.getByRole("button", { name: /Zoom in/i }).click();
    await page.getByRole("button", { name: /Zoom out/i }).click();
    await page.getByRole("button", { name: "Recenter constellation" }).click();
    await expect(page.locator(".explore-page canvas")).toBeVisible();
    // Actual rAF responsiveness under the measured software-rendering environment.
    metrics.frames = await page.evaluate(
      () =>
        new Promise((resolve) => {
          const deltas: number[] = [];
          let last = performance.now();
          function next(t: number) {
            deltas.push(t - last);
            last = t;
            if (deltas.length < 90) requestAnimationFrame(next);
            else {
              const sorted = [...deltas.slice(1)].sort((a, b) => a - b);
              resolve({
                samples: sorted.length,
                medianMs: sorted[Math.floor(sorted.length * 0.5)],
                p95Ms: sorted[Math.floor(sorted.length * 0.95)],
                maxMs: Math.max(...sorted),
              });
            }
          }
          requestAnimationFrame(next);
        }),
    );
    await page.getByRole("button", { name: /List view/ }).click();
    await expect(
      page.locator(".explore-access-list button").first(),
    ).toBeVisible();
    await page.locator(".explore-access-list button").first().focus();
    await page.keyboard.press("Enter");
    await expect(
      page.getByRole("button", { name: /Open source memory/ }),
    ).toBeVisible();
    await page.getByRole("button", { name: /Open source memory/ }).click();
    await expect(
      page.getByRole("dialog").getByRole("textbox", { name: "Note text" }),
    ).toBeVisible();
    // Intelligence loads above the lifecycle controls; await its real settled
    // content before targeting a control whose mobile position otherwise shifts.
    await expect(
      page
        .getByRole("region", { name: "Memory intelligence" })
        .getByText("Processing complete", { exact: true }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Delete thought", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Delete permanently", exact: true })
      .click();
    await expect(page.getByTestId("original-text")).toHaveCount(0);
    const after = await (
      await page.request.get("/api/graph?scope=universe")
    ).json();
    expect(after.nodes.length).toBeLessThan(projection.nodes.length);
    await expect(page.locator(".explore-context blockquote")).toHaveCount(0);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    expect(errors).toEqual([]);
  } finally {
    const cleanupFailures: string[] = [];
    for (const id of created) {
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
    metrics.cleanupFailures = cleanupFailures;
    await writeFile(
      `${evidence}/${info.project.name}-performance.json`,
      JSON.stringify(metrics, null, 2),
    );
  }
});

test("Remember opens an exact stemmed passage when extraction has no matching interpretation", async ({
  page,
}) => {
  const originalText =
    "# Freight\n\nThe hydraulic turbine needs a manual inspection.";
  const origin = "http://localhost:5273";
  await page.goto("/");
  const response = await page.request.post("/api/captures", {
    headers: { Origin: origin },
    data: {
      originalText,
      capturedAt: new Date().toISOString(),
      idempotencyKey: crypto.randomUUID(),
    },
  });
  expect(response.status()).toBe(201);
  const id = (await response.json()).capture.id;
  try {
    await destination(page, "Remember");
    await page.getByLabel("Your memory question").fill("Find turbines");
    await page
      .locator(".remember-question-form")
      .evaluate((form: HTMLFormElement) => form.requestSubmit());
    const direct = page
      .getByRole("region", { name: "Matching note passages" })
      .getByRole("button", { name: /manual inspection/ });
    await expect(direct).toBeVisible();
    await direct.click();
    await expect(page.getByRole("dialog").locator("mark")).toContainText(
      "The hydraulic turbine needs a manual inspection.",
    );
    await page.getByRole("button", { name: "Close", exact: true }).click();
    await expect(page.getByLabel("Your memory question")).toHaveValue(
      "Find turbines",
    );
  } finally {
    await page.request.delete(`/api/captures/${id}`, {
      headers: { Origin: origin },
    });
  }
});
