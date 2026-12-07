import { RECENT_DIRS_STORAGE_KEY } from "../types/config";

export const FAVORITES_STORAGE_KEY = "ol_pwa_favorites_v1";
const RECENT_MAX = 8;
const FAVORITES_MAX = 30;

export interface DirBookmark {
  path: string;
  label: string;
}

type BookmarkListener = () => void;
const listeners = new Set<BookmarkListener>();

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export function normalizeBookmarkPath(raw: string): string {
  const decoded = safeDecode(raw || "/").split("?")[0].replace(/\/+$/, "");
  return decoded || "/";
}

function labelForPath(path: string): string {
  const norm = normalizeBookmarkPath(path);
  if (norm === "/") return "/";
  return norm.split("/").filter(Boolean).pop() || norm;
}

function readList(key: string, max: number): DirBookmark[] {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is DirBookmark =>
          !!item && typeof item === "object" && typeof (item as DirBookmark).path === "string",
      )
      .slice(0, max);
  } catch {
    return [];
  }
}

function writeList(key: string, items: DirBookmark[]): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(items));
  } catch {
    /* storage unavailable */
  }
}

function notify(): void {
  for (const listener of listeners) {
    try {
      listener();
    } catch {
      /* ignore */
    }
  }
}

export function subscribeBookmarks(listener: BookmarkListener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/* ------------------------------- favorites -------------------------------- */

export function getFavorites(): DirBookmark[] {
  return readList(FAVORITES_STORAGE_KEY, FAVORITES_MAX);
}

export function isFavorite(path: string): boolean {
  const target = normalizeBookmarkPath(path);
  return getFavorites().some((item) => normalizeBookmarkPath(item.path) === target);
}

export function toggleFavorite(path: string): boolean {
  const target = normalizeBookmarkPath(path);
  if (!target || target.startsWith("/@manage") || target.startsWith("/@login")) return false;
  const current = getFavorites();
  const exists = current.some((item) => normalizeBookmarkPath(item.path) === target);
  const next = exists
    ? current.filter((item) => normalizeBookmarkPath(item.path) !== target)
    : [{ path: target, label: labelForPath(target) }, ...current].slice(0, FAVORITES_MAX);
  writeList(FAVORITES_STORAGE_KEY, next);
  notify();
  return !exists;
}

export function removeFavorite(path: string): void {
  const target = normalizeBookmarkPath(path);
  const next = getFavorites().filter((item) => normalizeBookmarkPath(item.path) !== target);
  writeList(FAVORITES_STORAGE_KEY, next);
  notify();
}

/* ------------------------------ recent dirs ------------------------------- */

export function getRecentDirs(limit = RECENT_MAX): DirBookmark[] {
  return readList(RECENT_DIRS_STORAGE_KEY, limit);
}

export function pushRecentDir(path: string): void {
  const norm = normalizeBookmarkPath(path);
  if (!norm || norm === "/" || norm.startsWith("/@")) return;
  const existing = readList(RECENT_DIRS_STORAGE_KEY, RECENT_MAX).filter(
    (item) => normalizeBookmarkPath(item.path) !== norm,
  );
  const next = [{ path: norm, label: labelForPath(norm) }, ...existing].slice(0, RECENT_MAX);
  writeList(RECENT_DIRS_STORAGE_KEY, next);
  notify();
}

export function removeRecentDir(path: string): void {
  const target = normalizeBookmarkPath(path);
  const next = readList(RECENT_DIRS_STORAGE_KEY, RECENT_MAX).filter(
    (item) => normalizeBookmarkPath(item.path) !== target,
  );
  writeList(RECENT_DIRS_STORAGE_KEY, next);
  notify();
}

export function clearRecentDirs(): void {
  writeList(RECENT_DIRS_STORAGE_KEY, []);
  notify();
}
