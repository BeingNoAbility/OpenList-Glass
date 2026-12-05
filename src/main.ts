import "./styles/index.css";
import "./types/openlist";

import { getSiteConfig, getUserPrefs, isModuleEnabled, subscribePrefs } from "./core/config";
import { getPwaRoot, onDomReady } from "./core/dom-root";
import { applyPlatformAttributes, resolvePlatform, watchMedia } from "./core/platform";
import { startRouteTracking, stopRouteTracking } from "./core/route";
import { query, SELECTORS } from "./core/selectors";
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
import { createGestures } from "./modules/gestures";
import {
  mountModule,
  registerModule,
  unmountAllModules,
  unmountModule,
} from "./modules/index";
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

  // 2. Core: theme + platform + routing.
  startThemeSync();
  applyLook();

  const initialMode = resolveInitialColorMode();
  setColorMode(initialMode);
  // Guard against Hope UI resetting `.hope-ui-dark` during late hydration on first paint / PWA cold start.
  const reapplySystem = () => {
    if (getUserPrefs().colorMode === "system") setColorMode("system");
  };
  window.requestAnimationFrame(reapplySystem);
  if (document.readyState !== "complete") {
    window.addEventListener("load", reapplySystem, { once: true });
    mediaUnsubscribes.push(() => window.removeEventListener("load", reapplySystem));
  }

  startRouteTracking();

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
  mediaUnsubscribes.push(startLargeListGuard());

  // 5. Modules.
  for (const name of MODULE_ORDER) {
    registerModule(name, FACTORIES[name]);
  }
  mountEnabledModules();

  document.documentElement.dataset.olReady = "true";
  document.dispatchEvent(new CustomEvent("ol-pwa:ready"));
}

function mountEnabledModules(): void {
  for (const name of MODULE_ORDER) {
    if (isModuleEnabled(name)) mountModule(name);
    else unmountModule(name);
  }
}

/** Auto-throttle heavy ambient motion/blur when a folder renders >= 120 items. */
function startLargeListGuard(): () => void {
  let rafId = 0;
  const check = () => {
    rafId = 0;
    const box = query(SELECTORS.objBox);
    const count = box ? box.querySelectorAll(`${SELECTORS.listItem}, ${SELECTORS.gridItem}`).length : 0;
    if (count >= 120) {
      document.documentElement.dataset.olLargeList = "true";
    } else {
      delete document.documentElement.dataset.olLargeList;
    }
  };
  const schedule = () => {
    if (!rafId) rafId = window.requestAnimationFrame(check);
  };
  const rootEl = query(SELECTORS.appRoot) ?? document.body;
  const observer = new MutationObserver(schedule);
  observer.observe(rootEl, { childList: true, subtree: true });
  schedule();
  return () => {
    observer.disconnect();
    if (rafId) window.cancelAnimationFrame(rafId);
    delete document.documentElement.dataset.olLargeList;
  };
}

function resolveInitialColorMode(): "system" | "light" | "dark" {
  const pref = getUserPrefs().colorMode;
  if (pref === "light" || pref === "dark") return pref;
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
  stopRouteTracking();
  stopThemeSync();
  getPwaRoot().replaceChildren();

  const root = document.documentElement;
  root.classList.remove("ol-pwa-active");
  root.style.removeProperty("--ol-wallpaper");
  root.style.removeProperty("--ol-wallpaper-opacity");
  delete root.dataset.olReady;
  delete root.dataset.olPlatform;
  delete root.dataset.olDensity;
  delete root.dataset.olStandalone;
  delete root.dataset.olTouch;
  delete root.dataset.olTheme;
  delete root.dataset.olRoute;
  delete root.dataset.olPath;
  delete root.dataset.olWallpaper;
  delete root.dataset.olBackdrop;
  delete root.dataset.olGlass;
  delete root.dataset.olBackdropMotion;
  delete root.dataset.olHideFooter;
}

onDomReady(start);

export { start, mountEnabledModules };
