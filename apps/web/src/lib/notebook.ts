export interface NotebookPlantItem {
  id: string;
  slug: string;
  code: string;
  common_name: string;
  scientific_name: string;
  category?: string;
  primary_image_url?: string | null;
  location_name?: string | null;
  saved_at: string;
}

export type LabelLang = "en" | "kn" | "ml" | "hi";

const FAVORITES_KEY = "agnesflora:favorites";
const VISITED_KEY = "agnesflora:visited";
const COMPARE_KEY = "agnesflora:compare";
const LANG_KEY = "agnesflora:lang";
const EVENT_NAME = "agnesflora:notebook-changed";

function emitChange() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(EVENT_NAME));
  }
}

function readList<T>(key: string): T[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function writeList<T>(key: string, items: T[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, JSON.stringify(items));
    emitChange();
  } catch {
    // ignore storage quota errors
  }
}

export function subscribeNotebook(cb: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  const handler = () => cb();
  window.addEventListener(EVENT_NAME, handler);
  window.addEventListener("storage", handler);
  return () => {
    window.removeEventListener(EVENT_NAME, handler);
    window.removeEventListener("storage", handler);
  };
}

export function getFavorites(): NotebookPlantItem[] {
  return readList<NotebookPlantItem>(FAVORITES_KEY);
}

export function isFavorite(plantId: string): boolean {
  return getFavorites().some((p) => p.id === plantId);
}

export function toggleFavorite(item: Omit<NotebookPlantItem, "saved_at">): boolean {
  const list = getFavorites();
  const exists = list.some((p) => p.id === item.id);
  if (exists) {
    writeList(
      FAVORITES_KEY,
      list.filter((p) => p.id !== item.id)
    );
    return false;
  }
  writeList(FAVORITES_KEY, [{ ...item, saved_at: new Date().toISOString() }, ...list]);
  return true;
}

export function getVisited(): NotebookPlantItem[] {
  return readList<NotebookPlantItem>(VISITED_KEY);
}

export function isVisited(plantId: string): boolean {
  return getVisited().some((p) => p.id === plantId);
}

export function toggleVisited(item: Omit<NotebookPlantItem, "saved_at">): boolean {
  const list = getVisited();
  const exists = list.some((p) => p.id === item.id);
  if (exists) {
    writeList(
      VISITED_KEY,
      list.filter((p) => p.id !== item.id)
    );
    return false;
  }
  writeList(VISITED_KEY, [{ ...item, saved_at: new Date().toISOString() }, ...list]);
  return true;
}

export function getCompareList(): NotebookPlantItem[] {
  return readList<NotebookPlantItem>(COMPARE_KEY);
}

export function isInCompare(plantId: string): boolean {
  return getCompareList().some((p) => p.id === plantId);
}

export function toggleCompare(
  item: Omit<NotebookPlantItem, "saved_at">
): { inCompare: boolean; full: boolean } {
  const list = getCompareList();
  if (list.some((p) => p.id === item.id)) {
    writeList(
      COMPARE_KEY,
      list.filter((p) => p.id !== item.id)
    );
    return { inCompare: false, full: false };
  }
  if (list.length >= 3) {
    return { inCompare: false, full: true };
  }
  writeList(COMPARE_KEY, [...list, { ...item, saved_at: new Date().toISOString() }]);
  return { inCompare: true, full: false };
}

export function removeFromCompare(plantId: string): void {
  writeList(
    COMPARE_KEY,
    getCompareList().filter((p) => p.id !== plantId)
  );
}

export function clearCompare(): void {
  writeList(COMPARE_KEY, []);
}

export function getPreferredLang(): LabelLang {
  if (typeof window === "undefined") return "en";
  try {
    const val = window.localStorage.getItem(LANG_KEY);
    if (val === "kn" || val === "ml" || val === "hi" || val === "en") return val;
  } catch {
    // ignore
  }
  return "en";
}

export function setPreferredLang(lang: LabelLang): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(LANG_KEY, lang);
    emitChange();
  } catch {
    // ignore
  }
}
