/** Only first-party application shell assets may use the service-worker cache. */
export function isCacheablePwaAsset(requestUrl: string, scopeUrl: string): boolean {
  try {
    const url = new URL(requestUrl);
    const scope = new URL(scopeUrl);
    if (url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return false;
    const path = url.pathname.slice(scope.pathname.length);
    return path.startsWith("assets/") || ["", "index.html", "manifest.webmanifest", "favicon.svg", "favicon.ico", "favicon-16x16.png", "favicon-32x32.png", "apple-touch-icon.png", "pwa-icon-192.png", "pwa-icon-512.png", "pwa-maskable-512.png"].includes(path);
  } catch {
    return false;
  }
}

export function shouldReloadForControllerChange(hadController: boolean): boolean {
  return hadController;
}

export function registerPwa(onUpdateReady: (registration: ServiceWorkerRegistration) => void): () => void {
  if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return () => {};
  let registration: ServiceWorkerRegistration | null = null;
  let disposed = false;
  let hadController = Boolean(navigator.serviceWorker.controller);
  const checkWaiting = () => {
    if (!disposed && registration?.waiting && navigator.serviceWorker.controller) onUpdateReady(registration);
  };
  const onControllerChange = () => {
    const shouldReload = shouldReloadForControllerChange(hadController);
    hadController = true;
    if (shouldReload) window.location.reload();
  };
  navigator.serviceWorker.addEventListener("controllerchange", onControllerChange, { once: true });
  void navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`, { scope: import.meta.env.BASE_URL, updateViaCache: "none" })
    .then((value) => {
      registration = value;
      checkWaiting();
      value.addEventListener("updatefound", () => {
        const installing = value.installing;
        installing?.addEventListener("statechange", checkWaiting);
      });
      const refresh = () => { if (document.visibilityState === "visible") void value.update(); };
      document.addEventListener("visibilitychange", refresh);
      window.addEventListener("online", refresh);
    })
    .catch((error: unknown) => console.warn("[pwa] service worker registration failed", error));
  return () => {
    disposed = true;
    navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
  };
}
