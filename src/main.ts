import "./styles/index.css";
import "./types/openlist";

import { pushRecentDir, removeRecentDir } from "./core/bookmarks";
import { invalidateBridgeCache, setNotifyFallback } from "./core/bridge";
import { getSiteConfig, getUserPrefs, hasStoredColorMode, isModuleEnabled, subscribePrefs } from "./core/config";
import { getPwaRoot, onDomReady } from "./core/dom-root";
import { applyPlatformAttributes, resolvePlatform, watchMedia } from "./core/platform";
import { getCurrentDirPath, getCurrentRoute, onRouteChange, startRouteTracking, stopRouteTracking } from "./core/route";
import {
  applyAccentColor,
  setColorMode,
  startThemeSync,
  stopThemeSync,
  syncMetaThemeColor,
} from "./core/theme-sync";
import { createAppearanceDrawer } from "./modules/appearance-drawer";
import { createBottomNav } from "./modules/bottom-nav";
import { createDesktopSidebar } from "./modules/desktop-sidebar";
import { mountFavoritesSheet, unmountFavoritesSheet } from "./modules/favorites-sheet";
import { createGestures } from "./modules/gestures";
import {
  mountModule,
  registerModule,
  unmountAllModules,
  unmountModule,
} from "./modules/index";
import { clearAllSheetStates, showToast } from "./modules/ui-kit";
import { createLightbox } from "./modules/lightbox";
import { createMediaCompat } from "./modules/media-compat";
import { createPwaModule } from "./modules/pwa";
import { createShortcuts } from "./modules/shortcuts";
import type { ModuleName } from "./types/config";

const MODULE_ORDER: ModuleName[] = [
  "pwa",
  "appearanceDrawer",
  "desktopSidebar",
  "bottomNav",
  "gestures",
  "shortcuts",
  "mediaCompat",
  "lightbox",
];

const FACTORIES = {
  pwa: createPwaModule,
  appearanceDrawer: createAppearanceDrawer,
  desktopSidebar: createDesktopSidebar,
  bottomNav: createBottomNav,
  gestures: createGestures,
  shortcuts: createShortcuts,
  mediaCompat: createMediaCompat,
  lightbox: createLightbox,
} as const;

let started = false;
let mediaUnsubscribes: Array<() => void> = [];

/** Validate and escape `wallpaperUrl` before placing it in CSS `url("...")`. */
function sanitizeWallpaperUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const allowed =
    /^https?:\/\//i.test(trimmed) ||
    trimmed.startsWith("/") ||
    trimmed.startsWith("./") ||
    trimmed.startsWith("../") ||
    /^data:image\/(png|jpe?g|webp|avif|gif|svg\+xml);/i.test(trimmed);
  if (!allowed) return null;
  // Escape backslashes, quotes, and strip control characters to prevent CSS breakout.
  return trimmed.replace(/[\r\n\0]/g, "").replace(/[\\"]/g, (ch) => `\\${ch}`);
}

/** Push the resolved platform + density onto <html> and keep them in sync. */
function applyLook(): void {
  const site = getSiteConfig();
  const prefs = getUserPrefs();
  const platform = resolvePlatform(prefs.platform === "auto" ? site.platform : prefs.platform);
  applyPlatformAttributes(platform, prefs.density);
  const root = document.documentElement;
  root.dataset.olBackdrop = prefs.backdrop;
  root.dataset.olGlass = site.glassStrength;
  root.dataset.olBackdropMotion = site.backdropMotion ? "true" : "false";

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

  document.documentElement.dataset.olHideFooter = site.hideFooter ? "true" : "false";
  applyAccentColor();
  syncMetaThemeColor();
}

function start(): void {
  if (started || window.__OPENLIST_PWA_LOADED__) return;
  started = true;
  window.__OPENLIST_PWA_LOADED__ = true;

  document.documentElement.classList.add("ol-pwa-active");
  document.documentElement.dataset.olReady = "false";

  // 1. Mount point must exist before any module touches the DOM.
  getPwaRoot();
  setNotifyFallback((msg) => showToast(getPwaRoot(), msg));

  // 2. Core: theme + platform + routing.
  startThemeSync();
  applyLook();

  const initialMode = resolveInitialColorMode();
  setColorMode(initialMode);
  // Guard against Hope UI resetting `.hope-ui-dark` during late hydration on first paint / PWA cold start,
  // while never overwriting an explicit light/dark toggle made by the visitor.
  if (initialMode === "system") {
    const reapplySystem = () => {
      if (getUserPrefs().colorMode === "system") setColorMode("system");
    };
    window.requestAnimationFrame(reapplySystem);
    if (document.readyState !== "complete") {
      window.addEventListener("load", reapplySystem, { once: true });
      mediaUnsubscribes.push(() => window.removeEventListener("load", reapplySystem));
    }
  }

  startRouteTracking();
  if (getCurrentRoute() === "home") pushRecentDir(getCurrentDirPath());
  mediaUnsubscribes.push(
    onRouteChange((route) => {
      if (route === "home") pushRecentDir(getCurrentDirPath());
      else if (route === "file") removeRecentDir(getCurrentDirPath());
    }),
  );

  // 3. React to preference changes (platform/density/accent) without remounting.
  const unsubPrefs = subscribePrefs(() => {
    applyLook();
    mountEnabledModules();
  });
  mediaUnsubscribes.push(unsubPrefs);

  // 4. React to viewport and display-mode switches (prefers-color-scheme is
  //    handled centrally in theme-sync.ts).
  mediaUnsubscribes.push(
    watchMedia("(max-width: 768px)", () => applyLook()),
  );
  mediaUnsubscribes.push(
    watchMedia("(display-mode: standalone)", () => applyLook()),
  );

  // 5. Shared Favorites sheet (independent of bottomNav / appearanceDrawer flags) & modules.
  if (isModuleEnabled("bottomNav") || isModuleEnabled("appearanceDrawer") || isModuleEnabled("desktopSidebar")) {
    mountFavoritesSheet();
  }
  for (const name of MODULE_ORDER) {
    registerModule(name, FACTORIES[name]);
  }
  mountEnabledModules();

  document.documentElement.dataset.olReady = "true";
  document.dispatchEvent(new CustomEvent("ol-pwa:ready"));
}

function mountEnabledModules(): void {
  if (isModuleEnabled("bottomNav") || isModuleEnabled("appearanceDrawer") || isModuleEnabled("desktopSidebar")) {
    mountFavoritesSheet();
  } else {
    unmountFavoritesSheet();
  }
  for (const name of MODULE_ORDER) {
    if (isModuleEnabled(name)) mountModule(name);
    else unmountModule(name);
  }
}

function resolveInitialColorMode(): "system" | "light" | "dark" {
  // If the visitor has stored a theme preference in ol_pwa_prefs_v1 (including explicit "system"),
  // honor it directly so stale hope-ui-color-mode from yesterday's OS dark mode cannot cause a flash.
  if (hasStoredColorMode()) return getUserPrefs().colorMode;
  try {
    const raw = window.localStorage.getItem("hope-ui-color-mode");
    return raw === "light" || raw === "dark" ? raw : "system";
  } catch {
    return "system";
  }
}

/** Full teardown — idempotent, used by tests and the destroy hook. */
export function destroy(): void {
  if (!started) return;
  started = false;
  window.__OPENLIST_PWA_LOADED__ = false;

  for (const unsub of mediaUnsubscribes) {
    try {
      unsub();
    } catch {
      /* ignore */
    }
  }
  mediaUnsubscribes = [];

  unmountAllModules();
  unmountFavoritesSheet();
  clearAllSheetStates();
  stopRouteTracking();
  stopThemeSync();
  setNotifyFallback(null);
  invalidateBridgeCache();
  getPwaRoot().replaceChildren();

  const root = document.documentElement;
  root.classList.remove("ol-pwa-active");
  root.style.removeProperty("--ol-wallpaper");
  root.style.removeProperty("--ol-wallpaper-opacity");
  root.style.removeProperty("--ol-header-live-h");
  root.style.removeProperty("--ol-header-top");
  root.style.removeProperty("--ol-header-pad");
  root.style.removeProperty("--ol-sidebar-w");
  for (const key of Object.keys(root.dataset)) {
    if (key.startsWith("ol")) delete root.dataset[key];
  }
}

onDomReady(start);

export { start, mountEnabledModules };
