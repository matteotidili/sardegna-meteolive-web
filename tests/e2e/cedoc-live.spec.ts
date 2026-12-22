import { expect, test } from "@playwright/test";
import { stationDisplayName } from "../../frontend/src/lib/stationNames";

test("published CEDOC rolling totals match the feed", async ({ page }, info) => {
  const feedPromise = page.waitForResponse((response) =>
    response.url().includes("/data/cedoc.json?") && response.ok(), { timeout: 60000 });
  await page.addInitScript(() => {
    localStorage.setItem("smm2:experience-mode", JSON.stringify("advanced"));
    localStorage.setItem("smm2:active-layer", JSON.stringify("none"));
  });
  await page.goto(process.env.METEOLIVE_TEST_URL ?? "/", { waitUntil: "domcontentloaded" });
  const feed = await (await feedPromise).json();
  const allRows = feed.stations as Array<{
    station_id: string; name: string; lat: number; lon: number;
    variables: Record<string, { value: number | null; window_kind?: string; window_hours?: number; observed_at?: string }>;
  }>;
  const rows = allRows.filter((row) => row.lat && row.lon && row.variables?.rain_3d?.window_kind === "rolling_hours"
    && row.variables?.rain_4d?.window_kind === "rolling_hours"
    && row.variables.rain_3d.value != null && row.variables.rain_4d.value != null
    && allRows.filter((other) => other.station_id === row.station_id).length === 1);
  expect(rows.length, "Il feed deve contenere entrambi gli aggregati verificati").toBeGreaterThan(0);
  const row = rows.sort((a, b) => b.variables.rain_4d.value! - a.variables.rain_4d.value!)[0];
  const mobile = info.project.name === "mobile";
  for (const [key, days] of [["rain_3d", 3], ["rain_4d", 4]] as const) {
    const measurement = row.variables[key];
    expect(measurement.window_hours).toBe(days * 24);
    if (mobile) {
      await page.getByTestId("mobile-nav-stations").click();
      await page.getByTestId("mobile-station-param-" + key).click();
      await page.getByRole("button", { name: "Espanso", exact: true }).click();
      await page.getByTestId("station-search-input").fill(stationDisplayName({ name: row.name, station_id: row.station_id }, "cedoc"));
    } else await page.getByTestId("parameter-chip-" + key).click();
    await expect(page.getByTestId("station-legend")).toContainText(key === "rain_3d" ? "72 ore" : "96 ore");
    const latest = page.getByTestId("cedoc-latest-observation");
    await expect(latest).toContainText(days * 24 + " h");
    await expect(latest).not.toContainText("n.d.");
    await page.getByTestId("station-item-cedoc-" + row.station_id).click();
    const card = page.getByTestId("station-popup-card");
    await expect(card).toBeVisible({ timeout: 20000 });
    await expect(page.getByTestId("station-card-value")).toContainText(
      measurement.value!.toLocaleString("it-IT", { minimumFractionDigits: 1, maximumFractionDigits: 1 }));
    await expect(page.getByTestId("cedoc-rain-period")).toContainText("riferimento CEDOC");
    await expect(page.getByTestId("station-marker-cedoc-" + row.station_id)).toBeAttached();
    await page.getByTestId("station-card-close").click();
  }
});
