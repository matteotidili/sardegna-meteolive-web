// The key is the complete original GetMap URL, including product, time,
// projection, bounds, format and dimensions. A stack has its own opacity key.
export const isSatelliteImage = (url: string) => url.startsWith("https://view.eumetsat.int/") || (url.startsWith("satellite-stack:") || url.startsWith("satellite-sandwich:"));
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

/** Composite with the EUMETSAT IR10.5 style 02 enhancement.
 * The server maps calibrated brightness temperature to its fixed color palette;
 * the browser combines those colors with the co-registered grayscale VIS image.
 */
export function blendSandwich(visible: Uint8ClampedArray, thermal: Uint8ClampedArray, daylight = 1) {
  const length = Math.min(visible.length, thermal.length);
  for (let i = 0; i < length; i += 4) {
    const visAlpha = visible[i + 3] / 255;
    const irAlpha = thermal[i + 3] / 255;
    const amount = Math.max(0, Math.min(1, daylight));
    if (!visAlpha && irAlpha) {
      visible[i] = thermal[i];
      visible[i + 1] = thermal[i + 1];
      visible[i + 2] = thermal[i + 2];
      visible[i + 3] = thermal[i + 3];
      continue;
    }
    const visGray = 0.2126 * visible[i] + 0.7152 * visible[i + 1] + 0.0722 * visible[i + 2];
    for (let channel = 0; channel < 3; channel++) {
      const ir = thermal[i + channel];
      const multiplied = visGray * ir / 255;
      // Multiply blend at 58% IR opacity follows the CWG sandwich guidance
      // while retaining visible texture and the server's calibrated BT colors.
      const daytime = visGray * 0.42 + multiplied * 0.58;
      const value = irAlpha ? ir * (1 - amount) + daytime * amount : visGray;
      visible[i + channel] = Math.round(Math.max(0, Math.min(255, value)));
    }
    visible[i + 3] = Math.round(255 * Math.max(visAlpha, irAlpha));
  }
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

// EUMETSAT can take ~35 seconds to render a native 2048 px regional WMS image.
// Do not abort that upstream render before the scientific-resolution frame arrives.
export function createSatelliteCache({ maxBytes = 256 * 1024 * 1024, maxImages = 72, concurrency = 4, timeout = 60_000 } = {}) {
  const images = new Map<string, Entry>();
  const queue: Download[] = [];
  let active = 0, activePrefetch = 0, bytes = 0;
  const stats = { selections: 0, cacheHits: 0, joined: 0, requests: 0, completed: 0, errors: 0,
    cancelled: 0, prefetched: 0, responseMs: 0, peakRequests: 0, evictions: 0 };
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
          // Decode the WMS URL directly. Buffering the full response into a Blob
          // before decoding delays display and keeps a second copy of large rasters.
          const image = await decode(url, signal);
          const raster = { image, url, bytes: image.naturalWidth * image.naturalHeight * 4 };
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

  async function compose(layers: Layer[], entry: Entry, sandwich = false): Promise<Raster> {
    const signal = AbortSignal.any([entry.controller.signal, AbortSignal.timeout(timeout)]);
    const rasters = await Promise.all(layers.map(({ url }) => acquire(url, signal, entry.priority)));
    signal.throwIfAborted();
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
      fresh.promise = (layers ? compose(layers, fresh, url.startsWith("satellite-sandwich:")) : download(url, fresh)).then((raster) => {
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
  };
}

export const satelliteCache = createSatelliteCache();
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

/** Order the rest of the visible satellite sequence for background decoding.
 * Start in the direction the user is browsing, then fill the opposite side. */
export function satellitePrefetchOrder(index: number, length: number, direction: number, saveData = false): number[] {
  if (length < 2 || saveData) return [];
  const step = direction < 0 ? -1 : 1;
  const result: number[] = [];
  for (let distance = 1; distance < length; distance++) {
    const primary = (index + step * distance + length) % length;
    const other = (index - step * distance + length * 2) % length;
    if (!result.includes(primary)) result.push(primary);
    if (!result.includes(other)) result.push(other);
  }
  return result;
}
