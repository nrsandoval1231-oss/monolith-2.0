import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";

// Proves the SHIPPED apps/web/public/_headers is applied to the production
// build (served by `wrangler pages dev`, see playwright.csp.config.ts) and
// that the real capture/export flow runs under it without a single violation.
// Assumes _headers holds a single `/*` block; every indented line is parsed.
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
  // Report each violation to Node as it happens, so navigations and the final
  // reload cannot discard what an earlier document recorded.
  const seen: string[] = [];
  await page.exposeBinding("__cspReport", (_source, v: string) => {
    seen.push(v);
  });
  await page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (e) =>
      (window as unknown as { __cspReport: (v: string) => void }).__cspReport(
        `${e.violatedDirective} ${e.blockedURI}`,
      ),
    );
  });

  const res = await page.goto("/");
  expect(res).not.toBeNull();
  const assertShipped = (
    headers: Record<string, string>,
    what: string,
    names: string[],
  ) => {
    for (const name of names)
      expect(headers[name], `${what} ${name}`).toBe(expected.get(name));
  };
  const security = [
    "content-security-policy",
    "x-content-type-options",
    "referrer-policy",
    "permissions-policy",
  ];
  assertShipped(res!.headers(), "document", [...security, "cache-control"]);
  expect(res!.headers()["x-content-type-options"]).toBe("nosniff");
  const scriptUrl = await page.evaluate(
    () => document.querySelector<HTMLScriptElement>("script[src]")?.src,
  );
  expect(scriptUrl, "built page must load a script from /assets/").toContain(
    "/assets/",
  );
  const asset = await page.request.get(scriptUrl!);
  expect(asset.ok()).toBe(true);
  assertShipped(asset.headers(), "asset", security);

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
    throw new Error(
      `${(e as Error).message}
CSP violations: ${JSON.stringify(seen)}
CSP console: ${JSON.stringify(consoleCsp)}
Page errors: ${JSON.stringify(pageErrors)}`,
    );
  }

  expect(seen).toEqual([]);
  expect(consoleCsp).toEqual([]);
  expect(pageErrors).toEqual([]);
});
