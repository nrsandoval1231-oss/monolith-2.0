import { test, expect } from "@playwright/test";
const originals = [
  "We originally planned Monolith as a productivity dashboard.",
  "We changed direction. Monolith should focus on personal memory and continuity instead.",
  "We decided to keep the interface simple and capture-first.",
];

test("real persisted processing, evidence recall, owner review and deletion", async ({
  page,
}, info) => {
  await page.goto("/");
  await expect(
    page.getByText("Deterministic fixture mode", { exact: true }),
  ).toBeVisible();
  const identity = await (await page.request.get("/api/session")).json();
  expect(identity.id).toBe("intelligence-fixture");
  const previous = await (await page.request.get("/api/captures")).json();
  for (const capture of previous.captures.filter(
    (c: { originalText: string }) => originals.includes(c.originalText),
  ))
    await page.request.delete("/api/captures/" + capture.id, {
      headers: { Origin: "http://localhost:5273" },
    });
  const captures: Array<{ id: string }> = [];
  try {
    for (let i = 0; i < originals.length; i++) {
      const response = await page.request.post("/api/captures", {
        headers: { Origin: "http://localhost:5273" },
        data: {
          originalText: originals[i],
          capturedAt: `2026-11-0${i + 1}T12:00:00.000Z`,
          idempotencyKey: crypto.randomUUID(),
        },
      });
      expect(response.status()).toBe(201);
      captures.push((await response.json()).capture);
    }
    for (const capture of captures) {
      await expect
        .poll(
          async () => {
            const result = await (
              await page.request.get(
                "/api/captures/" + capture.id + "/intelligence",
              )
            ).json();
            return result.jobs.some(
              (j: { status: string }) => j.status === "completed",
            );
          },
          { timeout: 30000 },
        )
        .toBe(true);
    }
    await page
      .getByLabel("Ask Monolith")
      .fill("What did we decide Monolith should become, and why?");
    await page
      .getByRole("button", { name: "Recall your memories", exact: true })
      .click();
    await expect(page.getByTestId("recall-answer")).toContainText(
      "personal memory",
    );
    await expect(page.getByTestId("recall-answer")).toContainText(
      "capture-first",
    );
    await expect(page.getByTestId("recall-answer")).toContainText(
      /not|missing|insufficient|recorded/i,
    );
    await page.screenshot({
      path: `tests/evidence/intelligence/${info.project.name}-recall.png`,
      fullPage: true,
    });
    await page
      .getByRole("button", { name: "Inspect source 1", exact: true })
      .click();
    await expect(page.getByTestId("original-text")).toBeVisible();
    await expect(
      page.getByRole("heading", {
        name: "Extracted interpretations",
        exact: true,
      }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Close", exact: true }).click();
    await page.goto("/#capture/" + captures[1].id);
    const interpretation = page.getByTestId("extracted-memory").first();
    await expect(interpretation).toBeVisible();
    await expect(interpretation).toContainText("Unreviewed");
    await interpretation
      .getByRole("button", { name: "Accept interpretation", exact: true })
      .click();
    await expect(interpretation).toContainText("Reviewed by you");
    await interpretation.scrollIntoViewIfNeeded();
    await page.screenshot({
      path: `tests/evidence/intelligence/${info.project.name}-evidence.png`,
      fullPage: true,
    });
    await page
      .getByRole("button", { name: "Delete thought", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Delete permanently", exact: true })
      .click();
    await expect(
      page
        .getByRole("status")
        .filter({ hasText: "Thought deleted from active storage" }),
    ).toBeVisible();
    const after = await page.request.post("/api/recall", {
      headers: { Origin: "http://localhost:5273" },
      data: { question: "What did we decide Monolith should become, and why?" },
    });
    expect(after.status()).toBe(200);
    const recalled = await after.json();
    expect(
      recalled.evidence.map((e: { captureId: string }) => e.captureId),
    ).not.toContain(captures[1].id);
    expect(JSON.stringify(recalled)).not.toContain(originals[1]);
    expect(
      (
        await page.request.post(
          "/api/captures/" + captures[1].id + "/reprocess",
          {
            headers: { Origin: "http://localhost:5273" },
            data: { idempotencyKey: crypto.randomUUID() },
          },
        )
      ).status(),
    ).toBe(404);
  } finally {
    for (const capture of captures)
      await page.request.delete("/api/captures/" + capture.id, {
        headers: { Origin: "http://localhost:5273" },
      });
  }
});

test("a saved correction refreshes current intelligence and invalidates open recall", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await expect(
    page.getByText("Deterministic fixture mode", { exact: true }),
  ).toBeVisible();
  const response = await page.request.post("/api/captures", {
    headers: { Origin: "http://localhost:5273" },
    data: {
      originalText: originals[0],
      capturedAt: new Date().toISOString(),
      idempotencyKey: crypto.randomUUID(),
    },
  });
  expect(response.status()).toBe(201);
  const { capture } = await response.json();
  const other = await context.newPage();
  try {
    await expect
      .poll(
        async () => {
          const detail = await (
            await page.request.get(
              "/api/captures/" + capture.id + "/intelligence",
            )
          ).json();
          return detail.current.length;
        },
        { timeout: 30000 },
      )
      .toBe(1);
    await page.goto("/#capture/" + capture.id);
    await expect(page.getByTestId("extracted-memory")).toContainText(
      originals[0],
    );
    await other.goto("/");
    await other.getByLabel("Ask Monolith").fill("What changed about Monolith?");
    await other
      .getByRole("button", { name: "Recall your memories", exact: true })
      .click();
    await expect(other.getByTestId("recall-answer")).toContainText(
      originals[0],
    );
    await page.getByLabel("Your interpretation").fill(originals[1]);
    await page
      .getByRole("button", { name: "Save interpretation", exact: true })
      .click();
    await expect(
      page.getByText("Interpretation saved.", { exact: true }),
    ).toBeVisible();
    await expect(page.getByTestId("extracted-memory")).toContainText(
      originals[1],
      { timeout: 15000 },
    );
    await expect(other.getByTestId("recall-answer")).toHaveCount(0);
    await expect(
      other.getByText(
        "Your memories changed. Ask again for current evidence.",
        { exact: true },
      ),
    ).toBeVisible();
  } finally {
    await other.close();
    await page.request.delete("/api/captures/" + capture.id, {
      headers: { Origin: "http://localhost:5273" },
    });
  }
});

test("review conflicts refresh versions while network and quota retries keep their key", async ({
  page,
}) => {
  // Exercise local notices without a cross-tab self-notification remount masking
  // stale state. The app already supports browsers where BroadcastChannel fails.
  await page.addInitScript(() => {
    Object.defineProperty(window, "BroadcastChannel", {
      value: class {
        constructor() {
          throw new Error("Broadcast unavailable in this fixture");
        }
      },
    });
  });
  await page.goto("/");
  const created = await page.request.post("/api/captures", {
    headers: { Origin: "http://localhost:5273" },
    data: {
      originalText: originals[0],
      capturedAt: new Date().toISOString(),
      idempotencyKey: crypto.randomUUID(),
    },
  });
  expect(created.status()).toBe(201);
  const { capture } = await created.json();
  let releaseDetail = () => {};
  try {
    let memoryId = "";
    await expect
      .poll(
        async () => {
          const detail = await (
            await page.request.get(`/api/captures/${capture.id}/intelligence`)
          ).json();
          memoryId = detail.current[0]?.id ?? "";
          return memoryId;
        },
        { timeout: 30000 },
      )
      .not.toBe("");
    await page.goto(`/#capture/${capture.id}`);
    const panel = page.getByTestId("extracted-memory");
    await expect(panel).toContainText("Unreviewed");
    const intelligence = page.locator(".source-intelligence");
    const history = intelligence.getByText(/^Your review #/);
    // Delay every refreshed detail response so a server-side version poll cannot
    // accidentally stand in for evidence that React has rendered the new version.
    const detailGate = new Promise<void>((resolve) => {
      releaseDetail = resolve;
    });
    let detailRequests = 0;
    await page.route(
      `**/api/captures/${capture.id}/intelligence`,
      async (route) => {
        const response = await route.fetch();
        if (++detailRequests === 1) await detailGate;
        else await new Promise((resolve) => setTimeout(resolve, 600));
        await route.fulfill({ response });
      },
    );
    // Another request commits after this panel loaded version zero.
    expect(
      (
        await page.request.post(`/api/memories/${memoryId}/review`, {
          headers: { Origin: "http://localhost:5273" },
          data: {
            decision: "active",
            expectedVersion: 0,
            idempotencyKey: crypto.randomUUID(),
          },
        })
      ).status(),
    ).toBe(201);
    await panel
      .getByRole("button", { name: "Mark superseded", exact: true })
      .click();
    await expect(
      page.getByRole("status").filter({ hasText: /review|changed/i }),
    ).toBeVisible();
    // The refresh is still blocked: the conflict must be announced exactly once.
    await expect(intelligence.getByRole("alert")).toHaveCount(0, {
      timeout: 1000,
    });
    await expect(history).toHaveCount(0);
    releaseDetail();
    await expect(
      history.filter({ hasText: "Your review #1: active" }),
    ).toHaveCount(1);
    await panel
      .getByRole("button", { name: "Mark superseded", exact: true })
      .click();
    await expect(panel.locator(".basic-label")).toHaveText(
      "decision · superseded",
    );
    await expect(
      history.filter({ hasText: "Your review #2: superseded" }),
    ).toHaveCount(1);
    const bodies: Array<{ idempotencyKey: string; expectedVersion: number }> =
      [];
    let call = 0;
    await page.route(`**/api/memories/${memoryId}/review`, async (route) => {
      bodies.push(route.request().postDataJSON());
      call++;
      if (call === 1)
        await route.fulfill({
          status: 429,
          contentType: "application/json",
          body: JSON.stringify({ error: { message: "Please retry later." } }),
        });
      else if (call === 2) {
        const response = await route.fetch();
        expect(response.status()).toBe(201);
        await route.abort("failed");
      } else await route.continue();
    });
    await panel
      .getByRole("button", { name: "Mark current", exact: true })
      .click();
    await expect(page.getByRole("alert")).toContainText("Please retry later.");
    await expect(intelligence.getByRole("status")).toHaveCount(0);
    await panel
      .getByRole("button", { name: "Mark current", exact: true })
      .click();
    await expect(page.getByRole("alert")).toContainText("Could not confirm");
    await expect(intelligence.getByRole("status")).toHaveCount(0);
    await panel
      .getByRole("button", { name: "Mark current", exact: true })
      .click();
    await expect(panel.locator(".basic-label")).toHaveText(
      "decision · current",
    );
    await expect(
      history.filter({ hasText: "Your review #3: active" }),
    ).toHaveCount(1);
    expect(bodies).toHaveLength(3);
    expect(bodies[0].expectedVersion).toBe(2);
    expect(bodies[1]).toEqual(bodies[0]);
    expect(bodies[2]).toEqual(bodies[0]);
    expect(
      (
        await (
          await page.request.get(`/api/captures/${capture.id}/intelligence`)
        ).json()
      ).current[0].reviewVersion,
    ).toBe(3);
    const reprocessBodies: unknown[] = [];
    await page.route(
      `**/api/captures/${capture.id}/reprocess`,
      async (route) => {
        reprocessBodies.push(route.request().postDataJSON());
        await route.fulfill({
          status: 429,
          contentType: "application/json",
          body: JSON.stringify({
            error: { message: "Processing budget reached." },
          }),
        });
      },
    );
    for (let retry = 0; retry < 2; retry++) {
      await intelligence
        .getByRole("button", { name: "Process again", exact: true })
        .click();
      await expect(intelligence.getByRole("alert")).toHaveText(
        "Processing budget reached.",
      );
      await expect(intelligence.getByRole("status")).toHaveCount(0);
    }
    expect(reprocessBodies).toHaveLength(2);
    expect(reprocessBodies[1]).toEqual(reprocessBodies[0]);
  } finally {
    releaseDetail();
    await page.unrouteAll({ behavior: "wait" });
    await page.request.delete(`/api/captures/${capture.id}`, {
      headers: { Origin: "http://localhost:5273" },
    });
  }
});

test("a saved review keeps its confirmation and does not remount the panel from its own broadcast", async ({
  page,
}) => {
  await page.goto("/");
  const created = await page.request.post("/api/captures", {
    headers: { Origin: "http://localhost:5273" },
    data: {
      originalText: originals[2],
      capturedAt: new Date().toISOString(),
      idempotencyKey: crypto.randomUUID(),
    },
  });
  expect(created.status()).toBe(201);
  const { capture } = await created.json();
  try {
    await expect
      .poll(
        async () =>
          (
            await (
              await page.request.get(`/api/captures/${capture.id}/intelligence`)
            ).json()
          ).current.length,
        { timeout: 30000 },
      )
      .toBe(1);
    await page.goto(`/#capture/${capture.id}`);
    const panel = page.getByTestId("extracted-memory");
    await expect(panel).toContainText("Unreviewed");
    // Let the initial load settle, then count only what the review itself causes.
    await page.waitForTimeout(500);
    let detailReads = 0;
    page.on("request", (request) => {
      if (
        request.method() === "GET" &&
        request.url().endsWith(`/api/captures/${capture.id}/intelligence`)
      )
        detailReads++;
    });
    await panel
      .getByRole("button", { name: "Accept interpretation", exact: true })
      .click();
    const saved = page
      .getByRole("status")
      .filter({ hasText: "Your interpretation review was saved." });
    await expect(saved).toBeVisible();
    await expect(panel).toContainText("Reviewed by you");
    // A self-delivered broadcast used to remount the panel shortly afterwards,
    // dropping this confirmation and fetching the detail a second time.
    await page.waitForTimeout(1500);
    await expect(saved).toBeVisible();
    expect(detailReads).toBe(1);
  } finally {
    await page.request.delete(`/api/captures/${capture.id}`, {
      headers: { Origin: "http://localhost:5273" },
    });
  }
});
