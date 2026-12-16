import { emitSet, listen } from "./dom-root";
import type { RouteKind } from "../types/config";
import { getBridge, normalizeAtPath, stripBasePath } from "./bridge";
import * as SELECTORS from "./selectors";
import { query } from "./selectors";

type RouteListener = (route: RouteKind, pathname: string) => void;

const listeners = new Set<RouteListener>();
const unsubscribers: Array<() => void> = [];

let currentRoute: RouteKind = "home";
let currentPath = "/";
let started = false;
let domSyncRaf = 0;
let largeListRaf = 0;
let objBoxEpoch = 0;
const domMutationListeners = new Set<() => void>();

export function getObjBoxEpoch(): number {
  return objBoxEpoch;
}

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
  if (query(SELECTORS.imageItem, box)) return true;
  if (query(SELECTORS.listItem, box)) {
    return query(SELECTORS.folderListAnchor, box) !== null;
  }
  return Boolean(query(SELECTORS.viselectContainer, box));
}

/** True when `.obj-box` renders an upstream `<Error />` state rather than a folder or file preview. */
export function isObjBoxErrorState(): boolean {
  const box = query(SELECTORS.objBox);
  return Boolean(
    box &&
      !hasFolderContainer() &&
      query(`:scope > ${SELECTORS.hopeCenter}`, box) &&
      !query(SELECTORS.passwordInput, box) &&
      !query(SELECTORS.hopeSpinner, box) &&
      !query(SELECTORS.previewRichMedia, box),
  );
}

function isFilePreview(logicalPath: string): boolean {
  if (!logicalPath || logicalPath === "/") return false;
  const box = query(SELECTORS.objBox);
  if (!box || box.children.length === 0 || hasFolderContainer()) return false;
  if (query(SELECTORS.passwordInput, box)) return false;
  if (box.children.length === 1 && query(SELECTORS.hopeSpinner, box)) return false;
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
    emitSet(domMutationListeners);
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

  if (changed) emitSet(listeners, route, pathname);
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

  const appObserver = new MutationObserver((records) => {
    for (let i = 0; i < records.length; i++) {
      const target = records[i].target;
      const elNode = target instanceof Element ? target : target.parentElement;
      if (elNode?.closest(SELECTORS.objBox) || elNode?.querySelector(SELECTORS.objBox)) {
        objBoxEpoch += 1;
        break;
      }
    }
    scheduleDomSync();
  });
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
  objBoxEpoch = 0;
  started = false;
  delete document.documentElement.dataset.olLargeList;
  delete document.documentElement.dataset.olPreview;
}

export function isBrowsingRoute(route: RouteKind = currentRoute): boolean {
  return route === "home" || route === "file";
}
