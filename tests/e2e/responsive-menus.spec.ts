import { test, expect } from "@playwright/test";

const sizes = [
  [320, 568], [375, 667], [390, 844], [430, 932], [568, 320],
  [667, 375], [844, 390], [932, 430], [768, 1024], [1024, 768],
  [1280, 720], [1366, 768], [1440, 900], [1920, 1080],
];

test.use({ reducedMotion: "reduce", serviceWorkers: "block" });

test.beforeEach(async ({ page, baseURL }) => {
  // Exercise the long alert banner without requesting new tiles or feeds for every resize.
  const now = Date.now();
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/meteoalarm.json")) {
      return route.fulfill({ json: { warnings: [{
        id: "layout", emma_id: "IT019", level: 2, area_desc: "Sardegna",
        onset: new Date(now - 3600000).toISOString(), expires: new Date(now + 3600000).toISOString(),
      }] } });
    }
    if (url.origin === new URL(baseURL!).origin) return route.continue();
    if (url.pathname.endsWith(".json")) return route.fulfill({ json: { stations: [] } });
    return route.abort();
  });
  await page.addInitScript(() => {
    localStorage.setItem("smm2:experience-mode", JSON.stringify("advanced"));
    localStorage.setItem("smm2:active-layer", JSON.stringify("none"));
    localStorage.setItem("smm2:view", JSON.stringify({ center: [40.08, 9.03], zoom: 8 }));
  });
  await page.goto("./", { waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("station-parameter-open")).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
});

test("barre superiori e comandi cartografici dopo il cambio di modalità e orientamento", async ({ page }) => {
  test.setTimeout(180_000);
  for (const mode of ["advanced", "simple"]) {
    if (mode === "simple") await page.getByTestId("advanced-simple-toggle").click();
    for (const [width, height] of sizes) {
      await page.setViewportSize({ width, height });
      const direct = mode === "advanced" && width >= 1024;
      await expect(page.locator('[data-testid^="parameter-chip-"]')).toHaveCount(direct ? 12 : 0);
      await expect.poll(() => page.locator("header.meteo-header").evaluate(header => {
        const bounds = header.getBoundingClientRect();
        const errors: string[] = [];
        for (const el of header.querySelectorAll("button")) {
          const r = el.getBoundingClientRect();
          const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          if (!el.contains(hit) || r.width < 44 || r.height < 44 ||
            r.left < bounds.left || r.right > bounds.right || r.bottom > bounds.bottom ||
            el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1) {
            errors.push(el.dataset.testid ?? el.textContent ?? "pulsante");
          }
        }
        for (const el of document.querySelectorAll(".map-tools, .simple-reset, .layer-stack, .station-stack")) {
          if (el.getBoundingClientRect().top < bounds.bottom) errors.push(el.className);
        }
        if (header.scrollWidth > header.clientWidth || bounds.right > innerWidth) errors.push("overflow");
        const { center } = JSON.parse(localStorage.getItem("smm2:view")!);
        if (Math.abs(center[0] - 40.08) > 0.01 || Math.abs(center[1] - 9.03) > 0.01) {
          errors.push("centro della mappa spostato");
        }
        return errors;
      }), { message: mode + " " + width + "×" + height }).toEqual([]);
    }
  }
});

test("tutte le variabili delle stazioni sono selezionabili anche a 320 px", async ({ page }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 320, height: 568 });
  const trigger = page.getByTestId("station-parameter-open");
  const panel = page.getByTestId("station-parameter-picker");
  const choices = panel.locator('[data-testid^="station-choice-"]');
  for (const mode of ["advanced", "simple"]) {
    if (mode === "simple") await page.getByTestId("advanced-simple-toggle").click();
    await trigger.click();
    await expect(choices).toHaveCount(21);
    for (const choice of await choices.all()) {
      await expect(panel.locator('[aria-pressed="true"]')).toBeInViewport();
      const label = await choice.innerText();
      await choice.click();
      await expect(panel).toBeHidden();
      await expect(trigger).toHaveText(label);
      await trigger.click();
      await expect(choice).toHaveAttribute("aria-pressed", "true");
    }
    await panel.getByRole("button", { name: "Chiudi parametri" }).click();
    await expect(panel).toBeHidden();
  }
});
