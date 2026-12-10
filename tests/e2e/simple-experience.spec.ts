import { expect, test } from "@playwright/test";

const site = process.env.SIMPLE_SITE ?? "https://matteotidili.github.io/sardegna-meteolive-web/";

test.describe("modalità semplice pubblicata", () => {
  test("ricerca una località, apre la scheda, la salva e ripristina le preferenze", async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(site, { waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("simple-mode")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("map-canvas").locator(".leaflet-container")).toBeVisible({ timeout: 30_000 });
    await page.screenshot({ path: testInfo.outputPath("simple-mobile-home.png"), fullPage: false });

    const searchTrigger = page.getByRole("button", { name: "Cerca il tuo paese o una località" });
    const searchBox = await searchTrigger.boundingBox();
    expect(searchBox?.height).toBeGreaterThanOrEqual(44);
    await searchTrigger.click();
    await page.getByTestId("simple-locality-search").fill("Bitti");
    const comune = page.locator('[data-testid^="simple-search-result-municipality:"]').first();
    await expect(comune).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath("simple-locality-search.png"), fullPage: false });
    await comune.click();

    await expect(page.getByTestId("simple-weather-card")).toBeVisible();
    await expect(page.getByTestId("simple-place-name")).toContainText("Bitti");
    await page.screenshot({ path: testInfo.outputPath("simple-locality-card.png"), fullPage: false });
    await page.getByTestId("simple-save-favorite").click();
    await page.getByTestId("simple-nav-favorites").click();
    await expect(page.locator('[data-testid^="simple-favorite-municipality:"]')).toContainText("Bitti");
    await page.screenshot({ path: testInfo.outputPath("simple-favorites.png"), fullPage: false });

    await page.getByTestId("simple-accessibility-open").click();
    await page.getByTestId("simple-text-size").selectOption("xlarge");
    await page.getByTestId("simple-pref-contrast").check();
    await page.getByTestId("simple-pref-markers").check();
    expect(await page.evaluate(() => localStorage.getItem("smm2:simple-text-size"))).toBe('"xlarge"');
    await page.screenshot({ path: testInfo.outputPath("simple-accessibility.png"), fullPage: false });
    await page.getByRole("button", { name: "Chiudi pannello" }).click();

    for (const width of [320, 360, 390, 430, 480]) {
      await page.setViewportSize({ width, height: 844 });
      const noHorizontalOverflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
      expect(noHorizontalOverflow, `overflow orizzontale a ${width}px`).toBe(true);
      const nav = await page.getByTestId("simple-bottom-nav").boundingBox();
      expect(nav?.width).toBe(width);
    }

    await page.getByTestId("simple-advanced-toggle").click();
    await expect(page.getByTestId("app-root")).toHaveAttribute("data-experience-mode", "advanced");
    await page.screenshot({ path: testInfo.outputPath("advanced-mobile.png"), fullPage: false });
    await page.getByTestId("advanced-simple-toggle").click();
    await expect(page.getByTestId("simple-mode")).toBeVisible();
  });

  test("su desktop conserva la modalità avanzata e permette il passaggio a quella semplice", async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(site, { waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("app-root")).toHaveAttribute("data-experience-mode", "advanced", { timeout: 30_000 });
    await page.screenshot({ path: testInfo.outputPath("advanced-desktop.png"), fullPage: false });
    await page.getByTestId("advanced-simple-toggle").click();
    await expect(page.getByTestId("simple-mode")).toBeVisible();
  });
});
