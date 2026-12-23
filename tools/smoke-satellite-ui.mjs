#!/usr/bin/env node
/**
 * Live satellite smoke test for GitHub Pages, with fresh desktop/mobile contexts.
 * Measures the initial Worker raster, a nearby frame switch, and one animation step.
 */
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const modulePath = process.env.PLAYWRIGHT_MODULE;
if (!modulePath) throw new Error("PLAYWRIGHT_MODULE non impostato");
const { chromium } = await import(pathToFileURL(modulePath).href);
const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE, args: [
  "--no-sandbox", "--enable-webgl", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
] });
const site = process.env.SATELLITE_SITE || "https://matteotidili.github.io/sardegna-meteolive-web/";

async function scenario(name, viewport, mobile) {
  const context = await browser.newContext({ viewport, isMobile: mobile, hasTouch: mobile, serviceWorkers: "block" });
  const page = await context.newPage();
  const errors = [];
  const maps = [];
  const archiveResponses = [];
  const detailResponses = [];
  const diagnostics = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    const s = m.text();
    if (s.startsWith("EUMETSAT ")) {
      try { diagnostics.push(JSON.parse(s.slice("EUMETSAT ".length))); } catch {}
    }
  });
  page.on("request", (request) => {
    const u = new URL(request.url());
    if (u.hostname === "view.eumetsat.int" && u.searchParams.get("request") === "GetMap") maps.push(u);
    // Archive panoramas use /satellite-frame. Native-resolution viewport crops
    // use the bounded Worker proxy; neither path may issue a browser-side WMS.
    if (u.hostname === "sardegna-meteolive-arome.matteotidili.workers.dev") {
      if (u.pathname.startsWith("/satellite-frame/")) archiveResponses.push({ url: u.href, status: null, headers: null });
      if (u.pathname.startsWith("/satellite-detail/")) detailResponses.push({ url: u.href, status: null, headers: null });
    }
  });
  page.on("response", (response) => {
    const u = new URL(response.url());
    if (u.hostname !== "sardegna-meteolive-arome.matteotidili.workers.dev") return;
    const entries = u.pathname.startsWith("/satellite-frame/") ? archiveResponses
      : u.pathname.startsWith("/satellite-detail/") ? detailResponses : null;
    if (!entries) return;
    const request = entries.findLast((entry) => entry.url === u.href && entry.status === null);
    if (request) request.status = response.status();
    if (request) request.headers = response.headers();
  });
  await page.goto(site + "?diagnostica=satellite&satellite-smoke=" + Date.now(), { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.getByTestId("app-root").waitFor({ timeout: 30000 });
  if (mobile) {
    // New users start in simple mode on phones. Reach the satellite product
    // through its intended category instead of the advanced-mode navbar.
    await page.getByTestId("simple-nav-products").click();
    await page.getByTestId("simple-product-satellite").click();
    await page.getByTestId("layer-toggle-sat-vis06").waitFor({ timeout: 30000 });
  }
  const startOpen = Date.now();
  await page.getByTestId("layer-toggle-sat-vis06").click();
  if (mobile) await page.getByTestId("simple-bottom-sheet").waitFor({ state: "hidden", timeout: 10000 });
  const label = page.getByTestId("timeline-current-label");
  await label.waitFor({ timeout: 60000 });
  await page.waitForFunction(() => {
    const frames = [...document.querySelectorAll("img.leaflet-image-layer")];
    return frames.length === 1 && frames[0].complete && frames[0].naturalWidth >= 2048;
  }, null, { timeout: 60000 });
  const coldOpenMs = Date.now() - startOpen;
  const firstFrame = page.locator("img.leaflet-image-layer").last();
  const firstSrc = await firstFrame.getAttribute("src");
  assert.ok(/^blob:/.test(firstSrc || "")
    || /^https:\/\/sardegna-meteolive-arome\.matteotidili\.workers\.dev\/satellite-(?:frame|detail)\//.test(firstSrc || ""),
  name + ": il raster deve provenire dalla cache decodificata o dal Worker Cloudflare");
  assert.equal(await page.locator("img.leaflet-image-layer").count(), 1, name + ": deve restare un solo overlay satellitare");
  assert.ok(archiveResponses.length >= 1 || detailResponses.length >= 1,
    name + ": il frame deve passare dall’archivio o dal proxy ad alta definizione del Worker");
  assert.equal(maps.length, 0, name + ": nessun GetMap diretto dal browser verso EUMETSAT");
  const archiveHit = archiveResponses.some((response) => response.status >= 200 && response.status < 300
    && ["kv", "edge"].includes(response.headers?.["x-satellite-source"]));
  const workerDetail = detailResponses.some((response) => response.status >= 200 && response.status < 300);
  assert.ok(archiveHit || workerDetail,
    name + ": il raster deve essere servito dall’archivio KV, dalla cache edge o dal proxy Worker per i crop nativi");
  for (const response of detailResponses.filter((item) => item.status >= 200 && item.status < 300)) {
    const detailUrl = new URL(response.url);
    assert.equal(detailUrl.searchParams.get("width"), "2048", name + ": il crop Worker deve mantenere la risoluzione nativa");
  }

  const firstTime = await label.innerText();
  const slider = page.getByTestId("radar-timeline-slider");
  const frameReady = (arg) => {
    const labelText = document.querySelector('[data-testid="timeline-current-label"]')?.textContent ?? "";
    const frames = [...document.querySelectorAll("img.leaflet-image-layer")];
    return labelText === arg.time && frames.length === 1 && frames[0].complete && frames[0].naturalWidth >= 2048;
  };
  const firstArchiveUrl = archiveResponses[0]?.url ?? null;
  const startNeighbor = Date.now();
  await slider.press("ArrowLeft");
  await page.waitForFunction((arg) => {
    const labelText = document.querySelector('[data-testid="timeline-current-label"]')?.textContent ?? "";
    const frames = [...document.querySelectorAll("img.leaflet-image-layer")];
    return labelText !== arg.time && frames.length === 1 && frames[0].complete
      && frames[0].naturalWidth >= 2048 && frames[0].getAttribute("src") !== arg.src;
  }, { time: firstTime, src: firstSrc }, { timeout: 30000 });
  const neighborLoadMs = Date.now() - startNeighbor;
  const neighborTime = await label.innerText();
  const neighborSrc = await page.locator("img.leaflet-image-layer").last().getAttribute("src");

  const firstArchiveRequestCount = firstArchiveUrl
    ? archiveResponses.filter((entry) => entry.url === firstArchiveUrl).length : 0;
  const firstDetailUrl = detailResponses[0]?.url ?? null;
  const firstDetailRequestCount = firstDetailUrl
    ? detailResponses.filter((entry) => entry.url === firstDetailUrl).length : 0;
  const startWarm = Date.now();
  await slider.press("ArrowRight");
  await page.waitForFunction(frameReady, { time: firstTime, src: firstSrc }, { timeout: 10000 });
  const warmScrubMs = Date.now() - startWarm;
  if (firstArchiveUrl) assert.equal(archiveResponses.filter((entry) => entry.url === firstArchiveUrl).length, firstArchiveRequestCount,
    name + ": il ritorno al frame già decodificato non deve richiedere di nuovo il frame all’archivio");
  // A neighbor-frame prefetch may finish while the slider returns to the cached
  // image. Assert the selected archived/cropped frame itself was not requested again.
  if (firstDetailUrl) assert.equal(detailResponses.filter((entry) => entry.url === firstDetailUrl).length, firstDetailRequestCount,
    name + ": il ritorno al frame già decodificato non deve richiedere di nuovo il crop al Worker");
  const reusedSrc = await page.locator("img.leaflet-image-layer").last().getAttribute("src") || "";
  assert.ok(/^blob:/.test(reusedSrc)
    || /^https:\/\/sardegna-meteolive-arome\.matteotidili\.workers\.dev\/satellite-(?:frame|detail)\//.test(reusedSrc),
  name + ": il frame riutilizzato deve restare disponibile come raster pronto");
  assert.equal(maps.length, 0, name + ": lo scorrimento non deve generare GetMap dirette dal browser");

  await slider.press("ArrowLeft");
  await page.waitForFunction((arg) => {
    const labelText = document.querySelector('[data-testid="timeline-current-label"]')?.textContent ?? "";
    const frames = [...document.querySelectorAll("img.leaflet-image-layer")];
    return labelText === arg.time && frames.length === 1 && frames[0].complete
      && frames[0].naturalWidth >= 2048;
  }, { time: neighborTime }, { timeout: 10000 });
  const beforePlay = await label.innerText();
  const beforePlaySrc = await page.locator("img.leaflet-image-layer").last().getAttribute("src");
  const startAnimation = Date.now();
  const play = page.getByTestId("radar-timeline-play-btn");
  await play.click();
  await page.waitForFunction((arg) => {
    const labelText = document.querySelector('[data-testid="timeline-current-label"]')?.textContent ?? "";
    const frames = [...document.querySelectorAll("img.leaflet-image-layer")];
    return labelText !== arg.time && frames.length === 1 && frames[0].complete
      && frames[0].naturalWidth >= 2048 && frames[0].getAttribute("src") !== arg.src;
  }, { time: beforePlay, src: beforePlaySrc }, { timeout: 30000 });
  const animationStepMs = Date.now() - startAnimation;
  await play.click();

  assert.deepEqual(errors, [], name + ": errori JavaScript");
  assert.equal(maps.length, 0, name + ": nessun GetMap diretto dal browser verso EUMETSAT durante l’animazione");
  console.log("SATELLITE LIVE " + name, JSON.stringify({
    cold_open_ms: coldOpenMs,
    neighbor_load_ms: neighborLoadMs,
    warm_scrub_ms: warmScrubMs,
    animation_step_ms: animationStepMs,
    direct_browser_wms_requests: maps.length,
    archive_requests: archiveResponses.length,
    archive_statuses: archiveResponses.map((response) => response.status),
    detail_requests: detailResponses.length,
    detail_statuses: detailResponses.map((response) => response.status),
    native_width: detailResponses[0] ? new URL(detailResponses[0].url).searchParams.get("width") : "archivio",
    raster: await firstFrame.evaluate((img) => ({ width: img.naturalWidth, height: img.naturalHeight })),
    cache: diagnostics.at(-1) ?? null,
    errors,
  }));
  await context.close();
}

try {
  await scenario("desktop", { width: 1440, height: 900 }, false);
  await scenario("mobile", { width: 390, height: 844 }, true);
  console.log("SMOKE SATELLITE OK");
} finally {
  await browser.close();
}
