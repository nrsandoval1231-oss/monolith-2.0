import { test, expect } from "@playwright/test";

test("supplied vector branding loads and header controls stay separate across breakpoints", async ({
  page,
}, info) => {
  await page.goto("/");
  const header = page.getByRole("link", { name: "Monolith home", exact: true });
  const logo = header.getByRole("img");
  const mark = page.getByRole("img", {
    name: "Monolith metallic M",
    exact: true,
  });
  if (info.project.name === "mobile") await expect(header).toBeHidden();
  else await expect(logo).toBeVisible();
  await expect(mark).toBeVisible();
  for (const image of info.project.name === "mobile" ? [mark] : [logo, mark]) {
    await expect
      .poll(() =>
        image.evaluate((element) => {
          const img = element as HTMLImageElement;
          return img.complete && img.naturalWidth > 0;
        }),
      )
      .toBe(true);
  }
  const widths =
    info.project.name === "mobile"
      ? [320, 375, 414]
      : [651, 700, 850, 851, 1024, 1280];
  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 });
    if (width <= 650) {
      await expect(header).toBeHidden();
      await expect(mark).toBeVisible();
      await page
        .getByRole("navigation", { name: "Mobile navigation", exact: true })
        .getByRole("button", { name: "Remember", exact: true })
        .click();
      await expect(logo).toBeVisible();
      await expect
        .poll(() =>
          logo.evaluate((element) => {
            const image = element as HTMLImageElement;
            return image.complete && image.naturalWidth > 0;
          }),
        )
        .toBe(true);
    }
    const logoBox = await header.boundingBox();
    const savedBox = await page
      .getByRole("button", { name: "Saved thoughts", exact: true })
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
    if (width <= 650) {
      await page
        .getByRole("navigation", { name: "Mobile navigation", exact: true })
        .getByRole("button", { name: "Home", exact: true })
        .click();
      await expect(mark).toBeVisible();
      await expect(header).toBeHidden();
    }
  }
});
