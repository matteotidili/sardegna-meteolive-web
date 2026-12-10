import { expect, test } from "@playwright/test";

const site = process.env.SIMPLE_SITE ?? "https://matteotidili.github.io/sardegna-meteolive-web/";

// Published UI screenshots are captured from the live browser session.
test.use({ screenshot: "off" });

test.describe("modalità semplice pubblicata", () => {
  test("ricerca una località, apre la scheda, la salva e ripristina le preferenze", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(() => localStorage.setItem("smm2:view", JSON.stringify({ center: [40.8, 8.5], zoom: 8 })));
    await page.goto(site, { waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("simple-mode")).toBeVisible({ timeout: 30_000 });
    const map = page.getByTestId("map-canvas");
    await expect(map).toBeVisible({ timeout: 30_000 });
    // Leaflet adds its map class to the supplied root itself, not to a child.
    await expect(map).toHaveClass(/leaflet-container/, { timeout: 30_000 });

    const savedViewBeforeMenu = await page.evaluate(() => localStorage.getItem("smm2:view"));
    const leafletIdBeforeMenu = await map.evaluate((element) => (element as HTMLElement & { _leaflet_id?: number })._leaflet_id);
    await page.getByTestId("simple-nav-map").click();
    const mapSheet = page.getByTestId("simple-bottom-sheet");
    await expect(mapSheet).toBeVisible();
    await expect(mapSheet).toHaveAttribute("data-panel", "map");
    for (const id of ["dark", "satellite", "light", "streets", "relief"]) {
      await expect(page.getByTestId(`simple-basemap-${id}`)).toBeVisible();
    }
    await expect(page.getByTestId("simple-basemap-dark")).toHaveAttribute("aria-pressed", "true");
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => localStorage.getItem("smm2:view"))).toBe(savedViewBeforeMenu);
    await page.getByTestId("simple-basemap-satellite").click();
    await expect(mapSheet).toBeHidden();
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem("smm2:basemap") ?? "null"))).toBe("satellite");
    expect(await map.evaluate((element) => (element as HTMLElement & { _leaflet_id?: number })._leaflet_id)).toBe(leafletIdBeforeMenu);
    await page.getByTestId("simple-nav-map").click();
    await expect(page.getByTestId("simple-basemap-satellite")).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("button", { name: "Chiudi pannello" }).click();
    await expect(mapSheet).toBeHidden();

    const searchTrigger = page.getByRole("button", { name: "Cerca il tuo paese o una località" });
    const searchBox = await searchTrigger.boundingBox();
    expect(searchBox?.height).toBeGreaterThanOrEqual(44);
    await searchTrigger.click();
    await page.getByTestId("simple-locality-search").fill("Bitti");
    const comune = page.locator('[data-testid^="simple-search-result-municipality:"]').first();
    await expect(comune).toBeVisible();
    // Let the bottom sheet finish its entrance transition before tapping a row.
    await page.waitForTimeout(350);
    // The map's continuous redraws can keep Playwright's stability heuristic
    // retrying this visible sheet row; keep the pointer click and its outcome.
    await comune.click({ force: true });

    await expect(page.getByTestId("simple-weather-card")).toBeVisible();
    await expect(page.getByTestId("simple-bottom-sheet")).toBeHidden();
    await expect(page.getByTestId("simple-place-name")).toContainText("Bitti");
    await page.getByTestId("simple-save-favorite").click();
    await page.getByTestId("simple-nav-favorites").click();
    await expect(page.locator('[data-testid^="simple-favorite-municipality:"]')).toContainText("Bitti");
    await page.getByRole("button", { name: "Chiudi pannello" }).click();
    await expect(page.getByTestId("simple-bottom-sheet")).toBeHidden();

    await page.getByTestId("simple-accessibility-open").click();
    await page.getByTestId("simple-text-size").selectOption("xlarge");
    await page.getByTestId("simple-pref-contrast").check();
    await page.getByTestId("simple-pref-markers").check();
    expect(await page.evaluate(() => localStorage.getItem("smm2:simple-text-size"))).toBe('"xlarge"');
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
    await page.getByTestId("advanced-simple-toggle").click();
    await expect(page.getByTestId("simple-mode")).toBeVisible();
  });

  test("su desktop conserva la modalità avanzata e permette il passaggio a quella semplice", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(site, { waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("app-root")).toHaveAttribute("data-experience-mode", "advanced", { timeout: 30_000 });
    await page.getByTestId("advanced-simple-toggle").click();
    await expect(page.getByTestId("simple-mode")).toBeVisible();
  });
});
