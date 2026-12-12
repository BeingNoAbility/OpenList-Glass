/**
 * THE ONLY PLACE in this project allowed to contain OpenList DOM selectors.
 *
 * Every selector below was verified against OpenList-Frontend v4.2.10 sources.
 * When upstream renames a class, fix it here and every module follows.
 */

export const SELECTORS = {
  appRoot: "#root",
  header: ".header",
  headerLeft: ".header-left",
  headerRight: ".header-right",
  objBox: ".obj-box",
  list: ".list",
  listItem: ".list-item",
  folderListAnchor: "a.list-item[href]",
  viselectContainer: ".viselect-container",
  gridItem: ".grid-item",
  imageItem: ".image-item",
  hopeCenter: ".hope-center",
  hopeModalContent: ".hope-modal__content",
  hopeDrawerContent: ".hope-drawer__content",
  hopeCheckbox: ".hope-checkbox",
  hopeSpinner: ".hope-spinner",
  passwordInput: 'input[type="password"]',
  refreshTip: '[tips="refresh"]',
  localSettingsTip: '[tips="local_settings"]',
  leftToolbarBox: ".left-toolbar-box",
  leftToolbar: ".left-toolbar",
  toolbarToggle: ".toolbar-toggle",
  moreTip: '[tips="more"]',
  mediaSidebar: ".media-sidebar",
  mediaSidebarFallback: "[class*='media-sidebar']",
  mediaSidebarToggle: 'button[aria-label="media sidebar"]',
  mediaSidebarExpand: 'button[aria-label="expand media sidebar"]',
  /**
   * OpenList renders its media-library sidebar as an unclassed `<aside>` inside
   * `#root` (see App.tsx → `<MediaSidebar />`). It appears on every route when
   * the media library is enabled, so the theme's own sidebar must yield to it
   * on `/@media` and collapse it on file-browsing routes.
   */
  nativeSidebar: "#root aside",
  videoPlayer: ".art-video-player",
  lightGallery: ".lg-outer",
  viewerContainer: ".viewer-container",
  videoElement: "video",
  iframeElement: "iframe",
  canvasElement: "canvas",
  monacoEditor: ".monaco-editor",
  solidContextMenu: ".solid-contextmenu",
  ctxItem: ".solid-contextmenu__item",
  ctxDisabled: ".solid-contextmenu__item--disabled",
  ctxSubmenu: ".solid-contextmenu__submenu",
  ctxDirectSub: ":scope > .solid-contextmenu__submenu",
  ctxDirectArrow: ":scope > .solid-contextmenu__item__content > .solid-contextmenu__submenu-arrow",
  previewRichMedia: "video, audio, iframe, canvas, img, pre, .markdown-body",

  /* ---- document <head> hooks (PWA module) -------------------------------- */
  metaViewport: 'meta[name="viewport"]',
  metaThemeColor: 'meta[name="theme-color"]',
  linkManifest: 'link[rel="manifest"]',
  linkAppleTouchIcon: 'link[rel="apple-touch-icon"]',
  linkShortcutIcon: 'link[rel="shortcut icon"]',

  /* ---- native control fallbacks (bridge DOM degradation) ----------------- */
  clickableControl: "[role='button'], .hope-kbd",

  /* ---- theme-owned nodes (used by modules to query their own UI) --------- */
  pwaTabbar: ".ol-pwa-tabbar",
  pwaSidebar: ".ol-pwa-sidebar",
  pwaDrawerOpen: '.ol-pwa-drawer[data-open="true"]',
  pwaSheetOpen: '.ol-pwa-sheet[data-open="true"]',
  pwaDialogOpen: ".ol-pwa-dialog[data-open='true']",
  pwaLightbox: ".ol-pwa-lightbox",
} as const;

/**
 * Ancestors that must cancel every gesture we implement (pull-to-refresh,
 * edge swipe back).
 */
export const NO_GESTURE_SELECTORS: readonly string[] = [
  SELECTORS.hopeModalContent,
  SELECTORS.hopeDrawerContent,
  SELECTORS.monacoEditor,
  SELECTORS.videoPlayer,
  SELECTORS.lightGallery,
  SELECTORS.viewerContainer,
  SELECTORS.videoElement,
  SELECTORS.iframeElement,
  SELECTORS.canvasElement,
  SELECTORS.solidContextMenu,
  SELECTORS.pwaSidebar,
  SELECTORS.pwaLightbox,
  "[data-ol-no-gesture]",
];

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

/** True when `target` lives inside any no-gesture container. */
const NO_GESTURE_QUERY = NO_GESTURE_SELECTORS.join(",");

export function isInsideNoGesture(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(NO_GESTURE_QUERY) !== null;
}

/** True only when a genuine visible Hope UI modal or drawer is currently rendered on screen. */
export function hasVisibleHopeOverlay(): boolean {
  const nodes = document.querySelectorAll<HTMLElement>(`${SELECTORS.hopeModalContent}, ${SELECTORS.hopeDrawerContent}`);
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    if (n.getClientRects().length > 0 && getComputedStyle(n).visibility !== "hidden") return true;
  }
  return false;
}
