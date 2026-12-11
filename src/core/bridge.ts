import type {
  OpenListFsListResult,
  OpenListObj,
  OpenListPluginApi,
  OpenListToolName,
} from "../types/openlist";
import { query, SELECTORS } from "./selectors";

/** How long one-shot `ready()` waits for OpenList to install `window.OpenListPlugin`. */
const PLUGIN_WAIT_TIMEOUT = 3000;
const PLUGIN_WAIT_INTERVAL = 50;
/** Extended window for event bus subscriptions on slow connections / heavy bundles. */
const PLUGIN_SUBSCRIBE_MAX_WAIT = 30000;

interface Bridge {
  getPlugin(): OpenListPluginApi | undefined;
  ready(): Promise<OpenListPluginApi | undefined>;
  navigate(path: string): void;
  navigateParent(): void;
  openSearch(): void;
  openLocalSettings(): void;
  openTool(tool: OpenListToolName): void;
  triggerRefresh(allowHardReload?: boolean): boolean;
  listDirs(path: string): Promise<OpenListObj[] | null>;
  list(path: string): Promise<OpenListFsListResult | null>;
  notify(kind: "info" | "success" | "error", message: string): void;
  onPathnameChange(cb: (pathname: string) => void): () => void;
  isMediaEnabled(): boolean;
  probeMediaEnabled(): boolean;
  onMediaEnabled(cb: () => void): () => void;
  isManagePage(): boolean;
  currentPath(): string;
  parentPath(): string | null;
}

/* ------------------------------ base path --------------------------------- */

export function normalizedBasePath(): string {
  const raw = (window.OPENLIST_CONFIG?.base_path || "").trim();
  if (!raw || raw === "/") return "";
  const prefixed = raw.startsWith("/") ? raw : `/${raw}`;
  return prefixed.endsWith("/") ? prefixed.slice(0, -1) : prefixed;
}

export function getApiBase(): string {
  const api = (window.OPENLIST_CONFIG?.api || "").trim();
  if (api && api !== "/") return api.endsWith("/") ? api.slice(0, -1) : api;
  return normalizedBasePath();
}

export function getAuthHeaders(): Record<string, string> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  try {
    const token = window.localStorage.getItem("token");
    if (token) headers.Authorization = token;
  } catch {
    /* ignore */
  }
  return headers;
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
  const base = normalizedBasePath();
  if (!base) return pathname || "/";
  if (pathname === base) return "/";
  return pathname.startsWith(`${base}/`) ? pathname.slice(base.length) : pathname || "/";
}

function withBase(path: string): string {
  const base = normalizedBasePath();
  if (!base) return path;
  return `${base}${path.startsWith("/") ? path : `/${path}`}`;
}

/* --------------------------- plugin discovery ----------------------------- */

let pluginPromise: Promise<OpenListPluginApi | undefined> | null = null;

function getPlugin(): OpenListPluginApi | undefined {
  const plugin = window.OpenListPlugin;
  if (plugin && plugin.bus && plugin.fs) return plugin;
  return undefined;
}

/**
 * OpenList installs `window.OpenListPlugin` from `App.tsx` after the first
 * render, which can be later than our theme bundle. Poll briefly, then degrade
 * to DOM / History fallbacks rather than blocking forever.
 */
function ready(): Promise<OpenListPluginApi | undefined> {
  const existing = getPlugin();
  if (existing) return Promise.resolve(existing);
  if (pluginPromise) return pluginPromise;

  pluginPromise = new Promise((resolve) => {
    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      const plugin = getPlugin();
      if (plugin || Date.now() - startedAt >= PLUGIN_WAIT_TIMEOUT) {
        window.clearInterval(timer);
        pluginPromise = null;
        resolve(plugin);
      }
    }, PLUGIN_WAIT_INTERVAL);
  });

  return pluginPromise;
}

/* ------------------------------- navigation ------------------------------- */

function navigate(path: string): void {
  const plugin = getPlugin();
  if (plugin) {
    try {
      plugin.bus.emit("to", path);
      return;
    } catch (err) {
      console.warn("[ol-pwa] bus navigation failed, falling back", err);
    }
  }
  const target = withBase(path);
  if (window.location.pathname === target) {
    window.location.reload();
    return;
  }
  window.history.pushState({}, "", target);
  window.dispatchEvent(new PopStateEvent("popstate"));
}

/** Directory currently displayed (stripped of base_path, supporting `#/...` static demo hashes). */
function currentPath(): string {
  const hash = window.location.hash;
  if (typeof hash === "string" && hash.startsWith("#/")) {
    return hash.slice(1).split("?")[0] || "/";
  }
  return stripBasePath(window.location.pathname || "/");
}

function parentPath(): string | null {
  const path = currentPath();
  const clean = path.split("?")[0].replace(/\/+$/, "");
  if (!clean || clean === "/") return null;
  const parts = clean.split("/").filter(Boolean);
  if (parts.length === 0) return null;
  // Share pages: /@s/<sid>/<sub...> — stop at the share root.
  if (parts[0] === "@s" || parts[0] === "%40s") {
    return parts.length <= 2 ? null : `/${parts.slice(0, -1).join("/")}`;
  }
  if (parts.length === 1) return "/";
  return `/${parts.slice(0, -1).join("/")}`;
}

function navigateParent(): void {
  const parent = parentPath();
  if (!parent) return;
  navigate(parent);
}

/* --------------------------------- tools ---------------------------------- */

function openTool(tool: OpenListToolName): void {
  const plugin = getPlugin();
  if (plugin) {
    try {
      plugin.bus.emit("tool", tool);
      return;
    } catch (err) {
      console.warn("[ol-pwa] bus tool emit failed", err);
    }
  }
  // DOM fallback: click the native control that opens the same dialog.
  if (tool === "search") {
    const searchTrigger = query<HTMLElement>(SELECTORS.headerRight);
    const clickable = searchTrigger?.querySelector<HTMLElement>(SELECTORS.clickableControl);
    (clickable ?? searchTrigger)?.click();
  } else if (tool === "local_settings") {
    const trigger = query<Element>(SELECTORS.localSettingsTip);
    trigger?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
  }
}

function openSearch(): void {
  openTool("search");
}

function openLocalSettings(): void {
  openTool("local_settings");
}

function triggerRefresh(allowHardReload = true): boolean {
  // OpenList-Frontend renders `[tips="refresh"]` as an `<svg>` (`SVGElement`, which has
  // no `.click()` method in standard SVG DOM) inside `Right.tsx` when the toolbar is open.
  const tip = query<Element>(SELECTORS.refreshTip);
  if (tip) {
    tip.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    return true;
  }
  const plugin = getPlugin();
  if (!allowHardReload && plugin) {
    // Static demo registers a bus `tool: "refresh"` handler; real OpenList ignores unknown tools safely.
    try {
      plugin.bus.emit("tool", "refresh");
    } catch {
      /* ignore */
    }
    return false;
  }
  if (allowHardReload) {
    window.location.reload();
    return true;
  }
  return false;
}

/* ------------------------------- filesystem ------------------------------- */

/** Read the current OpenList folder password from `?pwd=` or the `browser-password` cookie. */
export function getFolderPassword(): string {
  try {
    const queryPwd = new URLSearchParams(window.location.search).get("pwd");
    if (queryPwd) return queryPwd;
  } catch {
    /* ignore */
  }
  try {
    const match = (document.cookie || "").match(/(?:^|;\s*)browser-password=([^;]+)/);
    if (!match?.[1]) return "";
    try {
      return decodeURIComponent(match[1]);
    } catch {
      return match[1];
    }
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

/** Register a UI toast fallback used when `window.OpenListPlugin.notify` is absent (e.g. v4.2.9). */
export function setNotifyFallback(fn: ((message: string) => void) | null): void {
  notifyFallback = fn;
}

async function listDirs(path: string): Promise<OpenListObj[] | null> {
  const decoded = decodeApiPath(path);
  const pwd = getFolderPassword();

  // Fast path: plugin exposes fs.dirs directly (e.g. static demo or future upstream API).
  const syncPlugin = getPlugin();
  if (syncPlugin?.fs?.dirs) {
    try {
      const res = (await syncPlugin.fs.dirs(decoded)) as unknown as
        | OpenListObj[]
        | { code?: number; data?: OpenListObj[] | null }
        | null;
      if (Array.isArray(res)) return res.map((item) => ({ ...item, is_dir: true }));
      if (res && typeof res === "object") {
        if ((res.code === undefined || res.code === 200) && Array.isArray(res.data)) {
          return res.data.map((item) => ({ ...item, is_dir: true }));
        }
        if (res.code === 200 && res.data === null) return [];
      }
    } catch {
      /* fall through */
    }
  }

  // Prefer OpenList's lightweight POST /api/fs/dirs: avoids downloading thousands of
  // file records in large folders and works natively on OpenList v4.2.9+ without OpenListPlugin.
  // Note: Go's `filterDirs` returns a nil slice (`"data": null`) when a folder has 0 subfolders.
  try {
    const resp = await window.fetch(`${getApiBase()}/api/fs/dirs`, {
      method: "POST",
      headers: getAuthHeaders(),
      body: JSON.stringify({ path: decoded, password: pwd, force_root: false }),
    });
    if (resp.ok) {
      const ct = (resp.headers.get("content-type") || "").toLowerCase();
      if (ct.includes("json")) {
        const json = (await resp.json()) as { code?: number; data?: OpenListObj[] | null };
        if (json.code === undefined || json.code === 200) {
          if (Array.isArray(json.data)) {
            return json.data.map((item) => ({ ...item, is_dir: true }));
          }
          if (json.data === null) return [];
        } else if (json.code !== 404) {
          // Definitive auth / password / storage failure — return null so caller can retry on recovery.
          return null;
        }
      }
    }
  } catch {
    /* fall through to list() */
  }

  const data = await list(decoded);
  if (!data) return null;
  return Array.isArray(data.content) ? data.content.filter((item) => item.is_dir) : [];
}

async function list(path: string): Promise<OpenListFsListResult | null> {
  const decoded = decodeApiPath(path);
  const pwd = getFolderPassword();
  // Check synchronously without stalling 3s on ready() when direct HTTP fallback is available.
  const plugin = getPlugin();
  if (plugin?.fs?.list) {
    try {
      const res = (await plugin.fs.list(decoded, pwd, 1, 0)) as unknown as
        | OpenListFsListResult
        | { code?: number; data?: OpenListFsListResult | null }
        | null;
      if (res && typeof res === "object") {
        if ("content" in res) return res;
        if (res.code !== undefined && res.code !== 200) return null;
        return res.data ?? null;
      }
    } catch (err) {
      console.warn("[ol-pwa] plugin fs.list failed, falling back to HTTP API", err);
    }
  }
  // Direct HTTP fallback (OpenList v4.2.9 or before OpenListPlugin initializes).
  try {
    const resp = await window.fetch(`${getApiBase()}/api/fs/list`, {
      method: "POST",
      headers: getAuthHeaders(),
      body: JSON.stringify({ path: decoded, password: pwd, page: 1, per_page: 0, refresh: false }),
    });
    if (!resp.ok) return null;
    const json = (await resp.json()) as { code?: number; data?: OpenListFsListResult | null };
    if (json.code !== undefined && json.code !== 200) return null;
    return json.data ?? null;
  } catch (err) {
    console.warn("[ol-pwa] fs.list failed", err);
    return null;
  }
}

function notify(kind: "info" | "success" | "error", message: string): void {
  const plugin = getPlugin();
  const fn = plugin?.notify?.[kind];
  if (typeof fn === "function") {
    try {
      fn.call(plugin?.notify, message);
      return;
    } catch {
      /* fall through */
    }
  }
  if (notifyFallback) {
    try {
      notifyFallback(message);
      return;
    } catch {
      /* fall through */
    }
  }
  console.log(`[ol-pwa] ${kind}: ${message}`);
}

/* -------------------------------- listeners ------------------------------- */

function onPathnameChange(cb: (pathname: string) => void): () => void {
  let disposed = false;
  let off: (() => void) | null = null;
  let pollTimer = 0;

  const attach = (plugin: OpenListPluginApi): void => {
    if (disposed || off) return;
    try {
      plugin.bus.on("pathname", cb);
      off = () => {
        try {
          plugin.bus.off?.("pathname", cb);
        } catch {
          /* ignore */
        }
      };
    } catch (err) {
      console.warn("[ol-pwa] pathname subscription failed", err);
    }
  };

  const immediate = getPlugin();
  if (immediate) {
    attach(immediate);
  } else {
    const startedAt = Date.now();
    const poll = (): void => {
      if (disposed) return;
      const plugin = getPlugin();
      if (plugin) {
        attach(plugin);
        return;
      }
      const elapsed = Date.now() - startedAt;
      if (elapsed >= PLUGIN_SUBSCRIBE_MAX_WAIT) return;
      pollTimer = window.setTimeout(poll, elapsed < PLUGIN_WAIT_TIMEOUT ? PLUGIN_WAIT_INTERVAL : 350);
    };
    pollTimer = window.setTimeout(poll, PLUGIN_WAIT_INTERVAL);
  }

  return () => {
    disposed = true;
    if (pollTimer) window.clearTimeout(pollTimer);
    off?.();
  };
}

/* ------------------------------ small queries ----------------------------- */

let mediaEnabledDetected = false;
const mediaListeners = new Set<() => void>();

function detectMediaDom(): boolean {
  // On mobile (<=767px) OpenList starts with the media sidebar collapsed (no <aside>),
  // so checking the header toggle (`button[aria-label="media sidebar"]`) is essential.
  return (
    !!query(SELECTORS.mediaSidebarToggle) ||
    !!query(SELECTORS.mediaSidebarExpand) ||
    !!query(SELECTORS.mediaSidebar) ||
    !!query(SELECTORS.mediaSidebarFallback) ||
    !!query(SELECTORS.nativeSidebar) ||
    currentPath().startsWith("/@media")
  );
}

function probeMediaEnabled(): boolean {
  if (mediaEnabledDetected) return true;
  if (detectMediaDom()) {
    mediaEnabledDetected = true;
    for (const listener of mediaListeners) {
      try {
        listener();
      } catch {
        /* ignore */
      }
    }
    return true;
  }
  return false;
}

function isMediaEnabled(): boolean {
  return probeMediaEnabled();
}

function onMediaEnabled(cb: () => void): () => void {
  mediaListeners.add(cb);
  return () => mediaListeners.delete(cb);
}

function isManagePage(): boolean {
  return currentPath().startsWith("/@manage");
}

/* --------------------------------- export --------------------------------- */

const bridge: Bridge = {
  getPlugin,
  ready,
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
  isManagePage,
  currentPath,
  parentPath,
};

export function getBridge(): Bridge {
  return bridge;
}

/** Test / destroy helper — forget the memoized media capability flag and listeners. */
export function invalidateBridgeCache(): void {
  mediaEnabledDetected = false;
  pluginPromise = null;
  mediaListeners.clear();
}
