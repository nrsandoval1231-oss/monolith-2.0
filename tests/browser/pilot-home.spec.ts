import { expect, test, type Page } from "@playwright/test";

const original = "Synthetic pilot home source.";
const capture = {
  id: "pilot-home-source",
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

test("multiline Write draft survives Home editing and frozen reload retry exactly", async ({
  page,
}) => {
  await mock(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Write", exact: true }).click();
  const text = "Synthetic pilot multiline\n  second line  \nthird line";
  await page.getByLabel("Your thought", { exact: true }).fill(text);
  await page.getByRole("button", { name: "Close", exact: true }).click();
  const home = page.getByLabel("Capture a thought", { exact: true });
  await expect(home).toHaveValue(text);
  await home.press("End");
  await home.press("!");
  const edited = await home.inputValue();
  expect(edited).toContain("\n  second line  \n");
  const payloads: unknown[] = [];
  await page.route("**/api/captures", async (route) => {
    payloads.push(route.request().postDataJSON());
    await route.fulfill({
      status: 503,
      json: { error: { message: "Synthetic ambiguous save" } },
    });
  });
  await page.getByRole("button", { name: "Save capture", exact: true }).click();
  await expect(home).toHaveAttribute("readonly", "");
  await page.reload();
  await expect(home).toHaveValue(edited);
  await page.getByRole("button", { name: "Save capture", exact: true }).click();
  await expect.poll(() => payloads.length).toBe(2);
  expect(payloads[1]).toEqual(payloads[0]);
  expect(payloads[0]).toMatchObject({ originalText: edited });
});

test("Recent Memories reports loading before its first response", async ({
  page,
}) => {
  const release = await mock(page, true);
  await page.goto("/");
  try {
    await expect(
      page.getByText("Loading recent memories…", { exact: true }),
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

test("focused Home draft exposes multiple lines and keeps long originals on blur and reload", async ({
  page,
}) => {
  await mock(page);
  await page.goto("/");
  const home = page.getByLabel("Capture a thought", { exact: true });
  const text = Array.from(
    { length: 12 },
    (_, index) => `  Synthetic original line ${index + 1}  `,
  ).join("\n");
  await home.fill(text);
  const expanded = await home.evaluate((element: HTMLTextAreaElement) => ({
    lines:
      element.clientHeight / parseFloat(getComputedStyle(element).lineHeight),
    scrollable: element.scrollHeight > element.clientHeight,
    overflow: getComputedStyle(element).overflowY,
  }));
  expect(expanded.lines).toBeGreaterThanOrEqual(3);
  expect(expanded.lines).toBeLessThanOrEqual(5);
  expect(expanded.scrollable).toBe(true);
  expect(expanded.overflow).toBe("auto");
  await home.press("ControlOrMeta+End");
  await expect
    .poll(() => home.evaluate((element) => element.scrollTop))
    .toBeGreaterThan(0);
  await page
    .getByRole("heading", { name: "Recent Memories", exact: true })
    .click();
  await expect(home).toHaveValue(text);
  const compact = await home.evaluate(
    (element) =>
      element.clientHeight / parseFloat(getComputedStyle(element).lineHeight),
  );
  expect(compact).toBeLessThan(2);
  await page.reload();
  await expect(home).toHaveValue(text);
  await home.focus();
  expect(
    await home.evaluate(
      (element) =>
        element.clientHeight / parseFloat(getComputedStyle(element).lineHeight),
    ),
  ).toBeGreaterThanOrEqual(3);
  await expect(home).toHaveValue(text);
});

test("Home visual hierarchy matches the desktop and mobile capture order", async ({
  page,
}, info) => {
  await mock(page);
  await page.goto("/");
  const home = page.getByLabel("Capture a thought", { exact: true });
  await expect(home).toBeVisible();
  const positions = await page.evaluate(() => {
    const box = (selector: string) => {
      const rect = document.querySelector(selector)!.getBoundingClientRect();
      return {
        top: rect.top,
        bottom: rect.bottom,
        width: rect.width,
        height: rect.height,
      };
    };
    return {
      actions: box(".capture-actions"),
      speak: box(".capture-speak"),
      capture: box(".capture-see"),
      write: box(".capture-write"),
      draft: box(".home-composer"),
      recall: box(".home-recall"),
      overflow: document.documentElement.scrollWidth > innerWidth,
    };
  });
  if (info.project.name === "mobile") {
    expect(positions.actions.bottom).toBeLessThanOrEqual(positions.draft.top);
    expect(positions.speak.height).toBeGreaterThan(positions.capture.height);
    expect(positions.speak.height).toBeGreaterThan(positions.write.height);
  } else {
    expect(positions.draft.bottom).toBeLessThanOrEqual(positions.actions.top);
  }
  expect(positions.draft.bottom).toBeLessThanOrEqual(positions.recall.top);
  expect(positions.overflow).toBe(false);
  await expect(page.locator(".hero-brand .brand-mark")).toBeVisible();
  if (info.project.name === "mobile")
    await expect(page.locator(".app-header .wordmark")).toBeHidden();
  else await expect(page.locator(".app-header .wordmark")).toBeVisible();
  for (const name of ["Capture", "Speak", "Write", "Add File"])
    await expect(page.getByRole("button", { name, exact: true })).toBeVisible();
});

for (const draftState of ["focused", "compact recovered"] as const) {
  test(`multiline Home ${draftState} save keeps its pointer target stable and submits exact text`, async ({
    page,
  }) => {
    await mock(page);
    let submitted: { originalText: string } | undefined;
    await page.route("**/api/captures", async (route) => {
      if (route.request().method() !== "POST") return route.fallback();
      submitted = route.request().postDataJSON();
      await route.fulfill({ status: 201, json: { capture } });
    });
    await page.goto("/");
    const text = "  Synthetic pointer save\nsecond original line\nlast line  ";
    const home = page.getByLabel("Capture a thought", { exact: true });
    await home.fill(text);
    if (draftState === "compact recovered") {
      await page.reload();
      await expect(home).toHaveValue(text);
    }
    const save = page.getByRole("button", {
      name: "Save capture",
      exact: true,
    });
    const before = await save.boundingBox();
    await page.mouse.move(
      before!.x + before!.width / 2,
      before!.y + before!.height / 2,
    );
    await page.mouse.down();
    const during = await save.boundingBox();
    expect(during).toEqual(before);
    await page.mouse.up();
    await expect.poll(() => submitted?.originalText).toBe(text);
    await expect(page.getByRole("status")).toContainText("Thought saved");
  });
}

test("Home keyboard order matches responsive capture order and resizing preserves its draft node", async ({
  page,
}, info) => {
  await mock(page);
  await page.goto("/");
  const home = page.getByLabel("Capture a thought", { exact: true });
  await expect(home).toBeVisible();
  const saved = page.getByRole("button", {
    name: "Saved thoughts",
    exact: true,
  });
  await saved.focus();
  if (info.project.name === "mobile") {
    for (const name of ["Capture", "Speak", "Write", "Add File"]) {
      await page.keyboard.press("Tab");
      await expect(
        page.getByRole("button", { name, exact: true }),
      ).toBeFocused();
    }
  }
  await page.keyboard.press("Tab");
  await expect(home).toBeFocused();
  if (info.project.name !== "mobile") {
    // An empty draft's Save button is disabled, so Tab continues to the actions.
    for (const name of ["Speak", "Write", "Capture", "Add File"]) {
      await page.keyboard.press("Tab");
      await expect(
        page.getByRole("button", { name, exact: true }),
      ).toBeFocused();
    }
  }
  const text = "Synthetic resize\n  original spacing  ";
  await home.fill(text);
  await home.evaluate((element) =>
    element.setAttribute("data-original-node", "preserved"),
  );
  await page.setViewportSize({
    width: info.project.name === "mobile" ? 1000 : 390,
    height: 900,
  });
  await expect(home).toHaveValue(text);
  await expect(home).toHaveAttribute("data-original-node", "preserved");
  await expect
    .poll(() =>
      page
        .locator(".capture-actions")
        .evaluate((actions) =>
          Boolean(
            actions.compareDocumentPosition(
              document.querySelector(".home-composer")!,
            ) & Node.DOCUMENT_POSITION_FOLLOWING,
          ),
        ),
    )
    .toBe(info.project.name !== "mobile");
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
      },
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
  await expect(
    page.getByLabel("Capture a thought", { exact: true }),
  ).toBeVisible();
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
    page.getByRole("heading", { name: /What would you like to remember/ }),
  ).toBeVisible();
  await active.getByRole("button", { name: "Explore", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "The Living Mind", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", {
      name: "A world begins with a thought.",
      exact: true,
    }),
  ).toBeVisible();
});
