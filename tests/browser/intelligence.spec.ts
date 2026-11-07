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
