import { isSatelliteImage, waitForSatelliteImage } from "./satelliteImages";

// Keep a small decoded-image LRU for model frames. AROME frames are large
// (~11 MB decoded at 2801x1001), so bounding this cache avoids mobile memory
// growth while making nearby slider stops instant. In-flight loads are shared.
const decoded = new Map<string, Promise<HTMLImageElement>>();
const decodedBytes = new Map<string, number>();
const DEVICE_MEMORY_GB = Number(typeof navigator === "undefined" ? 4 : (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 4);
const DECODED_BUDGET = (DEVICE_MEMORY_GB <= 4 ? 24 : 64) * 1024 * 1024;

function trimDecodedCache() {
  for (const key of decodedBytes.keys()) if (!decoded.has(key)) decodedBytes.delete(key);
  let bytes = [...decodedBytes.values()].reduce((sum, value) => sum + value, 0);
  while (decoded.size > 8 || bytes > DECODED_BUDGET) {
    const oldest = decoded.keys().next().value as string | undefined;
    if (!oldest) break;
    decoded.delete(oldest);
    bytes -= decodedBytes.get(oldest) ?? 0;
    decodedBytes.delete(oldest);
  }
}

function loadDecoded(url: string, timeoutMs: number): Promise<HTMLImageElement> {
  const cached = decoded.get(url);
  if (cached) {
    decoded.delete(url);
    decoded.set(url, cached);
    return cached;
  }
  const promise = new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    const timer = setTimeout(() => {
      image.src = "";
      const error = new Error("Overlay image timed out");
      error.name = "TimeoutError";
      reject(error);
    }, timeoutMs);
    image.onload = () => {
      clearTimeout(timer);
      image.onload = image.onerror = null;
      // HTMLImageElement.decode() avoids handing Leaflet a merely fetched but
      // not yet decoded frame. Some browsers reject decode after onload; in
      // that case the loaded image remains usable.
      void (image.decode?.() ?? Promise.resolve()).catch(() => {}).then(() => {
        decodedBytes.set(url, Math.max(1, image.naturalWidth * image.naturalHeight * 4));
        trimDecodedCache();
        resolve(image);
      });
    };
    image.onerror = () => {
      clearTimeout(timer);
      image.onload = image.onerror = null;
      reject(new Error("Overlay image unavailable"));
    };
    image.src = url;
  });
  decoded.set(url, promise);
  trimDecodedCache();
  void promise.catch(() => { if (decoded.get(url) === promise) decoded.delete(url); });
  return promise;
}

/** Cancellable wait for a shared decoded frame and optional projection job. */
export function preloadOverlayImage(
  source: string | Promise<string | null>, signal: AbortSignal, timeoutMs = 20_000,
): Promise<HTMLImageElement> {
  if (typeof source === "string" && isSatelliteImage(source)) return waitForSatelliteImage(source, signal);
  return new Promise((resolve, reject) => {
    if (signal.aborted) { reject(new DOMException("Overlay cancelled", "AbortError")); return; }
    let finished = false;
    const timer = setTimeout(() => {
      const error = new Error("Overlay image timed out");
      error.name = "TimeoutError";
      finish(error);
    }, timeoutMs);
    const finish = (error?: Error, image?: HTMLImageElement) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
      if (error) reject(error);
      else resolve(image!);
    };
    const abort = () => finish(new DOMException("Overlay cancelled", "AbortError"));
    signal.addEventListener("abort", abort, { once: true });
    Promise.resolve(source).then((url) => {
      if (finished) return;
      if (!url) { finish(new Error("Overlay image unavailable")); return; }
      void loadDecoded(url, timeoutMs).then((image) => finish(undefined, image), (error: unknown) =>
        finish(error instanceof Error ? error : new Error("Overlay image unavailable")));
    }, (error: unknown) => finish(error instanceof Error ? error : new Error("Overlay projection failed")));
  });
}
