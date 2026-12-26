import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { strFromU8, unzipSync } from "fflate";

test("download a portable Markdown folder and keep structured export available", async ({
  page,
}) => {
  await page.goto("/");
  const origin = new URL(page.url()).origin;
  const original = "supersededbrowsercapture\nOriginal fixture text.";
  const current =
    "Riverside portability\n\n  Current punctuation, extra spaces, and naïve café.\n";
  const created = await page.request.post("/api/captures", {
    headers: { Origin: origin },
    data: {
      originalText: original,
      capturedAt: "2026-03-18T12:00:00.000Z",
      idempotencyKey: crypto.randomUUID(),
    },
  });
  expect(created.ok()).toBe(true);
  const { capture } = await created.json();

  try {
    const revision = await page.request.post(
      `/api/captures/${capture.id}/revisions`,
      {
        headers: { Origin: origin },
        data: {
          text: current,
          expectedVersion: 0,
          operationId: crypto.randomUUID(),
        },
      },
    );
    expect(revision.ok()).toBe(true);
    await page.getByRole("button", { name: "All notes", exact: true }).click();
    const downloaded = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export Markdown" }).click();
    const archive = await downloaded;
    expect(archive.suggestedFilename()).toBe("monolith-notes.zip");
    const files = unzipSync(await readFile((await archive.path())!));
    const name = Object.keys(files)
      .find((path) => path.endsWith(`-${capture.id.slice(0, 8)}.md`))!
      .split("/")
      .at(-1)!;
    expect(name).toMatch(/^2026-03-18-/);
    expect(strFromU8(files["Monolith/README.md"])).toContain(
      `./notes/${encodeURIComponent(name)}`,
    );
    expect(strFromU8(files[`Monolith/notes/${name}`])).toContain(current);
    for (const [path, body] of Object.entries(files)) {
      expect(path).not.toContain("supersededbrowsercapture");
      expect(strFromU8(body)).not.toContain("supersededbrowsercapture");
    }

    const structured = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export my memories" }).click();
    const json = await structured;
    expect(json.suggestedFilename()).toBe("monolith-memories-v1.json");
    expect(
      JSON.parse(await readFile((await json.path())!, "utf8")),
    ).toMatchObject({
      schemaVersion: "monolith.memory-export.v1",
      complete: true,
      captures: expect.arrayContaining([
        expect.objectContaining({ id: capture.id, original_text: original }),
      ]),
      noteRevisions: expect.arrayContaining([
        expect.objectContaining({ capture_id: capture.id, text: current }),
      ]),
    });
  } finally {
    await page.request.delete(`/api/captures/${capture.id}`, {
      headers: { Origin: origin },
    });
  }
});

test("a rejected or incomplete Markdown response cannot start a download", async ({
  page,
}) => {
  const downloads: string[] = [];
  page.on("download", (file) => downloads.push(file.suggestedFilename()));
  await page.goto("/");
  await page.getByRole("button", { name: "All notes", exact: true }).click();
  const path = "**/api/export/markdown";
  await page.route(path, (route) =>
    route.fulfill({
      status: 413,
      json: {
        error: {
          code: "export_limit",
          message: "This notebook exceeds the Markdown export limit.",
        },
      },
    }),
  );
  const exportButton = page.getByRole("button", { name: "Export Markdown" });
  await exportButton.click();
  await expect(page.getByRole("alert")).toContainText(
    "exceeds the Markdown export limit",
  );
  expect(downloads).toEqual([]);
  await page.unroute(path);

  const incompleteDirectory = Buffer.alloc(36);
  incompleteDirectory.writeUInt32LE(
    0x06054b50,
    incompleteDirectory.length - 22,
  );
  await page.route(path, (route) =>
    route.fulfill({
      status: 200,
      headers: {
        "content-type": "application/zip",
        "content-length": String(incompleteDirectory.length),
      },
      body: incompleteDirectory,
    }),
  );
  await exportButton.click();
  await expect(page.getByRole("alert")).toContainText("Export was incomplete");
  expect(downloads).toEqual([]);
});
