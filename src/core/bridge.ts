import { emitSet, fireClick, lsDel, lsGet, lsSet } from "./dom-root";
import type {
  OpenListFsListResult,
  OpenListObj,
  OpenListPluginApi,
  OpenListToolName,
} from "../types/openlist";
import * as SELECTORS from "./selectors";
import { query } from "./selectors";

const PLUGIN_SUBSCRIBE_MAX_WAIT = 30000;

/** Strict segment-bounded OpenList system route matcher (never matches user folders like `/@Inbox` or `/@testing`). */
const SYSTEM_SEG_RE = /^@(manage|media|login|init|test|s)$/i;

const MEDIA_TYPE_ROUTES: Readonly<Record<string, string>> = {
  video: "/@media/video",
  music: "/@media/music",
  image: "/@media/image",
  book: "/@media/books",
};

interface Bridge {
  getPlugin(): OpenListPluginApi | undefined;
  navigate(path: string): void;
  navigateParent(): void;
  openSearch(): void;
  openLocalSettings(): void;
  openTool(tool: OpenListToolName): void;
  triggerRefresh(allowHardReload?: boolean): boolean;
  listDirs(path: string, alreadyDecoded?: boolean): Promise<OpenListObj[] | null>;
  list(path: string, alreadyDecoded?: boolean): Promise<OpenListFsListResult | null>;
  notify(kind: "info" | "success" | "error", message: string): void;
  onPathnameChange(cb: (pathname: string) => void): () => void;
  isMediaEnabled(): boolean;
  probeMediaEnabled(): boolean;
  onMediaEnabled(cb: () => void): () => void;
  getMediaEntryPath(): string;
  currentPath(): string;
  parentPath(): string | null;
}

/* ------------------------------ base path --------------------------------- */

function normPrefix(raw: string | undefined): string {
  const clean = (raw || "").trim().replace(/\/+/g, "/");
  if (!clean || clean === "/") return "";
  const prefixed = clean.startsWith("/") ? clean : `/${clean}`;
  return prefixed.endsWith("/") ? prefixed.slice(0, -1) : prefixed;
}

export function normalizedBasePath(): string {
  return normPrefix(window.OPENLIST_CONFIG?.base_path);
}

export function getApiBase(): string {
  const api = (window.OPENLIST_CONFIG?.api || "").trim();
  if (api && api !== "/") return api.endsWith("/") ? api.slice(0, -1) : api;
  return normalizedBasePath();
}

/**
 * Canonicalize percent-encoded or uppercase OpenList system route prefixes (`/%40manag%65`, `/@%73/sid`)
 * strictly on exact segment boundaries, while leaving user folders (`/@Inbox`, `/@testing`, `/%2540manage`) intact.
 */
export function normalizeAtPath(pathname: string): string {
  const raw = pathname || "/";
  if (!raw.startsWith("/")) return raw;
  const slashIdx = raw.indexOf("/", 1);
  const firstSeg = slashIdx < 0 ? raw.slice(1) : raw.slice(1, slashIdx);
  const rest = slashIdx < 0 ? "" : raw.slice(slashIdx);
  // Never treat double-encoded literal `%40` (`/%2540manage`) as a system route.
  if (/%25/i.test(firstSeg)) return raw;
  let decodedFirst = firstSeg;
  try {
    decodedFirst = decodeURIComponent(firstSeg);
  } catch {
    /* keep raw */
  }
  const m = SYSTEM_SEG_RE.exec(decodedFirst);
  if (!m) return raw;
  return `/@${m[1].toLowerCase()}${rest}`;
}

/** True only for OpenList's 6 reserved system route namespaces (`/@manage`, `/@media`, `/@login`, `/@init`, `/@test`, `/@s`). */
export function isSystemAtPath(pathname: string, alreadyDecoded = false): boolean {
  const norm = alreadyDecoded ? pathname || "/" : normalizeAtPath(pathname);
  if (!norm.startsWith("/")) return false;
  const slashIdx = norm.indexOf("/", 1);
  const firstSeg = slashIdx < 0 ? norm.slice(1) : norm.slice(1, slashIdx);
  return SYSTEM_SEG_RE.test(firstSeg);
}

export function getAuthHeaders(): Record<string, string> {
  const token = lsGet("token");
  return token ? { "Content-Type": "application/json", Authorization: token } : { "Content-Type": "application/json" };
}

/** Escape URL-delimiter characters in raw filesystem paths before router navigation. */
export function encodeNavPath(raw: string): string {
  if (!raw || raw === "/") return "/";
  return (
    raw
      .split("/")
      .map((seg) => (seg ? seg.replace(/%/g, "%25").replace(/\?/g, "%3F").replace(/#/g, "%23") : ""))
      .join("/") || "/"
  );
}

export function stripBasePath(pathname: string): string {
  const raw = pathname || "/";
  const base = normalizedBasePath();
  if (!base) return raw;
  for (const candidate of [base, encodeURI(base)]) {
    if (!candidate) continue;
    if (raw === candidate) return "/";
    if (raw.startsWith(`${candidate}/`)) return raw.slice(candidate.length) || "/";
  }
  return raw;
}

function withBase(path: string): string {
  const base = normalizedBasePath();
  if (!base) return path;
  return `${base}${path.startsWith("/") ? path : `/${path}`}`;
}

/* --------------------------- plugin discovery ----------------------------- */

function getPlugin(): OpenListPluginApi | undefined {
  const plugin = window.OpenListPlugin;
  if (plugin && plugin.bus && plugin.fs) return plugin;
  return undefined;
}

/* ------------------------------- navigation ------------------------------- */

function navigate(path: string): void {
  const plugin = getPlugin();
  if (plugin) {
    try {
      plugin.bus.emit("to", path);
      return;
    } catch {
      /* fall back to History API */
    }
  }
  const rawTarget = withBase(path);
  let encodedTarget = rawTarget;
  try {
    encodedTarget = new URL(rawTarget, window.location.origin || "http://localhost").pathname;
  } catch {
    /* keep rawTarget */
  }
  const clean = (p: string): string => p.replace(/\/+$/, "") || "/";
  if (clean(window.location.pathname || "/") === clean(encodedTarget)) {
    triggerRefresh(false);
    return;
  }
  window.history.pushState({}, "", encodedTarget);
  window.dispatchEvent(new PopStateEvent("popstate"));
}

/** Directory currently displayed (stripped of base_path, supporting `#/...` static demo hashes). */
function currentPath(): string {
  const hash = window.location.hash;
  if (typeof hash === "string" && hash.startsWith("#/")) {
    return normalizeAtPath(hash.slice(1).split("?")[0] || "/");
  }
  return normalizeAtPath(stripBasePath(window.location.pathname || "/"));
}

function parentPath(): string | null {
  const path = currentPath();
  const clean = path.split("?")[0].replace(/\/+$/, "");
  if (!clean || clean === "/") return null;
  const parts = clean.split("/").filter(Boolean);
  if (parts.length === 0) return null;
  // Share pages: /@s/<sid>/<sub...> — stop at the share root.
  if (parts[0].toLowerCase() === "@s") {
    return parts.length <= 2 ? null : `/${parts.slice(0, -1).join("/")}`;
  }
  // Only genuine OpenList system routes (/@media/*, /@manage/*, /@login, /@init, /@test) have no parent folder;
  // ordinary user folders starting with `@` (e.g. `/@Inbox/Sub`) navigate up normally.
  if (isSystemAtPath(clean)) return null;
  if (parts.length === 1) return "/";
  return `/${parts.slice(0, -1).join("/")}`;
}

function navigateParent(): void {
  const parent = parentPath();
  if (!parent) return;
  navigate(parent);
}

/* --------------------------------- tools ---------------------------------- */

function clickCollapsedToolbarTip(tipSelector: string): boolean {
  let tip = query<Element>(tipSelector);
  if (tip && !tip.closest?.("[style*='opacity: 0']")) {
    fireClick(tip);
    return true;
  }
  const toggle = query<Element>(`${SELECTORS.leftToolbarBox} ${SELECTORS.toolbarToggle}`);
  if (!toggle) return false;

  const prevMoreOpen = lsGet("more-open");
  const root = document.documentElement;
  root.dataset.olToolbarProbe = "true";
  try {
    fireClick(toggle);
    tip = query<Element>(tipSelector);
    const closeMore = query<Element>(`${SELECTORS.leftToolbar} ${SELECTORS.moreTip}`);
    if (tip) fireClick(tip);
    if (closeMore) fireClick(closeMore);
    return Boolean(tip);
  } finally {
    if (prevMoreOpen === null) lsDel("more-open");
    else lsSet("more-open", prevMoreOpen);
    delete root.dataset.olToolbarProbe;
  }
}

function openTool(tool: OpenListToolName): void {
  const plugin = getPlugin();
  if (plugin) {
    try {
      plugin.bus.emit("tool", tool);
      return;
    } catch {
      /* fall back to DOM */
    }
  }
  if (tool === "search") {
    const searchTrigger = query<HTMLElement>(SELECTORS.headerRight);
    const clickable = searchTrigger?.querySelector<HTMLElement>(SELECTORS.clickableControl);
    (clickable ?? searchTrigger)?.click();
  } else if (tool === "local_settings") {
    clickCollapsedToolbarTip(SELECTORS.localSettingsTip);
  }
}

function openSearch(): void {
  openTool("search");
}

function openLocalSettings(): void {
  openTool("local_settings");
}

function triggerRefresh(allowHardReload = true): boolean {
  // Upstream OpenList never renders `[tips="refresh"]` on `/@s/*` share routes.
  const onShare = /^\/@s(?:\/|$)/i.test(currentPath());
  if (!onShare && clickCollapsedToolbarTip(SELECTORS.refreshTip)) return true;
  if (allowHardReload) {
    window.location.reload();
    return true;
  }
  return false;
}

/* ------------------------------- filesystem ------------------------------- */

/**
 * Read active folder password matching OpenList's own `cookieStorage` (`browser-password`).
 * Upstream stores and reads `browser-password` raw without percent-encoding, and updates it
 * whenever `?pwd=` is visited or the user submits `<Password>`, so the active non-empty
 * cookie wins over any stale `?pwd=` left in `window.location.search`.
 */
export function getFolderPassword(): string {
  try {
    const match = (document.cookie || "").match(/(?:^|;\s*)browser-password=([^;]+)/);
    if (match?.[1]) return match[1];
  } catch {
    /* ignore */
  }
  try {
    return new URLSearchParams(window.location.search).get("pwd") || "";
  } catch {
    return "";
  }
}

export function decodeApiPath(raw: string): string {
  return (
    raw
      .split("/")
      .map((seg) => {
        if (!seg) return "";
        try {
          return decodeURIComponent(seg);
        } catch {
          return seg;
        }
      })
      .join("/") || "/"
  );
}

let notifyFallback: ((message: string) => void) | null = null;

export function setNotifyFallback(fn: ((message: string) => void) | null): void {
  notifyFallback = fn;
}

async function listDirs(path: string, alreadyDecoded = false): Promise<OpenListObj[] | null> {
  const decoded = alreadyDecoded ? path || "/" : decodeApiPath(path);
  const pwd = getFolderPassword();

  const dirsRes = await postFsJson<OpenListObj[]>("/api/fs/dirs", { path: decoded, password: pwd, force_root: false });
  if (dirsRes.status === "ok") return dirsRes.data ? dirsRes.data.map((item) => ({ ...item, is_dir: true })) : [];
  if (dirsRes.status === "fail") return null;

  const data = await list(decoded, true);
  return data ? (Array.isArray(data.content) ? data.content.filter((item) => item.is_dir) : []) : null;
}

export async function postFsJson<T>(
  endpoint: string,
  payload: Record<string, unknown>,
): Promise<{ status: "ok"; data: T | null } | { status: "not_found" | "fail" }> {
  try {
    const resp = await window.fetch(`${getApiBase()}${endpoint}`, {
      method: "POST",
      headers: getAuthHeaders(),
      body: JSON.stringify(payload),
    });
    if (!resp.ok) return { status: resp.status === 404 ? "not_found" : "fail" };
    if (!(resp.headers.get("content-type") || "").toLowerCase().includes("json")) return { status: "fail" };
    const json = (await resp.json()) as { code?: number; data?: T | null };
    if (json.code === undefined || json.code === 200) return { status: "ok", data: json.data ?? null };
    return { status: json.code === 404 ? "not_found" : "fail" };
  } catch {
    return { status: "fail" };
  }
}

async function list(path: string, alreadyDecoded = false): Promise<OpenListFsListResult | null> {
  const decoded = alreadyDecoded ? path || "/" : decodeApiPath(path);
  const pwd = getFolderPassword();
  const plugin = getPlugin();
  if (plugin?.fs?.list) {
    try {
      const res = (await plugin.fs.list(decoded, pwd, 1, 0)) as unknown as
        | OpenListFsListResult
        | { code?: number; data?: OpenListFsListResult | null }
        | null;
      if (res && typeof res === "object") {
        if ("content" in res) return res;
        return res.code !== undefined && res.code !== 200 ? null : (res.data ?? null);
      }
      return null;
    } catch {
      return null;
    }
  }
  const res = await postFsJson<OpenListFsListResult>("/api/fs/list", {
    path: decoded,
    password: pwd,
    page: 1,
    per_page: 0,
    refresh: false,
  });
  return res.status === "ok" ? res.data : null;
}

let cachedMeToken: string | null = null;
let cachedMeBasePath: string | null = null;
let inflightMe: Promise<string> | null = null;

async function getJson<T>(endpoint: string, headers?: Record<string, string>): Promise<T | null> {
  try {
    const resp = await window.fetch(`${getApiBase()}${endpoint}`, headers ? { headers } : undefined);
    if (!resp.ok || !(resp.headers.get("content-type") || "").toLowerCase().includes("json")) return null;
    const json = (await resp.json()) as { code?: number; data?: T | null };
    return json.code === undefined || json.code === 200 ? (json.data ?? null) : null;
  } catch {
    return null;
  }
}

/** Lazily resolve the signed-in user's `me.base_path` (normalized without trailing slash; `""` for root `/`). */
export async function getUserBasePath(): Promise<string> {
  const token = (lsGet("token") || "").trim();
  if (cachedMeToken === token && cachedMeBasePath !== null) return cachedMeBasePath;
  if (cachedMeToken !== token) {
    cachedMeToken = token;
    cachedMeBasePath = null;
    inflightMe = null;
  }
  if (inflightMe) return inflightMe;
  const reqToken = token;
  inflightMe = getJson<{ base_path?: string }>("/api/me", reqToken ? { Authorization: reqToken } : undefined)
    .then((data) => {
      const bp = normPrefix(data?.base_path);
      if (cachedMeToken === reqToken) cachedMeBasePath = bp;
      return bp;
    })
    .finally(() => {
      inflightMe = null;
    });
  return inflightMe;
}

function notify(kind: "info" | "success" | "error", message: string): void {
  const plugin = getPlugin();
  if (plugin?.notify?.[kind]) {
    plugin.notify[kind](message);
    return;
  }
  notifyFallback?.(message);
}

/* ------------------------------- event bus -------------------------------- */

function onPathnameChange(cb: (pathname: string) => void): () => void {
  let active = true;
  let detach: (() => void) | null = null;
  let retryTimer = 0;
  const startedAt = Date.now();

  const attach = (plugin: OpenListPluginApi): void => {
    const handler = (pathname: string): void => {
      if (active) cb(pathname);
    };
    plugin.bus.on("pathname", handler);
    detach = () => {
      plugin.bus.off?.("pathname", handler);
    };
  };

  const trySubscribe = (): void => {
    if (!active) return;
    const plugin = getPlugin();
    if (plugin) {
      attach(plugin);
      return;
    }
    if (Date.now() - startedAt < PLUGIN_SUBSCRIBE_MAX_WAIT) {
      retryTimer = window.setTimeout(trySubscribe, 250);
    }
  };

  trySubscribe();

  return () => {
    active = false;
    if (retryTimer) window.clearTimeout(retryTimer);
    detach?.();
  };
}

/* ---------------------------- route inspection ---------------------------- */

let mediaEnabledDetected = false;
let mediaStatusFetched = false;
let mediaStatusFails = 0;
let mediaEntryPath = "/@media/video";
let bridgeEpoch = 0;
const mediaListeners = new Set<() => void>();

export function resolveMediaEntryFromTypes(types: readonly string[] | null | undefined): string {
  if (Array.isArray(types)) {
    for (const raw of types) {
      const route = MEDIA_TYPE_ROUTES[String(raw).trim().toLowerCase()];
      if (route) return route;
    }
  }
  return "/@media/video";
}

function notifyMediaListeners(): void {
  emitSet(mediaListeners);
}

function fetchMediaStatusOnce(): void {
  if (mediaStatusFetched || mediaStatusFails >= 2 || typeof window.fetch !== "function") return;
  mediaStatusFetched = true;
  const epoch = bridgeEpoch;
  void getJson<{ enabled?: boolean; types?: string[] }>("/api/public/media_status").then((data) => {
    if (epoch !== bridgeEpoch) return;
    if (!data) {
      mediaStatusFails += 1;
      mediaStatusFetched = false;
      return;
    }
    if (Array.isArray(data.types) && data.types.length > 0) {
      mediaEntryPath = resolveMediaEntryFromTypes(data.types);
    }
    if (data.enabled && !mediaEnabledDetected) {
      mediaEnabledDetected = true;
      notifyMediaListeners();
    }
  });
}

function detectMediaDom(): boolean {
  return (
    [SELECTORS.mediaSidebarToggle, SELECTORS.mediaSidebarExpand, SELECTORS.nativeSidebar].some((sel) => !!query(sel)) ||
    /^\/@media(?:\/|$)/i.test(currentPath())
  );
}

function probeMediaEnabled(): boolean {
  if (mediaEnabledDetected) {
    if (!mediaStatusFetched) fetchMediaStatusOnce();
    return true;
  }
  if (detectMediaDom()) {
    mediaEnabledDetected = true;
    fetchMediaStatusOnce();
    notifyMediaListeners();
    return true;
  }
  return false;
}

function isMediaEnabled(): boolean {
  return probeMediaEnabled();
}

function getMediaEntryPath(): string {
  if (!mediaStatusFetched && mediaEnabledDetected) fetchMediaStatusOnce();
  return mediaEntryPath;
}

function onMediaEnabled(cb: () => void): () => void {
  mediaListeners.add(cb);
  return () => mediaListeners.delete(cb);
}

const bridge: Bridge = {
  getPlugin,
  navigate,
  navigateParent,
  openSearch,
  openLocalSettings,
  openTool,
  triggerRefresh,
  listDirs,
  list,
  notify,
  onPathnameChange,
  isMediaEnabled,
  probeMediaEnabled,
  onMediaEnabled,
  getMediaEntryPath,
  currentPath,
  parentPath,
};

export function getBridge(): Bridge {
  return bridge;
}

export function invalidateBridgeCache(): void {
  bridgeEpoch += 1;
  mediaEnabledDetected = false;
  mediaStatusFetched = false;
  mediaStatusFails = 0;
  mediaEntryPath = "/@media/video";
  cachedMeToken = null;
  cachedMeBasePath = null;
  inflightMe = null;
  mediaListeners.clear();
}
