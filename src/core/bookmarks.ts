import { emitSet, fnv1aHex, lsDel, lsGet, lsSet } from "./dom-root";
import { RECENT_DIRS_STORAGE_KEY } from "../types/config";
import { decodeApiPath, isSystemAtPath, normalizeAtPath, normalizedBasePath } from "./bridge";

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

function decodeJwtPayload(token: string): Record<string, unknown> | null {
  const parts = token.split(".");
  if (parts.length !== 3 || !parts[1]) return null;
  try {
    const b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
    const bin = atob(padded);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const text = typeof TextDecoder !== "undefined" ? new TextDecoder().decode(bytes) : bin;
    const parsed: unknown = JSON.parse(text);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/**
 * Derive a stable user identity from an OpenList JWT (ignoring rotating `exp`/`iat`/`nbf`/signature)
 * so Favorites survive 48-hour session renewal & re-login while staying strictly isolated across
 * distinct accounts and sub-path deployments. Falls back to hashing opaque non-JWT tokens.
 */
export function resolveStableUserId(token: string): string {
  const trimmed = token.trim();
  if (!trimmed) return "";
  const payload = decodeJwtPayload(trimmed);
  if (payload) {
    for (const claim of ["username", "sub", "user_id", "uid", "id"]) {
      const val = payload[claim];
      if ((typeof val === "string" && val.trim()) || (typeof val === "number" && Number.isFinite(val))) {
        return `u:${String(val).trim()}`;
      }
    }
  }
  return `t:${fnv1aHex(trimmed)}`;
}

export function readTokenFp(): string {
  const token = (lsGet("token") || "").trim();
  return token ? fnv1aHex(token) : "";
}

function authMetaKey(basePath = normalizedBasePath()): string {
  return basePath ? `${AUTH_FP_STORAGE_KEY}_${fnv1aHex(basePath)}` : AUTH_FP_STORAGE_KEY;
}

function scopeKeyFor(baseKey: string, userId: string, basePath = normalizedBasePath()): string {
  if (userId) return `${baseKey}_${fnv1aHex(`${basePath}\0${userId}`)}`;
  return basePath ? `${baseKey}_g_${fnv1aHex(basePath)}` : baseKey;
}

function parseStoredAuthMeta(raw: string): { userId: string; tokenFp: string } {
  if (!raw) return { userId: "", tokenFp: "" };
  const sep = raw.indexOf("|");
  if (sep < 0) return { userId: `t:${raw}`, tokenFp: raw };
  return { userId: raw.slice(0, sep), tokenFp: raw.slice(sep + 1) };
}

/**
 * Reconcile active user identity and token fingerprint against persisted auth metadata.
 *
 * Policy (Favorites decoupled from Recent folders):
 *   - Favorites persist keyed by stable user identity + `base_path`, surviving JWT expiry & re-login
 *     while remaining completely isolated from guests and other accounts.
 *   - Recent folders are always cleared consistently on logout or account switch (including guest
 *     recent folders on logout) regardless of which UI modules are enabled.
 */
export function syncAuthBookmarks(): boolean {
  const token = (lsGet("token") || "").trim();
  const basePath = normalizedBasePath();
  const currUserId = resolveStableUserId(token);
  const currTokenFp = token ? fnv1aHex(token) : "";
  const metaKey = authMetaKey(basePath);
  const { userId: prevUserId, tokenFp: prevTokenFp } = parseStoredAuthMeta(lsGet(metaKey) || "");

  if (prevUserId === currUserId && prevTokenFp === currTokenFp) return false;

  const userChanged = prevUserId !== currUserId;
  if (userChanged) {
    if (prevUserId) {
      lsDel(scopeKeyFor(RECENT_DIRS_STORAGE_KEY, prevUserId, basePath));
    }
    if (prevUserId && !currUserId) {
      // Logout: also purge guest recent folders so browsing history never lingers on shared browsers.
      lsDel(scopeKeyFor(RECENT_DIRS_STORAGE_KEY, "", basePath));
    }
  }

  if (currUserId) {
    lsSet(metaKey, `${currUserId}|${currTokenFp}`);
  } else {
    lsDel(metaKey);
  }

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
    emitSet(listeners);
  } finally {
    notifying = false;
  }
}

function activeKey(baseKey: string): string {
  const token = (lsGet("token") || "").trim();
  return scopeKeyFor(baseKey, resolveStableUserId(token), normalizedBasePath());
}

function readList(baseKey: string, max: number): DirBookmark[] {
  syncAuthBookmarks();
  try {
    const parsed: unknown = JSON.parse(lsGet(activeKey(baseKey)) || "[]");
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
  lsSet(activeKey(baseKey), JSON.stringify(items));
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
  if (!alreadyDecoded && isSystemAtPath((path || "/").split("#")[0].split("?")[0])) return false;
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
  lsDel(activeKey(RECENT_DIRS_STORAGE_KEY));
  notifyListeners();
}
