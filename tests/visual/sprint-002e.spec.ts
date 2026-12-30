import { expect, test, type Locator, type Page } from "@playwright/test";
import { writeFile } from "node:fs/promises";
import type { CaptureIntelligence, GraphResponse } from "@monolith/contracts";
import { fixtureSources, riversideSources } from "@monolith/memory/fixtures";

async function destination(page: Page, name: string) {
  const desktop = page.getByRole("navigation", {
    name: "Main navigation",
    exact: true,
  });
  const mobile = page.getByRole("navigation", {
    name: "Mobile navigation",
    exact: true,
  });
  await ((await desktop.isVisible()) ? desktop : mobile)
    .getByRole("button", { name, exact: true })
    .click();
}

async function orbit(page: Page, canvas: Locator, touch: boolean) {
  const bounds = await canvas.boundingBox();
  if (!bounds) throw new Error("Universe canvas was not laid out");
  const x = Math.round(bounds.x + bounds.width * 0.53);
  const y = Math.round(bounds.y + bounds.height * 0.56);
  const travel = Math.min(120, Math.round(bounds.width * 0.18));
  const depth = Math.min(105, Math.round(bounds.height * 0.15));
  if (touch) {
    const cdp = await page.context().newCDPSession(page);
    try {
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [{ x, y }],
      });
      for (let step = 1; step <= 12; step++) {
        await cdp.send("Input.dispatchTouchEvent", {
          type: "touchMove",
          touchPoints: [
            { x: x + (travel * step) / 12, y: y - (depth * step) / 12 },
          ],
        });
      }
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchEnd",
        touchPoints: [],
      });
    } finally {
      await cdp.detach();
    }
  } else {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + travel, y - depth, { steps: 14 });
    await page.mouse.up();
  }
}

async function waitForJob(page: Page, id: string) {
  await expect
    .poll(
      async () => {
        const result = await page.request.get(
          `/api/captures/${id}/intelligence`,
        );
        expect(result.ok()).toBe(true);
        return ((await result.json()) as CaptureIntelligence).jobs[0]?.status;
      },
      { timeout: 35000 },
    )
    .toBe("completed");
}

async function settledCamera(canvas: Locator) {
  let previous = "";
  await expect
    .poll(
      async () => {
        const position = await canvas.getAttribute("data-camera-position");
        const target = await canvas.getAttribute("data-camera-target");
        const pose = position && target ? `${position}/${target}` : "";
        const settled = Boolean(pose && pose === previous);
        previous = pose;
        return settled;
      },
      { intervals: [150, 200, 300, 400] },
    )
    .toBe(true);
  return previous;
}

test("records canonical Riverside writing, evidence and 3D traversal", async ({
  page,
  baseURL,
  isMobile,
}, info) => {
  test.setTimeout(180000);
  const headers = { Origin: baseURL! };
  const created: string[] = [];
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  const noteEditor = page.getByRole("region", { name: "Note editor" });
  const editor = noteEditor.getByRole("textbox", { name: "Note text" });
  const recall = page.getByRole("region", { name: "Contextual recall" });
  const shot = async (name: string, fullPage = false) => {
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({
      path: info.outputPath(`${name}.png`),
      animations: "disabled",
      caret: "initial",
      fullPage,
    });
  };
  async function seed(originalText: string, capturedAt: string) {
    const response = await page.request.post("/api/captures", {
      headers,
      data: { originalText, capturedAt, idempotencyKey: crypto.randomUUID() },
    });
    expect(response.status()).toBe(201);
    const capture = (await response.json()).capture.id as string;
    created.push(capture);
    return capture;
  }
  try {
    const session = await page.request.get("/api/session");
    expect(await session.json()).toMatchObject({
      id: "sprint-002e-visual-fixture",
    });
    await page.goto("/");
    await expect(editor).toBeInViewport();
    await expect(editor).toHaveValue("");
    await expect(recall).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: /^(Speak|Photo|Upload file)$/i }),
    ).toHaveCount(0);
    const empty = await page.request.get("/api/captures");
    expect((await empty.json()).captures).toHaveLength(0);
    await shot("01-home-empty");

    const call = await seed(riversideSources.call, "2026-03-03T12:00:00.000Z");
    const garden = await seed(
      riversideSources.garden,
      "2026-04-02T12:00:00.000Z",
    );
    await Promise.all([waitForJob(page, call), waitForJob(page, garden)]);
    await page.reload();
    const nextSave = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === "/api/captures" &&
        response.request().method() === "POST" &&
        response.status() === 201,
      { timeout: 15000 },
    );
    const text = riversideSources.revisedUpdate;
    const deadline = "September";
    const caret = text.indexOf(deadline);
    await editor.fill(text.replace(deadline, ""));
    await editor.evaluate(
      (node: HTMLTextAreaElement, offset) =>
        node.setSelectionRange(offset, offset),
      caret,
    );
    await page.keyboard.type(deadline);
    await expect(editor).toHaveValue(text);
    await shot("02-home-writing");
    const update = (await (await nextSave).json()).capture.id as string;
    created.push(update);
    await expect(
      noteEditor.getByRole("status").filter({ hasText: /^Saved$/ }),
    ).toBeVisible();
    await expect(
      recall.getByText("Riverside call", { exact: true }),
    ).toBeVisible({ timeout: 30000 });
    await expect(
      recall.getByText("Neighborhood garden", { exact: true }),
    ).toHaveCount(0);
    await expect(editor).toBeFocused();
    expect(
      await editor.evaluate((node: HTMLTextAreaElement) => node.selectionStart),
    ).toBe(caret + deadline.length);
    await shot("03-home-contextual-recall", !isMobile);
    await waitForJob(page, update);

    await destination(page, "Remember");
    const remember = page.getByRole("region", {
      name: "Remember",
      exact: true,
    });
    const search = remember.getByRole("textbox", {
      name: "Your memory question",
      exact: true,
    });
    await search.fill("Riverside");
    await remember
      .getByRole("button", { name: "Search text", exact: true })
      .click();
    const results = page.getByRole("region", {
      name: "Search results",
      exact: true,
    });
    await expect(
      results.getByText("Riverside call", { exact: true }),
    ).toBeVisible();
    await expect(
      results.getByText("Riverside update", { exact: true }),
    ).toBeVisible();
    await expect(
      results.getByText("Neighborhood garden", { exact: true }),
    ).toHaveCount(0);
    await shot("04-remember-results", true);
    await search.fill("Riverside utility service");
    await remember
      .getByRole("button", { name: "Submit memory question", exact: true })
      .click();
    await expect(remember.getByTestId("recall-answer")).toContainText(
      "September",
    );
    const inspect = remember.getByRole("button", {
      name: "Inspect source 1",
      exact: true,
    });
    if (!(await inspect.isVisible()))
      await remember.locator(".remember-context-panel summary").click();
    if (isMobile) await page.evaluate(() => scrollTo(0, 0));
    await shot("05-remember-answer", !isMobile);
    await inspect.scrollIntoViewIfNeeded();
    const rememberScroll = await page.evaluate(() => scrollY);
    await inspect.click();
    const dialog = page.getByRole("dialog");
    await expect(
      dialog.getByRole("textbox", { name: "Note text" }),
    ).toBeVisible();
    const citedPassage = dialog.locator("mark");
    await expect(citedPassage).toContainText(/Riverside/);
    await expect(citedPassage).toBeInViewport();
    await shot("06-remember-source", !isMobile);
    await dialog.getByRole("button", { name: "Close", exact: true }).click();
    await expect(remember.getByTestId("recall-answer")).toContainText(
      "September",
    );
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(rememberScroll);

    for (let index = 0; index < fixtureSources.length; index++)
      await seed(
        fixtureSources[index],
        `2026-02-${String(index + 1).padStart(2, "0")}T12:00:00.000Z`,
      );
    await Promise.all(created.map((id) => waitForJob(page, id)));
    const graphResponse = await page.request.get("/api/graph");
    expect(graphResponse.ok()).toBe(true);
    const graph = (await graphResponse.json()) as GraphResponse;
    const linked = graph.edges.find((edge) => {
      const from = graph.nodes.find((node) => node.id === edge.fromMemoryId)
        ?.evidence.captureId;
      const to = graph.nodes.find((node) => node.id === edge.toMemoryId)
        ?.evidence.captureId;
      return (
        (from === call && to === update) || (from === update && to === call)
      );
    });
    expect(linked).toBeDefined();
    expect(graph.nodes.length).toBeLessThanOrEqual(120);
    expect(graph.edges.length).toBeLessThanOrEqual(200);
    await destination(page, "Explore");
    const explore = page.getByRole("region", { name: "Explore your memories" });
    const canvas = explore.locator("canvas");
    await expect(canvas).toBeVisible({ timeout: 20000 });
    await expect(explore).toHaveAttribute("aria-busy", "false");
    await expect
      .poll(async () =>
        canvas.evaluate((element: HTMLCanvasElement) => {
          const gl = element.getContext("webgl2");
          return Boolean(gl && !gl.isContextLost());
        }),
      )
      .toBe(true);
    const beforeRotation = await settledCamera(canvas);
    await shot("07-universe-overview");
    await orbit(page, canvas, Boolean(isMobile));
    expect(await settledCamera(canvas)).not.toBe(beforeRotation);
    await shot("08-universe-rotated");

    await page.getByRole("button", { name: "List view" }).click();
    const cluster = page
      .getByRole("navigation", { name: "Memory clusters" })
      .getByRole("button", { name: /Projects/ })
      .first();
    await cluster.click();
    await expect(cluster).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("button", { name: /3D view/ }).click();
    await expect(page.locator(".explore-trail")).toBeVisible();

    await settledCamera(canvas);
    await shot("09-universe-riverside-cluster");
    await explore.getByRole("button", { name: /List view/ }).click();
    const updateEntry = explore
      .locator(".explore-access-list button")
      .filter({ hasText: /Riverside update.*September/ })
      .first();
    await updateEntry.focus();
    await updateEntry.press("Enter");
    const connected = explore.getByRole("region", {
      name: "Connected notes",
      exact: true,
    });
    await expect(connected).toBeVisible();
    const related = connected
      .getByRole("button", { name: /Riverside call/ })
      .first();
    await expect(related).toBeVisible();
    await explore.getByRole("button", { name: "3D view", exact: true }).click();
    await expect(canvas).toBeVisible();
    const readerCamera = await settledCamera(canvas);
    await shot("10-universe-connected-reader");
    if (isMobile) {
      await related.scrollIntoViewIfNeeded();
      await shot("11-universe-connected-links");
    }
    await related.click();
    await expect(
      connected.getByRole("button", { name: /Riverside update/ }).first(),
    ).toBeVisible();
    await explore
      .getByRole("button", { name: "Back to previous view", exact: true })
      .click();
    await expect(related).toBeVisible();
    expect(await settledCamera(canvas)).toBe(readerCamera);
    expect(pageErrors).toEqual([]);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await writeFile(
      info.outputPath("projection.json"),
      JSON.stringify(
        {
          viewport: page.viewportSize(),
          scaleFactor: await page.evaluate(() => devicePixelRatio),
          input: isMobile ? "emulated touch" : "mouse",
          memoryNodes: graph.nodes.length,
          captureNodes: graph.captures.length,
          persistedEdges: graph.edges.length,
          riversideStatus: linked?.status,
          projectionTruncated: graph.bounds.truncated,
        },
        null,
        2,
      ) + "\n",
    );
  } finally {
    for (const id of created) {
      const response = await page.request.delete(`/api/captures/${id}`, {
        headers,
      });
      expect(response.ok()).toBe(true);
    }
  }
});
