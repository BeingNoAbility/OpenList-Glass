import type { RouteKind } from "../types/config";
import { getBridge, stripBasePath } from "./bridge";
import { query, SELECTORS } from "./selectors";

type RouteListener = (route: RouteKind, pathname: string) => void;

const listeners = new Set<RouteListener>();
const unsubscribers: Array<() => void> = [];

let currentRoute: RouteKind = "home";
let currentPath = "/";
let started = false;
let contentObserver: MutationObserver | null = null;
let observedBox: Element | null = null;
let domSyncRaf = 0;
const domMutationListeners = new Set<() => void>();

/** Subscribe to rAF-throttled `#root` structural updates (e.g. `.left-toolbar-box` toggle). */
export function onAppDomChange(listener: () => void): () => void {
  domMutationListeners.add(listener);
  return () => domMutationListeners.delete(listener);
}

function readLocationPath(): string {
  const hash = window.location.hash;
  if (typeof hash === "string" && hash.startsWith("#/")) {
    return hash.slice(1).split("?")[0] || "/";
  }
  return window.location.pathname || "/";
}

/** True when `.obj-box` currently mounts one of OpenList's folder listing containers. */
export function hasFolderContainer(): boolean {
  const box = query(SELECTORS.objBox);
  return Boolean(
    box &&
      (box.querySelector(SELECTORS.list) ||
        box.querySelector(SELECTORS.viselectContainer) ||
        box.querySelector(SELECTORS.imageItem)),
  );
}

/** True when `.obj-box` currently renders a single file preview instead of a folder. */
function isFilePreview(logicalPath: string): boolean {
  if (!logicalPath || logicalPath === "/") return false;
  const box = query(SELECTORS.objBox);
  if (!box || box.children.length === 0) return false;
  if (hasFolderContainer()) return false;
  // Never misclassify transient folder loading spinners (<FullLoading />) or folder password prompts (<Password />) as file previews.
  if (box.querySelector(SELECTORS.passwordInput)) return false;
  if (box.children.length === 1 && box.querySelector(SELECTORS.hopeSpinner)) return false;
  return true;
}

export function classifyRoute(pathname: string): RouteKind {
  const path = stripBasePath(pathname || "/");

  if (path.startsWith("/@manage")) return "manage";
  if (path.startsWith("/@media")) return "media";
  if (path.startsWith("/@login") || path.startsWith("/@init")) return "login";
  if (path.startsWith("/@s/") || path.startsWith("/%40s/") || path === "/@s") return "share";
  if (isFilePreview(path)) return "file";
  return "home";
}

export function getCurrentRoute(): RouteKind {
  return currentRoute;
}

export function getCurrentPath(): string {
  return currentPath;
}

/** Path stripped of OpenList's `base_path`, used by navigation / sidebar / bottom-nav. */
export function getCurrentDirPath(): string {
  const raw = readLocationPath();
  const path = stripBasePath(raw);
  if (!path || path === "/") return "/";
  return path;
}

/** Directory path suitable for folder bookmarking / active folder highlighting (resolves parent dir on file previews). */
export function getCurrentFolderTargetPath(): string {
  if (currentRoute === "file") {
    return getBridge().parentPath() ?? "/";
  }
  return getCurrentDirPath();
}

export function onRouteChange(listener: RouteListener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function emitRoute(route: RouteKind, pathname: string): void {
  for (const listener of listeners) {
    try {
      listener(route, pathname);
    } catch (err) {
      console.warn("[ol-pwa] route listener failed", err);
    }
  }
}

function scheduleDomSync(): void {
  if (domSyncRaf) return;
  domSyncRaf = window.requestAnimationFrame(() => {
    domSyncRaf = 0;
    const box = query(SELECTORS.objBox);
    const livePath = readLocationPath();
    if (box !== observedBox || livePath !== currentPath) {
      applyRoute();
    } else {
      const route = classifyRoute(livePath);
      if (route !== currentRoute) applyRoute();
      else checkLargeList();
    }
    getBridge().probeMediaEnabled();
    for (const listener of domMutationListeners) {
      try {
        listener();
      } catch {
        /* ignore */
      }
    }
  });
}

function ensureBoxObserver(): void {
  const box = query(SELECTORS.objBox);
  if (box === observedBox) return;
  contentObserver?.disconnect();
  observedBox = box;
  if (!box) return;
  contentObserver = new MutationObserver(() => {
    scheduleDomSync();
  });
  contentObserver.observe(box, { childList: true, subtree: true });
}

function applyRoute(): void {
  ensureBoxObserver();

  const pathname = readLocationPath();
  const route = classifyRoute(pathname);
  const changed = route !== currentRoute || pathname !== currentPath;
  currentRoute = route;
  currentPath = pathname;

  const root = document.documentElement;
  root.dataset.olRoute = route;
  root.dataset.olPath = stripBasePath(pathname) || "/";
  scheduleLargeListCheck();
  getBridge().probeMediaEnabled();

  if (changed) emitRoute(route, pathname);
}

let largeListRaf = 0;

function checkLargeList(): void {
  largeListRaf = 0;
  const box = query(SELECTORS.objBox);
  const count = box
    ? box.querySelectorAll(`${SELECTORS.listItem}, ${SELECTORS.gridItem}, ${SELECTORS.imageItem}`).length
    : 0;
  if (count >= 120) {
    document.documentElement.dataset.olLargeList = "true";
  } else {
    delete document.documentElement.dataset.olLargeList;
  }
}

function scheduleLargeListCheck(): void {
  if (!largeListRaf) largeListRaf = window.requestAnimationFrame(checkLargeList);
}

/** Re-run classification (e.g. after `.obj-box` switched from folder to preview). */
export function refreshRoute(): void {
  applyRoute();
}

export function startRouteTracking(): void {
  if (started) return;
  started = true;

  applyRoute();

  // 1) OpenList's own SPA router (preferred).
  const bridge = getBridge();
  unsubscribers.push(bridge.onPathnameChange(() => applyRoute()));

  // 2) Intercept History pushState/replaceState so SPA transitions fire deterministically
  //    even on OpenList v4.2.9 (no OpenListPlugin) or before OpenListPlugin finishes loading.
  const origPushState = window.history.pushState;
  const origReplaceState = window.history.replaceState;
  const patchedPush: History["pushState"] = function (this: History, data, unused, url) {
    origPushState.call(this, data, unused, url);
    applyRoute();
  };
  const patchedReplace: History["replaceState"] = function (this: History, data, unused, url) {
    origReplaceState.call(this, data, unused, url);
    applyRoute();
  };
  try {
    window.history.pushState = patchedPush;
    window.history.replaceState = patchedReplace;
    unsubscribers.push(() => {
      if (window.history.pushState === patchedPush) window.history.pushState = origPushState;
      if (window.history.replaceState === patchedReplace) window.history.replaceState = origReplaceState;
    });
  } catch {
    /* ignore restricted History environments */
  }

  // 3) Popstate / hashchange fallbacks for Back/Forward and hash-routed static demos.
  const onPop = (): void => applyRoute();
  window.addEventListener("popstate", onPop);
  window.addEventListener("hashchange", onPop);
  unsubscribers.push(() => {
    window.removeEventListener("popstate", onPop);
    window.removeEventListener("hashchange", onPop);
  });

  // 4) Single rAF-throttled observer on `#root` detects `.obj-box` remounts,
  //    async media sidebar triggers, and floating toolbar mounts without duplicate observers.
  const appRoot = query(SELECTORS.appRoot) ?? document.body;
  const bootObserver = new MutationObserver(() => {
    scheduleDomSync();
  });
  bootObserver.observe(appRoot, { childList: true, subtree: true });
  unsubscribers.push(() => bootObserver.disconnect());
}

export function stopRouteTracking(): void {
  while (unsubscribers.length) unsubscribers.pop()?.();
  if (largeListRaf) {
    window.cancelAnimationFrame(largeListRaf);
    largeListRaf = 0;
  }
  if (domSyncRaf) {
    window.cancelAnimationFrame(domSyncRaf);
    domSyncRaf = 0;
  }
  contentObserver?.disconnect();
  contentObserver = null;
  observedBox = null;
  listeners.clear();
  domMutationListeners.clear();
  started = false;
  delete document.documentElement.dataset.olLargeList;
}

/** True for routes where file/folder browsing is on screen (drives the sidebar etc.). */
export function isBrowsingRoute(route: RouteKind = currentRoute): boolean {
  return route === "home" || route === "file";
}
