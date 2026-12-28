import { expect, test, type Locator, type Page } from "@playwright/test";
import { writeFile } from "node:fs/promises";
import type { GraphResponse } from "@monolith/contracts";
import {
  denseUniverseOwner,
  seedDenseUniverse,
} from "./dense-universe-fixture";

async function settledPose(canvas: Locator) {
  let last = "";
  await expect
    .poll(
      async () => {
        const current = await canvas.getAttribute("data-camera-position");
        const settled = current !== null && current === last;
        last = current ?? "";
        return settled;
      },
      { intervals: [150, 200, 300] },
    )
    .toBe(true);
  return last;
}

async function rotate(page: Page, canvas: Locator, touch: boolean) {
  const box = await canvas.boundingBox();
  if (!box) throw new Error("Universe canvas missing");
  const x = Math.round(box.x + box.width * 0.53);
  const y = Math.round(box.y + box.height * 0.6);
  const travel = Math.min(110, box.width * 0.2);
  const depth = Math.min(110, box.height * 0.16);
  if (!touch) {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + travel, y - depth, { steps: 12 });
    await page.mouse.up();
    return;
  }
  const session = await page.context().newCDPSession(page);
  try {
    await session.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x, y }],
    });
    for (let step = 1; step <= 12; step++) {
      await session.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [
          { x: x + (travel * step) / 12, y: y - (depth * step) / 12 },
        ],
      });
    }
    await session.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
  } finally {
    await session.detach();
  }
}

async function labelGeometry(stage: Locator) {
  return stage.evaluate((element) => {
    const stageBox = element.getBoundingClientRect();
    const visible = (item: Element) => {
      const bounds = item.getBoundingClientRect();
      return (
        bounds.width > 0 &&
        bounds.height > 0 &&
        getComputedStyle(item).display !== "none" &&
        getComputedStyle(item).visibility === "visible"
      );
    };
    const labels = Array.from(
      element.querySelectorAll(
        ".explore-universe .explore-cluster, .explore-universe .explore-node-label, .explore-universe .explore-hover-card",
      ),
    ).filter(visible);
    const chrome = Array.from(
      document.querySelectorAll(
        ".explore-intro, .explore-list-toggle, .explore-tools, .explore-preview, .explore-context, .app-header, .mobile-nav",
      ),
    ).filter(visible);
    const overlaps = (a: DOMRect, b: DOMRect) =>
      Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
      Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
    const problems: string[] = [];
    labels.forEach((label, index) => {
      const box = label.getBoundingClientRect();
      const name = label.textContent?.trim() ?? "";
      if (
        box.left < Math.max(stageBox.left, 0) - 1 ||
        box.top < Math.max(stageBox.top, 0) - 1 ||
        box.right > Math.min(stageBox.right, innerWidth) + 1 ||
        box.bottom > Math.min(stageBox.bottom, innerHeight) + 1
      )
        problems.push(`${name} escapes the visible stage`);
      for (const item of chrome) {
        if (overlaps(box, item.getBoundingClientRect()))
          problems.push(`${name} overlaps ${item.className}`);
      }
      for (const other of labels.slice(index + 1)) {
        if (overlaps(box, other.getBoundingClientRect()))
          problems.push(`${name} overlaps ${other.textContent?.trim()}`);
      }
    });
    return { visibleLabels: labels.length, problems };
  });
}

test("renders a connected 108-note Universe with exact persisted evidence", async ({
  page,
  isMobile,
}, info) => {
  test.setTimeout(120000);
  const fixture = await seedDenseUniverse();
  const session = await page.request.get("/api/session");
  expect(await session.json()).toMatchObject({ id: denseUniverseOwner });
  const projection = await page.request.get("/api/graph?scope=universe");
  expect(projection.ok(), await projection.text()).toBe(true);
  const graph = (await projection.json()) as GraphResponse;
  expect(graph.scope).toBe("universe");
  expect(graph.nodes).toHaveLength(108);
  expect(graph.clusters).toHaveLength(9);
  expect(graph.edges).toHaveLength(170);
  expect(graph.bounds.truncated).toBe(false);
  expect(graph.edges.map(({ id }) => id).sort()).toEqual(
    fixture.persistedEdgeIds,
  );

  const sources = new Map(
    fixture.sources.map((source) => [source.memoryId, source]),
  );
  const noteLengths = graph.nodes.map((node) => {
    const source = sources.get(node.id)!;
    expect(node.noteCharacters).toBe(Array.from(source.quote).length);
    return node.noteCharacters;
  });
  expect(new Set(noteLengths).size).toBeGreaterThan(1);
  const neighbors = new Map(
    graph.nodes.map(({ id }) => [id, new Set<string>()]),
  );
  for (const edge of graph.edges) {
    expect(edge.grounded).toBe(true);
    expect(edge.type).toBe("shared_project");
    expect(edge.evidence).toHaveLength(2);
    expect(edge.evidence.map((passage) => passage.memoryId)).toEqual([
      edge.fromMemoryId,
      edge.toMemoryId,
    ]);
    for (const passage of edge.evidence) {
      const source = sources.get(passage.memoryId)!;
      expect(passage).toMatchObject({
        captureId: source.captureId,
        quote: source.quote,
        noteVersion: 0,
        spanStart: 0,
        spanEnd: Array.from(source.quote).length,
      });
    }
    neighbors.get(edge.fromMemoryId)!.add(edge.toMemoryId);
    neighbors.get(edge.toMemoryId)!.add(edge.fromMemoryId);
  }
  const connected = new Set([graph.nodes[0].id]);
  for (const id of connected)
    for (const neighbor of neighbors.get(id)!) connected.add(neighbor);
  expect(connected.size).toBe(graph.nodes.length);
  expect([...neighbors.values()].filter((list) => !list.size)).toEqual([]);

  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await page
    .getByRole("navigation", {
      name: isMobile ? "Mobile navigation" : "Main navigation",
      exact: true,
    })
    .getByRole("button", { name: "Explore", exact: true })
    .click();
  const explore = page.getByRole("region", { name: "Explore your memories" });
  const canvas = explore.locator("canvas");
  await expect(canvas).toBeVisible({ timeout: 20000 });
  await expect(explore).toHaveAttribute("aria-busy", "false");
  await expect(canvas).toHaveAttribute("data-note-spheres", "108");
  await expect(canvas).toHaveAttribute("data-note-links", "170");
  await expect
    .poll(async () =>
      canvas.evaluate((element: HTMLCanvasElement) => {
        const gl = element.getContext("webgl2");
        return Boolean(gl && !gl.isContextLost());
      }),
    )
    .toBe(true);

  const poses: Record<string, string> = {};
  const labels: Record<string, Awaited<ReturnType<typeof labelGeometry>>> = {};
  const shot = async (name: string) => {
    await page.evaluate(() => document.fonts.ready);
    poses[name] = await settledPose(canvas);
    if (name !== "05-connected-notes") {
      await expect
        .poll(async () => {
          labels[name] = await labelGeometry(explore.locator(".explore-stage"));
          return labels[name].problems;
        })
        .toEqual([]);
      expect(labels[name].visibleLabels).toBeGreaterThan(0);
    }
    await page.screenshot({
      path: info.outputPath(`${name}.png`),
      animations: "disabled",
    });
  };
  await shot("01-overhead");
  await rotate(page, canvas, Boolean(isMobile));
  await shot("02-rotated");
  expect(poses["02-rotated"]).not.toBe(poses["01-overhead"]);

  await explore.getByRole("button", { name: /List view/ }).click();
  await explore
    .getByRole("navigation", { name: "Memory clusters" })
    .getByRole("button", { name: "Projects", exact: true })
    .click();
  await explore.getByRole("button", { name: "3D view", exact: true }).click();
  await shot("03-riverside-cluster");
  expect(poses["03-riverside-cluster"]).not.toBe(poses["02-rotated"]);

  await explore.getByRole("button", { name: /List view/ }).click();
  await explore
    .locator(".explore-access-list")
    .getByRole("button", {
      name: /^Riverside utility timeline/,
    })
    .click();
  const reader = explore.getByRole("complementary", { name: "Reading panel" });
  await expect(
    reader.getByRole("heading", {
      name: "Riverside utility timeline",
      exact: true,
    }),
  ).toBeVisible();
  await expect(reader.locator(".explore-original-text").first()).toContainText(
    fixture.sources[0].quote,
  );
  const related = reader
    .getByRole("region", { name: "Connected notes" })
    .getByRole("button", { name: /Riverside site visit/ });
  await expect(related).toBeVisible();
  await explore.getByRole("button", { name: "3D view", exact: true }).click();
  await shot("04-reader");
  if (isMobile) {
    await related.scrollIntoViewIfNeeded();
    await shot("05-connected-notes");
  }
  await related.click();
  await expect(
    reader.getByRole("heading", { name: "Riverside site visit", exact: true }),
  ).toBeVisible();
  await explore
    .getByRole("button", { name: "Back to previous view", exact: true })
    .click();
  await expect(
    reader.getByRole("heading", {
      name: "Riverside utility timeline",
      exact: true,
    }),
  ).toBeVisible();
  expect(await settledPose(canvas)).toBe(poses["04-reader"]);
  expect(errors).toEqual([]);
  await writeFile(
    info.outputPath("projection.json"),
    JSON.stringify(
      {
        fixture:
          "Synthetic immutable source text and exact source-hashed memories. Production publisher establishes and persists every relationship.",
        viewport: page.viewportSize(),
        input: isMobile ? "emulated touch" : "mouse",
        reducedMotion: await page.evaluate(
          () => matchMedia("(prefers-reduced-motion: reduce)").matches,
        ),
        projectedNotes: graph.nodes.length,
        memoryKinds: graph.clusters.length,
        projectedEdges: graph.edges.length,
        persistenceMatch: true,
        edgesWithExactPassagesAtBothEndpoints: graph.edges.length,
        connectedComponentSizes: [connected.size],
        truncated: graph.bounds.truncated,
        poses,
        labels,
      },
      null,
      2,
    ) + "\n",
  );
});
