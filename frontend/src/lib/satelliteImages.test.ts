import { afterEach, expect, it, vi } from "vitest";
import { createSatelliteCache, createSatellitePrefetchScheduler, satelliteMemoryCacheBudget, satelliteNeighbors, satellitePrefetchBudget, satellitePrefetchSequence, satelliteStackUrl, satelliteSandwichUrl, sandwichDay, sandwichDaylight, blendSandwich, isSatelliteImage } from "./satelliteImages";

const imageUrl = (frame: number) => `https://view.eumetsat.int/test?time=${frame}&width=2048&height=1050`;
function mockImages(width = 1400, height = 1000, delayedDecodes = 0) {
  const pending: { image: FakeImage; resolve: () => void; reject: (error: unknown) => void }[] = [];
  const sources = new Map<string, string>();
  const blobSources = new WeakMap<Blob, string>();
  let nextBlob = 0;
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL) => {
    const source = String(input), blob = new Blob([source], { type: "image/png" });
    blobSources.set(blob, source);
    return { ok: true, status: 200, blob: async () => blob } as Response;
  }));
  vi.spyOn(URL, "createObjectURL").mockImplementation((blob) => {
    const objectUrl = `blob:satellite-test-${++nextBlob}`;
    sources.set(objectUrl, blob instanceof Blob ? blobSources.get(blob) ?? "composed frame" : "composed frame");
    return objectUrl;
  });
  let failures = 0;
  class FakeImage {
    src = "";
    crossOrigin = "";
    naturalWidth = width;
    naturalHeight = height;
    decode = vi.fn(() => {
      if ((sources.get(this.src) ?? this.src).includes("time=1") && failures++ === 0 && delayedDecodes === -1) return Promise.reject(new Error("WMS image decode failed"));
      return pending.length < delayedDecodes ? new Promise<void>((resolve, reject) => pending.push({ image: this, resolve, reject })) : Promise.resolve();
    });
  }
  vi.stubGlobal("Image", FakeImage);
  return { pending, sourceOf: (image: FakeImage) => sources.get(image.src) ?? image.src };
}

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

// Reuse is measured by source fetches/cache hits: rendering may clone the
// decoded raster into a new blob URL, so DOM URL identity is not a cache key.
it("shares an in-flight WMS image with display and returns independent cache-hit elements", async () => {
  const { pending } = mockImages(1400, 1000, 2);
  const cache = createSatelliteCache(), source = imageUrl(1);
  const worker = new AbortController(), viewer = new AbortController();
  const preload = cache.prefetch(source, worker.signal);
  const cancelled = expect(preload).rejects.toMatchObject({ name: "AbortError" });
  const prepared = cache.prepare(source, viewer.signal);
  const display = cache.display(source, viewer.signal);
  worker.abort();
  await cancelled;
  pending[0].resolve();
  await prepared;
  pending[1].resolve();
  const first = await display;
  const second = await cache.display(source, viewer.signal);
  expect(first.src).toBe(second.src);
  expect(first).not.toBe(second);
  expect(first.naturalWidth).toBe(1400);
  expect(pending).toHaveLength(2); // one shared source decode and one independent display element
  expect(cache.snapshot()).toMatchObject({ cacheHits: 1, joined: 1, requests: 1, cancelled: 0 });
});

it("limits raw downloads across prefetch and stack, and aborts obsolete requests", async () => {
  const { pending, sourceOf } = mockImages(1400, 1000, 3);
  const cache = createSatelliteCache({ concurrency: 3 });
  const worker = new AbortController();
  const jobs = [1, 2, 3, 4].map((i) => cache.prefetch(imageUrl(i), worker.signal));
  const settled = Promise.allSettled(jobs);
  await vi.waitFor(() => expect(pending.map((entry) => sourceOf(entry.image))).toEqual([imageUrl(1), imageUrl(2)]));
  const viewer = new AbortController();
  const display = cache.display(imageUrl(5), viewer.signal);
  await vi.waitFor(() => expect(pending.map((entry) => sourceOf(entry.image))).toEqual([imageUrl(1), imageUrl(2), imageUrl(5)]));
  worker.abort();
  await settled;
  pending[2].resolve();
  await display;
  expect(pending[0].image.src).toBe("");
  expect(pending[1].image.src).toBe("");
  expect(pending).toHaveLength(3);
  expect(cache.snapshot()).toMatchObject({ peakRequests: 3, cancelled: 4 });
});

it("retries failed frames, evicts by decoded size and treats request dimensions independently", async () => {
  const { pending } = mockImages(10, 10, -1);
  const cache = createSatelliteCache({ maxBytes: 850 });
  const signal = new AbortController().signal;
  await expect(cache.display(imageUrl(1), signal)).rejects.toThrow("decode failed");
  const original = await cache.display(imageUrl(1), signal);
  const resized = await cache.display(imageUrl(1).replace("2048", "1280"), signal);
  expect(resized.src).not.toBe(original.src);
  await cache.display(imageUrl(2), signal);
  expect(cache.snapshot()).toMatchObject({ errors: 1 });
  expect(cache.snapshot().evictions).toBeGreaterThanOrEqual(1);
  expect(cache.snapshot().bytes).toBeLessThanOrEqual(850);
  await cache.display(imageUrl(1), signal);
  expect(pending).toHaveLength(0);
});

it("composes at original dimensions, reuses raw layers between opacities and prefetches nearby frames only", async () => {
  mockImages();
  const draws: number[] = [];
  const context = { globalAlpha: 1, drawImage: () => draws.push(context.globalAlpha) };
  const canvas = { width: 0, height: 0, getContext: () => context,
    toBlob: (done: (value: Blob) => void) => {
      expect([canvas.width, canvas.height]).toEqual([1400, 1000]);
      done(new Blob(["composed"], { type: "image/png" }));
    } };
  vi.stubGlobal("document", { createElement: () => canvas });
  const cache = createSatelliteCache();
  const signal = new AbortController().signal;
  for (const opacity of [0.5, 0.25]) {
    await cache.display(satelliteStackUrl([{ url: imageUrl(1), opacity: 1 }, { url: imageUrl(2), opacity }]), signal);
  }
  expect(draws).toEqual([1, 0.5, 1, 0.25]);
  expect(satelliteNeighbors(8, 19, -1, false)).toEqual([7, 9]);
  expect(satelliteNeighbors(18, 19, 1, true)).toEqual([0, 1, 17]);
  expect(satelliteNeighbors(8, 19, -1, false, true)).toEqual([]);
});

it("limits background frames by direction, playback, device and data-saver settings", () => {
  expect(satelliteNeighbors(8, 19, -1, false).slice(0, satellitePrefetchBudget())).toEqual([7, 9]);
  expect(satelliteNeighbors(8, 19, 1, true).slice(0, satellitePrefetchBudget({ playing: true }))).toEqual([9, 10, 7]);
  expect(satellitePrefetchBudget({ smallViewport: true })).toBe(1);
  expect(satellitePrefetchBudget({ deviceMemoryGb: 2, playing: true })).toBe(2);
  expect(satellitePrefetchBudget({ saveData: true })).toBe(0);
  expect(satelliteNeighbors(8, 19, -1, false, true)).toEqual([]);
});

it("reuses persistent frame blobs after the decoded memory cache is recreated", async () => {
  mockImages();
  const records = new Map<string, Blob>();
  const persistentFrames = {
    get: async (key: string) => records.get(key) ?? null,
    put: async (key: string, blob: Blob) => { records.set(key, blob); },
  };
  const fetchBlob = vi.fn(async (url: string) => new Blob([url], { type: "image/png" }));
  const url = imageUrl(7), signal = new AbortController().signal;
  const first = createSatelliteCache({ persistentFrames, fetchBlob });
  await first.prepare(url, signal);
  await vi.waitFor(() => expect(records.has(url)).toBe(true));

  const second = createSatelliteCache({ persistentFrames, fetchBlob });
  await second.display(url, signal);
  expect(fetchBlob).toHaveBeenCalledTimes(1);
  expect(second.snapshot().diskHits).toBe(1);
});


it("selects solar daylight rather than fixed UTC hours for the sandwich", () => {
  expect(sandwichDay("2026-11-26T11:00:00Z")).toBe(true);
  expect(sandwichDay("2026-11-26T20:00:00Z")).toBe(false);
  expect(sandwichDay("2026-06-21T18:00:00Z")).toBe(true);
  expect(sandwichDay("2026-06-21T23:00:00Z")).toBe(false);
});
it("keeps the official IR thermal colors while adding VIS texture in daylight", () => {
  expect(isSatelliteImage(satelliteSandwichUrl(imageUrl(1),imageUrl(2)))).toBe(true);
  expect(satelliteSandwichUrl(imageUrl(1),imageUrl(2))).not.toBe(satelliteStackUrl([{url:imageUrl(1),opacity:1},{url:imageUrl(2),opacity:1}]));
  const night=new Uint8ClampedArray([128,128,128,255]);
  const thermal=new Uint8ClampedArray([240,25,20,255]);
  blendSandwich(night,thermal,0);
  expect([...night]).toEqual([...thermal]);
  const day=new Uint8ClampedArray([128,128,128,255]);
  blendSandwich(day,thermal,1);
  expect(day[0]).toBeGreaterThan(day[1]);
  expect(day[1]).toBeGreaterThan(day[2]);
  expect(day[3]).toBe(255);
  const twilight=new Uint8ClampedArray([128,128,128,255]);
  blendSandwich(twilight,thermal,0.5);
  expect(twilight[0]).toBeLessThan(thermal[0]);
  expect(twilight[0]).toBeGreaterThan(day[0]);
  expect(satelliteSandwichUrl(imageUrl(1), imageUrl(2), 0.5)).toContain('"opacity":0.5');
  expect(sandwichDaylight("2026-11-26T20:00:00Z")).toBe(0);
  expect(sandwichDaylight("2026-11-26T11:00:00Z")).toBe(1);
});

it("uses the calibrated IR color where the visible raster has no data", () => {
  const transparentVis = new Uint8ClampedArray([0, 0, 0, 0]);
  const thermal = new Uint8ClampedArray([240, 25, 20, 255]);
  blendSandwich(transparentVis, thermal, 1);
  expect([...transparentVis]).toEqual([...thermal]);
});

it("orders and bounds the complete satellite archive by direction and playback", () => {
  expect(satellitePrefetchSequence(3, 8)).toEqual([4, 2, 5, 1, 6, 0, 7]);
  expect(satellitePrefetchSequence(0, 1)).toEqual([]);
  expect(satellitePrefetchSequence(0, 5)).toEqual([1, 4, 2, 3]);
  expect(satellitePrefetchSequence(3, 8, -1)).toEqual([2, 4, 1, 5, 0, 6, 7]);
  expect(satellitePrefetchSequence(3, 8, 1, true)).toEqual([4, 5, 6, 7, 0, 1, 2]);
});

it("adapts decoded-image memory to device limits", () => {
  expect(satelliteMemoryCacheBudget(2, true)).toBe(64 * 1024 * 1024);
  expect(satelliteMemoryCacheBudget(4)).toBe(128 * 1024 * 1024);
  expect(satelliteMemoryCacheBudget(16)).toBe(256 * 1024 * 1024);
});

it("shares in-flight prefetch jobs, reprioritizes them, and respects concurrency", async () => {
  const pending = new Map<string, { resolve: () => void; signal: AbortSignal }>();
  const started: string[] = [];
  const scheduler = createSatellitePrefetchScheduler({
    isPrepared: () => false,
    prefetch: (url, signal) => new Promise<void>((resolve) => {
      started.push(url);
      pending.set(url, { resolve, signal });
      signal.addEventListener("abort", () => resolve(), { once: true });
    }),
  });
  const urls = [0, 1, 2, 3, 4].map(imageUrl);
  const plan = { scope: "visible:viewport-a", urls, index: 0, direction: 1, playing: false, concurrency: 2 };
  scheduler.update(plan);
  expect(started).toEqual([urls[1], urls[4]]);
  scheduler.update({ ...plan, index: 3, direction: -1 });
  expect(scheduler.snapshot()).toMatchObject({ active: 2, concurrency: 2 });
  pending.get(urls[1])!.resolve();
  await vi.waitFor(() => expect(started).toContain(urls[2]));
  expect(started.filter((url) => url === urls[2])).toHaveLength(1);
  scheduler.update({ ...plan, scope: "infrared:viewport-b" });
  expect(pending.get(urls[4])!.signal.aborted).toBe(true);
  scheduler.cancel();
  await vi.waitFor(() => expect(scheduler.snapshot()).toMatchObject({ queued: 0, active: 0, scope: "" }));
});


it("keeps satellite image requests on the Worker archive without browser-side WMS fallback", async () => {
  mockImages();
  const fallback = imageUrl(44);
  const archive = `https://sardegna-meteolive-arome.matteotidili.workers.dev/satellite-frame/ir105/overview/20261205T1620Z.jpg?fallback=${encodeURIComponent(fallback)}`;
  expect(isSatelliteImage(archive)).toBe(true);
  const fetchMock = vi.fn().mockResolvedValue({ ok: false, status: 503 } as Response);
  vi.stubGlobal("fetch", fetchMock);
  const cache = createSatelliteCache();
  await expect(cache.prepare(archive, new AbortController().signal)).rejects.toThrow("Archivio satellitare HTTP 503");
  expect(fetchMock).toHaveBeenCalledOnce();
  expect(fetchMock.mock.calls[0][0]).toBe(archive);
  expect(fetchMock.mock.calls.map(([url]) => url)).not.toContain(fallback);
});
