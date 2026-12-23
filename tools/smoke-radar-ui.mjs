#!/usr/bin/env node
/**
 * Browser smoke checks della vera GitHub Pages (non mock di componenti).
 * Copre 2D desktop/mobile, selezione radar, grafico e apertura in 3D.
 */
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";

const modulePath = process.env.PLAYWRIGHT_MODULE;
if (!modulePath) throw new Error("PLAYWRIGHT_MODULE non impostato");
const { chromium } = await import(pathToFileURL(modulePath).href);
const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE, args: [
  "--no-sandbox", "--enable-webgl", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
] });
const url = process.env.RADAR_SITE || "https://matteotidili.github.io/sardegna-meteolive-web/";


// Scarta i badge delle stazioni e i controlli flottanti: sono elementi
// interattivi distinti dal raster radar e non devono perdere i propri clic.
async function clickFreeMapPoint(page, selector) {
  const result = await page.locator(selector).evaluate((container) => {
    const rect = container.getBoundingClientRect();
    const candidates = [[0.45,0.39],[0.55,0.36],[0.40,0.48],[0.58,0.47],[0.49,0.56],
      [0.35,0.55],[0.61,0.56],[0.48,0.66],[0.37,0.66],[0.63,0.69]];
    // Griglia di ricerca più ampia: sui telefoni molti pixel sono occupati
    // contemporaneamente da badge di stazioni, radar timeline e menu flottanti.
    for (let y = 0.16; y <= 0.81; y += 0.06)
      for (let x = 0.12; x <= 0.88; x += 0.07)
        candidates.push([x,y]);
    const blocked = ".stn, .leaflet-marker-icon, .leaflet-popup, .leaflet-control, .maplibregl-marker, aside, button, [role=dialog], [data-testid=radar-point-panel], .hydro-marker";
    const reasons = {};
    for (const [fx,fy] of candidates) {
      const x = rect.left + fx*rect.width, y = rect.top+fy*rect.height;
      const target = document.elementFromPoint(x,y);
      if (!target) continue;
      if (!container.contains(target)) {
        const key = "outside:" + (target?.getAttribute("data-testid") || target?.tagName || "?");
        reasons[key] = (reasons[key] || 0) + 1;
        continue;
      }
      if (target.closest(blocked)) {
        reasons.blocked = (reasons.blocked || 0) + 1;
        continue;
      }
      return { x, y, target: target.tagName };
    }
    throw new Error("Nessun pixel mappa libero dai marker disponibili: "+JSON.stringify(reasons));
  });
  console.log("RADAR MAP CLICK",selector,JSON.stringify(result));
  await page.mouse.click(result.x,result.y);
}

async function scenario(name, viewport, mobile) {
  const context = await browser.newContext({
    viewport, isMobile: mobile, hasTouch: mobile,
    serviceWorkers: "block", ignoreHTTPSErrors: process.env.RADAR_SMOKE_IGNORE_HTTPS_ERRORS === "1",
  });
  const page = await context.newPage();
  const errors = [];
  const mapErrors = [];
  const failedRequests = [];
  const radarTileResponses = [];
  const basemapResponses = [];
  const fontResponses = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" && /maplibre|radar|tile|webgl|map/i.test(message.text())) mapErrors.push(message.text());
  });
  page.on("requestfailed", (request) => {
    if (/dpc-radar|mapterhorn|maplibre|opendata/i.test(request.url())) {
      failedRequests.push({ url: request.url(), error: request.failure()?.errorText });
    }
  });
  page.on("response", (response) => {
    const url = new URL(response.url());
    if (url.hostname === "s3-prod-dpc-radar-webp-cache.s3.eu-south-1.amazonaws.com") {
      radarTileResponses.push({ status: response.status(), url: response.url() });
    }
    if (url.hostname === "tiles.openfreemap.org" || url.hostname === "tiles.mapterhorn.com") {
      basemapResponses.push({ host: url.hostname, status: response.status(), path: url.pathname });
    }
    if (url.hostname === "tiles.openfreemap.org" && url.pathname.includes("/fonts/")) {
      fontResponses.push({ status: response.status(), path: url.pathname });
    }
  });
  console.log("SCENARIO",name);
  await page.goto(url + "?radar-smoke=" + Date.now(), { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.getByTestId("app-root").waitFor({ timeout: 30000 });
  // CI launches Chromium with SwiftShader. Confirm the real WebGL vector path
  // and at least one Mapterhorn elevation tile before exercising the overlay.
  await page.waitForFunction(() => {
    const attribution = document.querySelector(".leaflet-control-attribution")?.textContent ?? "";
    return attribution.includes("OpenFreeMap") && !!document.querySelector(".maplibregl-canvas");
  }, undefined, { timeout: 30000 });
  await page.waitForFunction(() => performance.getEntriesByType("resource").some((entry) => {
    const url = new URL(entry.name);
    return url.hostname === "tiles.mapterhorn.com" && url.pathname !== "/tilejson.json";
  }), undefined, { timeout: 30000 });
  console.log("MAPLIBRE BASEMAP OK", name, JSON.stringify(await page.evaluate(() => {
    const resources = performance.getEntriesByType("resource").map((entry) => entry.name);
    const stationCount = document.body.innerText.match(/(\d+)\s+stazioni/i)?.[1] ?? null;
    return {
      webglCanvas: document.querySelectorAll(".maplibregl-canvas").length,
      visibleMarkers: document.querySelectorAll(".stn").length,
      stationCount,
      openFreeMapRequests: resources.filter((url) => url.includes("tiles.openfreemap.org/")).length,
      openFreeMapVectorTiles: resources.filter((url) => url.includes("tiles.openfreemap.org/planet/") && url.endsWith(".pbf")).length,
      mapterhornRequests: resources.filter((url) => url.includes("tiles.mapterhorn.com/")).length,
      mapterhornElevationTiles: resources.filter((url) => url.includes("tiles.mapterhorn.com/") && !url.endsWith("/tilejson.json")).length,
      attribution: document.querySelector(".leaflet-control-attribution")?.textContent ?? null,
    };
  })));
  const source = await page.evaluate(async () => {
    const manifestUrl = "https://raw.githubusercontent.com/matteotidili/sardegna-meteolive-data/main/data/radar_points/manifest.json";
    const r = await fetch(manifestUrl, { cache: "no-store" });
    if (!r.ok) return { status: r.status, png: false };
    const m = await r.json();
    const f = m.frames?.VMI?.at(-1)?.file;
    if (!f) return { status: r.status, png: false };
    const rr = await fetch("https://raw.githubusercontent.com/matteotidili/sardegna-meteolive-data/main/" + f);
    if (!rr.ok) return { status: r.status, png: false, pngStatus: rr.status };
    const img = await createImageBitmap(await rr.blob());
    try {
      const c = document.createElement("canvas");
      c.width = img.width; c.height = img.height;
      const ctx = c.getContext("2d", { willReadFrequently: true });
      if (!ctx) return { status: r.status, png: false };
      ctx.drawImage(img, 0, 0);
      const sample = ctx.getImageData(0, 0, 1, 1).data;
      return { status: r.status, png: true, width: img.width, height: img.height,
               point: [sample[0], sample[1], sample[2], sample[3]] };
    } finally { img.close(); }
  });
  assert.equal(source.status, 200, "Catalogo radar originale deve essere accessibile dal browser");
  assert.equal(source.png, true, "File PNG numerico deve essere leggibile dal canvas senza blocco CORS");
  console.log("NUMERIC CORS+CANVAS OK", JSON.stringify(source));

  if (mobile) {
    // Mobile newcomers use the simple mode; open radar from its own category.
    await page.getByTestId("simple-nav-products").click();
    await page.getByTestId("simple-product-radar").click();
    await page.getByTestId("layer-toggle-radar-vmi").click();
    await page.getByTestId("simple-bottom-sheet").waitFor({ state: "hidden", timeout: 10000 });
  }
  if (!mobile) {
    await page.waitForFunction(() => /\d+\s+stazioni/i.test(document.body.innerText), undefined, { timeout: 30000 });
    assert.equal(await page.getByText(/Agro di Aratha/i).count(), 0, "Agro di Aratha deve restare esclusa dalla webapp");
  }
  if (!mobile) await page.getByTestId("layer-toggle-radar-vmi").click();
  await page.getByTestId("timeline-player").getByText("Radar DPC VMI · osservato").waitFor({ timeout: 90000 });

  const canvas = page.getByTestId("map-canvas");
  await canvas.waitFor({ timeout: 30000 });
  const bounds = await canvas.boundingBox();
  assert(bounds && bounds.width > 150 && bounds.height > 100);
  await page.evaluate(() => {
    window.__radarClickDebug = [];
    document.querySelector('[data-testid="map-canvas"]')?.addEventListener("click", (e) => {
      window.__radarClickDebug.push({ target: e.target?.tagName, x: e.clientX, y: e.clientY });
    });
  });
  const waitForFrame = (timeout) => page.waitForFunction(() => /\d\d:\d\d/.test(document.querySelector('[data-testid="timeline-current-label"]')?.textContent ?? ""), undefined, { timeout });
  await waitForFrame(30000);
  await clickFreeMapPoint(page, '[data-testid="map-canvas"]');
  try {
    await page.getByTestId("radar-point-panel").waitFor({ timeout: 9000 });
    const pointPanel = page.getByTestId("radar-point-panel");
    await pointPanel.getByText("Riflettività massima verticale", { exact: true }).waitFor({ timeout: 9000 });
    await pointPanel.getByText("dBZ", { exact: true }).first().waitFor({ timeout: 9000 });
    assert.equal(await pointPanel.getByText("Intensità pluviometrica").count(), 0);
    assert.equal(await page.getByTestId("radar-point-panel").getByText("Equivalente teorico Marshall–Palmer").count(), 0);
  } catch (error) {
    console.log("RADAR DEBUG", name, JSON.stringify(await page.evaluate(() => ({
      clicks: window.__radarClickDebug, title: document.title,
      panelCount: document.querySelectorAll('[data-testid="radar-point-panel"]').length,
      vmiToggle: document.querySelector('[data-testid="layer-toggle-radar-vmi"]')?.getAttribute("aria-pressed"),
      mapClass: document.querySelector('[data-testid="map-canvas"]')?.className,
      mapCenter: document.elementFromPoint(window.innerWidth/2,window.innerHeight*0.54)?.outerHTML.slice(0,350),
    }))));
    console.log("PAGE ERRORS",name,JSON.stringify(errors));
    throw error;
  }
  await page.getByTestId("radar-hours-1").click();
  await page.getByTestId("radar-chart-toggle").click();
  await page.getByTestId("radar-chart-toggle").click();
  console.log("RADAR 2D PANEL OK",name);

  // Richiudiamo il pannello affinché non intercetti i controlli della mappa.
  await page.getByTestId("radar-point-close").click();
  const markers = page.locator('[data-testid="map-canvas"] .stn');
  if (mobile) {
    // In modalità semplice le animazioni nascondono intenzionalmente le stazioni.
    await markers.first().waitFor({ state: "detached", timeout: 10000 });
    await page.getByTestId("simple-advanced-toggle").click();
    await page.getByTestId("timeline-player").getByText("Radar DPC VMI · osservato").waitFor();
    await waitForFrame(30000);
  }
  await markers.first().waitFor({ state: "visible", timeout: 20000 });
  const stationBadges2D = await markers.count();
  assert.ok(stationBadges2D > 0, "Le stazioni devono restare visibili nella vista 2D");
  if (!mobile) await page.setViewportSize({ width: 1100, height: 675 });
  const switchTo3DAt = Date.now();
  const resourceStart = await page.evaluate(() => performance.now());
  await page.getByTestId("map-mode-toggle").click();
  const canvas3D = page.getByTestId("map-canvas-3d");
  await canvas3D.waitFor({ timeout: 25000 });
  await page.waitForFunction(() => !!document.querySelector('[data-testid="map-canvas-3d"] .maplibregl-canvas'), undefined, { timeout: 25000 });
  await page.waitForFunction(() => {
    const element = document.querySelector('[data-testid="map-canvas-3d"]');
    return !!element && (element.querySelectorAll(".stn").length > 0 || Number(element.dataset.stationCount ?? 0) > 0);
  }, undefined, { timeout: 30000 });
  await page.waitForFunction(() => {
    const element = document.querySelector('[data-testid="map-canvas-3d"]');
    return !!element && (element.dataset.stationCount !== undefined || element.querySelectorAll(".stn").length > 0);
  }, undefined, { timeout: 30000 });
  await page.waitForFunction(() => performance.getEntriesByType("resource")
    .some((entry) => new URL(entry.name).pathname.includes("/fonts/")), undefined, { timeout: 30000 });
  assert.ok(fontResponses.some((response) => response.status === 200), "I glyph OpenFreeMap dei valori devono caricarsi correttamente");
  const renderer3D = await canvas3D.getAttribute("data-station-renderer");
  const stationBadges3D = renderer3D === "webgl-symbol"
    ? Number(await canvas3D.getAttribute("data-station-count"))
    : await canvas3D.locator(".stn").count();
  assert.equal(stationBadges3D, stationBadges2D, "La vista 3D deve mantenere tutti i marker meteorologici della 2D");
  if (renderer3D === "webgl-symbol") {
    assert.equal(await canvas3D.locator(".stn").count(), 0, "Le stazioni 3D devono usare il rendering WebGL, senza marker DOM individuali");
  }
  const b3 = await canvas3D.boundingBox();
  assert(b3 && b3.width > 150 && b3.height > 100);
  const ready3DAt = Date.now();
  const gesturePoint = await page.evaluate(() => {
    const container = document.querySelector('[data-testid="map-canvas-3d"]');
    if (!container) throw new Error("Contenitore 3D non trovato");
    const rect = container.getBoundingClientRect();
    const blocked = ".maplibregl-marker, .leaflet-marker-icon, .leaflet-control, aside, button, [role=dialog], [data-testid=radar-point-panel]";
    for (let y = 0.3; y <= 0.7; y += 0.08) for (let x = 0.28; x <= 0.72; x += 0.08) {
      const px = rect.left + rect.width * x, py = rect.top + rect.height * y;
      const target = document.elementFromPoint(px, py);
      if (target && container.contains(target) && !target.closest(blocked)) return { x: px, y: py };
    }
    throw new Error("Nessun punto libero per il benchmark 3D");
  });
  await page.evaluate(() => {
    window.__map3dFrameTimes = [];
    window.__map3dFrameCollect = true;
    let previous = null;
    const sample = (time) => {
      if (!window.__map3dFrameCollect) return;
      if (previous !== null) window.__map3dFrameTimes.push(time - previous);
      previous = time;
      requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  });
  await page.mouse.move(gesturePoint.x, gesturePoint.y);
  for (let i = 0; i < 6; i++) {
    await page.mouse.wheel(0, i % 2 ? 105 : -105);
    if (i === 0) {
      await page.waitForFunction(() => {
        const element = document.querySelector('[data-testid="map-canvas-3d"]');
        return Number(element?.dataset.renderScale ?? 0) < window.devicePixelRatio;
      }, undefined, { timeout: 5000 });
    }
    await page.waitForTimeout(180);
  }
  await page.mouse.move(gesturePoint.x, gesturePoint.y);
  await page.mouse.down();
  await page.mouse.move(gesturePoint.x + 54, gesturePoint.y + 32, { steps: 8 });
  await page.mouse.up();
  await page.mouse.move(gesturePoint.x, gesturePoint.y);
  await page.mouse.down({ button: "right" });
  await page.mouse.move(gesturePoint.x + 35, gesturePoint.y - 20, { steps: 6 });
  await page.mouse.up({ button: "right" });
  await page.waitForTimeout(350);
  const idlePixelRatio = Number(await canvas3D.getAttribute("data-render-scale"));
  const devicePixelRatio = await page.evaluate(() => window.devicePixelRatio);
  assert.equal(idlePixelRatio, devicePixelRatio, "La risoluzione massima deve essere ripristinata a mappa ferma");
  const navigation3D = await page.evaluate(({ resourceStart, readyMs }) => {
    window.__map3dFrameCollect = false;
    const samples = window.__map3dFrameTimes ?? [];
    const sorted = [...samples].sort((a, b) => a - b);
    const percentile = (p) => sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * p))] : null;
    const resources = performance.getEntriesByType("resource").filter((entry) => entry.startTime >= resourceStart).map((entry) => entry.name);
    const memory = performance.memory?.usedJSHeapSize ?? null;
    const missed = samples.reduce((sum, dt) => sum + Math.max(0, Math.round(dt / (1000 / 60)) - 1), 0);
    return {
      startup_ms: readyMs,
      raf_samples: samples.length,
      mean_fps: samples.length ? Math.round(1000 / (samples.reduce((a, b) => a + b, 0) / samples.length) * 10) / 10 : null,
      frame_ms_p50: percentile(0.5), frame_ms_p95: percentile(0.95), frame_ms_max: sorted.at(-1) ?? null,
      estimated_missed_frames: missed,
      long_frame_ratio: samples.length ? Math.round(1000 * samples.filter((dt) => dt > 33.3).length / samples.length) / 1000 : null,
      dom_station_badges: document.querySelectorAll('[data-testid="map-canvas-3d"] .stn').length,
      webgl_symbol_stations: Number(document.querySelector('[data-testid="map-canvas-3d"]')?.dataset.stationCount ?? 0),
      station_renderer: document.querySelector('[data-testid="map-canvas-3d"]')?.dataset.stationRenderer ?? null,
      device_pixel_ratio: window.devicePixelRatio,
      restored_pixel_ratio: Number(document.querySelector('[data-testid="map-canvas-3d"]')?.dataset.renderScale ?? 0),
      maplibre_markers: document.querySelectorAll('[data-testid="map-canvas-3d"] .maplibregl-marker').length,
      used_heap_bytes: memory,
      openfreemap_resources: resources.filter((name) => name.includes("tiles.openfreemap.org/")).length,
      mapterhorn_resources: resources.filter((name) => name.includes("tiles.mapterhorn.com/") && !name.endsWith("/tilejson.json")).length,
    };
  }, { resourceStart, readyMs: ready3DAt - switchTo3DAt });
  assert.ok(navigation3D.raf_samples >= 30, "Il benchmark deve raccogliere frame effettivi durante le interazioni 3D");
  console.log("MAP 3D NAVIGATION", name, JSON.stringify(navigation3D));
  try {
    await waitForFrame(65000);
  } catch (error) {
    const mapState = await page.evaluate(() => ({
      canvases: document.querySelectorAll(".maplibregl-canvas").length,
      mapErrors: document.querySelectorAll(".maplibregl-canvas-container").length,
      sourceErrors: [...document.querySelectorAll("[data-testid='timeline-player']")].map((e) => e.innerText),
      attribution: document.querySelector(".maplibregl-ctrl-attrib")?.textContent ?? null,
      leafletAttribution: document.querySelector(".leaflet-control-attribution")?.textContent ?? null,
      stationMarkers: document.querySelectorAll(".stn").length,
    }));
    console.log("RADAR 3D STATUS", name, JSON.stringify({
      player: await page.getByTestId("timeline-player").innerText(),
      mapState,
      errors: errors.slice(0, 8),
      mapErrors: mapErrors.slice(0, 12),
      failedRequests: failedRequests.slice(0, 12),
      radarTileResponses: radarTileResponses.slice(0, 20),
      basemapResponses: basemapResponses.slice(0, 20),
    }));
    throw error;
  }
  await clickFreeMapPoint(page, '[data-testid="map-canvas-3d"]');
  await page.getByTestId("radar-point-panel").waitFor({ timeout: 20000 });
  console.log("RADAR 3D PANEL OK",name);
  assert.deepEqual(errors, [], `Errori applicativi durante la sequenza radar ${name}`);
  await context.close();
}

async function rasterFallbackScenario() {
  const context = await browser.newContext({ viewport: { width: 1100, height: 675 } });
  await context.route("https://tiles.openfreemap.org/**", (route) => route.abort());
  const page = await context.newPage();
  await page.goto(url + "?radar-smoke=fallback-" + Date.now(), { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.getByTestId("app-root").waitFor({ timeout: 30000 });
  await page.waitForFunction(() => [...document.querySelectorAll("img.leaflet-tile")]
    .some((image) => image.src.includes("arcgisonline.com") && image.complete && image.naturalWidth > 0), undefined, { timeout: 30000 });
  await page.waitForFunction(() => document.querySelectorAll(".stn").length > 0, undefined, { timeout: 30000 });
  const mapState = await page.evaluate(() => ({
    rasterTiles: [...document.querySelectorAll("img.leaflet-tile")]
      .filter((image) => image.src.includes("arcgisonline.com") && image.complete && image.naturalWidth > 0).length,
    stationMarkers: document.querySelectorAll(".stn").length,
    attribution: document.querySelector(".leaflet-control-attribution")?.textContent ?? "",
  }));
  assert.ok(mapState.rasterTiles > 0, "il raster Esri deve restare visibile se OpenFreeMap non risponde");
  assert.ok(mapState.attribution.includes("Esri"), "l’attribuzione del raster di ripiego deve rimanere visibile");
  console.log("RASTER FALLBACK OK", JSON.stringify(mapState));
  await context.close();
}

try {
  await scenario("desktop", { width: 1440, height: 900 }, false);
  await scenario("mobile", { width: 390, height: 844 }, true);
  await rasterFallbackScenario();
  console.log("SMOKE RADAR OK");
} finally {
  await browser.close();
}
