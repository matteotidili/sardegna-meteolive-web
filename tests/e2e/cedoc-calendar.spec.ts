import { expect, test, type Page } from "@playwright/test";

const source = "https://www.sardegnacedoc.it/idrografico";
const site = process.env.METEOLIVE_TEST_URL ?? "/";
const gauge = { station_id: "451800", name: "Iglesias RF", lat: 39.30139, lon: 8.56361 };

function calendarStart(now: Date, days: number) {
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome" }).format(now);
  const midnight = new Date(Date.parse(day + "T00:00:00Z") - (days - 1) * 86400000);
  const offset = new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Rome", timeZoneName: "longOffset" })
    .formatToParts(new Date(midnight.getTime() + 12 * 3600000)).find((p) => p.type === "timeZoneName")!.value;
  const match = /GMT([+-])(\d\d):(\d\d)/.exec(offset);
  const minutes = match ? (Number(match[2]) * 60 + Number(match[3])) * (match[1] === "+" ? 1 : -1) : 0;
  return new Date(midnight.getTime() - minutes * 60000).toISOString();
}

async function prepare(page: Page, mode: "simple" | "advanced") {
  const now = new Date();
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome" }).format(now);
  const measurement = (value: number, days: number) => ({
    value, unit: "mm", observed_at: now.toISOString(), fetched_at: now.toISOString(), local_day: day,
    window_kind: "calendar_days", calendar_days: days, period_start: calendarStart(now, days),
    observed_at_basis: "station_precipitation_report", status: "fresh",
    source_url: source + "/sensore/451800/35523/20207",
  });
  await page.addInitScript((m) => {
    localStorage.setItem("smm2:experience-mode", JSON.stringify(m));
    localStorage.setItem("smm2:active-layer", JSON.stringify("none"));
  }, mode);
  await page.route("https://raw.githubusercontent.com/matteotidili/sardegna-meteolive-data/main/data/**",
    (route) => route.fulfill({ json: { stations: [] } }));
  await page.route("**/data/cedoc*.json*", async (route) => {
    const file = new URL(route.request().url()).pathname.split("/").at(-1);
    if (file === "cedoc.json") return route.fulfill({ json: {
      status: "ok", generated_at: now.toISOString(), stations: [{ ...gauge, variables: {
        rain_48h: { value: 12, unit: "mm", observed_at: now.toISOString(), status: "fresh" },
        rain_3d: measurement(31.8, 3), rain_4d: measurement(76.2, 4),
      } }],
    } });
    if (file === "cedoc_sites.json") return route.fulfill({ json: { stations: [gauge] } });
    return route.fulfill({ json: { stations: [] } });
  });
  await page.goto(site, { waitUntil: "domcontentloaded" });
}

for (const mode of ["simple", "advanced"] as const) {
  test("CEDOC calendar totals in " + mode, async ({ page }, info) => {
    await prepare(page, mode);
    const mobile = info.project.name === "mobile";
    for (const [key, value] of [["rain_3d", "31,8"], ["rain_4d", "76,2"]]) {
      if (mode === "simple") {
        await page.getByTestId("simple-nav-products").click();
        await page.getByTestId("simple-product-stations").click();
        await page.getByTestId("simple-param-" + key).click();
      } else if (mobile) {
        await page.getByTestId("mobile-nav-stations").click();
        await page.getByTestId("mobile-station-param-" + key).click();
        await page.getByRole("button", { name: "Chiudi pannello" }).click();
      } else {
        await page.getByTestId("parameter-chip-" + key).click();
      }
      await expect(page.getByTestId("station-legend")).toContainText("giorni di calendario");
      const marker = page.getByTestId("station-marker-cedoc-451800");
      await expect(marker).toContainText(value);
      await marker.click();
      const card = page.getByTestId(mode === "simple" ? "simple-cedoc-calendar-card" : "station-popup-card");
      await expect(card).toContainText(value, { timeout: 20000 });
      await expect(card).toContainText("riferimento CEDOC");
      if (mode === "advanced") await page.getByTestId("station-card-close").click();
      else await page.getByRole("button", { name: "Chiudi scheda località" }).click();
    }
  });
}
