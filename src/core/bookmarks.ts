import { lsDel, lsGet, lsSet } from "./dom-root";
import { RECENT_DIRS_STORAGE_KEY } from "../types/config";
import { decodeApiPath, isSystemAtPath, normalizeAtPath } from "./bridge";

export const FAVORITES_STORAGE_KEY = "ol_pwa_favorites_v1";
export const AUTH_FP_STORAGE_KEY = "ol_pwa_auth_fp";
const RECENT_MAX = 8;
const FAVORITES_MAX = 30;

export interface DirBookmark {
  path: string;
  label: string;
}

type BookmarkListener = () => void;
const listeners = new Set<BookmarkListener>();

function fnv1aHex(input: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

export function readTokenFp(): string {
  const token = (lsGet("token") || "").trim();
  return token ? fnv1aHex(token) : "";
}

function scopedKey(baseKey: string, fp = readTokenFp()): string {
  return fp ? `${baseKey}_${fp}` : baseKey;
}

/**
 * Reconcile active auth fingerprint against `ol_pwa_auth_fp`.
 * Whenever a logged-in user logs out (including via full-page reload from `/@manage`)
 * or switches accounts, purge the prior account's cached favorites & recent folders
 * from `localStorage` so private directory names never linger on shared browsers.
 */
export function syncAuthBookmarks(): boolean {
  const currFp = readTokenFp();
  const prevFp = lsGet(AUTH_FP_STORAGE_KEY) || "";
  if (prevFp === currFp) return false;
  if (prevFp) {
    lsDel(scopedKey(FAVORITES_STORAGE_KEY, prevFp));
    lsDel(scopedKey(RECENT_DIRS_STORAGE_KEY, prevFp));
  }
  if (currFp) lsSet(AUTH_FP_STORAGE_KEY, currFp);
  else lsDel(AUTH_FP_STORAGE_KEY);
  notifyListeners();
  return true;
}

/**
 * Normalize a bookmark or directory path.
 * When `alreadyDecoded` is false (URL pathname / user input), strip `#` and `?` query parameters
 * BEFORE percent-decoding so literal `?` (`%3F`) in directory names is never truncated.
 */
export function normalizeBookmarkPath(raw: string, alreadyDecoded = false): string {
  if (alreadyDecoded) {
    return (raw || "/").replace(/\/+$/, "") || "/";
  }
  const stripped = (raw || "/").split("#")[0].split("?")[0] || "/";
  const canonicalSys = normalizeAtPath(stripped);
  const decoded = decodeApiPath(canonicalSys);
  return decoded.replace(/\/+$/, "") || "/";
}

function labelForPath(norm: string): string {
  return norm === "/" ? "/" : norm.split("/").filter(Boolean).pop() || norm;
}

let notifying = false;

function notifyListeners(): void {
  if (notifying) return;
  notifying = true;
  try {
    for (const fn of listeners) {
      try {
        fn();
      } catch {
        /* ignore */
      }
    }
  } finally {
    notifying = false;
  }
}

function readList(baseKey: string, max: number): DirBookmark[] {
  syncAuthBookmarks();
  try {
    const parsed: unknown = JSON.parse(lsGet(scopedKey(baseKey)) || "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((it): it is DirBookmark => !!it && typeof it === "object" && typeof (it as DirBookmark).path === "string")
      .slice(0, max);
  } catch {
    return [];
  }
}

function writeAndNotify(baseKey: string, items: DirBookmark[]): void {
  syncAuthBookmarks();
  lsSet(scopedKey(baseKey), JSON.stringify(items));
  notifyListeners();
}

export function subscribeBookmarks(listener: BookmarkListener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getFavorites(): DirBookmark[] {
  return readList(FAVORITES_STORAGE_KEY, FAVORITES_MAX);
}

export function isFavorite(path: string, alreadyDecoded = false): boolean {
  const norm = normalizeBookmarkPath(path, alreadyDecoded);
  return getFavorites().some((item) => item.path === norm);
}

export function toggleFavorite(path: string, alreadyDecoded = false): boolean {
  if (!alreadyDecoded && isSystemAtPath( (path || "/").split("#")[0].split("?")[0] )) return false;
  const norm = normalizeBookmarkPath(path, alreadyDecoded);
  if (isSystemAtPath(norm, true)) return false;
  const list = getFavorites();
  const idx = list.findIndex((item) => item.path === norm);
  if (idx >= 0) {
    list.splice(idx, 1);
    writeAndNotify(FAVORITES_STORAGE_KEY, list);
    return false;
  }
  list.unshift({ path: norm, label: labelForPath(norm) });
  writeAndNotify(FAVORITES_STORAGE_KEY, list.slice(0, FAVORITES_MAX));
  return true;
}

export function removeFavorite(path: string, alreadyDecoded = false): void {
  const norm = normalizeBookmarkPath(path, alreadyDecoded);
  const next = getFavorites().filter((item) => item.path !== norm);
  writeAndNotify(FAVORITES_STORAGE_KEY, next);
}

export function getRecentDirs(limit = RECENT_MAX): DirBookmark[] {
  return readList(RECENT_DIRS_STORAGE_KEY, Math.min(limit, RECENT_MAX));
}

export function pushRecentDir(path: string, alreadyDecoded = false): void {
  if (!alreadyDecoded && isSystemAtPath((path || "/").split("#")[0].split("?")[0])) return;
  const norm = normalizeBookmarkPath(path, alreadyDecoded);
  if (norm === "/" || isSystemAtPath(norm, true)) return;
  const next = getRecentDirs().filter((item) => item.path !== norm);
  next.unshift({ path: norm, label: labelForPath(norm) });
  writeAndNotify(RECENT_DIRS_STORAGE_KEY, next.slice(0, RECENT_MAX));
}

export function removeRecentDir(path: string, alreadyDecoded = false): void {
  const norm = normalizeBookmarkPath(path, alreadyDecoded);
  const current = getRecentDirs();
  const next = current.filter((item) => item.path !== norm);
  if (next.length !== current.length) {
    writeAndNotify(RECENT_DIRS_STORAGE_KEY, next);
  }
}

export function clearRecentDirs(): void {
  syncAuthBookmarks();
  lsDel(scopedKey(RECENT_DIRS_STORAGE_KEY));
  notifyListeners();
}
