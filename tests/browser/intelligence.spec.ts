import { writeFile } from "node:fs/promises";
import { test, expect, type Locator, type Page } from "@playwright/test";
import type {
  CaptureIntelligence,
  ContextualRecall,
  GraphResponse,
  NoteOrganization,
  NoteRelationshipList,
  RejectedNoteRelationshipPage,
  RecallResponse,
} from "@monolith/contracts";
import { riversideSources } from "@monolith/memory/fixtures";
const originals = [
  "We originally planned Monolith as a productivity dashboard.",
  "We changed direction. Monolith should focus on personal memory and continuity instead.",
  "We decided to keep the interface simple and capture-first.",
];

test("Riverside organization is revision-scoped and owner choices survive editing", async ({
  page,
}, info) => {
  const headers = { Origin: "http://localhost:5273" };
  const captures: string[] = [];
  const noteEditor = page.getByRole("region", { name: "Note editor" });
  const editor = noteEditor.getByRole("textbox", { name: "Note text" });
  const panel = page.getByRole("region", { name: "Note organization" });
  const dialog = page.getByRole("dialog");
  const filter = dialog.getByRole("combobox", {
    name: "Collection",
    exact: true,
  });
  const close = dialog.getByRole("button", { name: "Close", exact: true });
  const allNotes = page.getByRole("button", { name: "All notes", exact: true });
  async function organization(id: string): Promise<NoteOrganization> {
    const response = await page.request.get(`/api/captures/${id}/organization`);
    expect(response.ok()).toBe(true);
    return (await response.json()).organization;
  }

  try {
    await page.goto("/");
    for (const [text, capturedAt] of [
      [riversideSources.call, "2026-03-03T12:00:00.000Z"],
      [riversideSources.update, "2026-03-18T12:00:00.000Z"],
      [riversideSources.garden, "2026-04-02T12:00:00.000Z"],
    ]) {
      await page.clock.setFixedTime(new Date(capturedAt));
      const saved = page.waitForResponse(
        (response) =>
          response.url().endsWith("/api/captures") &&
          response.request().method() === "POST" &&
          response.status() === 201,
      );
      await editor.fill(text);
      captures.push((await (await saved).json()).capture.id);
      await expect(noteEditor.getByRole("status")).toHaveText("Saved");
      await page.getByRole("button", { name: "New note", exact: true }).click();
    }
    await expect
      .poll(
        async () =>
          Promise.all(
            captures.map(async (id) => (await organization(id)).status),
          ),
        { timeout: 20000 },
      )
      .toEqual(["ready", "ready", "ready"]);
    const [, updatedId, gardenId] = captures;
    const projectNote = await organization(updatedId);
    const gardenNote = await organization(gardenId);
    const projectPerson = projectNote.collections.find(
      ({ kind }) => kind === "person",
    );
    const gardenPerson = gardenNote.collections.find(
      ({ kind }) => kind === "person",
    );
    expect(projectPerson).toMatchObject({ label: "Jo" });
    expect(gardenPerson).toMatchObject({ label: "Jo" });
    expect(projectPerson?.id).not.toBe(gardenPerson?.id);

    await page.reload();
    await allNotes.click();
    await expect(
      filter.getByRole("option", { name: "Jo · Riverside update (1)" }),
    ).toHaveCount(1);
    await expect(
      filter.getByRole("option", { name: "Jo · Neighborhood garden (1)" }),
    ).toHaveCount(1);
    await filter.selectOption({ label: "Riverside (2)" });
    await expect(
      dialog.getByText(riversideSources.call, { exact: true }),
    ).toBeVisible();
    await expect(
      dialog.getByText(riversideSources.update, { exact: true }),
    ).toBeVisible();
    await expect(
      dialog.getByText(riversideSources.garden, { exact: true }),
    ).toHaveCount(0);
    await expect(dialog.locator(".capture-list li")).toHaveCount(2);
    await filter.selectOption({ label: "Utility service (2)" });
    await expect(dialog.locator(".capture-list li")).toHaveCount(2);
    await filter.selectOption({ label: "2026-03-18 (1)" });
    await expect(dialog.locator(".capture-list li")).toHaveCount(1);
    await expect(
      dialog.getByText(riversideSources.update, { exact: true }),
    ).toBeVisible();
    await filter.selectOption({ label: "Riverside (2)" });
    await dialog.getByRole("button", { name: /Riverside update/ }).click();

    await expect(panel.getByRole("list", { name: "Tags" })).toContainText(
      "Utility service",
    );
    await panel.getByText("Edit title and tags").click();
    await panel.getByLabel("Note title").fill("Utility work, owner title");
    await panel
      .getByRole("button", { name: "Save title", exact: true })
      .click();
    await expect(
      panel.getByText("Utility work, owner title", { exact: true }),
    ).toBeVisible();
    await panel.getByLabel("Note tags").clear();
    await panel.getByRole("button", { name: "Save tags", exact: true }).click();
    await expect(panel.getByRole("list", { name: "Tags" })).toHaveCount(0);
    await panel
      .getByRole("button", { name: "Hide Riverside collection" })
      .click();
    await expect(
      panel.getByRole("button", { name: "Restore Riverside collection" }),
    ).toBeVisible();
    await close.click();
    await expect(dialog.locator(".capture-list li")).toHaveCount(1);
    await expect(
      dialog.getByText(riversideSources.call, { exact: true }),
    ).toBeVisible();

    await page.goto("/#capture/" + updatedId);
    await editor.fill(riversideSources.revisedUpdate);
    await expect(noteEditor.getByRole("status")).toHaveText("Saved");
    await expect
      .poll(async () => organization(updatedId), { timeout: 20000 })
      .toMatchObject({
        status: "ready",
        noteVersion: 1,
        title: "Utility work, owner title",
        tags: [],
        overrides: {
          title: "Utility work, owner title",
          tags: [],
          excludedCollections: [
            projectNote.collections.find(({ kind }) => kind === "project")?.id,
          ],
        },
      });
    await page.reload();
    await expect(editor).toHaveValue(riversideSources.revisedUpdate);
    await expect(
      panel.getByText("Utility work, owner title", { exact: true }),
    ).toBeVisible();
    await expect(panel.getByRole("list", { name: "Tags" })).toHaveCount(0);
    await panel
      .getByRole("button", { name: "Restore Riverside collection" })
      .click();
    await expect(
      panel.getByRole("button", { name: "Hide Riverside collection" }),
    ).toBeVisible();
    await panel.getByText("Edit title and tags").click();
    await panel.getByRole("button", { name: "Use automatic title" }).click();
    await expect(
      panel.getByText("Riverside update", { exact: true }),
    ).toBeVisible();
    await panel.getByRole("button", { name: "Use automatic tags" }).click();
    await expect(panel.getByRole("list", { name: "Tags" })).toContainText(
      "Utility service",
    );
    await expect(editor).toHaveValue(riversideSources.revisedUpdate);
    await panel.screenshot({
      path: info.outputPath("riverside-note-organization.png"),
    });

    const removed = await page.request.delete(`/api/captures/${updatedId}`, {
      headers,
    });
    expect(removed.ok()).toBe(true);
    await page.goto("/");
    await allNotes.click();
    await filter.selectOption({ label: "Riverside (1)" });
    await expect(dialog.locator(".capture-list li")).toHaveCount(1);
    await expect(
      dialog.getByText(riversideSources.call, { exact: true }),
    ).toBeVisible();
    await expect(
      dialog.getByText(riversideSources.revisedUpdate, { exact: true }),
    ).toHaveCount(0);
  } finally {
    for (const id of captures)
      await page.request.delete(`/api/captures/${id}`, {
        headers,
        timeout: 3000,
      });
  }
});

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
    await page.getByRole("button", { name: "Remember", exact: true }).click();
    await page
      .getByLabel("Your memory question")
      .fill("What did we decide Monolith should become, and why?");
    await page
      .getByRole("button", { name: /Submit (?:memory|follow-up) question/ })
      .click();
    await expect(page.getByTestId("recall-answer")).toContainText(
      "personal memory",
    );
    await expect(page.getByTestId("recall-answer")).not.toContainText(
      "capture-first",
    );
    await expect(page.getByTestId("recall-answer")).toContainText(
      /not|missing|insufficient|recorded/i,
    );
    await page.screenshot({
      path: `tests/evidence/canonical-ui/regression-${info.project.name}-recall.png`,
      fullPage: true,
    });
    const source = page.getByRole("button", {
      name: "Inspect source 1",
      exact: true,
    });
    if (!(await source.isVisible()))
      await page.locator(".remember-context-panel summary").first().click();
    await source.click();
    await expect(
      page.getByRole("dialog").getByRole("textbox", { name: "Note text" }),
    ).toBeVisible();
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
    // Connect journey: a suggested link shows why it was made and can be rejected, reopened and confirmed.
    const connections = page
      .locator("details")
      .filter({ hasText: "Connected memories" });
    const link = connections.locator(".connection").first();
    const decide = async (name: string) => {
      if (!(await link.isVisible()))
        await connections.locator("summary").click();
      await link.getByRole("button", { name, exact: true }).click();
    };
    await connections.locator("summary").click();
    await expect(link).toContainText("Suggested, not user-confirmed");
    await expect(link.locator("blockquote")).toHaveCount(2);
    await decide("Reject connection");
    await expect(link).toContainText("Rejected by you");
    await decide("Undo");
    await expect(link).toContainText("Suggested, not user-confirmed");
    await decide("Confirm connection");
    await expect(link).toContainText("Confirmed by you");
    if (process.env.CONNECTION_SHOT)
      await page.screenshot({
        path: `${process.env.CONNECTION_SHOT}-${info.project.name}.png`,
        fullPage: true,
      });
    await interpretation.scrollIntoViewIfNeeded();
    await page.screenshot({
      path: `tests/evidence/canonical-ui/regression-${info.project.name}-evidence.png`,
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
    await other.getByRole("button", { name: "Remember", exact: true }).click();
    await other
      .getByLabel("Your memory question")
      .fill("What was Monolith originally planned as?");
    await other
      .getByRole("button", { name: /Submit (?:memory|follow-up) question/ })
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
      other.getByText("Your notes changed. Ask again for current evidence.", {
        exact: true,
      }),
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

test("a saved review reuses the tab's one lifecycle channel and keeps its confirmation", async ({
  page,
}) => {
  // Count lifecycle channel objects: posting through throwaway channels, or
  // re-creating the listener on unrelated state changes, would add to them.
  await page.addInitScript(() => {
    const Native = window.BroadcastChannel;
    const w = window as unknown as { lifecycleChannels: number };
    w.lifecycleChannels = 0;
    window.BroadcastChannel = class extends Native {
      constructor(name: string) {
        super(name);
        if (name.startsWith("monolith:lifecycle:")) w.lifecycleChannels++;
      }
    };
  });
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
    const channels = () =>
      page.evaluate(
        () =>
          (window as unknown as { lifecycleChannels: number })
            .lifecycleChannels,
      );
    const channelsBefore = await channels();
    expect(channelsBefore).toBeGreaterThan(0);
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
    // The panel must not remount shortly afterwards, which would drop this
    // confirmation and fetch the detail a second time.
    await page.waitForTimeout(1500);
    await expect(saved).toBeVisible();
    expect(detailReads).toBe(1);
    expect(await channels()).toBe(channelsBefore);
  } finally {
    await page.request.delete(`/api/captures/${capture.id}`, {
      headers: { Origin: "http://localhost:5273" },
    });
  }
});

test("owner acceptance and rejection remain visible and effective after real reprocessing", async ({
  page,
}) => {
  test.setTimeout(90000);
  const headers = { Origin: "http://localhost:5273" };
  const captures: Array<{
    id: string;
    originalText: string;
    decision: "accepted" | "rejected";
    beforeId?: string;
    afterId?: string;
  }> = [];
  async function intelligence(id: string): Promise<CaptureIntelligence> {
    const response = await page.request.get(`/api/captures/${id}/intelligence`);
    expect(response.status()).toBe(200);
    return response.json();
  }
  async function recall(): Promise<RecallResponse> {
    const response = await page.request.post("/api/recall", {
      headers,
      data: { question: "What did we decide Monolith should become, and why?" },
    });
    expect(response.status()).toBe(200);
    return response.json();
  }
  async function graph(): Promise<GraphResponse> {
    const response = await page.request.get("/api/graph");
    expect(response.status()).toBe(200);
    return response.json();
  }
  await page.goto("/");
  await expect(
    page.getByText("Deterministic fixture mode", { exact: true }),
  ).toBeVisible();
  try {
    for (const [index, decision] of (
      ["accepted", "rejected"] as const
    ).entries()) {
      const response = await page.request.post("/api/captures", {
        headers,
        data: {
          originalText: originals[index + 1],
          capturedAt: new Date().toISOString(),
          idempotencyKey: crypto.randomUUID(),
        },
      });
      expect(response.status()).toBe(201);
      const { capture } = await response.json();
      captures.push({ ...capture, decision });
    }
    for (const capture of captures) {
      await expect
        .poll(async () => (await intelligence(capture.id)).current.length, {
          timeout: 30000,
        })
        .toBe(1);
      capture.beforeId = (await intelligence(capture.id)).current[0].id;
      await page.goto(`/#capture/${capture.id}`);
      const panel = page.getByTestId("extracted-memory");
      await expect(panel).toContainText("Unreviewed");
      await panel
        .getByRole("button", {
          name:
            capture.decision === "accepted"
              ? "Accept interpretation"
              : "Reject interpretation",
          exact: true,
        })
        .click();
      await expect(panel).toContainText(
        capture.decision === "accepted" ? "Reviewed by you" : "Rejected by you",
      );
      expect((await intelligence(capture.id)).current[0]).toMatchObject({
        id: capture.beforeId,
        reviewState: capture.decision,
        reviewOrigin: "owner",
      });
      await page
        .getByRole("button", { name: "Process again", exact: true })
        .click();
      // This assertion waits for the actual refreshed React view, not merely a
      // server-side poll: the new extraction must visibly retain the owner's choice.
      await expect(panel).toContainText(
        `${capture.decision === "accepted" ? "Accepted" : "Rejected"} · carried from your earlier review`,
        { timeout: 30000 },
      );
      const after = await intelligence(capture.id);
      expect(after.current).toHaveLength(1);
      capture.afterId = after.current[0].id;
      expect(capture.afterId).not.toBe(capture.beforeId);
      expect(after.current[0]).toMatchObject({
        reviewState: capture.decision,
        reviewOrigin: "carried",
        reviewVersion: 1,
      });
      await expect(page.getByTestId("original-text")).toHaveText(
        capture.originalText,
      );
      const original = await page.request.get(`/api/captures/${capture.id}`);
      expect(original.status()).toBe(200);
      expect((await original.json()).capture.originalText).toBe(
        capture.originalText,
      );
      await page.getByText("Interpretation history", { exact: true }).click();
      await expect(
        page.getByText(`Your review #1: ${capture.decision}`, { exact: false }),
      ).toBeVisible();
      await expect(
        page.getByText(
          `Carried from your earlier review (reprocessing) #1: ${capture.decision}`,
          { exact: false },
        ),
      ).toBeVisible();
    }
    const [accepted, rejected] = captures;
    const recalled = await recall();
    expect(
      recalled.evidence.find((item) => item.id === accepted.afterId),
    ).toMatchObject({
      captureId: accepted.id,
      reviewState: "accepted",
      reviewOrigin: "carried",
    });
    expect(
      recalled.evidence.some((item) => item.captureId === rejected.id),
    ).toBe(false);
    const projected = await graph();
    expect(
      projected.nodes.find((node) => node.id === accepted.afterId)?.evidence,
    ).toMatchObject({
      captureId: accepted.id,
      reviewState: "accepted",
      reviewOrigin: "carried",
    });
    expect(
      projected.nodes.some((node) => node.evidence.captureId === rejected.id),
    ).toBe(false);
    expect(
      projected.nodes.some((node) =>
        captures.some((capture) => capture.beforeId === node.id),
      ),
    ).toBe(false);
    await page.goto("/");
    const desktopNav = page.getByRole("navigation", {
      name: "Main navigation",
      exact: true,
    });
    const mobileNav = page.getByRole("navigation", {
      name: "Mobile navigation",
      exact: true,
    });
    await ((await desktopNav.isVisible()) ? desktopNav : mobileNav)
      .getByRole("button", { name: "Remember", exact: true })
      .click();
    const remember = page.locator(".remember-page");
    await remember
      .getByLabel("Your memory question", { exact: true })
      .fill("What did we decide Monolith should become, and why?");
    await remember
      .getByRole("button", {
        name: "Submit memory question",
        exact: true,
      })
      .click();
    await expect(remember.getByTestId("recall-answer")).toContainText(
      accepted.originalText,
    );
    await expect(remember.getByTestId("recall-answer")).not.toContainText(
      rejected.originalText,
    );
    const sources = remember.locator(".remember-context-panel");
    if ((await sources.getAttribute("open")) === null)
      await sources.locator("summary").click();
    const acceptedSource = sources
      .locator(".remember-source")
      .filter({ hasText: accepted.originalText })
      .filter({ hasText: "Accepted · carried from your earlier review" });
    await expect(acceptedSource).toBeVisible();
    await expect(acceptedSource).toContainText(
      "Accepted · carried from your earlier review",
    );
    await expect(
      sources.locator(".remember-source").filter({
        hasText: rejected.originalText,
      }),
    ).toHaveCount(0);
    await page.screenshot({
      path: `tests/evidence/main-integration/${test.info().project.name}-remember-carried-source.png`,
      fullPage: true,
    });
    for (const capture of captures) {
      expect(
        (
          await page.request.delete(`/api/captures/${capture.id}`, { headers })
        ).status(),
      ).toBe(200);
      expect(
        (await page.request.get(`/api/captures/${capture.id}`)).status(),
      ).toBe(404);
    }
    const afterDelete = await recall();
    expect(
      afterDelete.evidence.some((item) =>
        captures.some((capture) => capture.id === item.captureId),
      ),
    ).toBe(false);
    const graphAfterDelete = await graph();
    expect(
      graphAfterDelete.nodes.some((node) =>
        captures.some((capture) => capture.id === node.evidence.captureId),
      ),
    ).toBe(false);
  } finally {
    for (const capture of captures)
      await page.request.delete(`/api/captures/${capture.id}`, { headers });
  }
});

test("Riverside editor opens exact relationship passages and reviews a persisted suggestion", async ({
  page,
}, info) => {
  const headers = { Origin: "http://localhost:5273" };
  const captures: string[] = [];
  for (const [text, capturedAt] of [
    [riversideSources.call, "2026-03-03T12:00:00.000Z"],
    [riversideSources.update, "2026-03-18T12:00:00.000Z"],
    [riversideSources.garden, "2026-04-02T12:00:00.000Z"],
  ]) {
    const created = await page.request.post("/api/captures", {
      headers,
      data: {
        originalText: text,
        capturedAt,
        idempotencyKey: crypto.randomUUID(),
      },
    });
    expect(created.status()).toBe(201);
    captures.push((await created.json()).capture.id);
  }
  const [callId, updateId, gardenId] = captures;
  try {
    const read = async (id: string): Promise<NoteRelationshipList> => {
      const response = await page.request.get(
        `/api/captures/${id}/relationships`,
      );
      expect(response.ok()).toBe(true);
      return response.json();
    };
    await expect
      .poll(
        async () =>
          (await read(updateId)).relationships.flatMap(({ from, to }) => [
            from.captureId,
            to.captureId,
          ]),
        { timeout: 15000 },
      )
      .toEqual(expect.arrayContaining([callId, updateId]));
    expect((await read(gardenId)).relationships).toEqual([]);

    await page.goto(`/#capture/${updateId}`);
    const panel = page.getByRole("region", {
      name: "Related notes",
      exact: true,
    });
    const open = () =>
      panel.getByText("Related notes", { exact: true }).click();
    await open();
    const active = panel.getByRole("list", { name: "Active relationships" });
    await expect(active.getByRole("listitem")).toHaveCount(1);
    await active.getByText("Inspect both passages", { exact: true }).click();
    const excerpts = await active.locator("blockquote").allTextContents();
    expect(excerpts[0]).toContain("August");
    expect(excerpts[1]).toContain("Utility service slipped");
    await expect(active.getByText(/Evidence confidence/)).toBeVisible();

    await active
      .getByRole("link", { name: "Open this note passage", exact: true })
      .click();
    const cited = page.getByRole("region", { name: "Cited passage" });
    await expect(cited.locator("mark")).toHaveText(excerpts[0]);
    await expect(cited).toBeFocused();
    await open();
    await active.getByText("Inspect both passages", { exact: true }).click();
    await active
      .getByRole("link", { name: "Open related note passage", exact: true })
      .click();
    await expect(cited.locator("mark")).toHaveText(excerpts[1]);
    await expect(cited).toBeFocused();

    await page.goto(`/#capture/${updateId}`);
    await open();
    const confirm = active.getByRole("button", {
      name: "Confirm relationship",
      exact: true,
    });
    await confirm.focus();
    await page.keyboard.press("Enter");
    await expect(
      active.getByText(/^Confirmed · Evidence confidence/),
    ).toBeVisible();
    await active
      .getByRole("button", { name: "Reject relationship", exact: true })
      .click();
    await expect(active).toHaveCount(0);
    await expect(
      panel.getByText("Relationship rejected.", { exact: true }),
    ).toBeVisible();
    await page.reload();
    await open();
    await expect(active).toHaveCount(0);
    await panel.getByText("Rejected relationships", { exact: true }).click();
    await panel
      .getByRole("list", { name: "Rejected relationships" })
      .getByRole("button", { name: "Undo relationship review" })
      .click();
    await expect(
      active.getByText(/^Confirmed · Evidence confidence/),
    ).toBeVisible();
    await active.getByText("Inspect both passages", { exact: true }).click();
    await panel.screenshot({
      path: info.outputPath("riverside-relationships.png"),
    });
  } finally {
    for (const id of captures) {
      const removed = await page.request.delete(`/api/captures/${id}`, {
        headers,
        timeout: 3000,
      });
      expect(removed.ok(), `Cleanup failed for synthetic capture ${id}`).toBe(
        true,
      );
    }
  }
});

test("rejected relationships stay inspectable and reversible beyond a full active page", async ({
  page,
}) => {
  test.setTimeout(120000);
  const headers = { Origin: "http://localhost:5273" };
  const captures: string[] = [];
  const panel = page.getByRole("region", {
    name: "Related notes",
    exact: true,
  });
  const active = panel.getByRole("list", { name: "Active relationships" });
  const rejected = panel.getByRole("list", { name: "Rejected relationships" });
  const openActive = () =>
    panel.getByText("Related notes", { exact: true }).click();
  const openRejected = () =>
    panel.getByText("Rejected relationships", { exact: true }).click();
  const rowFor = (list: typeof active, capturedAt: string) =>
    list.getByRole("listitem").filter({
      has: page.locator(`time[datetime="${capturedAt}"]`),
    });
  const readActive = async (id: string): Promise<NoteRelationshipList> => {
    const response = await page.request.get(
      `/api/captures/${id}/relationships`,
    );
    expect(response.ok()).toBe(true);
    return response.json();
  };
  const readRejected = async (
    id: string,
  ): Promise<RejectedNoteRelationshipPage> => {
    const response = await page.request.get(
      `/api/captures/${id}/relationships/rejected`,
    );
    expect(response.ok()).toBe(true);
    return response.json();
  };
  const readIntelligence = async (id: string): Promise<CaptureIntelligence> => {
    const response = await page.request.get(`/api/captures/${id}/intelligence`);
    expect(response.ok()).toBe(true);
    return response.json();
  };

  try {
    // Each note shares quoted Riverside project evidence with the other 32.
    // Rejecting one pair leaves 31 active relationships at each endpoint.
    for (let i = 0; i < 33; i++) {
      const response = await page.request.post("/api/captures", {
        headers,
        data: {
          originalText:
            i === 0 ? riversideSources.call : riversideSources.update,
          capturedAt: new Date(Date.UTC(2026, 2, i + 1, 12)).toISOString(),
          idempotencyKey: crypto.randomUUID(),
        },
      });
      expect(response.status()).toBe(201);
      captures.push((await response.json()).capture.id);
    }
    const anchor = captures[0];
    await expect
      .poll(
        async () => (await readActive(captures.at(-1)!)).relationships.length,
        {
          timeout: 45000,
        },
      )
      .toBe(30);
    const before = await readActive(anchor);
    expect(before.relationships).toHaveLength(30);
    const target = before.relationships[0];
    const [here, there] =
      target.from.captureId === anchor
        ? [target.from, target.to]
        : [target.to, target.from];

    await page.goto(`/#capture/${anchor}`);
    await openActive();
    await expect(active.getByRole("listitem")).toHaveCount(30);
    await rowFor(active, there.capturedAt)
      .getByRole("button", { name: "Reject relationship", exact: true })
      .click();
    await expect(rowFor(active, there.capturedAt)).toHaveCount(0);
    await expect(active.getByRole("listitem")).toHaveCount(30);

    await page.reload();
    await openRejected();
    const rejectedHere = rowFor(rejected, there.capturedAt);
    await rejectedHere
      .getByText("Inspect both passages", { exact: true })
      .click();
    await expect(rejectedHere.locator("blockquote")).toHaveText([
      here.quote,
      there.quote,
    ]);
    await rejectedHere
      .getByRole("link", { name: "Open related note passage" })
      .click();
    await expect(
      page.getByRole("region", { name: "Cited passage" }).locator("mark"),
    ).toHaveText(there.quote);
    await openActive();
    await expect(active.getByRole("listitem")).toHaveCount(30);
    await expect(rowFor(active, here.capturedAt)).toHaveCount(0);
    await openRejected();
    await expect(rowFor(rejected, here.capturedAt)).toBeVisible();

    const previousEvidence = (await readIntelligence(there.captureId))
      .current[0].id;
    await page
      .getByRole("button", { name: "Process again", exact: true })
      .click();
    await expect
      .poll(
        async () => {
          const refreshed = (await readIntelligence(there.captureId))
            .current[0];
          return Boolean(refreshed && refreshed.id !== previousEvidence);
        },
        { timeout: 20000 },
      )
      .toBe(true);
    expect((await readRejected(anchor)).relationships).toMatchObject([
      { id: target.id, status: "rejected", version: 1 },
    ]);
    expect((await readRejected(there.captureId)).relationships).toMatchObject([
      { id: target.id, status: "rejected", version: 1 },
    ]);
    const remaining = await readActive(there.captureId);
    expect(remaining.relationships).toHaveLength(30);
    expect(remaining.relationships.some(({ id }) => id === target.id)).toBe(
      false,
    );

    // Make 31 rejected rows at this endpoint so the browser must fetch a second page.
    for (const link of remaining.relationships) {
      const response = await page.request.patch(
        `/api/captures/${there.captureId}/relationships/${link.id}`,
        {
          headers,
          data: {
            decision: "reject",
            noteVersion: remaining.noteVersion,
            version: link.version,
            basis: link.basis,
            operationId: crypto.randomUUID(),
          },
        },
      );
      expect(response.ok()).toBe(true);
    }
    await page.reload();
    await openRejected();
    await expect(rejected.getByRole("listitem")).toHaveCount(30);
    await panel
      .getByRole("button", {
        name: "Load more rejected relationships",
        exact: true,
      })
      .click();
    await expect(rejected.getByRole("listitem")).toHaveCount(31);
    await rowFor(rejected, here.capturedAt)
      .getByRole("button", { name: "Undo relationship review", exact: true })
      .click();
    await openActive();
    await expect(rowFor(active, here.capturedAt)).toBeVisible();
    expect((await readRejected(anchor)).relationships).toEqual([]);
    expect((await readActive(there.captureId)).relationships).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: target.id,
          status: "suggested",
          version: 2,
        }),
      ]),
    );
  } finally {
    for (const id of captures) {
      const response = await page.request.delete(`/api/captures/${id}`, {
        headers,
        timeout: 3000,
      });
      expect(response.ok(), `Cleanup failed for synthetic capture ${id}`).toBe(
        true,
      );
    }
  }
});

const contextualOrigin = { Origin: "http://localhost:5273" };
const contextualPauseMs = 1500;

declare global {
  interface Window {
    contextualFixtureTiming: {
      lastInput: number;
      firstPresentation: number | null;
      presentations: number;
    };
  }
}

async function seedContextualNote(
  page: Page,
  text: string,
  capturedAt: string,
) {
  const response = await page.request.post("/api/captures", {
    headers: contextualOrigin,
    data: {
      originalText: text,
      capturedAt,
      idempotencyKey: crypto.randomUUID(),
    },
  });
  expect(response.status()).toBe(201);
  return (await response.json()).capture.id as string;
}

async function waitForContextualJob(page: Page, id: string) {
  await expect
    .poll(
      async () => {
        const response = await page.request.get(
          `/api/captures/${id}/intelligence`,
        );
        expect(response.ok()).toBe(true);
        return ((await response.json()) as CaptureIntelligence).jobs[0]?.status;
      },
      { timeout: 15000 },
    )
    .toBe("completed");
}

async function writeContextualDeadline(
  editor: Locator,
  page: Page,
  text: string,
  deadline: string,
  afterKey?: () => void,
) {
  const offset = text.indexOf(deadline);
  await editor.fill(text.replace(deadline, ""));
  await editor.evaluate((node: HTMLTextAreaElement, caret) => {
    node.setSelectionRange(caret, caret);
  }, offset);
  for (const letter of deadline) {
    await page.keyboard.type(letter, { delay: afterKey ? 285 : 0 });
    afterKey?.();
  }
  expect(
    await editor.evaluate((node: HTMLTextAreaElement) => node.selectionStart),
  ).toBe(offset + deadline.length);
}

test("contextual Riverside recall waits for a saved pause and keeps writing context", async ({
  page,
}, info) => {
  test.setTimeout(90000);
  const captures: string[] = [];
  const noteEditor = page.getByRole("region", { name: "Note editor" });
  const editor = noteEditor.getByRole("textbox", { name: "Note text" });
  const recall = page.getByRole("region", { name: "Contextual recall" });
  const requests: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname.endsWith("/contextual-recall"))
      requests.push(request.url());
  });
  await page.addInitScript(() => {
    const timing = (window.contextualFixtureTiming = {
      lastInput: 0,
      firstPresentation: null as number | null,
      presentations: 0,
    });
    let previouslyVisible = false;
    window.addEventListener(
      "input",
      (event) => {
        if (event.target instanceof HTMLTextAreaElement)
          timing.lastInput = performance.now();
      },
      true,
    );
    new MutationObserver(() => {
      const region = document.querySelector('[aria-label="Contextual recall"]');
      const visible = Boolean(
        region?.textContent?.includes("Riverside call") &&
        region.getClientRects().length,
      );
      if (visible && !previouslyVisible) {
        timing.firstPresentation ??= performance.now();
        timing.presentations++;
      }
      previouslyVisible = visible;
    }).observe(document, {
      subtree: true,
      childList: true,
      attributes: true,
      characterData: true,
    });
  });

  try {
    const call = await seedContextualNote(
      page,
      riversideSources.call,
      "2026-03-03T12:00:00.000Z",
    );
    const garden = await seedContextualNote(
      page,
      riversideSources.garden,
      "2026-04-02T12:00:00.000Z",
    );
    captures.push(call, garden);
    await Promise.all(captures.map((id) => waitForContextualJob(page, id)));
    await page.goto("/");
    // Idle Home and uninterrupted typing are labeled silence cases.
    await expect(editor).toBeVisible();
    await page.waitForTimeout(contextualPauseMs + 100);
    expect(requests).toHaveLength(0);
    await expect(recall).toHaveCount(0);

    const saved = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === "/api/captures" &&
        response.request().method() === "POST" &&
        response.status() === 201,
    );
    await writeContextualDeadline(
      editor,
      page,
      riversideSources.update,
      "August",
      () => {
        expect(requests).toHaveLength(0);
      },
    );
    expect(requests).toHaveLength(0);
    const textId = (await (await saved).json()).capture.id as string;
    captures.push(textId);
    await expect(
      noteEditor
        .getByRole("status", { name: "" })
        .filter({ hasText: /^Saved$/ }),
    ).toBeVisible();
    await expect(
      recall.getByText("Riverside call", { exact: true }),
    ).toBeVisible({ timeout: 15000 });
    const timing = await page.evaluate(() => window.contextualFixtureTiming);
    expect(timing.firstPresentation).not.toBeNull();
    const inputToVisibleMs = timing.firstPresentation! - timing.lastInput;
    expect(timing.presentations).toBe(1);
    expect(inputToVisibleMs).toBeGreaterThanOrEqual(contextualPauseMs - 25);
    await expect(
      recall.getByText("Neighborhood garden", { exact: true }),
    ).toHaveCount(0);
    await expect(
      recall.getByText(/The later passage records a follow-up/),
    ).toBeVisible();
    await expect(editor).toBeFocused();

    const response = await page.request.get(requests.at(-1)!);
    expect(response.ok()).toBe(true);
    const result = (await response.json()) as ContextualRecall;
    expect(result.suggestions).toHaveLength(1);
    const { relationship } = result.suggestions[0];
    const here =
      relationship.from.captureId === textId
        ? relationship.from
        : relationship.to;
    const there =
      relationship.from.captureId === call
        ? relationship.from
        : relationship.to;
    await expect(recall.getByText(there.quote, { exact: true })).toBeVisible();
    await expect(
      recall.locator(`time[datetime="${there.capturedAt}"]`),
    ).toBeVisible();
    const open = recall.getByRole("button", {
      name: "Open passages",
      exact: true,
    });
    await open.scrollIntoViewIfNeeded();
    const originalSelection = await editor.evaluate(
      (node: HTMLTextAreaElement) => {
        node.focus({ preventScroll: true });
        return [node.selectionStart, node.selectionEnd, window.scrollY];
      },
    );
    const originalLocation = page.url();
    await open.click();
    await expect(
      recall
        .getByRole("region", { name: "Supporting passages" })
        .locator("mark"),
    ).toHaveText([here.quote, there.quote]);
    await expect(editor).toHaveValue(riversideSources.update);
    expect(page.url()).toBe(originalLocation);
    const restoredSelection = await editor.evaluate(
      (node: HTMLTextAreaElement) => [
        node.selectionStart,
        node.selectionEnd,
        window.scrollY,
      ],
    );
    expect(restoredSelection.slice(0, 2)).toEqual(
      originalSelection.slice(0, 2),
    );
    expect(
      Math.abs(restoredSelection[2] - originalSelection[2]),
    ).toBeLessThanOrEqual(1);
    await page.screenshot({
      path: info.outputPath("riverside-contextual-recall.png"),
      fullPage: true,
    });

    await recall.getByRole("button", { name: "Dismiss", exact: true }).click();
    await expect(
      recall.getByText("Riverside call", { exact: true }),
    ).toHaveCount(0);
    await page.waitForTimeout(contextualPauseMs + 100);
    await expect(
      recall.getByText("Riverside call", { exact: true }),
    ).toHaveCount(0);
    await recall.getByRole("button", { name: "Undo", exact: true }).click();
    await expect(
      recall.getByText("Riverside call", { exact: true }),
    ).toBeVisible();

    const relationshipReview = (decision: string) =>
      page.waitForResponse(
        async (item) =>
          item.request().method() === "PATCH" &&
          item.url().endsWith(`/relationships/${relationship.id}`) &&
          item.request().postDataJSON()?.decision === decision,
      );
    let review = relationshipReview("confirm");
    await recall.getByRole("button", { name: "Confirm", exact: true }).click();
    expect((await review).ok()).toBe(true);
    review = relationshipReview("undo");
    await recall.getByRole("button", { name: "Undo", exact: true }).click();
    expect((await review).ok()).toBe(true);
    review = relationshipReview("reject");
    await recall.getByRole("button", { name: "Reject", exact: true }).click();
    expect((await review).ok()).toBe(true);
    await expect(
      recall.getByText("Riverside call", { exact: true }),
    ).toHaveCount(0);
    await page.waitForTimeout(contextualPauseMs + 100);
    await expect(
      recall.getByText("Riverside call", { exact: true }),
    ).toHaveCount(0);
    review = relationshipReview("undo");
    await recall.getByRole("button", { name: "Undo", exact: true }).click();
    expect((await review).ok()).toBe(true);
    await expect(
      recall.getByText("Riverside call", { exact: true }),
    ).toBeVisible();

    // Use the ordinary delete UI in a second tab so the open editor receives the lifecycle event.
    const second = await page.context().newPage();
    try {
      await second.goto(`/#capture/${call}`);
      await second
        .getByRole("button", { name: "Delete thought", exact: true })
        .click();
      const deleted = second.waitForResponse(
        (item) =>
          item.request().method() === "DELETE" &&
          item.url().endsWith(`/captures/${call}`),
      );
      await second
        .getByRole("button", { name: "Delete permanently", exact: true })
        .click();
      expect((await deleted).ok()).toBe(true);
      captures.splice(captures.indexOf(call), 1);
    } finally {
      await second.close();
    }
    await page.bringToFront();
    await expect(
      recall.getByText("Riverside call", { exact: true }),
    ).toHaveCount(0);
    await writeContextualDeadline(
      editor,
      page,
      riversideSources.revisedUpdate,
      "September",
    );
    await expect(editor).toHaveValue(riversideSources.revisedUpdate);
    await waitForContextualJob(page, textId);
    await page.waitForTimeout(contextualPauseMs + 100);
    await expect(
      recall.getByText("Riverside call", { exact: true }),
    ).toHaveCount(0);

    const metrics = {
      project: info.project.name,
      synthetic: true,
      pauseMs: contextualPauseMs,
      eligibleOpportunities: 1,
      usefulPresentations: 1,
      missedOpportunities: 0,
      inappropriateInterruptions: 0,
      silenceScenarios: [
        "idle home",
        "uninterrupted typing",
        "dismissed current context",
        "rejected link",
        "deleted source",
      ],
      inputToVisibleMs: Math.round(inputToVisibleMs),
      eligiblePauseToVisibleMs: Math.round(
        Math.max(0, inputToVisibleMs - contextualPauseMs),
      ),
      boundary:
        "Last textarea input to the first visible Riverside suggestion detected by a DOM observer; eligible-pause time subtracts the 1500 ms pause. Explicit Undo outcomes are excluded from timing and opportunity counts.",
    };
    const metricsPath = info.outputPath("contextual-recall-metrics.json");
    await writeFile(metricsPath, JSON.stringify(metrics, null, 2) + "\n");
    await info.attach("contextual-recall-metrics", {
      path: metricsPath,
      contentType: "application/json",
    });
  } finally {
    for (const id of captures) {
      const removed = await page.request.delete(`/api/captures/${id}`, {
        headers: contextualOrigin,
        timeout: 3000,
      });
      expect(removed.ok(), `Cleanup failed for synthetic capture ${id}`).toBe(
        true,
      );
    }
  }
});

test("a late contextual result cannot resurface after the writer changes topic", async ({
  page,
}, info) => {
  test.setTimeout(60000);
  const captures: string[] = [];
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let intercepted!: (response: ContextualRecall) => void;
  const captured = new Promise<ContextualRecall>((resolve) => {
    intercepted = resolve;
  });
  let delivered!: () => void;
  const delivery = new Promise<void>((resolve) => {
    delivered = resolve;
  });
  let obsoleteRevisionReads = 0;
  const editor = page
    .getByRole("region", { name: "Note editor" })
    .getByRole("textbox", { name: "Note text" });
  const recall = page.getByRole("region", { name: "Contextual recall" });
  try {
    const call = await seedContextualNote(
      page,
      riversideSources.call,
      "2026-03-03T12:00:00.000Z",
    );
    captures.push(call);
    const writing = await seedContextualNote(
      page,
      riversideSources.update,
      "2026-03-18T12:00:00.000Z",
    );
    captures.push(writing);
    await Promise.all(captures.map((id) => waitForContextualJob(page, id)));
    await page.route(
      `**/api/captures/${writing}/contextual-recall?**`,
      async (route) => {
        const version = new URL(route.request().url()).searchParams.get(
          "version",
        );
        if (version !== "1") return route.continue();
        obsoleteRevisionReads++;
        if (obsoleteRevisionReads === 1) {
          const pending: ContextualRecall = {
            noteVersion: 1,
            state: "pending",
            contextKey: null,
            suggestions: [],
          };
          await route.fulfill({ json: pending });
          return;
        }
        // Hold real evidence on the delayed retry, even when the worker takes
        // longer than the first retry interval to publish it.
        await waitForContextualJob(page, writing);
        const response = await route.fetch();
        const result = (await response.json()) as ContextualRecall;
        intercepted(result);
        await held;
        // The editor may abort this request rather than let the response reach it.
        await route.fulfill({ response }).catch(() => {});
        delivered();
      },
    );
    await page.goto(`/#capture/${writing}`);
    await writeContextualDeadline(
      editor,
      page,
      riversideSources.revisedUpdate,
      "September",
    );
    const stale = await captured;
    expect(stale.noteVersion).toBe(1);
    expect(stale.suggestions[0].relatedTitle).toBe("Riverside call");
    expect(obsoleteRevisionReads).toBe(2);
    await expect(recall).toHaveCount(0);

    await editor.fill(riversideSources.garden);
    const saveNewTopic = page.waitForResponse(
      (response) =>
        response.url().endsWith(`/api/captures/${writing}/revisions`) &&
        response.request().method() === "POST" &&
        response.ok(),
    );
    release();
    await delivery;
    expect((await (await saveNewTopic).json()).revision.version).toBe(2);
    await waitForContextualJob(page, writing);
    await page.waitForTimeout(contextualPauseMs + 100);
    await expect(editor).toHaveValue(riversideSources.garden);
    await expect(editor).toBeFocused();
    expect(obsoleteRevisionReads).toBe(2);
    await expect(recall).toHaveCount(0);
    const metrics = {
      project: info.project.name,
      synthetic: true,
      withdrawnBeforeDisplay: 1,
      obsoleteRevisionReads,
      newTopicSilenceScenarios: 1,
      inappropriateInterruptions: 0,
      boundary:
        "The original opportunity is withdrawn by a new edit before display; the completed garden edit is a labeled silence case.",
    };
    const metricsPath = info.outputPath("contextual-topic-change-metrics.json");
    await writeFile(metricsPath, JSON.stringify(metrics, null, 2) + "\n");
    await info.attach("contextual-topic-change-metrics", {
      path: metricsPath,
      contentType: "application/json",
    });
  } finally {
    release();
    for (const id of captures)
      await page.request.delete(`/api/captures/${id}`, {
        headers: contextualOrigin,
        timeout: 3000,
      });
  }
});

async function holdContextualClock(page: Page) {
  const clockStart = new Date("2026-06-01T12:00:00.000Z");
  await page.clock.install({ time: clockStart });
  await page.clock.pauseAt(new Date(clockStart.getTime() + 1000));
}

async function saveWithContextualClock(
  page: Page,
  editor: Locator,
  captureId: string,
  next: string,
  deadline: string,
) {
  const saved = page.waitForResponse(
    (response) =>
      response.url().endsWith(`/api/captures/${captureId}/revisions`) &&
      response.request().method() === "POST" &&
      response.ok(),
  );
  await writeContextualDeadline(editor, page, next, deadline);
  const lastInput = await page.evaluate(() => performance.now());
  await page.clock.runFor(750);
  const { revision } = await (await saved).json();
  await expect(
    page
      .getByRole("region", { name: "Note editor" })
      .getByRole("status")
      .filter({ hasText: /^Saved$/ }),
  ).toBeVisible();
  return { lastInput, version: revision.version as number };
}

test("an unchanged saved pause shows contextual recall after 5, 15, and 30 seconds of worker delay", async ({
  page,
}, info) => {
  test.setTimeout(90000);
  const captures: string[] = [];
  const editor = page
    .getByRole("region", { name: "Note editor" })
    .getByRole("textbox", { name: "Note text" });
  const recall = page.getByRole("region", { name: "Contextual recall" });
  const delayMeasurements = [];
  const offset =
    riversideSources.revisedUpdate.indexOf("September") + "September".length;
  try {
    const related = await seedContextualNote(
      page,
      riversideSources.call,
      "2026-03-03T12:00:00.000Z",
    );
    captures.push(related);
    await waitForContextualJob(page, related);
    await holdContextualClock(page);
    for (const publicationDelayMs of [5000, 15000, 30000]) {
      const capture = await seedContextualNote(
        page,
        riversideSources.update,
        "2026-03-18T12:00:00.000Z",
      );
      captures.push(capture);
      await waitForContextualJob(page, capture);
      await page.goto(`/#capture/${capture}`);
      const { lastInput, version } = await saveWithContextualClock(
        page,
        editor,
        capture,
        riversideSources.revisedUpdate,
        "September",
      );
      const acknowledgedAt = await page.evaluate(() => performance.now());
      const publicationAt = acknowledgedAt + publicationDelayMs;
      // Freeze a real, current, validated fixture result. Only simulated worker
      // availability is intercepted; the saved revision and passages are real.
      await waitForContextualJob(page, capture);
      const url = `/api/captures/${capture}/contextual-recall?version=${version}&offset=${offset}`;
      const response = await page.request.get(url);
      expect(response.ok()).toBe(true);
      const evidence = (await response.json()) as ContextualRecall;
      expect(evidence.state).toBe("ready");
      expect(evidence.suggestions[0].relatedTitle).toBe("Riverside call");
      const reads: number[] = [];
      const pattern = `**${url}`;
      await page.route(pattern, async (route) => {
        const at = await page.evaluate(() => performance.now());
        reads.push(at);
        const result: ContextualRecall =
          at >= publicationAt
            ? evidence
            : {
                noteVersion: version,
                state: "pending",
                contextKey: null,
                suggestions: [],
              };
        await route.fulfill({ json: result });
      });
      await page.clock.runFor(contextualPauseMs - 751);
      expect(reads).toHaveLength(0);
      await expect(recall).toHaveCount(0);
      const firstRead = page.waitForResponse((item) =>
        new URL(item.url()).pathname.endsWith(`/${capture}/contextual-recall`),
      );
      await page.clock.runFor(1);
      expect(((await (await firstRead).json()) as ContextualRecall).state).toBe(
        "pending",
      );
      expect(reads[0] - lastInput).toBe(contextualPauseMs);
      const suggestion = recall.getByRole("heading", {
        name: "Riverside call",
        exact: true,
      });
      const observationWindowMs = publicationDelayMs + 16000;
      for (
        let elapsed = 0;
        elapsed < observationWindowMs && !(await suggestion.isVisible());
        elapsed += 250
      ) {
        await page.clock.runFor(250);
      }
      await expect(suggestion).toBeVisible();
      const observedAt = await page.evaluate(() => performance.now());
      expect(reads.length).toBeGreaterThan(1);
      expect(reads.length).toBeLessThanOrEqual(14);
      expect(
        reads.every((at, index) => !index || at - reads[index - 1] >= 900),
      ).toBe(true);
      expect(reads.at(-1)).toBeGreaterThanOrEqual(publicationAt);
      const completedReadCount = reads.length;
      await page.clock.fastForward(120000);
      expect(reads).toHaveLength(completedReadCount);
      await expect(editor).toBeFocused();
      await expect(editor).toHaveValue(riversideSources.revisedUpdate);
      expect(
        await editor.evaluate((node: HTMLTextAreaElement) => [
          node.selectionStart,
          node.selectionEnd,
        ]),
      ).toEqual([offset, offset]);
      delayMeasurements.push({
        publicationDelayMs,
        saveAcknowledgmentAfterInputMs: acknowledgedAt - lastInput,
        eligibleReadAfterInputMs: reads[0] - lastInput,
        publicationToVisibleMs: observedAt - publicationAt,
        inputToVisibleMs: observedAt - lastInput,
        pollCount: completedReadCount,
        readsAfterInputMs: reads.map((at) => at - lastInput),
        usefulOpportunities: 1,
        missedOpportunities: 0,
        prematurePresentations: 0,
      });
      await page.unroute(pattern);
      const removed = await page.request.delete(`/api/captures/${capture}`, {
        headers: contextualOrigin,
      });
      expect(removed.ok()).toBe(true);
      captures.splice(captures.indexOf(capture), 1);
    }
    const metrics = {
      project: info.project.name,
      synthetic: true,
      clock:
        "Controlled browser time; the fixture waits for real evidence but simulates its availability.",
      boundary:
        "First request after the saved writing pause measures pause readiness. Publication-to-visible is from simulated publication to the first observed visible suggestion, sampled in 250 ms browser clock steps.",
      delayMeasurements,
    };
    const metricsPath = info.outputPath("contextual-delayed-publication.json");
    await writeFile(metricsPath, JSON.stringify(metrics, null, 2) + "\n");
    await info.attach("contextual-delayed-publication", {
      path: metricsPath,
      contentType: "application/json",
    });
  } finally {
    for (const id of captures) {
      const removed = await page.request.delete(`/api/captures/${id}`, {
        headers: contextualOrigin,
        timeout: 3000,
      });
      expect(removed.ok(), `Cleanup failed for synthetic capture ${id}`).toBe(
        true,
      );
    }
  }
});

test("pending contextual recall stops on terminal silence or source deletion", async ({
  page,
}) => {
  test.setTimeout(60000);
  const captures: string[] = [];
  const editor = page
    .getByRole("region", { name: "Note editor" })
    .getByRole("textbox", { name: "Note text" });
  const recall = page.getByRole("region", { name: "Contextual recall" });
  try {
    const related = await seedContextualNote(
      page,
      riversideSources.call,
      "2026-03-03T12:00:00.000Z",
    );
    captures.push(related);
    const writing = await seedContextualNote(
      page,
      riversideSources.update,
      "2026-03-18T12:00:00.000Z",
    );
    captures.push(writing);
    await Promise.all(captures.map((id) => waitForContextualJob(page, id)));
    const reads = new Map<number, number[]>();
    const path = `/api/captures/${writing}/contextual-recall`;
    await page.route(`**${path}?**`, async (route) => {
      const noteVersion = Number(
        new URL(route.request().url()).searchParams.get("version"),
      );
      const previous = reads.get(noteVersion) ?? [];
      previous.push(await page.evaluate(() => performance.now()));
      reads.set(noteVersion, previous);
      const result: ContextualRecall =
        noteVersion === 1 && previous.length > 1
          ? { noteVersion, state: "silent", contextKey: null, suggestions: [] }
          : {
              noteVersion,
              state: "pending",
              contextKey: null,
              suggestions: [],
              retryAfterMs: 2500,
            };
      await route.fulfill({ json: result });
    });
    const nextRead = () =>
      page.waitForResponse(
        (response) => new URL(response.url()).pathname === path,
      );
    await holdContextualClock(page);
    await page.goto(`/#capture/${writing}`);
    const firstScope = await saveWithContextualClock(
      page,
      editor,
      writing,
      riversideSources.revisedUpdate,
      "September",
    );
    const initial = nextRead();
    await page.clock.runFor(750);
    expect(((await (await initial).json()) as ContextualRecall).state).toBe(
      "pending",
    );
    await page.clock.runFor(2499);
    expect(reads.get(firstScope.version)).toHaveLength(1);
    const terminal = nextRead();
    await page.clock.runFor(1);
    expect(((await (await terminal).json()) as ContextualRecall).state).toBe(
      "silent",
    );
    await page.clock.fastForward(120000);
    expect(reads.get(firstScope.version)).toHaveLength(2);
    await expect(recall).toHaveCount(0);

    const nextScope = await saveWithContextualClock(
      page,
      editor,
      writing,
      riversideSources.update,
      "August",
    );
    const pending = nextRead();
    await page.clock.runFor(750);
    expect(((await (await pending).json()) as ContextualRecall).state).toBe(
      "pending",
    );
    const removed = await page.request.delete(`/api/captures/${related}`, {
      headers: contextualOrigin,
    });
    expect(removed.ok()).toBe(true);
    captures.splice(captures.indexOf(related), 1);
    const receipt = await removed.json();
    // Deliver the existing cross-tab deletion receipt without blurring the editor.
    await page.evaluate(
      (detail) =>
        new Promise<void>((resolve) => {
          const lifecycle = new BroadcastChannel(
            "monolith:lifecycle:intelligence-fixture",
          );
          window.addEventListener("monolith:note-deleted", () => resolve(), {
            once: true,
          });
          lifecycle.postMessage(detail);
          lifecycle.close();
        }),
      receipt,
    );
    await page.clock.fastForward(120000);
    expect(reads.get(firstScope.version)).toHaveLength(2);
    expect(reads.get(nextScope.version)).toHaveLength(1);
    await expect(recall).toHaveCount(0);
    await expect(editor).toBeFocused();
    await expect(editor).toHaveValue(riversideSources.update);
  } finally {
    for (const id of captures) {
      const removed = await page.request.delete(`/api/captures/${id}`, {
        headers: contextualOrigin,
        timeout: 3000,
      });
      expect(removed.ok(), `Cleanup failed for synthetic capture ${id}`).toBe(
        true,
      );
    }
  }
});
