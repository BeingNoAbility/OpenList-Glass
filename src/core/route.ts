import { listen } from "./dom-root";
import type { RouteKind } from "../types/config";
import { getBridge, normalizeAtPath, stripBasePath } from "./bridge";
import { query, SELECTORS } from "./selectors";

type RouteListener = (route: RouteKind, pathname: string) => void;

const listeners = new Set<RouteListener>();
const unsubscribers: Array<() => void> = [];

let currentRoute: RouteKind = "home";
let currentPath = "/";
let started = false;
let domSyncRaf = 0;
let largeListRaf = 0;
const domMutationListeners = new Set<() => void>();

export function onAppDomChange(listener: () => void): () => void {
  domMutationListeners.add(listener);
  return () => domMutationListeners.delete(listener);
}

function readLocationPath(): string {
  const hash = window.location.hash;
  return hash.startsWith("#/") ? hash.slice(1).split("?")[0] || "/" : window.location.pathname || "/";
}

/** True when `.obj-box` currently mounts one of OpenList's genuine folder listing containers (including empty folders). */
export function hasFolderContainer(): boolean {
  const box = query(SELECTORS.objBox);
  if (!box) return false;
  if (box.querySelector(SELECTORS.imageItem)) return true;
  if (box.querySelector(SELECTORS.listItem)) {
    return box.querySelector(SELECTORS.folderListAnchor) !== null;
  }
  return Boolean(box.querySelector(SELECTORS.viselectContainer));
}

/** True when `.obj-box` renders an upstream `<Error />` state rather than a folder or file preview. */
export function isObjBoxErrorState(): boolean {
  const box = query(SELECTORS.objBox);
  return Boolean(
    box &&
      !hasFolderContainer() &&
      box.querySelector(`:scope > ${SELECTORS.hopeCenter}`) &&
      !box.querySelector(SELECTORS.passwordInput) &&
      !box.querySelector(SELECTORS.hopeSpinner) &&
      !box.querySelector(SELECTORS.previewRichMedia),
  );
}

function isFilePreview(logicalPath: string): boolean {
  if (!logicalPath || logicalPath === "/") return false;
  const box = query(SELECTORS.objBox);
  if (!box || box.children.length === 0 || hasFolderContainer()) return false;
  if (box.querySelector(SELECTORS.passwordInput)) return false;
  if (box.children.length === 1 && box.querySelector(SELECTORS.hopeSpinner)) return false;
  return !isObjBoxErrorState();
}

export function classifyRoute(pathname: string): RouteKind {
  const path = normalizeAtPath(stripBasePath(pathname || "/"));
  if (/^\/@manage(?:\/|$)/i.test(path)) return "manage";
  if (/^\/@media(?:\/|$)/i.test(path)) return "media";
  if (/^\/@(?:login|init|test)(?:\/|$)/i.test(path)) return "login";
  if (/^\/@s(?:\/|$)/i.test(path)) return "share";
  return isFilePreview(path) ? "file" : "home";
}

export function getCurrentRoute(): RouteKind {
  return currentRoute;
}

export function getCurrentPath(): string {
  return currentPath;
}

export function getCurrentDirPath(): string {
  return getBridge().currentPath() || "/";
}

export function getCurrentFolderTargetPath(): string {
  return currentRoute === "file" ? (getBridge().parentPath() ?? "/") : getCurrentDirPath();
}

export function onRouteChange(listener: RouteListener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function checkLargeList(): void {
  largeListRaf = 0;
  if (currentRoute !== "home" && currentRoute !== "share") {
    delete document.documentElement.dataset.olLargeList;
    return;
  }
  const box = query(SELECTORS.objBox);
  const count = box
    ? box.querySelectorAll(`${SELECTORS.listItem}, ${SELECTORS.gridItem}, ${SELECTORS.imageItem}`).length
    : 0;
  if (count >= 120) document.documentElement.dataset.olLargeList = "true";
  else delete document.documentElement.dataset.olLargeList;
}

function scheduleLargeListCheck(): void {
  if (!largeListRaf) largeListRaf = window.requestAnimationFrame(checkLargeList);
}

function scheduleDomSync(): void {
  if (domSyncRaf) return;
  domSyncRaf = window.requestAnimationFrame(() => {
    domSyncRaf = 0;
    const livePath = readLocationPath();
    const nextRoute = classifyRoute(livePath);
    const nextLogical = normalizeAtPath(stripBasePath(livePath)) || "/";
    const nextPreview = nextRoute === "file" || (nextRoute === "share" && isFilePreview(nextLogical));
    const currPreview = document.documentElement.dataset.olPreview === "true";
    if (livePath !== currentPath || nextRoute !== currentRoute || nextPreview !== currPreview) {
      applyRoute();
    } else {
      checkLargeList();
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

function applyRoute(): void {
  if (!started) return;
  const pathname = readLocationPath();
  const route = classifyRoute(pathname);
  const changed = route !== currentRoute || pathname !== currentPath;
  currentRoute = route;
  currentPath = pathname;

  const root = document.documentElement;
  const logicalPath = normalizeAtPath(stripBasePath(pathname)) || "/";
  root.dataset.olRoute = route;
  root.dataset.olPath = logicalPath;
  if (route === "file" || (route === "share" && isFilePreview(logicalPath))) {
    root.dataset.olPreview = "true";
  } else {
    delete root.dataset.olPreview;
  }
  scheduleLargeListCheck();
  getBridge().probeMediaEnabled();

  if (changed) {
    for (const listener of listeners) {
      try {
        listener(route, pathname);
      } catch {
        /* ignore */
      }
    }
  }
}

export function refreshRoute(): void {
  applyRoute();
}

export function startRouteTracking(): void {
  if (started) return;
  started = true;

  applyRoute();
  unsubscribers.push(getBridge().onPathnameChange(() => applyRoute()));

  const origPush = window.history.pushState;
  const origReplace = window.history.replaceState;
  const patchedPush: History["pushState"] = function (this: History, d, u, url) {
    origPush.call(this, d, u, url);
    applyRoute();
  };
  const patchedReplace: History["replaceState"] = function (this: History, d, u, url) {
    origReplace.call(this, d, u, url);
    applyRoute();
  };
  try {
    window.history.pushState = patchedPush;
    window.history.replaceState = patchedReplace;
    unsubscribers.push(() => {
      if (window.history.pushState === patchedPush) window.history.pushState = origPush;
      if (window.history.replaceState === patchedReplace) window.history.replaceState = origReplace;
    });
  } catch {
    /* ignore */
  }

  unsubscribers.push(listen(window, "popstate", applyRoute), listen(window, "hashchange", applyRoute));

  const appObserver = new MutationObserver(scheduleDomSync);
  appObserver.observe(query(SELECTORS.appRoot) ?? document.body, { childList: true, subtree: true });
  unsubscribers.push(() => appObserver.disconnect());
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
  listeners.clear();
  domMutationListeners.clear();
  started = false;
  delete document.documentElement.dataset.olLargeList;
  delete document.documentElement.dataset.olPreview;
}

export function isBrowsingRoute(route: RouteKind = currentRoute): boolean {
  return route === "home" || route === "file";
}
