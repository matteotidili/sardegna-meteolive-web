#!/usr/bin/env node
/**
 * Live satellite smoke test for GitHub Pages, with fresh desktop/mobile contexts.
 * Measures the initial WMS frame, a nearby frame switch, and one animation step.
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
  });
  await page.goto(site + "?diagnostica=satellite&satellite-smoke=" + Date.now(), { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.getByTestId("app-root").waitFor({ timeout: 30000 });
  if (mobile) await page.getByTestId("mobile-layers-sheet-trigger").click();
  const startOpen = Date.now();
  await page.getByTestId("layer-toggle-sat-vis06").click();
  if (mobile) await page.keyboard.press("Escape");
  const label = page.getByTestId("timeline-current-label");
  await label.waitFor({ timeout: 60000 });
  await page.waitForFunction(() => {
    const frames = [...document.querySelectorAll("img.leaflet-image-layer")];
    return frames.length === 1 && frames[0].complete && frames[0].naturalWidth >= 2048;
  }, null, { timeout: 60000 });
  const coldOpenMs = Date.now() - startOpen;
  const firstFrame = page.locator("img.leaflet-image-layer").last();
  const firstSrc = await firstFrame.getAttribute("src");
  assert.match(firstSrc || "", /^blob:/, name + ": il raster preparato deve essere visualizzato");
  assert.equal(await page.locator("img.leaflet-image-layer").count(), 1, name + ": deve restare un solo overlay satellitare");
  assert.ok(maps.length >= 1, name + ": deve essere stata inviata una GetMap EUMETSAT");
  assert.equal(maps[0].searchParams.get("width"), "2048", name + ": deve mantenere la risoluzione sorgente nativa");

  const firstTime = await label.innerText();
  const slider = page.getByTestId("radar-timeline-slider");
  const frameReady = (arg) => {
    const labelText = document.querySelector('[data-testid="timeline-current-label"]')?.textContent ?? "";
    const frames = [...document.querySelectorAll("img.leaflet-image-layer")];
    return labelText === arg.time && frames.length === 1 && frames[0].complete
      && frames[0].naturalWidth >= 2048 && frames[0].getAttribute("src") === arg.src;
  };
  const firstMapTime = maps[0].searchParams.get("time");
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

  const firstRequestCount = maps.filter((u) => u.searchParams.get("time") === firstMapTime).length;
  const startWarm = Date.now();
  await slider.press("ArrowRight");
  await page.waitForFunction(frameReady, { time: firstTime, src: firstSrc }, { timeout: 10000 });
  const warmScrubMs = Date.now() - startWarm;
  assert.equal(maps.filter((u) => u.searchParams.get("time") === firstMapTime).length, firstRequestCount,
    name + ": il ritorno al frame già decodificato non deve inviare una nuova GetMap");

  await slider.press("ArrowLeft");
  await page.waitForFunction((arg) => {
    const labelText = document.querySelector('[data-testid="timeline-current-label"]')?.textContent ?? "";
    const frames = [...document.querySelectorAll("img.leaflet-image-layer")];
    return labelText === arg.time && frames.length === 1 && frames[0].complete
      && frames[0].naturalWidth >= 2048 && frames[0].getAttribute("src") === arg.src;
  }, { time: neighborTime, src: neighborSrc }, { timeout: 10000 });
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
  console.log("SATELLITE LIVE " + name, JSON.stringify({
    cold_open_ms: coldOpenMs,
    neighbor_load_ms: neighborLoadMs,
    warm_scrub_ms: warmScrubMs,
    animation_step_ms: animationStepMs,
    map_requests: maps.length,
    native_width: maps[0].searchParams.get("width"),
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
