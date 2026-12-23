import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { gunzipSync } from "node:zlib";
import { sampleNumericPoint } from "../../frontend/src/lib/aromeNumeric";
import type { AromeNumericField } from "../../frontend/src/lib/types";

const DATA = "https://raw.githubusercontent.com/matteotidili/sardegna-meteolive-data/main/data/arome/";

function proxyUrl(raw: string, proxy: string): string {
  if (!proxy) return raw;
  const url = new URL(raw), match = url.pathname.match(/\/releases\/download\/([^/]+)\/(.+)$/);
  return match && url.hostname === "github.com" ? proxy + "/numeric/" + encodeURIComponent(match[1]) + "/" + encodeURIComponent(match[2]) : raw;
}

async function openControls(page: Page, mode: "simple" | "advanced", mobile: boolean) {
  if (mode === "simple") {
    await page.getByTestId("simple-nav-products").click();
    await page.getByTestId("simple-product-models").click();
  } else if (mobile) await page.getByTestId("mobile-nav-model").click();
  await expect(page.getByTestId("arome-controls")).toBeVisible();
}

// Reuse only immutable source indexes. Each browser still fetches the actual data independently.
const indexes = new Map<string, any>();

// Independent decoder for the published pack. It deliberately does not import
// the application's grid or decoding functions.
async function sourceValue(api: APIRequestContext, manifest: any, parameter: string, lead: number,
  lat: number, lon: number, proxy: string): Promise<number | null> {
  const field = manifest.numeric_fields[parameter];
  if (!field) throw new Error("Campo numerico assente " + parameter);
  const g = field.grid, x = Math.round((lon - g.west) / g.step_degrees);
  const y = Math.round((g.north - lat) / g.step_degrees);
  if (lon < g.west || lon > g.east || lat < g.south || lat > g.north || x < 0 || y < 0 || x >= g.width || y >= g.height) return null;
  const shard = field.shards?.find((s: any) => s.frames.some((f: any) => f.lead_hours === lead)) ?? field;
  const viaProxy = (raw: string) => proxyUrl(raw, proxy);
  const indexUrl = viaProxy(shard.index_url);
  let index = indexes.get(indexUrl);
  if (!index) {
    const indexResponse = await api.get(indexUrl);
    expect(indexResponse.status(), parameter + " index H+" + lead).toBe(200);
    index = await indexResponse.json();
    indexes.set(indexUrl, index);
  }
  const frame = index.frames.find((f: any) => f.lead_hours === lead);
  const tile = frame?.tiles.find((t: any) => x >= t.x && x < t.x + t.width && y >= t.y && y < t.y + t.height);
  if (!tile) return null;
  const response = await api.get(viaProxy(shard.url), { headers: {
    Range: "bytes=" + tile.offset + "-" + (tile.offset + tile.compressed_bytes - 1),
  } });
  expect(response.status()).toBe(206);
  const raw = gunzipSync(await response.body()), count = tile.width * tile.height;
  const maskBytes = Math.ceil(count / 8), col = x - tile.x, row = y - tile.y, cell = row * tile.width + col;
  if (field.dtype === "u1") return raw[cell >> 3] & (1 << (cell & 7)) ? raw[maskBytes + cell] * field.scale + field.offset : null;
  if (!(raw[1 + (cell >> 3)] & (1 << (cell & 7)))) return null;
  let code = raw.readUInt16LE(1 + maskBytes + row * 2);
  const stride = raw[0], start = 1 + maskBytes + tile.height * 2;
  for (let i = 0; i <= col; i++) {
    const offset = start + (row * tile.width + i) * stride;
    code += stride === 2 ? raw.readInt16LE(offset) : raw.readInt32LE(offset);
  }
  if (field.circular_period) {
    const period = Math.round(field.circular_period / field.scale);
    code = ((code % period) + period) % period;
  }
  return code * field.scale + field.offset;
}

test("tutti i campi numerici pubblicati corrispondono alla cella sorgente", async ({ request }, info) => {
  test.skip(info.project.name !== "chromium-desktop", "La verifica numerica è indipendente dal browser.");
  test.setTimeout(600_000);
  const response = await request.get(DATA + "forecast-complete.json");
  expect(response.ok()).toBeTruthy();
  const manifest = await response.json();
  const proxyResponse = await request.get(DATA + "numeric-proxy.json");
  const proxy = proxyResponse.ok() ? (await proxyResponse.json()).url : "";
  const entries = Object.entries(manifest.numeric_fields) as [string, AromeNumericField][];
  expect(entries.length).toBeGreaterThan(10);
  for (const [key, field] of entries) {
    const mapped: AromeNumericField = { ...field, url: proxyUrl(field.url, proxy), index_url: proxyUrl(field.index_url, proxy),
      shards: field.shards?.map(s => ({ ...s, url: proxyUrl(s.url, proxy), index_url: proxyUrl(s.index_url, proxy) })) };
    const leads = key === "t2m" || key === "wind10" || key === "rain_1h" ? [1, 2] : [1];
    for (const lead of leads.filter(l => field.frames.some(f => f.lead_hours === l))) {
      const expected = await sourceValue(request, manifest, key, lead, 40.1, 9.1, proxy);
      const actual = await sampleNumericPoint(mapped, 9.1, 40.1, lead, manifest.run_time);
      if (expected === null) expect(actual, key).toBeNull();
      else expect(actual, key).toBeCloseTo(expected, 6);
    }
  }
});

for (const mode of ["simple", "advanced"] as const) {
  test("interrogazioni numeriche AROME " + mode, async ({ page, request }, info) => {
    const response = await request.get(DATA + "forecast-complete.json");
    expect(response.ok()).toBeTruthy();
    const manifest = await response.json();
    const proxyResponse = await request.get(DATA + "numeric-proxy.json");
    const proxy = proxyResponse.ok() ? (await proxyResponse.json()).url : "";
    // Serve the build at the production origin in preflight. The numeric
    // service checks the origin, so its real CORS policy remains in effect.
    if (process.env.METEOLIVE_TEST_LOCAL_ORIGIN) {
      await page.route("https://matteotidili.github.io/sardegna-meteolive-web/**", async route => {
        const url = new URL(route.request().url());
        const path = url.pathname.slice("/sardegna-meteolive-web/".length);
        const response = await route.fetch({ url: "http://127.0.0.1:3000/" + path + url.search });
        await route.fulfill({ response });
      });
    }
    // Keep the real published manifest fixed throughout this test as runs can
    // change while the browser is being checked.
    await page.route("**/data/arome/forecast-complete.json*", route => route.fulfill({
      json: manifest, headers: { "Access-Control-Allow-Origin": "*" },
    }));
    await page.addInitScript(({ mode }) => {
      localStorage.setItem("smm2:experience-mode", JSON.stringify(mode));
      localStorage.setItem("smm2:active-layer", JSON.stringify("arome"));
      localStorage.setItem("smm2:aromeParam", JSON.stringify("t2m"));
      localStorage.setItem("smm2:mode3d", JSON.stringify(false));
      localStorage.setItem("smm2:stationsVisible", JSON.stringify(false));
    }, { mode });
    await page.goto("./", { waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("arome-legend")).toBeVisible({ timeout: 90_000 });
    const raster = page.locator(".leaflet-weather-pane img.leaflet-image-layer").last();
    await expect.poll(() => raster.evaluate((img: HTMLImageElement) => img.naturalWidth), { timeout: 90_000 }).toBeGreaterThan(0);
    const map = page.getByTestId("map-canvas");
    // WebKit can decode the raster while the mobile map still has zero height.
    await page.evaluate(() => document.fonts.ready.then(() => true));
    await expect.poll(async () => (await map.boundingBox())?.height ?? 0,
      { timeout: 20_000, message: "La mappa deve essere visibile e interrogabile" }).toBeGreaterThan(100);
    const panel = page.getByTestId("arome-point-panel");
    const values: number[] = [];
    let previousLat: string | null = null;
    let previousY: number | null = null;
    const verify = async (parameter: string, allowMissing = false) => {
      await expect(panel).toHaveAttribute("data-parameter", parameter === "rain_1h" ? "precip_1h" : parameter, { timeout: 30_000 });
      const lat = Number(await panel.getAttribute("data-lat")), lon = Number(await panel.getAttribute("data-lon"));
      const valid = Date.parse((await panel.getAttribute("data-time"))!);
      const frame = manifest.frames.find((f: any) => Date.parse(f.valid_time) === valid);
      expect(frame).toBeTruthy();
      const expected = await sourceValue(request, manifest, parameter, frame.lead_hours, lat, lon, proxy);
      if (expected === null && allowMissing) {
        await expect(panel).toContainText("n.d.", { timeout: 30_000 });
        await expect(page.getByTestId("model-point-value")).toHaveCount(0);
        return NaN;
      }
      expect(expected).not.toBeNull();
      const output = page.getByTestId("model-point-value");
      await expect.poll(async () => {
        const shown = await output.getAttribute("data-value", { timeout: 1000 }).catch(() => null);
        return shown === null ? Infinity : Math.abs(Number(shown) - expected!);
      }, { timeout: 25_000 }).toBeLessThan(0.005001).catch(async error => {
        console.log("Point panel on failure", await panel.innerText());
        throw error;
      });
      return Number(await output.getAttribute("data-value"));
    };
    for (const [fx, fy] of [[0.43, 0.42], [0.55, 0.52], [0.48, 0.63]]) {
      const box = await map.boundingBox();
      expect(box?.height).toBeGreaterThan(100);
      const positions = [[fx, fy], ...Array.from({ length: 49 }, (_, i) => (i + 1) / 50)
        .flatMap(y => [0.04, 0.1, 0.2, 0.35, 0.55, 0.75, 0.9, 0.96].map(x => [x, y]))
        .sort((a, b) => Math.hypot(a[0] - fx, a[1] - fy) - Math.hypot(b[0] - fx, b[1] - fy))];
      const candidates = positions.map(([x, y]) => ({ x: box!.x + box!.width * x, y: box!.y + box!.height * y }))
        .filter(p => previousY === null || Math.abs(p.y - previousY) > 20);
      const selected = await map.evaluate((element, candidates) => candidates.find(p => {
        const hit = document.elementFromPoint(p.x, p.y);
        return !!hit && element.contains(hit) && !hit.closest(".leaflet-control, .stn, .leaflet-marker-icon");
      }), candidates);
      if (!selected) {
        const detail = await map.evaluate((element, candidates) => ({
          viewport: [innerWidth, innerHeight, document.documentElement.clientWidth, document.documentElement.clientHeight],
          rect: element.getBoundingClientRect().toJSON(),
          hits: candidates.slice(0, 10).map(p => ({ ...p, hit: document.elementFromPoint(p.x, p.y)?.outerHTML.slice(0, 350) ?? null })),
        }), candidates);
        throw new Error("Nessun punto libero della mappa " + JSON.stringify(detail));
      }
      const { x, y } = selected!;
      previousY = y;
      if (info.project.name.includes("mobile")) await page.touchscreen.tap(x, y); else await page.mouse.click(x, y);
      await expect(panel).toBeVisible({ timeout: 60_000 });
      if (previousLat) await expect(panel).not.toHaveAttribute("data-lat", previousLat, { timeout: 15_000 });
      previousLat = await panel.getAttribute("data-lat");
      values.push(await verify("t2m"));
    }
    expect(new Set(values.map(v => v.toFixed(2))).size).toBeGreaterThan(1);
    const lat = await panel.getAttribute("data-lat"), lon = await panel.getAttribute("data-lon");
    const oldTime = await panel.getAttribute("data-time");
    await page.getByTestId("timeline-next-btn").click({ force: true });
    await expect(panel).not.toHaveAttribute("data-time", oldTime!, { timeout: 60_000 });
    await expect(panel).toHaveAttribute("data-lat", lat!);
    await expect(panel).toHaveAttribute("data-lon", lon!);
    await verify("t2m");
    const mobile = info.project.name.includes("mobile");
    await openControls(page, mode, mobile);
    const option = page.getByTestId("arome-param-option-wind10");
    const group = option.locator("xpath=ancestor::details[1]");
    if (await group.getAttribute("open") === null) await group.locator("summary").click();
    await option.click();
    if (mode === "simple") await expect(page.getByTestId("simple-bottom-sheet")).toBeHidden();
    else if (mobile) await expect(page.getByTestId("mobile-bottom-sheet")).toBeHidden();
    await expect(panel).toHaveAttribute("data-lat", lat!);
    await expect(panel).toHaveAttribute("data-lon", lon!);
    await verify("wind10");
    // Exercise every displayed product against its source at the same point.
    // One browser is sufficient here; the interaction above covers all four.
    if (info.project.name === "chromium-desktop" && mode === "advanced") {
      test.setTimeout(900_000);
      for (const key of Object.keys(manifest.parameters)) {
        if (key === "t2m" || key === "wind10") continue;
        const option = page.getByTestId("arome-param-option-" + (key === "rain_1h" ? "precip_1h" : key));
        const group = option.locator("xpath=ancestor::details[1]");
        if (await group.getAttribute("open") === null) await group.locator("summary").click();
        await option.click();
        await expect(panel).toHaveAttribute("data-lat", lat!);
        await expect(panel).toHaveAttribute("data-lon", lon!);
        if (key !== "cloud_layers") {
          await verify(key, true);
          continue;
        }
        await expect(panel).toHaveAttribute("data-parameter", key, { timeout: 90_000 });
        const valid = Date.parse((await panel.getAttribute("data-time"))!);
        const frame = manifest.frames.find((f: any) => Date.parse(f.valid_time) === valid);
        expect(frame).toBeTruthy();
        for (const layer of ["cloud_low", "cloud_mid", "cloud_high"]) {
          const expected = await sourceValue(request, manifest, layer, frame.lead_hours, Number(lat), Number(lon), proxy);
          const component = page.getByTestId("model-point-component-" + layer);
          await expect(component).toBeVisible({ timeout: 30_000 });
          if (expected === null) await expect(component).toContainText("n.d.");
          else await expect.poll(async () => {
            const value = await component.getAttribute("data-value");
            return value === null ? Infinity : Math.abs(Number(value) - expected);
          }).toBeLessThan(0.000001);
        }
      }
    }
  });
}
