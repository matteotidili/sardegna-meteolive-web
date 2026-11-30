type CachedFrame = { key: string; blob: Blob; bytes: number; storedAt: number; accessedAt: number };

export interface PersistentSatelliteFrames {
  get(key: string): Promise<Blob | null>;
  put(key: string, blob: Blob): Promise<void>;
}

const DB_NAME = "sardegna-meteolive-satellite";
const STORE_NAME = "frames";
const DB_VERSION = 1;
const MAX_BYTES = 200 * 1024 * 1024;
const MAX_AGE_MS = 6 * 60 * 60 * 1000;

/** Local, bounded second-level cache. URLs contain the product, geographic
 * extent, dimensions and acquisition time, so each immutable frame has a key. */
export function createPersistentSatelliteFrames(
  indexedDb: IDBFactory | undefined = globalThis.indexedDB,
  now: () => number = Date.now,
): PersistentSatelliteFrames {
  let opening: Promise<IDBDatabase | null> | null = null;
  const database = () => {
    if (!indexedDb) return Promise.resolve(null);
    if (!opening) opening = new Promise<IDBDatabase | null>((resolve) => {
      try {
        const request = indexedDb.open(DB_NAME, DB_VERSION);
        request.onupgradeneeded = () => {
          const db = request.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME, { keyPath: "key" });
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => resolve(null);
        request.onblocked = () => resolve(null);
      } catch { resolve(null); }
    });
    return opening;
  };
  return {
    async get(key) {
      const db = await database();
      if (!db) return null;
      try {
        const tx = db.transaction(STORE_NAME, "readwrite"), store = tx.objectStore(STORE_NAME);
        const request = store.get(key);
        return await new Promise<Blob | null>((resolve) => {
          let result: Blob | null = null;
          tx.oncomplete = () => resolve(result);
          tx.onerror = tx.onabort = () => resolve(null);
          request.onsuccess = () => {
            const frame = request.result as CachedFrame | undefined;
            if (!frame) return;
            if (now() - frame.storedAt > MAX_AGE_MS) store.delete(key);
            else {
              store.put({ ...frame, accessedAt: now() });
              result = frame.blob;
            }
          };
        });
      } catch { return null; }
    },
    async put(key, blob) {
      const db = await database();
      if (!db || blob.size > MAX_BYTES) return;
      try {
        const tx = db.transaction(STORE_NAME, "readwrite"), store = tx.objectStore(STORE_NAME);
        await new Promise<void>((resolve) => {
          tx.oncomplete = () => resolve();
          tx.onerror = tx.onabort = () => resolve();
          const request = store.getAll();
          request.onsuccess = () => {
            const frames = request.result as CachedFrame[];
            const current = now();
            const retained = frames.filter((frame) => frame.key !== key && current - frame.storedAt <= MAX_AGE_MS);
            let bytes = retained.reduce((sum, frame) => sum + frame.bytes, 0) + blob.size;
            retained.sort((a, b) => a.accessedAt - b.accessedAt);
            for (const frame of retained) {
              if (bytes <= MAX_BYTES) break;
              store.delete(frame.key);
              bytes -= frame.bytes;
            }
            for (const frame of frames) if (current - frame.storedAt > MAX_AGE_MS) store.delete(frame.key);
            store.put({ key, blob, bytes: blob.size, storedAt: current, accessedAt: current } satisfies CachedFrame);
          };
        });
      } catch { /* quota limits or private browsing: memory cache remains usable */ }
    },
  };
}

export const persistentSatelliteFrames = createPersistentSatelliteFrames();
