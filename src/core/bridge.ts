import type {
  OpenListFsListResult,
  OpenListObj,
  OpenListPluginApi,
  OpenListToolName,
} from "../types/openlist";
import { query, SELECTORS } from "./selectors";

/** How long we wait for OpenList to install `window.OpenListPlugin`. */
const PLUGIN_WAIT_TIMEOUT = 3000;
const PLUGIN_WAIT_INTERVAL = 50;

interface Bridge {
  getPlugin(): OpenListPluginApi | undefined;
  ready(): Promise<OpenListPluginApi | undefined>;
  navigate(path: string): void;
  navigateParent(): void;
  openSearch(): void;
  openLocalSettings(): void;
  openTool(tool: OpenListToolName): void;
  triggerRefresh(): void;
  listDirs(path: string): Promise<OpenListObj[] | null>;
  list(path: string): Promise<OpenListFsListResult | null>;
  notify(kind: "info" | "success" | "error", message: string): void;
  onPathnameChange(cb: (pathname: string) => void): () => void;
  isMediaEnabled(): boolean;
  isManagePage(): boolean;
  currentPath(): string;
  parentPath(): string | null;
}

/* ------------------------------ base path --------------------------------- */

export function normalizedBasePath(): string {
  const raw = window.OPENLIST_CONFIG?.base_path || "";
  if (!raw || raw === "/") return "";
  return raw.endsWith("/") ? raw.slice(0, -1) : raw;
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

/** Directory currently displayed (stripped of base_path with exact boundary check). */
function currentPath(): string {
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
  }
}

function openSearch(): void {
  openTool("search");
}

function openLocalSettings(): void {
  openTool("local_settings");
}

function triggerRefresh(): void {
  // OpenList-Frontend does NOT register a bus handler for `tool: "refresh"` —
  // Right.tsx calls `usePath().refresh(undefined, true)` directly on click of
  // the `[tips="refresh"]` icon (rendered only when the floating toolbar is open
  // and the user has write permission).
  const tip = query<HTMLElement>(SELECTORS.refreshTip);
  if (tip) {
    tip.click();
    return;
  }
  // When no in-DOM refresh trigger exists (collapsed toolbar or read-only user),
  // a real page reload is the only reliable way to fetch fresh directory contents
  // without mutating SolidJS internals.
  window.location.reload();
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
  return raw
    .split("/")
    .map((seg) => {
      if (!seg) return "";
      try {
        return decodeURIComponent(seg);
      } catch {
        return seg;
      }
    })
    .join("/") || "/";
}

async function listDirs(path: string): Promise<OpenListObj[] | null> {
  const data = await list(path);
  if (!data) return null;
  return Array.isArray(data.content) ? data.content.filter((item) => item.is_dir) : [];
}

async function list(path: string): Promise<OpenListFsListResult | null> {
  const plugin = await ready();
  if (!plugin) return null;
  try {
    const res = (await plugin.fs.list(decodeApiPath(path), getFolderPassword(), 1, 0)) as unknown as
      | OpenListFsListResult
      | { code?: number; data?: OpenListFsListResult };
    return "content" in res ? res : (res.data ?? null);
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
  console.log(`[ol-pwa] ${kind}: ${message}`);
}

/* -------------------------------- listeners ------------------------------- */

function onPathnameChange(cb: (pathname: string) => void): () => void {
  let disposed = false;
  let off: (() => void) | null = null;

  void ready().then((plugin) => {
    if (disposed || !plugin) return;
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
  });

  return () => {
    disposed = true;
    off?.();
  };
}

/* ------------------------------ small queries ----------------------------- */

let mediaEnabledDetected = false;

function isMediaEnabled(): boolean {
  if (mediaEnabledDetected) return true;
  // The media sidebar trigger only renders once SolidJS resolves /api/public/media_status.
  // Only latch `true` so an early probe before mount does not permanently hide the entry.
  const hasTrigger =
    !!query(SELECTORS.mediaSidebar) ||
    !!query(SELECTORS.mediaSidebarFallback) ||
    !!query(SELECTORS.nativeSidebar);
  const onMediaRoute = currentPath().startsWith("/@media");
  if (hasTrigger || onMediaRoute) {
    mediaEnabledDetected = true;
    return true;
  }
  return false;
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
  isManagePage,
  currentPath,
  parentPath,
};

export function getBridge(): Bridge {
  return bridge;
}

/** Test helper — forget the memoized media capability flag. */
export function invalidateBridgeCache(): void {
  mediaEnabledDetected = false;
  pluginPromise = null;
}
