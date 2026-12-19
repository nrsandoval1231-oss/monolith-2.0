import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { strFromU8, unzipSync } from "fflate";

test("download a portable Markdown folder and keep structured export available", async ({
  page,
}) => {
  await page.goto("/");
  const origin = new URL(page.url()).origin;
  const text =
    "Riverside portability\n\n  Original punctuation, extra spaces, and naïve café.\n";
  const created = await page.request.post("/api/captures", {
    headers: { Origin: origin },
    data: {
      originalText: text,
      capturedAt: "2026-03-18T12:00:00.000Z",
      idempotencyKey: crypto.randomUUID(),
    },
  });
  expect(created.ok()).toBe(true);
  const { capture } = await created.json();

  try {
    await page.getByRole("button", { name: "All notes", exact: true }).click();
    const downloaded = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export Markdown" }).click();
    const archive = await downloaded;
    expect(archive.suggestedFilename()).toBe("monolith-notes.zip");
    const files = unzipSync(await readFile((await archive.path())!));
    const name = `riverside-portability-${capture.id}.md`;
    expect(strFromU8(files["Monolith/README.md"])).toContain(`./notes/${name}`);
    expect(strFromU8(files[`Monolith/notes/${name}`])).toContain(text);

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
        expect.objectContaining({ id: capture.id, original_text: text }),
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
