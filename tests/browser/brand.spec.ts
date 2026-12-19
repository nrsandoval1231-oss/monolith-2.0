import { test, expect } from "@playwright/test";

test("supplied vector branding loads and header controls stay separate across breakpoints", async ({
  page,
}, info) => {
  await page.goto("/");
  const header = page.getByRole("link", { name: "Monolith home", exact: true });
  const logo = header.locator("img");
  await expect(header).toHaveText("Monolith");
  await expect(logo).toBeVisible();
  await expect
    .poll(() =>
      logo.evaluate((element) => (element as HTMLImageElement).naturalWidth),
    )
    .toBeGreaterThan(0);
  const widths =
    info.project.name === "mobile"
      ? [320, 375, 414]
      : [651, 700, 850, 851, 1024, 1280];
  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 });
    await expect(header).toBeVisible();
    const logoBox = await header.boundingBox();
    const savedBox = await page
      .getByRole("button", { name: "All notes", exact: true })
      .boundingBox();
    const nav = page.getByRole("navigation", {
      name: "Main navigation",
      exact: true,
    });
    if (await nav.isVisible()) {
      const navBox = await nav.boundingBox();
      expect(
        logoBox!.x + logoBox!.width,
        `logo/nav overlap at ${width}px`,
      ).toBeLessThanOrEqual(navBox!.x);
      expect(
        navBox!.x + navBox!.width,
        `nav/saved overlap at ${width}px`,
      ).toBeLessThanOrEqual(savedBox!.x);
    } else {
      expect(
        logoBox!.x + logoBox!.width,
        `mobile header overlap at ${width}px`,
      ).toBeLessThanOrEqual(savedBox!.x);
    }
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
      `horizontal overflow at ${width}px`,
    ).toBeLessThanOrEqual(width);
  }
});
