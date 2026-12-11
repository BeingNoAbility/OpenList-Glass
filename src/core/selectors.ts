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
  viselectContainer: ".viselect-container",
  gridItem: ".grid-item",
  imageItem: ".image-item",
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
  monacoEditor: ".monaco-editor",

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
  SELECTORS.pwaLightbox,
  "[data-ol-no-gesture]",
];

/** Build a `meta[name="…"]` selector for the dynamic PWA meta helpers. */
export function metaByName(name: string): string {
  return `meta[name="${name}"]`;
}

/**
 * The native music player bar is rendered with inline styles only (no class),
 * so it can only be found structurally. This is the base element it is built
 * from; media-compat.ts narrows it by computed style.
 */
export const MUSIC_BAR_CANDIDATE_TAG = "div";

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
export function isInsideNoGesture(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return NO_GESTURE_SELECTORS.some((selector) => target.closest(selector) !== null);
}
