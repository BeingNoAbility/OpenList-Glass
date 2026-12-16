import "./styles/index.css";
import "./types/openlist";

import { normalizeBookmarkPath, pushRecentDir, readTokenFp, removeRecentDir, syncAuthBookmarks } from "./core/bookmarks";
import { invalidateBridgeCache, setNotifyFallback, stripBasePath } from "./core/bridge";
import {
  getSiteConfig,
  getUserPrefs,
  hasStoredColorMode,
  invalidateConfigCache,
  isModuleEnabled,
  readLegacyHopeColorMode,
  subscribePrefs,
} from "./core/config";
import { boolStr, getPwaRoot, listen, onDomReady, removePwaRoot } from "./core/dom-root";
import { applyPlatformAttributes, resolvePlatform, watchMedia } from "./core/platform";
import {
  getCurrentDirPath,
  getCurrentRoute,
  hasFolderContainer,
  isObjBoxErrorState,
  onAppDomChange,
  onRouteChange,
  startRouteTracking,
  stopRouteTracking,
} from "./core/route";
import * as SELECTORS from "./core/selectors";
import { query } from "./core/selectors";
import {
  applyAccentColor,
  clearThemeInlineStyles,
  reconcileHopeThemeSignal,
  setColorMode,
  setSystemBootGuard,
  startThemeSync,
  stopThemeSync,
  syncMetaThemeColor,
} from "./core/theme-sync";
import {
  mountModule,
  registerModule,
  unmountAllModules,
  unmountModule,
  type ManagedModuleLifecycle,
} from "./modules/index";
import { createPwaModule, unregisterScopedServiceWorkers } from "./modules/pwa";
import { createAppearanceDrawer } from "./modules/appearance-drawer";
import { createBottomNav } from "./modules/bottom-nav";
import { createContextMenuFix } from "./modules/context-menu-fix";
import { createDesktopDock } from "./modules/desktop-dock";
import { createDesktopSidebar } from "./modules/desktop-sidebar";
import { createFavoritesSheet } from "./modules/favorites-sheet";
import { createGestures } from "./modules/gestures";
import { createLightbox } from "./modules/lightbox";
import { createMediaCompat } from "./modules/media-compat";
import { createShortcuts } from "./modules/shortcuts";
import { clearAllSheetStates, ensureToastRegion, showToast } from "./modules/ui-kit";
import type { ModuleName } from "./types/config";

export const version = "1.2.0";

const MODULE_ORDER: ModuleName[] = [
  "pwa",
  "mediaCompat",
  "appearanceDrawer",
  "bottomNav",
  "desktopSidebar",
  "gestures",
  "lightbox",
  "shortcuts",
];

const FACTORIES: Record<ModuleName, () => ManagedModuleLifecycle> = {
  pwa: createPwaModule,
  mediaCompat: createMediaCompat,
  appearanceDrawer: createAppearanceDrawer,
  bottomNav: createBottomNav,
  desktopSidebar: createDesktopSidebar,
  gestures: createGestures,
  lightbox: createLightbox,
  shortcuts: createShortcuts,
};

function setThemeStylesheetsDisabled(disabled: boolean): void {
  const links = document.querySelectorAll<HTMLLinkElement>(
    'link[rel="stylesheet"][data-ol-pwa-style], link[rel="stylesheet"][href*="openlist-pwa"]',
  );
  for (let i = 0; i < links.length; i++) {
    links[i].disabled = disabled;
  }
}

let started = false;
let pendingRecentDir: string | null = null;
let pendingRecentFp = "";
let mediaUnsubscribes: Array<() => void> = [];

function sanitizeWallpaperUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const allowed =
    /^https?:\/\//i.test(trimmed) ||
    /^\/(?!\/)/.test(trimmed) ||
    trimmed.startsWith("./") ||
    trimmed.startsWith("../") ||
    /^data:image\/(png|jpe?g|webp|avif|gif|svg\+xml);/i.test(trimmed);
  if (!allowed) return null;
  return trimmed.replace(/[\r\n\f\0]/g, "").replace(/[\\"]/g, (ch) => `\\${ch}`);
}

function applyLook(): void {
  const site = getSiteConfig();
  const prefs = getUserPrefs();
  const platform = resolvePlatform(prefs.platform === "auto" ? site.platform : prefs.platform);
  applyPlatformAttributes(platform, prefs.density);
  const root = document.documentElement;
  root.dataset.olBackdrop = prefs.backdrop;
  root.dataset.olGlass = site.glassStrength;
  root.dataset.olBackdropMotion = boolStr(site.backdropMotion);

  const safeWallpaper = sanitizeWallpaperUrl(site.wallpaperUrl);
  if (safeWallpaper) {
    root.style.setProperty("--ol-wallpaper", `url("${safeWallpaper}")`);
    root.style.setProperty("--ol-wallpaper-opacity", String(site.wallpaperOpacity));
    root.dataset.olWallpaper = "true";
  } else {
    root.style.removeProperty("--ol-wallpaper");
    root.style.removeProperty("--ol-wallpaper-opacity");
    delete root.dataset.olWallpaper;
  }

  root.dataset.olHideFooter = boolStr(site.hideFooter);
  applyAccentColor();
  syncMetaThemeColor();
}

function isInvalidOrLockedBox(): boolean {
  return isObjBoxErrorState() || Boolean(query(SELECTORS.objBox)?.querySelector(SELECTORS.passwordInput));
}

let recentRouteRaf = 0;

function syncRecentAuth(): boolean {
  const changed = syncAuthBookmarks();
  if (changed || (pendingRecentDir && readTokenFp() !== pendingRecentFp)) {
    pendingRecentDir = null;
    pendingRecentFp = "";
    return true;
  }
  return false;
}

function syncRecentOnRoute(): void {
  syncRecentAuth();
  window.cancelAnimationFrame(recentRouteRaf);
  recentRouteRaf = 0;
  const route = getCurrentRoute();
  const dir = getCurrentDirPath();
  if (route === "file") {
    pendingRecentDir = null;
    removeRecentDir(dir);
    return;
  }
  if (route !== "home") {
    pendingRecentDir = null;
    return;
  }
  pendingRecentDir = dir !== "/" ? dir : null;
  pendingRecentFp = pendingRecentDir ? readTokenFp() : "";
  recentRouteRaf = window.requestAnimationFrame(() => {
    recentRouteRaf = 0;
    if (started && pendingRecentDir === dir && getCurrentDirPath() === dir) {
      syncRecentOnDom();
    }
  });
}

function isBoxFreshForDir(dir: string): boolean {
  const box = query(SELECTORS.objBox);
  if (!box || query(SELECTORS.hopeSpinner, box)) return false;
  const href = query(`${SELECTORS.folderListAnchor}, a${SELECTORS.gridItem}[href]`, box)?.getAttribute("href") ?? "";
  if (href.startsWith("/")) {
    const rel = normalizeBookmarkPath(stripBasePath(href));
    if ((rel.slice(0, rel.lastIndexOf("/")) || "/") !== normalizeBookmarkPath(dir)) return false;
  }
  return true;
}

function syncRecentOnDom(): void {
  syncRecentAuth();
  const route = getCurrentRoute();
  const dir = getCurrentDirPath();
  if (route === "file" || (route === "home" && isInvalidOrLockedBox())) {
    if (pendingRecentDir === dir) pendingRecentDir = null;
    removeRecentDir(dir);
  } else if (pendingRecentDir === dir && route === "home" && hasFolderContainer() && isBoxFreshForDir(dir)) {
    pendingRecentDir = null;
    pushRecentDir(dir);
  }
}

function flushPendingRecentOnPageHide(): void {
  if (syncRecentAuth() || !pendingRecentDir) return;
  const candidate = pendingRecentDir;
  pendingRecentDir = null;
  if (
    getCurrentRoute() === "home" &&
    hasFolderContainer() &&
    isBoxFreshForDir(candidate) &&
    !isInvalidOrLockedBox() &&
    !/\.[a-z0-9]{1,6}$/i.test(candidate.split("/").pop() || "")
  ) {
    pushRecentDir(candidate);
  }
}

function start(): void {
  if (started || window.__OPENLIST_PWA_LOADED__) return;
  started = true;
  window.__OPENLIST_PWA_LOADED__ = true;

  setThemeStylesheetsDisabled(false);
  syncAuthBookmarks();

  const root = document.documentElement;
  root.classList.add("ol-pwa-active");
  root.dataset.olVersion = version;
  root.dataset.olReady = "false";

  ensureToastRegion(getPwaRoot());
  setNotifyFallback((msg) => showToast(getPwaRoot(), msg));

  const initialMode = resolveInitialColorMode();
  if (initialMode === "system") setSystemBootGuard(true);

  startThemeSync();
  applyLook();
  setColorMode(initialMode);

  const scheduleBootRaf = (fn: () => void): void => {
    const id = window.requestAnimationFrame(() => {
      if (started) fn();
    });
    mediaUnsubscribes.push(() => window.cancelAnimationFrame(id));
  };

  if (initialMode === "system") {
    const settleSystem = () => {
      if (!started) return;
      if (getUserPrefs().colorMode === "system") setColorMode("system");
      scheduleBootRaf(() => setSystemBootGuard(false));
    };
    scheduleBootRaf(() => {
      if (getUserPrefs().colorMode === "system") setColorMode("system");
    });
    if (document.readyState === "complete") {
      scheduleBootRaf(() => setSystemBootGuard(false));
    } else {
      mediaUnsubscribes.push(listen(window, "load", settleSystem, { once: true }));
    }
  }

  // Execute explicit SW rollback even if `modules.pwa` was disabled by site admin.
  if (!isModuleEnabled("pwa") && getSiteConfig().swUrl.toLowerCase() === "unregister") {
    void unregisterScopedServiceWorkers();
  }

  const onStorageOrFocus = (): void => {
    syncRecentAuth();
  };
  mediaUnsubscribes.push(
    listen(window, "storage", onStorageOrFocus),
    listen(window, "focus", onStorageOrFocus),
    listen(window, "pagehide", flushPendingRecentOnPageHide),
  );

  startRouteTracking();
  syncRecentOnRoute();
  mediaUnsubscribes.push(
    onRouteChange(() => {
      reconcileHopeThemeSignal();
      syncRecentOnRoute();
    }),
    onAppDomChange(() => {
      reconcileHopeThemeSignal();
      syncRecentOnDom();
    }),
    subscribePrefs(() => {
      applyLook();
      mountEnabledModules();
    }),
    watchMedia("(max-width: 768px)", applyLook),
    watchMedia("(display-mode: standalone)", applyLook),
  );

  registerModule("contextMenuFix", createContextMenuFix);
  registerModule("favoritesSheet", createFavoritesSheet);
  registerModule("desktopDock", createDesktopDock);
  for (const name of MODULE_ORDER) {
    registerModule(name, FACTORIES[name]);
  }
  mountEnabledModules();

  root.dataset.olReady = "true";
  document.dispatchEvent(new CustomEvent("ol-pwa:ready"));
}

function mountEnabledModules(): void {
  mountModule("contextMenuFix");
  const needNavShell =
    isModuleEnabled("bottomNav") || isModuleEnabled("appearanceDrawer") || isModuleEnabled("desktopSidebar");
  if (needNavShell) {
    mountModule("favoritesSheet");
  } else {
    unmountModule("favoritesSheet");
  }
  for (const name of MODULE_ORDER) {
    if (isModuleEnabled(name)) mountModule(name);
    else unmountModule(name);
  }
  if (needNavShell) {
    mountModule("desktopDock");
  } else {
    unmountModule("desktopDock");
  }
}

function resolveInitialColorMode(): "system" | "light" | "dark" {
  if (hasStoredColorMode()) return getUserPrefs().colorMode;
  return readLegacyHopeColorMode() ?? "system";
}

let cancelDomReady: (() => void) | null = null;

export function destroy(): void {
  cancelDomReady?.();
  cancelDomReady = null;
  if (!started) return;
  started = false;
  window.cancelAnimationFrame(recentRouteRaf);
  recentRouteRaf = 0;
  pendingRecentDir = null;
  window.__OL_PWA_CLEAR_BP__?.();
  delete window.__OL_PWA_CLEAR_BP__;
  delete window.__OL_PWA_DEFERRED_PROMPT__;
  delete window.__OPENLIST_PWA_LOADED__;

  for (const unsub of mediaUnsubscribes) {
    try {
      unsub();
    } catch {
      /* ignore */
    }
  }
  mediaUnsubscribes = [];

  unmountAllModules();
  clearAllSheetStates();
  stopRouteTracking();
  stopThemeSync();
  clearThemeInlineStyles();
  setThemeStylesheetsDisabled(true);
  setNotifyFallback(null);
  invalidateBridgeCache();
  invalidateConfigCache();
  removePwaRoot();

  const root = document.documentElement;
  root.classList.remove("ol-pwa-active");
  for (const prop of [
    "--ol-wallpaper",
    "--ol-wallpaper-opacity",
    "--ol-header-live-h",
    "--ol-header-top",
    "--ol-header-pad",
    "--ol-sidebar-w",
  ]) {
    root.style.removeProperty(prop);
  }
  for (const key of Object.keys(root.dataset)) {
    if (key.startsWith("ol")) delete root.dataset[key];
  }
}

cancelDomReady = onDomReady(start);
