/**
 * THE ONLY PLACE in this project allowed to contain OpenList DOM selectors.
 *
 * Every selector below was verified against OpenList-Frontend v4.2.10 sources.
 * Exported as individual ESM constants (consumed via `import * as SELECTORS`)
 * so Vite/Rollup statically inlines and tree-shakes selectors without any build hacks.
 */

import { isVisibleEl } from "./dom-root";

export const appRoot = "#root";
export const header = ".header";
export const headerLeft = ".header-left";
export const headerRight = ".header-right";
export const objBox = ".obj-box";
export const listItem = ".list-item";
export const folderListAnchor = "a.list-item[href]";
export const viselectContainer = ".viselect-container";
export const gridItem = ".grid-item";
export const imageItem = ".image-item";
export const imageFolders = ".image-folders";
export const diskUsage = ".disk-usage-percentage";
/** OpenList's upstream `IoFolder` icon path prefix (`components-CrPn0r4b.js`). */
export const folderIconPath = 'svg path[d^="M496 152"]';
export const hopeCenter = ".hope-center";
export const hopeModalContent = ".hope-modal__content";
export const hopeDrawerContent = ".hope-drawer__content";
export const hopeDrawerOverlay = ".hope-drawer__overlay";
export const hopeDrawerContainer = ".hope-drawer__content-container";
export const hopeCloseButton = ".hope-close-button";
export const hopeCheckbox = ".hope-checkbox";
export const hopeSpinner = ".hope-spinner";
export const passwordInput = 'input[type="password"]';
export const refreshTip = '[tips="refresh"]';
export const localSettingsTip = '[tips="local_settings"]';
export const leftToolbarBox = ".left-toolbar-box";
export const leftToolbar = ".left-toolbar";
export const toolbarToggle = ".toolbar-toggle";
export const moreTip = '[tips="more"]';
export const mediaSidebarToggle = 'button[aria-label="media sidebar"]';
export const mediaSidebarExpand = 'button[aria-label="expand media sidebar"]';
export const mediaSidebarCollapse = 'button[aria-label="collapse media sidebar"]';
export const mediaColorModeToggle = 'button[aria-label="toggle color mode"]';
/**
 * OpenList renders its media-library sidebar as an unclassed `<aside>` inside
 * `#root` (see App.tsx → `<MediaSidebar />`). It appears on every route when
 * the media library is enabled, so the theme's own sidebar must yield to it
 * on `/@media` and hide it on file-browsing routes.
 */
export const nativeSidebar = "#root aside";
export const videoPlayer = ".art-video-player";
export const lightGallery = ".lg-outer";
export const viewerContainer = ".viewer-container";
export const videoElement = "video";
export const iframeElement = "iframe";
export const canvasElement = "canvas";
export const monacoEditor = ".monaco-editor";
export const solidContextMenu = ".solid-contextmenu";
export const ctxItem = ".solid-contextmenu__item";
export const ctxDisabled = ".solid-contextmenu__item--disabled";
export const ctxSubmenu = ".solid-contextmenu__submenu";
export const ctxDirectSub = ":scope > .solid-contextmenu__submenu";
export const ctxDirectArrow = ":scope > .solid-contextmenu__item__content > .solid-contextmenu__submenu-arrow";
export const previewRichMedia = "video, audio, iframe, canvas, img, pre, .markdown-body";

/* ---- document <head> hooks (PWA module) -------------------------------- */
export const metaThemeColor = 'meta[name="theme-color"]';
export const linkManifest = 'link[rel="manifest"]';
export const linkAppleTouchIcon = 'link[rel="apple-touch-icon"]';
export const linkShortcutIcon = 'link[rel="shortcut icon"]';

/* ---- native control fallbacks (bridge DOM degradation) ----------------- */
export const clickableControl = "[role='button'], .hope-kbd";

/* ---- theme-owned nodes (used by modules to query their own UI) --------- */
export const pwaTabbar = ".ol-pwa-tabbar";
export const pwaSidebar = ".ol-pwa-sidebar";
export const pwaDialogOpen = ".ol-pwa-dialog[data-open='true']";
export const pwaLightbox = ".ol-pwa-lightbox";

/**
 * Ancestors that must cancel every gesture we implement (pull-to-refresh,
 * edge swipe back).
 */
const NO_GESTURE_QUERY = [
  hopeModalContent,
  hopeDrawerContent,
  monacoEditor,
  videoPlayer,
  lightGallery,
  viewerContainer,
  videoElement,
  iframeElement,
  canvasElement,
  solidContextMenu,
  pwaSidebar,
  pwaLightbox,
  "[data-ol-no-gesture]",
].join(",");

/** Build a `meta[name="…"]` selector for the dynamic PWA meta helpers. */
export function metaByName(name: string): string {
  return `meta[name="${name}"]`;
}

/**
 * The native music player bar is rendered as a top-level App container with
 * inline styles (`position: fixed; bottom: 0; z-index: 150`). Querying only
 * shallow top-level `div`s avoids O(N) full-document scans on large folders.
 */
export const MUSIC_BAR_CANDIDATES = "body > div:not(#ol-pwa-root), #root > div, #root > div > div";

export function query<T extends Element = HTMLElement>(selector: string, root: ParentNode = document): T | null {
  return root.querySelector<T>(selector);
}

export function queryAll<T extends Element = HTMLElement>(
  selector: string,
  root: ParentNode = document,
): T[] {
  return Array.from(root.querySelectorAll<T>(selector));
}

/**
 * True when a list/grid anchor represents an OpenList directory rather than a file.
 * Prevents Lightbox from hijacking folders named with image extensions (e.g. `Album.jpg`)
 * and lets the desktop sidebar ignore non-directory file sort/view changes.
 */
export function isFolderAnchor(anchor: Element): boolean {
  if (anchor.getAttribute("data-is-dir") === "true") return true;
  if (anchor.closest(imageFolders) !== null) return true;
  if (query(diskUsage, anchor) !== null) return true;
  if (query(folderIconPath, anchor) !== null) return true;
  return false;
}

/** True when `target` lives inside any no-gesture container. */
export function isInsideNoGesture(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(NO_GESTURE_QUERY) !== null;
}

/** True only when a genuine visible Hope UI modal or drawer is currently rendered on screen. */
export function hasVisibleHopeOverlay(): boolean {
  const syncing = document.documentElement.dataset.olHopeSync === "true";
  const nodes = document.querySelectorAll<HTMLElement>(
    syncing ? hopeModalContent : `${hopeModalContent}, ${hopeDrawerContent}`,
  );
  for (let i = 0; i < nodes.length; i++) {
    if (isVisibleEl(nodes[i])) return true;
  }
  return false;
}
