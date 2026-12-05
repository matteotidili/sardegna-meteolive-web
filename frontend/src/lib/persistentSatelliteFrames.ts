type CachedFrame = { key: string; blob: Blob; bytes: number; storedAt: number; accessedAt: number };

export interface PersistentSatelliteFrames {
  get(key: string): Promise<Blob | null>;
  put(key: string, blob: Blob): Promise<void>;
}

const DB_NAME = "sardegna-meteolive-satellite";
const STORE_NAME = "frames";
const META_STORE = "meta";
const DB_VERSION = 2;
const MAX_BYTES = 200 * 1024 * 1024;
const MAX_AGE_MS = 6 * 60 * 60 * 1000;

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
        request.onupgradeneeded = (event) => {
          const db = request.result;
          const frames = db.objectStoreNames.contains(STORE_NAME)
            ? request.transaction!.objectStore(STORE_NAME)
            : db.createObjectStore(STORE_NAME, { keyPath: "key" });
          if (!frames.indexNames.contains("storedAt")) frames.createIndex("storedAt", "storedAt");
          if (!frames.indexNames.contains("accessedAt")) frames.createIndex("accessedAt", "accessedAt");
          const meta = db.objectStoreNames.contains(META_STORE)
            ? request.transaction!.objectStore(META_STORE)
            : db.createObjectStore(META_STORE);
          if ((event as IDBVersionChangeEvent).oldVersion < 2) {
            let bytes = 0;
            const cursor = frames.openCursor();
            cursor.onsuccess = () => {
              const item = cursor.result;
              if (item) { bytes += (item.value as CachedFrame).bytes || 0; item.continue(); }
              else meta.put(bytes, "bytes");
            };
          }
        };
        request.onsuccess = () => {
          request.result.onversionchange = () => request.result.close();
          resolve(request.result);
        };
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
        const tx = db.transaction([STORE_NAME, META_STORE], "readwrite");
        const frames = tx.objectStore(STORE_NAME), meta = tx.objectStore(META_STORE);
        const request = frames.get(key);
        return await new Promise<Blob | null>((resolve) => {
          let result: Blob | null = null;
          request.onsuccess = () => {
            const frame = request.result as CachedFrame | undefined;
            if (!frame) return;
            if (now() - frame.storedAt > MAX_AGE_MS) {
              frames.delete(key);
              const total = meta.get("bytes");
              total.onsuccess = () => meta.put(Math.max(0, Number(total.result ?? 0) - frame.bytes), "bytes");
            } else {
              frame.accessedAt = now();
              frames.put(frame);
              result = frame.blob;
            }
          };
          tx.oncomplete = () => resolve(result);
          tx.onerror = tx.onabort = () => resolve(null);
        });
      } catch { return null; }
    },
    async put(key, blob) {
      const db = await database();
      if (!db || blob.size > MAX_BYTES) return;
      try {
        const tx = db.transaction([STORE_NAME, META_STORE], "readwrite");
        const frames = tx.objectStore(STORE_NAME), meta = tx.objectStore(META_STORE);
        const oldRequest = frames.get(key), bytesRequest = meta.get("bytes");
        await new Promise<void>((resolve) => {
          let old: CachedFrame | undefined;
          let total = 0, ready = 0, started = false;
          const current = now();
          const begin = () => {
            if (++ready !== 2 || started) return;
            started = true;
            total = Math.max(0, Number(bytesRequest.result ?? 0) - (old?.bytes ?? 0));
            if (old) frames.delete(key);
            const expired = frames.index("storedAt").openCursor(IDBKeyRange.upperBound(current - MAX_AGE_MS));
            expired.onsuccess = () => {
              const cursor = expired.result;
              if (cursor) {
                const frame = cursor.value as CachedFrame;
                if (frame.key !== key) { total = Math.max(0, total - frame.bytes); cursor.delete(); }
                cursor.continue();
                return;
              }
              if (total + blob.size <= MAX_BYTES) { save(); return; }
              const oldest = frames.index("accessedAt").openCursor();
              oldest.onsuccess = () => {
                const item = oldest.result;
                if (item && total + blob.size > MAX_BYTES) {
                  const frame = item.value as CachedFrame;
                  if (frame.key !== key) { total = Math.max(0, total - frame.bytes); item.delete(); }
                  item.continue();
                  return;
                }
                save();
              };
            };
          };
          const save = () => {
            frames.put({ key, blob, bytes: blob.size, storedAt: current, accessedAt: current } satisfies CachedFrame);
            meta.put(total + blob.size, "bytes");
          };
          oldRequest.onsuccess = () => { old = oldRequest.result as CachedFrame | undefined; begin(); };
          bytesRequest.onsuccess = begin;
          tx.oncomplete = () => resolve();
          tx.onerror = tx.onabort = () => resolve();
        });
      } catch { /* quota limits or private browsing: memory cache remains usable */ }
    },
  };
}

export const persistentSatelliteFrames = createPersistentSatelliteFrames();