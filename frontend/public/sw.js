/* Sardegna MeteoLive PWA worker: app shell only; live meteorological resources stay network-owned. */
const CACHE_PREFIX = "smm-shell-";
const CACHE_NAME = `${CACHE_PREFIX}3`;
const MAX_STATIC_ENTRIES = 80;
const SCOPE_URL = new URL(self.registration.scope);

function isInScope(url) {
  return url.origin === SCOPE_URL.origin && url.pathname.startsWith(SCOPE_URL.pathname);
}

function isCacheableAppAsset(url) {
  if (!isInScope(url)) return false;
  const relativePath = url.pathname.slice(SCOPE_URL.pathname.length);
  return relativePath.startsWith("assets/")
    || ["", "index.html", "manifest.webmanifest", "favicon.svg", "favicon.ico", "favicon-16x16.png", "favicon-32x32.png", "apple-touch-icon.png", "pwa-icon-192.png", "pwa-icon-512.png", "pwa-maskable-512.png"].includes(relativePath);
}

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    const shell = [
      new URL("./", SCOPE_URL).href,
      new URL("manifest.webmanifest", SCOPE_URL).href,
      new URL("apple-touch-icon.png", SCOPE_URL).href,
      new URL("pwa-icon-192.png", SCOPE_URL).href,
      new URL("pwa-icon-512.png", SCOPE_URL).href,
      new URL("pwa-maskable-512.png", SCOPE_URL).href,
    ];
    await Promise.allSettled(shell.map((url) => cache.add(url)));
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((name) => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME).map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener("message", (event) => {
  if (event.data?.type === "SKIP_WAITING") void self.skipWaiting();
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (!isInScope(url)) return;

  if (request.mode === "navigate") {
    event.respondWith((async () => {
      try {
        const response = await fetch(request);
        if (response.ok) {
          const cache = await caches.open(CACHE_NAME);
          await cache.put(new URL("./", SCOPE_URL).href, response.clone());
        }
        return response;
      } catch {
        return (await caches.match(new URL("./", SCOPE_URL).href)) || Response.error();
      }
    })());
    return;
  }

  if (!isCacheableAppAsset(url)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(request);
    if (cached) return cached;
    const response = await fetch(request);
    if (response.ok && response.type === "basic") {
      await cache.put(request, response.clone());
      const keys = await cache.keys();
      const assets = keys.filter((key) => key.url.includes("/assets/"));
      await Promise.all(assets.slice(0, Math.max(0, assets.length - MAX_STATIC_ENTRIES)).map((key) => cache.delete(key)));
    }
    return response;
  })());
});
