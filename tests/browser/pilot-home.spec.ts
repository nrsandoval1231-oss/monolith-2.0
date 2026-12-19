import { expect, test, type Page } from "@playwright/test";
import type { GraphResponse } from "@monolith/contracts";

const original = "Synthetic pilot home source.";
const capture = {
  id: "pilot-home-source",
  source: "web",
  originalText: original,
  capturedAt: "2026-11-08T00:00:00.000Z",
  createdAt: "2026-11-08T00:00:00.000Z",
};
async function mock(page: Page, delayRecent = false) {
  let release = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    let body: unknown = {};
    if (path === "/api/session") body = { id: "pilot-home-synthetic" };
    else if (path === "/api/intelligence/status") body = { mode: "fixture" };
    else if (path === "/api/captures") {
      if (delayRecent) await gate;
      body = {
        captures: [capture],
        nextCursor: null,
        retrieval: "basic-keyword",
      };
    } else if (path.endsWith("/corrections"))
      body = { corrections: [], nextVersion: null };
    else if (path.endsWith("/intelligence"))
      body = {
        current: [],
        history: [],
        reviews: [],
        relationships: [],
        jobs: [],
      };
    else if (path === "/api/captures/" + capture.id) body = { capture };
    await route.fulfill({ json: body });
  });
  return release;
}

test("Recent notes reports loading before its first response", async ({
  page,
}) => {
  const release = await mock(page, true);
  await page.goto("/");
  try {
    await expect(
      page.getByText("Loading recent notes…", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText(/Your world begins with a thought/),
    ).toHaveCount(0);
  } finally {
    release();
  }
  await expect(
    page.getByRole("button", { name: /Synthetic pilot home source/ }),
  ).toBeVisible();
});

test("source processing preserves its local completion notice", async ({
  page,
}) => {
  await mock(page);
  await page.goto("/#capture/" + capture.id);
  await page
    .getByRole("button", { name: "Process this thought", exact: true })
    .click();
  await expect(
    page.getByText("Processing queued. Your original stays unchanged.", {
      exact: true,
    }),
  ).toBeVisible();
});

test("interpretation review keeps its notice and source evidence focus", async ({
  page,
}) => {
  await mock(page);
  await page.route(
    "**/api/captures/pilot-home-source/intelligence",
    async (route) => {
      await route.fulfill({
        json: {
          current: [
            {
              id: "pilot-review",
              kind: "claim",
              temporalState: "active",
              text: original,
              quote: original,
              reviewState: "unreviewed",
              reviewVersion: 0,
              attribution: "owner",
              sourceKind: "capture",
              spanStart: 0,
              spanEnd: original.length,
              extractedAt: capture.createdAt,
              processingVersion: "synthetic-pilot",
            },
          ],
          history: [],
          reviews: [],
          relationships: [],
          jobs: [],
        },
      });
    },
  );
  let release = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/memories/pilot-review/review", async (route) => {
    await gate;
    await route.fulfill({ json: {} });
  });
  await page.goto("/#capture/" + capture.id);
  const action = page.getByRole("button", {
    name: "Mark current",
    exact: true,
  });
  await action.click();
  const evidence = page.getByText("Source evidence", { exact: true });
  await evidence.focus();
  release();
  await expect(
    page.getByText("Your interpretation review was saved.", { exact: true }),
  ).toBeVisible();
  await expect(evidence).toBeFocused();
});

test("dirty navigation asks once and cancellation keeps the detail and page", async ({
  page,
}) => {
  await mock(page);
  await page.goto("/#capture/" + capture.id);
  await page
    .getByLabel("Your interpretation", { exact: true })
    .fill("Synthetic unsaved context");
  let prompts = 0;
  page.on("dialog", async (dialog) => {
    prompts++;
    await dialog.dismiss();
  });
  // The modal makes background navigation inert to users; exercise the shared navigation handler directly.
  await page
    .locator("header nav button")
    .filter({ hasText: "Remember" })
    .evaluate((node: HTMLElement) => node.click());
  await expect(page.getByRole("dialog")).toBeVisible();
  expect(prompts).toBe(1);
  page.removeAllListeners("dialog");
  page.on("dialog", async (dialog) => {
    prompts++;
    await dialog.accept();
  });
  await page
    .locator("header nav button")
    .filter({ hasText: "Remember" })
    .evaluate((node: HTMLElement) => node.click());
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(prompts).toBe(2);
});

for (const event of ["source_changed", "deletion"] as const) {
  test(`related source ${event} refreshes the selected detail intelligence`, async ({
    page,
  }) => {
    await mock(page);
    let reads = 0;
    await page.route(
      "**/api/captures/pilot-home-source/intelligence",
      async (route) => {
        reads++;
        await route.fulfill({
          json: {
            current: [],
            history: [],
            reviews: [],
            relationships: [],
            jobs: [],
          },
        });
      },
    );
    await page.goto("/#capture/" + capture.id);
    await expect(
      page.getByRole("button", { name: "Process this thought", exact: true }),
    ).toBeVisible();
    const before = reads;
    await page.evaluate((kind) => {
      const channel = new BroadcastChannel(
        "monolith:lifecycle:pilot-home-synthetic",
      );
      channel.postMessage(
        kind === "source_changed"
          ? {
              type: "source_changed",
              captureId: "other-related-source",
              sender: "synthetic-other-tab",
            }
          : {
              activeDataDeleted: true,
              captureId: "other-related-source",
              submissionKey: "synthetic-other-submission",
              objectCleanup: "not_required",
            },
      );
      channel.close();
    }, event);
    await expect.poll(() => reads).toBeGreaterThan(before);
    await expect(page.getByTestId("original-text")).toHaveText(original);
  });
}

test("the multiline editor comes before Recents at either breakpoint and keeps its node on resize", async ({
  page,
}, info) => {
  await mock(page);
  await page.route("**/api/captures", (route) =>
    route.request().method() === "POST"
      ? route.fulfill({ status: 503, json: {} })
      : route.fallback(),
  );
  await page.goto("/");
  const home = page.getByLabel("Note text", { exact: true });
  await expect(home).toBeInViewport();
  const all = page.getByRole("button", { name: "All notes", exact: true });
  await all.focus();
  await page.keyboard.press("Tab");
  await expect(home).toBeFocused();
  const text = Array.from(
    { length: 20 },
    (_, index) => `  Synthetic line ${index + 1}  `,
  ).join("\n");
  await home.fill(text);
  await home.evaluate((element) =>
    element.setAttribute("data-original-node", "preserved"),
  );
  await expect
    .poll(() =>
      home.evaluate((element) => element.scrollHeight > element.clientHeight),
    )
    .toBe(true);
  await home.press("ControlOrMeta+End");
  await expect
    .poll(() => home.evaluate((element) => element.scrollTop))
    .toBeGreaterThan(0);
  await page.setViewportSize({
    width: info.project.name === "mobile" ? 1000 : 390,
    height: 850,
  });
  await expect(home).toHaveAttribute("data-original-node", "preserved");
  await expect(home).toHaveValue(text);
  const writing = await home.boundingBox();
  const recent = await page
    .getByRole("region", { name: "Recent notes" })
    .boundingBox();
  expect(writing!.y + writing!.height).toBeLessThan(recent!.y);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});
test("initial session failure keeps Home recovery available and retry restores navigation", async ({
  page,
}, info) => {
  await mock(page);
  let unavailable = true;
  await page.route("**/api/session", async (route) => {
    await route.fulfill(
      unavailable
        ? {
            status: 503,
            json: { error: { message: "Synthetic session unavailable" } },
          }
        : { json: { id: "pilot-home-synthetic" } },
    );
  });
  await page.route("**/api/graph?*", async (route) => {
    await route.fulfill({
      json: {
        mode: "disabled",
        nodes: [],
        captures: [],
        edges: [],
        clusters: [],
        bounds: { nodeLimit: 120, edgeLimit: 200, truncated: false },
      } satisfies GraphResponse,
    });
  });
  await page.goto("/");
  const retry = page.getByRole("button", { name: "Try again", exact: true });
  await expect(retry).toBeVisible();
  for (const selector of [".desktop-nav", ".mobile-nav"]) {
    const nav = page.locator(selector);
    await expect(
      nav.getByRole("button", {
        name: /Home$/,
        exact: true,
        includeHidden: true,
      }),
    ).toBeEnabled();
    for (const name of ["Remember", "Explore"]) {
      const destination = nav.getByRole("button", {
        name: new RegExp(name + "$"),
        includeHidden: true,
      });
      await expect(destination).toBeDisabled();
      await destination.evaluate((button: HTMLButtonElement) => button.click());
      await expect(retry).toBeVisible();
      await expect(page.locator(".app-main")).toHaveClass(/page-home/);
    }
  }
  unavailable = false;
  await retry.click();
  await expect(page.getByLabel("Note text", { exact: true })).toBeVisible();
  for (const selector of [".desktop-nav", ".mobile-nav"])
    for (const name of ["Remember", "Explore"])
      await expect(
        page.locator(selector).getByRole("button", {
          name: new RegExp(name + "$"),
          includeHidden: true,
        }),
      ).toBeEnabled();
  const active = page.getByRole("navigation", {
    name:
      info.project.name === "mobile" ? "Mobile navigation" : "Main navigation",
    exact: true,
  });
  await active.getByRole("button", { name: "Remember", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Remember", exact: true }),
  ).toBeVisible();
  await active.getByRole("button", { name: "Explore", exact: true }).click();
  await expect(
    page.getByRole("region", { name: "Explore your memories", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", {
      name: "No notes to explore yet",
      exact: true,
    }),
  ).toBeVisible();
});
