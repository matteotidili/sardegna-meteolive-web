import { expect, test, type Page } from "@playwright/test";

const products = [
  "t2m", "tminrun", "tmaxrun", "windchill", "humidex", "td2m", "rh2m", "cape",
  "precip_1h", "precip_phase", "rain_acc", "snow_1h", "snow_acc", "frozen_acc",
  "wind10", "gust10", "gustmaxrun", "cloud_layers", "sim_ir",
];

async function openModelControls(page: Page, mode: "simple" | "advanced", mobile: boolean) {
  if (mode === "simple") {
    await page.getByTestId("simple-nav-products").click();
    await page.getByTestId("simple-product-models").click();
  } else if (mobile) {
    await page.getByTestId("mobile-nav-model").click();
  }
  await expect(page.getByTestId("arome-controls")).toBeVisible({ timeout: 60_000 });
}

test("keeps all 19 AROME legends visible and matched to the published run in all layouts", async ({ page }) => {
  const isMobileProject = test.info().project.name === "mobile";
  const allScenarios = [
    { mode: "advanced" as const, mobile: false },
    { mode: "simple" as const, mobile: false },
    { mode: "advanced" as const, mobile: true },
    { mode: "simple" as const, mobile: true },
  ];
  const scenarios = allScenarios.filter(({ mobile }) => mobile === isMobileProject);
  const seenRasterUrls: string[] = [];
  page.on("request", (request) => {
    if (/\/data\/arome\/(?:runs\/.*\/precip_h\d{2}\.png|(?:runs\/.*\/)?products\/[^/]+\/h\d{2}\.webp)/.test(request.url())) {
      seenRasterUrls.push(request.url());
    }
  });

  // Run each experience/viewport combination in Chromium. This deliberately
  // uses the current public forecast-complete.json and its published palettes.
  await page.addInitScript(() => {
    const experience = new URLSearchParams(window.location.search).get("e2eExperience");
    if (experience !== "simple" && experience !== "advanced") return;
    localStorage.clear();
    localStorage.setItem("smm2:experience-mode", JSON.stringify(experience));
    localStorage.setItem("smm2:active-layer", JSON.stringify("arome"));
    localStorage.setItem("smm2:aromeParam", JSON.stringify("precip_1h"));
  });
  for (const { mode, mobile } of scenarios) {
    const viewport = mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 };
    await page.setViewportSize(viewport);
    // `./` preserves the GitHub Pages project subpath from the deployment URL.
    await page.goto(`./?e2eExperience=${mode}`, { waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("app-root")).toHaveAttribute("data-experience-mode", mode, { timeout: 30_000 });
    if (mode === "simple") await expect(page.getByTestId("simple-mode")).toBeVisible();
    await openModelControls(page, mode, mobile);
    await expect(page.locator('[data-testid^="arome-param-option-"]')).toHaveCount(19, { timeout: 60_000 });

    let firstProduct = true;
    for (const product of products) {
      if (!firstProduct && (mode === "simple" || mobile)) await openModelControls(page, mode, mobile);
      const option = page.getByTestId(`arome-param-option-${product}`);
      const manifestKey = product === "precip_1h" ? "rain_1h" : product;
      const rasterUrl = product === "precip_1h"
        ? /\/data\/arome\/(?:runs\/.*\/)?precip_h\d{2}\.png/
        : new RegExp(`/data/arome/(?:runs/.*/)?products/${manifestKey}/h\\d{2}\\.webp`);
      const rasterRequest = page.waitForRequest((request) => rasterUrl.test(request.url()), { timeout: 60_000 });
      await option.click();
      if (mode === "simple") {
        // Selecting a product closes the simple-mode sheet; wait for its exit
        // animation before testing that the legend is fully exposed.
        await expect(page.getByTestId("simple-bottom-sheet")).toBeHidden({ timeout: 15_000 });
      } else if (mobile) {
        await expect(page.getByTestId("mobile-bottom-sheet")).toBeHidden({ timeout: 15_000 });
      }
      const legend = page.getByTestId("arome-legend");
      await expect(legend).toBeVisible({ timeout: 60_000 });
      await expect(legend).toHaveAttribute("data-parameter-key", manifestKey);
      await expect(legend).toHaveAttribute("data-scale", /.+/);
      await expect(legend).toHaveAttribute("data-palette-version", /\d{4}\.\d+\.\d+/);
      await expect(legend).toContainText(/LaMMA|SM|diagnostica|Composita/i);
      const box = await legend.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.width).toBeGreaterThan(30);
      expect(box!.height).toBeGreaterThan(20);
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.y).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(viewport.width);
      expect(box!.y + box!.height).toBeLessThanOrEqual(viewport.height);
      expect(await legend.evaluate((element) => {
        const rect = element.getBoundingClientRect();
        const top = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
        return !!top && (top === element || element.contains(top));
      })).toBe(true);
      await rasterRequest;
      const displayedRaster = page.locator(".leaflet-weather-pane img.leaflet-image-layer").last();
      await expect(displayedRaster).toHaveAttribute("src", /^blob:/, { timeout: 60_000 });
      await expect.poll(() => displayedRaster.evaluate((image) => (image as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
      await expect(page.getByTestId("timeline-player")).toBeVisible();
      await expect(page.getByTestId("station-legend")).toHaveCount(0);
      firstProduct = false;
    }

    expect(seenRasterUrls.some((url) => url.includes("/data/arome/"))).toBe(true);
  }
});
