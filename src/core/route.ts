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

/** True when `.obj-box` currently renders a single file preview instead of a folder. */
function isFilePreview(): boolean {
  const box = query(SELECTORS.objBox);
  if (!box) return false;
  if (box.querySelector(SELECTORS.list) || box.querySelector(SELECTORS.viselectContainer)) return false;
  // A preview renders a player / markdown / iframe; a folder always renders one of
  // the list containers. `data-ol-route` is also set by us, so check live markup.
  return box.children.length > 0;
}

export function classifyRoute(pathname: string): RouteKind {
  const path = stripBasePath(pathname || "/");

  if (path.startsWith("/@manage")) return "manage";
  if (path.startsWith("/@media")) return "media";
  if (path.startsWith("/@login") || path.startsWith("/@init")) return "login";
  if (path.startsWith("/@s/") || path.startsWith("/%40s/") || path === "/@s") return "share";
  if (isFilePreview()) return "file";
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
  const path = stripBasePath(window.location.pathname);
  if (!path || path === "/") return "/";
  return path;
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

function ensureBoxObserver(): void {
  const box = query(SELECTORS.objBox);
  if (box === observedBox) return;
  contentObserver?.disconnect();
  observedBox = box;
  if (!box) return;
  contentObserver = new MutationObserver(() => {
    applyRoute();
    scheduleLargeListCheck();
  });
  contentObserver.observe(box, { childList: true, subtree: true });
}

function applyRoute(): void {
  ensureBoxObserver();

  const pathname = window.location.pathname;
  const route = classifyRoute(pathname);
  const changed = route !== currentRoute || pathname !== currentPath;
  currentRoute = route;
  currentPath = pathname;

  const root = document.documentElement;
  root.dataset.olRoute = route;
  root.dataset.olPath = stripBasePath(pathname) || "/";
  scheduleLargeListCheck();

  if (changed) emitRoute(route, pathname);
}

let largeListRaf = 0;

function checkLargeList(): void {
  largeListRaf = 0;
  const box = query(SELECTORS.objBox);
  const count = box ? box.querySelectorAll(`${SELECTORS.listItem}, ${SELECTORS.gridItem}`).length : 0;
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

  // 2) History / hash fallbacks for early loads and non-router navigations.
  const onPop = (): void => applyRoute();
  window.addEventListener("popstate", onPop);
  window.addEventListener("hashchange", onPop);
  unsubscribers.push(() => {
    window.removeEventListener("popstate", onPop);
    window.removeEventListener("hashchange", onPop);
  });

  // 3) Re-attach `.obj-box` observer whenever SolidJS mounts or recreates it
  //    (e.g. initial boot or returning from /@media or /@manage).
  const appRoot = query(SELECTORS.appRoot) ?? document.body;
  const bootObserver = new MutationObserver(() => {
    const box = query(SELECTORS.objBox);
    if (box && box !== observedBox) {
      applyRoute();
    }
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
  contentObserver?.disconnect();
  contentObserver = null;
  observedBox = null;
  listeners.clear();
  started = false;
  delete document.documentElement.dataset.olLargeList;
}

/** True for routes where a folder listing is on screen (drives the sidebar etc.). */
export function isBrowsingRoute(route: RouteKind = currentRoute): boolean {
  return route === "home" || route === "file";
}
