import { blendSandwich } from "./satelliteBlend";
import { persistentSatelliteFrames, type PersistentSatelliteFrames } from "./persistentSatelliteFrames";

export { blendSandwich } from "./satelliteBlend";

// The key is the complete original GetMap URL, including product, time,
// projection, bounds, format and dimensions. A stack has its own opacity key.
export const isSatelliteImage = (url: string) => url.startsWith("https://view.eumetsat.int/")
  || url.startsWith("https://sardegna-meteolive-arome.matteotidili.workers.dev/satellite-frame/")
  || url.startsWith("satellite-stack:") || url.startsWith("satellite-sandwich:");
type Layer = { url: string; opacity: number };
type Priority = "display" | "prefetch";
type Raster = { image: HTMLImageElement; url: string; bytes: number; objectUrl?: boolean };
type Entry = { controller: AbortController; promise: Promise<Raster>; users: number; priority: Priority; raster?: Raster };
type Download = { entry: Entry; run: () => Promise<Raster>; resolve: (value: Raster) => void; reject: (error: unknown) => void };
const abortError = () => new DOMException("Richiesta satellitare annullata", "AbortError");

export function satelliteStackUrl(layers: Layer[]): string {
  return layers.length === 1 && layers[0].opacity === 1 ? layers[0].url : "satellite-stack:" + JSON.stringify(layers);
}

export function satelliteSandwichUrl(visible: string, infrared: string, daylight = 1): string {
  return "satellite-sandwich:" + JSON.stringify([{ url: visible, opacity: Math.max(0, Math.min(1, daylight)) }, { url: infrared, opacity: 1 }]);
}

// Solar elevation at the centre of Sardinia; VIS contribution fades in through twilight.
export function sandwichSolarElevation(time: string): number {
  const d = new Date(time), day = (d.getTime() - Date.UTC(d.getUTCFullYear(), 0, 1)) / 86400000 + 1;
  const h = d.getUTCHours() + d.getUTCMinutes()/60 + d.getUTCSeconds()/3600;
  const g = 2*Math.PI/365*(day-1), lat=39.9*Math.PI/180;
  const eq=229.18*(.000075+.001868*Math.cos(g)-.032077*Math.sin(g)-.014615*Math.cos(2*g)-.040849*Math.sin(2*g));
  const dec=.006918-.399912*Math.cos(g)+.070257*Math.sin(g)-.006758*Math.cos(2*g)+.000907*Math.sin(2*g)-.002697*Math.cos(3*g)+.00148*Math.sin(3*g);
  const ha=(h*60+eq+36-720)*Math.PI/720;
  return Math.asin(Math.sin(lat)*Math.sin(dec)+Math.cos(lat)*Math.cos(dec)*Math.cos(ha))*180/Math.PI;
}

export function sandwichDaylight(time: string): number {
  return Math.max(0, Math.min(1, (sandwichSolarElevation(time) + 6) / 16));
}

export function sandwichDay(time: string): boolean {
  return sandwichSolarElevation(time) > 5;
}

function layersOf(url: string): Layer[] | null {
  const prefix = url.startsWith("satellite-stack:") ? "satellite-stack:" : url.startsWith("satellite-sandwich:") ? "satellite-sandwich:" : null;
  return prefix ? JSON.parse(url.slice(prefix.length)) as Layer[] : null;
}

async function decode(url: string, signal: AbortSignal, image = new Image()) {
  signal.throwIfAborted();
  let rejectAbort!: (reason: unknown) => void;
  const aborted = new Promise<never>((_, reject) => { rejectAbort = reject; });
  const abort = () => { image.src = ""; rejectAbort(abortError()); };
  signal.addEventListener("abort", abort, { once: true });
  try {
    image.crossOrigin = "anonymous";
    image.src = url;
    await Promise.race([image.decode(), aborted]);
    signal.throwIfAborted();
    return image;
  } finally {
    signal.removeEventListener("abort", abort);
  }
}

async function fromBlob(blob: Blob, signal: AbortSignal): Promise<Raster> {
  const url = URL.createObjectURL(blob);
  try {
    const image = await decode(url, signal);
    return { image, url, bytes: blob.size + image.naturalWidth * image.naturalHeight * 4, objectUrl: true };
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
}

async function fetchSatelliteBlob(url: string, signal: AbortSignal) {
  let response: Response;
  const archive = url.startsWith("https://sardegna-meteolive-arome.matteotidili.workers.dev/satellite-frame/");
  let fallback: string | null = null;
  if (archive) {
    try {
      const parsed = new URL(url);
      const candidate = parsed.searchParams.get("fallback");
      if (candidate && new URL(candidate).origin === "https://view.eumetsat.int") fallback = candidate;
    } catch { /* Invalid archive fallback is ignored. */ }
  }
  try {
    response = await fetch(url, { mode: "cors", credentials: "omit", cache: "force-cache", signal });
    if (!response.ok) throw new Error(`Archivio satellitare HTTP ${response.status}`);
  } catch (error) {
    if (!fallback || signal.aborted) throw error;
    response = await fetch(fallback, { mode: "cors", credentials: "omit", cache: "force-cache", signal });
    if (!response.ok) throw new Error(`EUMETSAT ha restituito HTTP ${response.status}`);
  }
  const blob = await response.blob();
  if (!blob.size || (blob.type && !blob.type.startsWith("image/"))) throw new Error("La risposta satellitare non contiene un'immagine valida");
  return blob;
}

type WorkerJob = { resolve: (blob: Blob) => void; reject: (error: unknown) => void };
let sandwichWorker: Worker | null = null;
let sandwichJobId = 0;
const sandwichJobs = new Map<number, WorkerJob>();

function getSandwichWorker() {
  if (sandwichWorker) return sandwichWorker;
  const worker = new Worker(new URL("./satelliteBlend.worker.ts", import.meta.url), { type: "module" });
  worker.onmessage = (event: MessageEvent<{ id: number; blob?: Blob; error?: string }>) => {
    const job = sandwichJobs.get(event.data.id);
    if (!job) return;
    sandwichJobs.delete(event.data.id);
    if (event.data.blob) job.resolve(event.data.blob);
    else job.reject(new Error(event.data.error ?? "Composizione Sandwich non riuscita"));
  };
  worker.onerror = (event) => {
    const error = new Error(event.message || "Worker satellitare non disponibile");
    for (const job of sandwichJobs.values()) job.reject(error);
    sandwichJobs.clear();
    worker.terminate();
    if (sandwichWorker === worker) sandwichWorker = null;
  };
  sandwichWorker = worker;
  return worker;
}

async function blendInWorker(visible: HTMLImageElement, thermal: HTMLImageElement, daylight: number, signal: AbortSignal): Promise<Blob | null> {
  if (typeof Worker === "undefined" || typeof createImageBitmap === "undefined" || typeof OffscreenCanvas === "undefined") return null;
  const [visibleBitmap, thermalBitmap] = await Promise.all([createImageBitmap(visible), createImageBitmap(thermal)]);
  if (signal.aborted) { visibleBitmap.close(); thermalBitmap.close(); throw abortError(); }
  let worker: Worker;
  try { worker = getSandwichWorker(); }
  catch { visibleBitmap.close(); thermalBitmap.close(); return null; }
  const id = ++sandwichJobId;
  return await new Promise<Blob>((resolve, reject) => {
    const finish = (error?: unknown, blob?: Blob) => {
      signal.removeEventListener("abort", onAbort);
      sandwichJobs.delete(id);
      if (error) reject(error);
      else resolve(blob!);
    };
    const onAbort = () => finish(abortError());
    sandwichJobs.set(id, { resolve: (blob) => finish(undefined, blob), reject: (error) => finish(error) });
    signal.addEventListener("abort", onAbort, { once: true });
    worker.postMessage({ id, visible: visibleBitmap, thermal: thermalBitmap, daylight }, [visibleBitmap, thermalBitmap]);
  });
}

// EUMETSAT can take ~35 seconds to render a native 2048 px regional WMS image.
// Do not abort that upstream render before the scientific-resolution frame arrives.
export function createSatelliteCache({ maxBytes = 256 * 1024 * 1024, maxImages = 72, concurrency = 4, timeout = 60_000,
  persistentFrames = persistentSatelliteFrames, fetchBlob = fetchSatelliteBlob,
}: { maxBytes?: number; maxImages?: number; concurrency?: number; timeout?: number;
  persistentFrames?: PersistentSatelliteFrames; fetchBlob?: (url: string, signal: AbortSignal) => Promise<Blob> } = {}) {
  const images = new Map<string, Entry>();
  const queue: Download[] = [];
  let active = 0, activePrefetch = 0, bytes = 0;
  const stats = { selections: 0, cacheHits: 0, diskHits: 0, diskWrites: 0, diskErrors: 0, joined: 0,
    requests: 0, completed: 0, errors: 0, cancelled: 0, prefetched: 0, responseMs: 0, peakRequests: 0, evictions: 0 };
  const snapshot = () => ({ ...stats, bytes, active, queued: queue.length });

  function drain() {
    while (active < concurrency) {
      const foreground = queue.findIndex(({ entry }) => entry.priority === "display");
      const index = foreground >= 0 ? foreground : activePrefetch < Math.max(1, concurrency - 1) ? 0 : -1;
      if (index < 0 || !queue.length) return;
      const [job] = queue.splice(index, 1);
      const signal = job.entry.controller.signal;
      if (signal.aborted) { job.reject(abortError()); continue; }
      const background = job.entry.priority === "prefetch";
      active++;
      if (background) activePrefetch++;
      stats.peakRequests = Math.max(stats.peakRequests, active);
      void job.run().then(job.resolve, job.reject).finally(() => {
        active--;
        if (background) activePrefetch--;
        drain();
      });
    }
  }

  function download(url: string, entry: Entry) {
    return new Promise<Raster>((resolve, reject) => {
      queue.push({ entry, resolve, reject, run: async () => {
        stats.requests++;
        const start = performance.now();
        const signal = AbortSignal.any([entry.controller.signal, AbortSignal.timeout(timeout)]);
        try {
          const blob = await fetchBlob(url, signal);
          const raster = await fromBlob(blob, signal);
          void persistentFrames.put(url, blob).then(() => { stats.diskWrites++; }, () => { stats.diskErrors++; });
          stats.completed++;
          stats.responseMs += performance.now() - start;
          return raster;
        } catch (error) {
          if (entry.controller.signal.aborted) stats.cancelled++;
          else stats.errors++;
          throw error;
        }
      } });
      drain();
    });
  }

  function trim(keep?: Entry) {
    // Map order is LRU. Active users keep their images until both renderers
    // have obtained an independent decoded element.
    for (const [key, entry] of images) {
      if (bytes <= maxBytes && images.size <= maxImages) break;
      if (entry === keep || entry.users || !entry.raster) continue;
      images.delete(key);
      bytes -= entry.raster.bytes;
      if (entry.raster.objectUrl) URL.revokeObjectURL(entry.raster.url);
      stats.evictions++;
    }
  }

  function promote(url: string, entry: Entry) {
    if (entry.priority === "display") return;
    entry.priority = "display";
    for (const layer of layersOf(url) ?? []) {
      const child = images.get(layer.url);
      if (child) promote(layer.url, child);
    }
  }

  async function compose(url: string, layers: Layer[], entry: Entry, sandwich = false): Promise<Raster> {
    const signal = AbortSignal.any([entry.controller.signal, AbortSignal.timeout(timeout)]);
    const rasters = await Promise.all(layers.map(({ url }) => acquire(url, signal, entry.priority)));
    signal.throwIfAborted();
    if (sandwich) {
      try {
        const blob = await blendInWorker(rasters[0].image, rasters[1].image, layers[0].opacity, signal);
        if (blob) {
          void persistentFrames.put(url, blob).then(() => { stats.diskWrites++; }, () => { stats.diskErrors++; });
          return await fromBlob(blob, signal);
        }
      } catch (error) {
        if (signal.aborted || (error instanceof DOMException && error.name === "AbortError")) throw error;
        // Unsupported worker/GPU path: continue with the exact same pixel blend on Canvas 2D.
      }
    }
    const canvas = document.createElement("canvas");
    canvas.width = rasters[0].image.naturalWidth;
    canvas.height = rasters[0].image.naturalHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Composizione satellitare non disponibile");
    for (const { image } of rasters) {
      if (image.naturalWidth !== canvas.width || image.naturalHeight !== canvas.height) throw new Error("Dimensioni WMS incompatibili nello stack");
    }
    if (sandwich) {
      ctx.drawImage(rasters[1].image,0,0);
      const thermal=ctx.getImageData(0,0,canvas.width,canvas.height);
      ctx.clearRect(0,0,canvas.width,canvas.height);
      ctx.drawImage(rasters[0].image,0,0);
      const visible=ctx.getImageData(0,0,canvas.width,canvas.height);
      blendSandwich(visible.data,thermal.data,layers[0].opacity);
      ctx.putImageData(visible,0,0);
    } else {
      rasters.forEach(({ image }, i) => {
        ctx.globalAlpha = layers[i].opacity;
        ctx.drawImage(image, 0, 0);
      });
    }
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    canvas.width = canvas.height = 0;
    if (!blob) throw new Error("Composizione satellitare non disponibile");
    void persistentFrames.put(url, blob).then(() => { stats.diskWrites++; }, () => { stats.diskErrors++; });
    return fromBlob(blob, signal);
  }

  function acquire(url: string, signal: AbortSignal | undefined, priority: Priority): Promise<Raster>;
  function acquire<T>(url: string, signal: AbortSignal, priority: Priority, clone: (raster: Raster) => Promise<T>): Promise<T>;
  function acquire<T>(url: string, signal: AbortSignal | undefined, priority: Priority, clone?: (raster: Raster) => Promise<T>): Promise<T | Raster> {
    if (signal?.aborted) return Promise.reject(abortError());
    let entry = images.get(url);
    if (entry) {
      images.delete(url);
      images.set(url, entry);
      if (priority === "display") promote(url, entry);
    } else {
      const fresh = { controller: new AbortController(), users: 0, priority } as Entry;
      images.set(url, fresh);
      const layers = layersOf(url);
      fresh.promise = (async () => {
        const signal = AbortSignal.any([fresh.controller.signal, AbortSignal.timeout(timeout)]);
        const stored = await persistentFrames.get(url).catch(() => null);
        signal.throwIfAborted();
        if (stored) { stats.diskHits++; return await fromBlob(stored, signal); }
        return await (layers ? compose(url, layers, fresh, url.startsWith("satellite-sandwich:")) : download(url, fresh));
      })().then((raster) => {
        if (fresh.controller.signal.aborted) {
          if (raster.objectUrl) URL.revokeObjectURL(raster.url);
          throw abortError();
        }
        fresh.raster = raster;
        bytes += raster.bytes;
        trim(fresh);
        return raster;
      }).catch((error) => {
        fresh.controller.abort();
        if (images.get(url) === fresh) images.delete(url);
        throw error;
      });
      entry = fresh;
    }
    const owned = entry;
    owned.users++;
    drain();
    return new Promise<T | Raster>((resolve, reject) => {
      let released = false;
      const release = () => {
        if (released) return;
        released = true;
        signal?.removeEventListener("abort", abort);
        owned.users--;
        queueMicrotask(() => {
          if (owned.users) return;
          if (owned.raster) { trim(owned); return; }
          if (images.get(url) === owned) images.delete(url);
          owned.controller.abort();
          const queued = queue.findIndex((job) => job.entry === owned);
          if (queued >= 0) {
            queue.splice(queued, 1)[0].reject(abortError());
            stats.cancelled++;
          }
        });
      };
      const abort = () => { release(); reject(abortError()); };
      signal?.addEventListener("abort", abort, { once: true });
      void owned.promise.then<T | Raster>((raster) => signal?.aborted ? Promise.reject(abortError()) : clone ? clone(raster) : raster)
        .then(resolve, reject).finally(release);
    });
  }

  return {
    snapshot,
    async prepare(url: string, signal: AbortSignal) {
      await acquire(url, signal, "display");
    },
    async prefetch(url: string, signal: AbortSignal) {
      const already = images.get(url)?.raster;
      await acquire(url, signal, "prefetch");
      if (!already && !signal.aborted) stats.prefetched++;
    },
    async display(url: string, signal: AbortSignal) {
      const entry = images.get(url);
      stats.selections++;
      if (entry?.raster) stats.cacheHits++;
      else if (entry) stats.joined++;
      // Leaflet mutates the DOM element when attaching it.
      return await acquire(url, signal, "display", ({ url: local }) => decode(local, signal));
    },
    isPrepared(url: string) { return !!images.get(url)?.raster; },
  };
}

export function satelliteMemoryCacheBudget(deviceMemoryGb?: number, smallViewport = false): number {
  const reported = Number.isFinite(deviceMemoryGb) && deviceMemoryGb! > 0 ? deviceMemoryGb! : 4;
  const budget = Math.min(256, Math.max(48, reported * 32)) * 1024 * 1024;
  return smallViewport ? Math.min(budget, 96 * 1024 * 1024) : budget;
}

const satelliteNavigator = typeof navigator === "undefined" ? undefined : navigator as Navigator & { deviceMemory?: number };
const satelliteSmallViewport = typeof window !== "undefined" && window.matchMedia("(max-width: 700px)").matches;
export const satelliteCache = createSatelliteCache({
  maxBytes: satelliteMemoryCacheBudget(satelliteNavigator?.deviceMemory, satelliteSmallViewport),
});
export const waitForSatelliteImage = satelliteCache.display;

/** Prioritize the direction of travel and keep one nearby frame on the other side. */
export function satelliteNeighbors(index: number, length: number, direction: number, playing: boolean, saveData = false): number[] {
  if (length < 2 || saveData) return [];
  const distances = playing ? [1, 2, -1] : [direction, -direction];
  const neighbors = distances.map((offset) => index + offset)
    .filter((i) => playing || (i >= 0 && i < length))
    .map((i) => (i + length) % length)
    .filter((i) => i !== index);
  return [...new Set(neighbors)];
}


/** Order background frames by travel direction and distance from the selection. */
export function satellitePrefetchSequence(index: number, length: number, direction = 1, playing = false): number[] {
  if (length < 2) return [];
  const start = ((index % length) + length) % length;
  const step = direction < 0 ? -1 : 1;
  const ordered: number[] = [];
  const seen = new Set<number>([start]);
  const add = (distance: number, sign: number) => {
    const frame = (start + sign * step * distance + length * length) % length;
    if (!seen.has(frame)) { ordered.push(frame); seen.add(frame); }
  };
  if (playing) {
    for (let distance = 1; distance < length; distance++) add(distance, 1);
    for (let distance = 1; distance < length; distance++) add(distance, -1);
  } else {
    for (let distance = 1; distance < length; distance++) {
      add(distance, 1);
      add(distance, -1);
    }
  }
  return ordered;
}

export type SatellitePrefetchPlan = {
  scope: string;
  urls: string[];
  index: number;
  direction: number;
  playing: boolean;
  concurrency: number;
};

type SatellitePrefetchJob = {
  url: string;
  priority: number;
  order: number;
  controller: AbortController;
};

export function createSatellitePrefetchScheduler(options: {
  prefetch?: (url: string, signal: AbortSignal) => Promise<unknown>;
  isPrepared?: (url: string) => boolean;
} = {}) {
  const prefetch = options.prefetch ?? satelliteCache.prefetch.bind(satelliteCache);
  const isPrepared = options.isPrepared ?? satelliteCache.isPrepared.bind(satelliteCache);
  const jobs = new Map<string, SatellitePrefetchJob>();
  const active = new Set<SatellitePrefetchJob>();
  let scope = "";
  let limit = 0;
  let order = 0;

  const cancel = (job: SatellitePrefetchJob) => {
    job.controller.abort();
    if (jobs.get(job.url) === job) jobs.delete(job.url);
  };
  const cancelAll = () => {
    for (const job of jobs.values()) cancel(job);
    jobs.clear();
    scope = "";
  };
  const drain = () => {
    while (active.size < limit) {
      const next = [...jobs.values()]
        .filter((job) => !active.has(job))
        .sort((a, b) => a.priority - b.priority || a.order - b.order)[0];
      if (!next) return;
      active.add(next);
      void prefetch(next.url, next.controller.signal).catch(() => {}).finally(() => {
        active.delete(next);
        if (jobs.get(next.url) === next) jobs.delete(next.url);
        drain();
      });
    }
  };

  return {
    update(plan: SatellitePrefetchPlan) {
      const nextScope = plan.scope;
      if (scope !== nextScope) cancelAll();
      scope = nextScope;
      limit = Math.max(0, Math.floor(plan.concurrency));
      if (!scope || !limit) {
        cancelAll();
        limit = 0;
        return;
      }
      const urls = [...new Set(plan.urls.filter(Boolean))];
      const wanted = new Set(urls);
      for (const job of jobs.values()) if (!wanted.has(job.url)) cancel(job);

      const ranked = satellitePrefetchSequence(plan.index, urls.length, plan.direction, plan.playing)
        .map((frameIndex) => urls[frameIndex]);
      const priority = new Map(ranked.map((url, rank) => [url, rank]));
      urls.forEach((url, frameIndex) => {
        if (frameIndex === plan.index || isPrepared(url)) return;
        const rank = priority.get(url) ?? urls.length;
        const existing = jobs.get(url);
        if (existing) { existing.priority = rank; return; }
        jobs.set(url, { url, priority: rank, order: order++, controller: new AbortController() });
      });
      drain();
    },
    cancel: cancelAll,
    snapshot: () => ({ queued: [...jobs.values()].filter((job) => !active.has(job)).length, active: active.size, scope, concurrency: limit }),
  };
}

export function satellitePrefetchBudget(options: {
  deviceMemoryGb?: number;
  smallViewport?: boolean;
  saveData?: boolean;
  playing?: boolean;
} = {}): number {
  if (options.saveData) return 0;
  const constrained = options.smallViewport || (options.deviceMemoryGb !== undefined && options.deviceMemoryGb <= 2);
  return constrained ? (options.playing ? 2 : 1) : (options.playing ? 3 : 2);
}
