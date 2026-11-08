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
