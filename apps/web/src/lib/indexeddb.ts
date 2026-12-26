/**
 * Browser IndexedDB cache for approved public plant information.
 * PostgreSQL remains the authoritative database; IndexedDB only caches
 * previously fetched approved records for offline botanical browsing.
 */
import type { PublicPlantDetail, PublicPlantSummary } from "@agnesflora/shared-types";
import { CACHE_TTLS_SECONDS } from "@agnesflora/constants";

const DB_NAME = "agnesflora_public_cache";
const DB_VERSION = 1;
const STORE_LIST = "plants_summary";
const STORE_DETAIL = "plants_detail";

interface CachedRecord<T> {
  key: string;
  value: T;
  cached_at: number;
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === "undefined" || !("indexedDB" in window)) {
      reject(new Error("IndexedDB is unavailable in this environment."));
      return;
    }
    const request = window.indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_LIST)) {
        db.createObjectStore(STORE_LIST, { keyPath: "key" });
      }
      if (!db.objectStoreNames.contains(STORE_DETAIL)) {
        db.createObjectStore(STORE_DETAIL, { keyPath: "key" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Failed to open IndexedDB."));
  });
}

async function putRecord<T>(storeName: string, key: string, value: T): Promise<void> {
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(storeName, "readwrite");
      tx.objectStore(storeName).put({
        key,
        value,
        cached_at: Date.now(),
      } satisfies CachedRecord<T>);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Offline caching is best-effort and must never break browsing.
  }
}

async function getRecord<T>(storeName: string, key: string): Promise<T | null> {
  try {
    const db = await openDatabase();
    const record = await new Promise<CachedRecord<T> | undefined>((resolve, reject) => {
      const tx = db.transaction(storeName, "readonly");
      const req = tx.objectStore(storeName).get(key);
      req.onsuccess = () => resolve(req.result as CachedRecord<T> | undefined);
      req.onerror = () => reject(req.error);
    });
    db.close();
    if (!record) return null;
    if (Date.now() - record.cached_at > CACHE_TTLS_SECONDS.OFFLINE_CATALOG_MS) {
      return null;
    }
    return record.value;
  } catch {
    return null;
  }
}

export async function cachePlantSummaries(cacheKey: string, items: PublicPlantSummary[]) {
  await putRecord(STORE_LIST, cacheKey, items);
}

export async function readCachedPlantSummaries(cacheKey: string) {
  return getRecord<PublicPlantSummary[]>(STORE_LIST, cacheKey);
}

export async function cachePlantDetail(slug: string, detail: PublicPlantDetail) {
  await putRecord(STORE_DETAIL, slug, detail);
}

export async function readCachedPlantDetail(slug: string) {
  return getRecord<PublicPlantDetail>(STORE_DETAIL, slug);
}
