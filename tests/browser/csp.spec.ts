import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";

// Proves the SHIPPED apps/web/public/_headers is applied to the production
// build (served by `wrangler pages dev`, see playwright.csp.config.ts) and
// that the real capture/export flow runs under it without a single violation.
async function shippedHeaders() {
  const text = await readFile("apps/web/public/_headers", "utf8");
  const headers = new Map<string, string>();
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s+([A-Za-z-]+):\s*(.+?)\s*$/.exec(line);
    if (m) headers.set(m[1].toLowerCase(), m[2]);
  }
  return headers;
}

test("shipped CSP is applied and the production build runs under it", async ({
  page,
}, info) => {
  const expected = await shippedHeaders();
  const policy = expected.get("content-security-policy");
  expect(policy, "_headers must define a CSP").toBeTruthy();
  const consoleCsp: string[] = [];
  const pageErrors: string[] = [];
  page.on("console", (m) => {
    if (/Content Security Policy/i.test(m.text())) consoleCsp.push(m.text());
  });
  page.on("pageerror", (e) => pageErrors.push(e.message));
  await page.addInitScript(() => {
    const w = window as unknown as { __csp: string[] };
    w.__csp = [];
    document.addEventListener("securitypolicyviolation", (e) =>
      w.__csp.push(`${e.violatedDirective} ${e.blockedURI}`),
    );
  });
  const violations = () =>
    page.evaluate(() => (window as unknown as { __csp: string[] }).__csp);

  const res = await page.goto("/");
  expect(res).not.toBeNull();
  const assertShipped = (headers: Record<string, string>, what: string) => {
    for (const name of [
      "content-security-policy",
      "x-content-type-options",
      "referrer-policy",
      "permissions-policy",
    ])
      expect(headers[name], `${what} ${name}`).toBe(expected.get(name));
  };
  assertShipped(res!.headers(), "document");
  expect(res!.headers()["x-content-type-options"]).toBe("nosniff");
  const scriptUrl = await page.evaluate(
    () => document.querySelector<HTMLScriptElement>("script[src]")?.src,
  );
  expect(scriptUrl, "built page must load a script from /assets/").toContain(
    "/assets/",
  );
  const asset = await page.request.get(scriptUrl!);
  expect(asset.ok()).toBe(true);
  assertShipped(asset.headers(), "asset");

  // On any failure, surface what the browser reported about CSP first.
  try {
    const write = page.getByRole("button", { name: "Write", exact: true });
    await expect(write).toBeVisible();
    await write.click();
    const text = `Synthetic CSP ${info.project.name} thought ${Date.now()}.`;
    await page.getByLabel("Your thought").fill(text);
    await page
      .getByRole("button", { name: "Save thought", exact: true })
      .click();
    await expect(page.getByRole("status")).toContainText("Thought saved");
    await page
      .getByRole("button", { name: "Saved thoughts", exact: true })
      .click();
    const listed = page.getByRole("button", { name: text }).first();
    await expect(listed).toBeVisible();
    await listed.click();
    await expect(page.getByTestId("original-text")).toHaveText(text);
    await page.getByRole("button", { name: "Close", exact: true }).click();
    await page
      .getByRole("button", { name: "Saved thoughts", exact: true })
      .click();
    const download = page.waitForEvent("download");
    await page
      .getByRole("button", { name: "Export my memories", exact: true })
      .click();
    expect((await download).suggestedFilename()).toBe(
      "monolith-memories-v1.json",
    );
    await page.reload();
    await expect(write).toBeVisible();
  } catch (e) {
    const seen = await violations().catch(() => ["(page unavailable)"]);
    throw new Error(
      `${(e as Error).message}
CSP violations: ${JSON.stringify(seen)}
CSP console: ${JSON.stringify(consoleCsp)}
Page errors: ${JSON.stringify(pageErrors)}`,
    );
  }

  expect(await violations()).toEqual([]);
  expect(consoleCsp).toEqual([]);
  expect(pageErrors).toEqual([]);
});
