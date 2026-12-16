import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";

// Minimal browser globals stub so pure core modules can run directly in Node in <1s.
const storageMap = new Map<string, string>();
const mockLocalStorage = {
  getItem: (k: string) => (storageMap.has(k) ? storageMap.get(k)! : null),
  setItem: (k: string, v: string) => {
    storageMap.set(k, String(v));
  },
  removeItem: (k: string) => {
    storageMap.delete(k);
  },
  clear: () => {
    storageMap.clear();
  },
};

function createClassList() {
  const set = new Set<string>();
  return {
    contains: (c: string) => set.has(c),
    add: (...cs: string[]) => cs.forEach((c) => set.add(c)),
    remove: (...cs: string[]) => cs.forEach((c) => set.delete(c)),
    toggle: (c: string, force?: boolean) => {
      if (force === undefined) {
        if (set.has(c)) {
          set.delete(c);
          return false;
        }
        set.add(c);
        return true;
      }
      if (force) set.add(c);
      else set.delete(c);
      return force;
    },
    clear: () => set.clear(),
  };
}

const htmlClassList = createClassList();
const bodyClassList = createClassList();
const styleMap = new Map<string, string>();

const mockDocumentElement = {
  lang: "en",
  dataset: {} as Record<string, string>,
  classList: htmlClassList,
  style: {
    colorScheme: "light",
    setProperty: (k: string, v: string) => {
      styleMap.set(k, String(v));
    },
    getPropertyValue: (k: string) => styleMap.get(k) ?? "",
    removeProperty: (k: string) => {
      styleMap.delete(k);
    },
  },
};

const mockBody = {
  classList: bodyClassList,
};

let queryMatches = new Set<string>();
let customElements = new Map<string, unknown>();
let customElementLists = new Map<string, unknown[]>();
let fetchMock: ((url: string, init?: RequestInit) => Promise<Response>) | null = null;
let prefersDarkMedia = false;

if (typeof globalThis.HTMLElement === "undefined") {
  Object.defineProperty(globalThis, "HTMLElement", { value: class {}, configurable: true, writable: true });
}
if (typeof globalThis.MouseEvent === "undefined") {
  class PolyfillMouseEvent extends Event {
    constructor(type: string, init?: EventInit) {
      super(type, init);
    }
  }
  Object.defineProperty(globalThis, "MouseEvent", {
    value: PolyfillMouseEvent,
    configurable: true,
    writable: true,
  });
}

const mockWindow: Record<string, unknown> = {
  localStorage: mockLocalStorage,
  OPENLIST_CONFIG: {} as Record<string, string>,
  OPENLIST_PWA_CONFIG: {} as Record<string, unknown>,
  location: { pathname: "/", origin: "https://pan.example.com", search: "", hash: "" },
  matchMedia: (query: string) => ({
    matches: query.includes("prefers-color-scheme: dark") ? prefersDarkMedia : false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }),
  fetch: (url: string, init?: RequestInit) => {
    if (fetchMock) return fetchMock(url, init);
    return Promise.reject(new Error("no fetch mock"));
  },
  setInterval: globalThis.setInterval,
  clearInterval: globalThis.clearInterval,
  setTimeout: globalThis.setTimeout,
  clearTimeout: globalThis.clearTimeout,
};

const mockDocument = {
  documentElement: mockDocumentElement,
  body: mockBody,
  head: { appendChild: () => undefined },
  cookie: "",
  createElement: () => ({ name: "", content: "", remove: () => undefined }),
  querySelector: (selector: string) => {
    if (customElements.has(selector)) return customElements.get(selector) as Element;
    return queryMatches.has(selector) ? ({} as Element) : null;
  },
  querySelectorAll: (selector: string) => (customElementLists.get(selector) ?? []) as Element[],
};
Object.defineProperty(globalThis, "window", { value: mockWindow, configurable: true, writable: true });
Object.defineProperty(globalThis, "document", {
  value: mockDocument,
  configurable: true,
  writable: true,
});
Object.defineProperty(globalThis, "getComputedStyle", {
  value: () => ({ getPropertyValue: (k: string) => styleMap.get(k) ?? "" }),
  configurable: true,
  writable: true,
});

function setNavigator(props: {
  userAgent?: string;
  language?: string;
  maxTouchPoints?: number;
  platform?: string;
  navPlatform?: string;
}): void {
  Object.defineProperty(globalThis, "navigator", {
    value: {
      userAgent: props.userAgent ?? "",
      language: props.language ?? "zh-CN",
      maxTouchPoints: props.maxTouchPoints ?? 0,
      platform: props.navPlatform ?? "",
      userAgentData: props.platform ? { platform: props.platform } : undefined,
    },
    configurable: true,
    writable: true,
  });
}

setNavigator({ userAgent: "Mozilla/5.0 (X11; Linux x86_64)", language: "zh-CN" });

const { detectOsPlatform, resolvePlatform } = await import("../../src/core/platform");
const { clearThemeInlineStyles, contrastRatio, detectTheme, parseColor, setColorMode, stopThemeSync, applyAccentColor } =
  await import("../../src/core/theme-sync");
const {
  encodeNavPath,
  getApiBase,
  getBridge,
  getFolderPassword,
  invalidateBridgeCache,
  isSystemAtPath,
  normalizeAtPath,
  normalizedBasePath,
  resolveMediaEntryFromTypes,
  stripBasePath,
} = await import("../../src/core/bridge");
const {
  HOPE_AUTO_SYNC_KEY,
  getSiteConfig,
  getUserPrefs,
  hasStoredColorMode,
  invalidateConfigCache,
  isModuleEnabled,
  resetUserPrefs,
  updateUserPrefs,
} = await import("../../src/core/config");
const { resolveLang } = await import("../../src/core/i18n");
const {
  clearRecentDirs,
  getFavorites,
  getRecentDirs,
  isFavorite,
  normalizeBookmarkPath,
  pushRecentDir,
  resolveStableUserId,
  syncAuthBookmarks,
  removeFavorite,
  removeRecentDir,
  toggleFavorite,
} = await import("../../src/core/bookmarks");
const { belongsToCurrentAppScope, cachePrefixForBase, resolveSwScope, selectScopedCacheKeys } = await import(
  "../../src/modules/pwa"
);
const { isMacLike } = await import("../../src/modules/ui-kit");

beforeEach(() => {
  storageMap.clear();
  styleMap.clear();
  htmlClassList.clear();
  bodyClassList.clear();
  queryMatches = new Set<string>();
  customElements = new Map<string, unknown>();
  customElementLists = new Map<string, unknown[]>();
  delete mockWindow.requestAnimationFrame;
  delete mockWindow.cancelAnimationFrame;
  fetchMock = null;
  prefersDarkMedia = false;
  mockWindow.OPENLIST_CONFIG = {};
  mockWindow.OPENLIST_PWA_CONFIG = {};
  delete mockWindow.OpenListPlugin;
  const loc = mockWindow.location as { href?: string; origin: string; pathname: string; search: string; hash: string };
  loc.origin = "https://pan.example.com";
  loc.href = "https://pan.example.com/";
  loc.pathname = "/";
  loc.search = "";
  loc.hash = "";
  mockDocument.cookie = "";
  mockDocumentElement.lang = "en";
  mockDocumentElement.dataset = {};
  stopThemeSync();
  invalidateConfigCache();
  invalidateBridgeCache();
  setNavigator({ userAgent: "Mozilla/5.0 (X11; Linux x86_64)", language: "zh-CN" });
});

describe("platform detection", () => {
  it("maps Apple, Android/ChromeOS, and Windows/Linux accurately", () => {
    setNavigator({ userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)" });
    assert.equal(detectOsPlatform(), "apple");

    // iPadOS 13+ spoofs Macintosh UA with maxTouchPoints > 1
    setNavigator({ userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", maxTouchPoints: 5 });
    assert.equal(detectOsPlatform(), "apple");

    setNavigator({ userAgent: "Mozilla/5.0 (Linux; Android 15; Pixel 9)" });
    assert.equal(detectOsPlatform(), "material");

    setNavigator({ userAgent: "Mozilla/5.0 (X11; CrOS x86_64 14541.0.0)" });
    assert.equal(detectOsPlatform(), "material");

    setNavigator({ userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)" });
    assert.equal(detectOsPlatform(), "fluent");

    assert.equal(resolvePlatform("apple"), "apple");
    assert.equal(resolvePlatform("auto"), "fluent");
  });

  it("keeps isMacLike() consistent with detectOsPlatform() when Linux WebKit spoofs iOS UA", () => {
    // Playwright Linux WebKit (iPhone 14): navigator.platform is "Linux x86_64" while UA is iPhone
    setNavigator({
      navPlatform: "Linux x86_64",
      userAgent:
        "Mozilla/5.0 (iPhone; CPU iPhone OS 15_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1",
    });
    assert.equal(detectOsPlatform(), "apple");
    assert.equal(isMacLike(), true);

    setNavigator({ platform: "iOS", navPlatform: "", userAgent: "" });
    assert.equal(detectOsPlatform(), "apple");
    assert.equal(isMacLike(), true);

    setNavigator({ navPlatform: "MacIntel", userAgent: "" });
    assert.equal(detectOsPlatform(), "apple");
    assert.equal(isMacLike(), true);

    // MacBook DevTools emulating Android / Windows leaves navigator.platform === "MacIntel" in some engines:
    setNavigator({ navPlatform: "MacIntel", userAgent: "Mozilla/5.0 (Linux; Android 15; Pixel 9)" });
    assert.equal(detectOsPlatform(), "material");
    assert.equal(isMacLike(), false);

    setNavigator({ navPlatform: "MacIntel", userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)" });
    assert.equal(detectOsPlatform(), "fluent");
    assert.equal(isMacLike(), false);

    // Android model containing "Mach" must stay material and non-Mac
    setNavigator({ navPlatform: "Linux armv8l", userAgent: "Mozilla/5.0 (Linux; Android 15; Mach-1)" });
    assert.equal(detectOsPlatform(), "material");
    assert.equal(isMacLike(), false);

    setNavigator({ platform: "Linux", navPlatform: "Linux x86_64", userAgent: "Mozilla/5.0 (X11; Linux x86_64)" });
    assert.equal(detectOsPlatform(), "fluent");
    assert.equal(isMacLike(), false);

    setNavigator({ platform: "Windows", navPlatform: "Win32", userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)" });
    assert.equal(detectOsPlatform(), "fluent");
    assert.equal(isMacLike(), false);
  });
});

describe("color parsing and Hope UI theme sync", () => {
  it("parses 3/6/8-digit hex and rgb/rgba strings, rejecting garbage", () => {
    assert.deepEqual(parseColor("#0af"), { r: 0, g: 170, b: 255 });
    assert.deepEqual(parseColor("#1890ff"), { r: 24, g: 144, b: 255 });
    assert.deepEqual(parseColor("#1890ffcc"), { r: 24, g: 144, b: 255 });
    assert.deepEqual(parseColor("rgba(16, 19, 26, 0.8)"), { r: 16, g: 19, b: 26 });
    assert.deepEqual(parseColor("color-mix(in srgb, #0a84ff 9%, #ffffff)"), { r: 233, g: 244, b: 255 });
    assert.equal(parseColor("not-a-color"), null);
    assert.equal(parseColor(""), null);
  });

  it("clamps out-of-range rgb() channels to [0, 255] and emits canonical #rrggbb --ol-accent-raw", () => {
    assert.deepEqual(parseColor("rgb(999, -40, 128)"), { r: 255, g: 0, b: 128 });
    mockWindow.OPENLIST_PWA_CONFIG = { accentColor: "rgb(300, -10, 16)" };
    invalidateConfigCache();
    applyAccentColor();
    assert.equal(styleMap.get("--ol-accent"), "#ff0010");
    assert.equal(styleMap.get("--ol-accent-raw"), "#ff0010");
    assert.equal(styleMap.get("--ol-accent-rgb"), "255 0 16");

    // Verify accessible white foreground with WCAG AA (>= 4.65:1) deepened --ol-accent-solid
    // on default/medium-bright blues (#0a84ff & #1890ff), and black foreground only on genuinely light accents:
    for (const blue of ["#0a84ff", "#1890ff", "#0055cc"]) {
      mockWindow.OPENLIST_PWA_CONFIG = { accentColor: blue };
      invalidateConfigCache();
      applyAccentColor();
      assert.equal(styleMap.get("--ol-accent-fg"), "#ffffff", `${blue} should use crisp white fg`);
      const solidRgb = parseColor(styleMap.get("--ol-accent-solid") || "");
      assert.ok(solidRgb, `${blue} should emit --ol-accent-solid`);
      assert.ok(
        contrastRatio(solidRgb, { r: 255, g: 255, b: 255 }) >= 4.65,
        `${blue} solid fill ${styleMap.get("--ol-accent-solid")} must meet WCAG AA >= 4.65:1 against white`,
      );
    }

    mockWindow.OPENLIST_PWA_CONFIG = { accentColor: "#facc15" };
    invalidateConfigCache();
    applyAccentColor();
    assert.equal(styleMap.get("--ol-accent-fg"), "#000000");
    assert.equal(styleMap.get("--ol-accent-solid"), "#facc15");

    clearThemeInlineStyles();
    assert.equal(styleMap.has("--ol-accent"), false);
    assert.equal(styleMap.has("--ol-accent-solid"), false);
  });

  it("toggles hope-ui-dark and hope-ui-light mutually exclusively and respects body priority", () => {
    setColorMode("dark");
    assert.equal(htmlClassList.contains("hope-ui-dark"), true);
    assert.equal(htmlClassList.contains("hope-ui-light"), false);
    assert.equal(bodyClassList.contains("hope-ui-dark"), true);
    assert.equal(bodyClassList.contains("hope-ui-light"), false);
    assert.equal(detectTheme(), "dark");

    // Simulate Hope UI switching body to light without touching <html>:
    bodyClassList.remove("hope-ui-dark");
    bodyClassList.add("hope-ui-light");
    assert.equal(detectTheme(), "light");

    setColorMode("light");
    assert.equal(htmlClassList.contains("hope-ui-dark"), false);
    assert.equal(htmlClassList.contains("hope-ui-light"), true);
    assert.equal(bodyClassList.contains("hope-ui-dark"), false);
    assert.equal(bodyClassList.contains("hope-ui-light"), true);
  });

  it("keeps tracking OS color-scheme changes on second load when colorMode is system", () => {
    prefersDarkMedia = true;
    assert.equal(getUserPrefs().colorMode, "system");
    setColorMode(getUserPrefs().colorMode);
    assert.equal(mockLocalStorage.getItem("hope-ui-color-mode"), "dark");
    assert.equal(mockLocalStorage.getItem(HOPE_AUTO_SYNC_KEY), "dark");
    assert.equal(detectTheme(), "dark");

    // Simulate page reload after OS switches from dark -> light:
    prefersDarkMedia = false;
    invalidateConfigCache();
    assert.equal(getUserPrefs().colorMode, "system");
    setColorMode(getUserPrefs().colorMode);
    assert.equal(detectTheme(), "light");
    assert.equal(mockLocalStorage.getItem("hope-ui-color-mode"), "light");
    assert.equal(mockLocalStorage.getItem(HOPE_AUTO_SYNC_KEY), "light");

    // If user later toggles Hope UI's own native theme switch directly (`hope-ui-color-mode` diverges),
    // legacy preference is respected:
    mockLocalStorage.setItem("hope-ui-color-mode", "dark");
    invalidateConfigCache();
    assert.equal(getUserPrefs().colorMode, "dark");
  });

  it("synchronously flushes Hope UI double-rAF Transition drawer exit without leaving portal or data-ol-hope-sync behind", () => {
    // Enable Hope UI runtime detection
    bodyClassList.add("hope-ui-light");
    styleMap.set("--hope-colors-neutral1", "#ffffff");
    mockDocumentElement.dataset.olRoute = "home";

    let hopeMode: "light" | "dark" = "light";
    let portalMounted = false;
    let rafCalledOutsideSync = 0;
    const realRaf = (cb: FrameRequestCallback): number => {
      rafCalledOutsideSync += 1;
      void cb;
      return rafCalledOutsideSync;
    };
    mockWindow.requestAnimationFrame = realRaf;

    const drawerPairSelector = ".hope-drawer__overlay, .hope-drawer__content-container";
    const mountDrawer = (syncExitListener: boolean): void => {
      portalMounted = true;
      let exitListener: ((ev: Event) => void) | null = null;
      const container = {
        isConnected: true,
        className: "hope-drawer__content-container hope-drawer-slide-in-right-transition-enter-active",
        dispatchEvent: (ev: Event) => {
          if (ev.type === "transitionend" && exitListener) exitListener(ev);
          return true;
        },
      };
      const colorSvg = {
        dispatchEvent: (ev: Event) => {
          if (ev.type === "click") {
            hopeMode = hopeMode === "light" ? "dark" : "light";
            mockLocalStorage.setItem("hope-ui-color-mode", hopeMode);
          }
          return true;
        },
      };
      const closeBtn = {
        dispatchEvent: (ev: Event) => {
          if (ev.type !== "click") return true;
          container.className += " hope-drawer-slide-in-right-transition-exit hope-drawer-slide-in-right-transition-exit-active";
          const finishExit = () => {
            portalMounted = false;
            container.isConnected = false;
            customElements.delete(".hope-drawer__content");
            customElementLists.delete(drawerPairSelector);
          };
          if (syncExitListener) {
            exitListener = finishExit;
          } else {
            // Matches upstream Hope UI store-*.js `ki` double-rAF transition exit
            const raf = mockWindow.requestAnimationFrame as (cb: FrameRequestCallback) => number;
            raf(() => {
              const raf2 = mockWindow.requestAnimationFrame as (cb: FrameRequestCallback) => number;
              raf2(() => {
                container.className += " hope-drawer-slide-in-right-transition-exit-to";
                exitListener = finishExit;
              });
            });
          }
          return true;
        },
      };
      const drawerContent = {
        querySelectorAll: (sel: string) => (sel === "svg" ? [colorSvg] : []),
        querySelector: (sel: string) => (sel === ".hope-close-button" ? closeBtn : null),
      };
      customElements.set(".hope-drawer__content", drawerContent);
      customElementLists.set(drawerPairSelector, [container]);
    };

    // 1. Double-rAF exit variant (actual OpenList Hope UI store-*.js):
    mockWindow.OpenListPlugin = {
      fs: {},
      bus: {
        emit: (ev: string, payload: string) => {
          if (ev === "tool" && payload === "local_settings") mountDrawer(false);
        },
      },
    };
    setColorMode("dark");
    assert.equal(hopeMode, "dark");
    assert.equal(portalMounted, false);
    assert.equal(mockDocumentElement.dataset.olHopeSync, undefined);
    assert.equal(mockWindow.requestAnimationFrame, realRaf);
    assert.equal(rafCalledOutsideSync, 0);

    // 2. Synchronous-exit variant (older solid-transition-group) with an unrelated rAF queued during click:
    let unrelatedRan = false;
    const queuedRealRafs: FrameRequestCallback[] = [];
    const realRaf2 = (cb: FrameRequestCallback): number => {
      queuedRealRafs.push(cb);
      return queuedRealRafs.length;
    };
    mockWindow.requestAnimationFrame = realRaf2;
    mockWindow.OpenListPlugin = {
      fs: {},
      bus: {
        emit: (ev: string, payload: string) => {
          if (ev === "tool" && payload === "local_settings") {
            mountDrawer(true);
            const dc = customElements.get(".hope-drawer__content") as { querySelector: (s: string) => { dispatchEvent: (e: Event) => boolean } };
            const origBtn = dc.querySelector(".hope-close-button");
            const origDispatch = origBtn.dispatchEvent;
            origBtn.dispatchEvent = (ev: Event) => {
              if (ev.type === "click") {
                const id = (mockWindow.requestAnimationFrame as (cb: FrameRequestCallback) => number)(() => {
                  unrelatedRan = true;
                });
                assert.ok(id > 0, "intercepted requestAnimationFrame must return positive id");
              }
              return origDispatch(ev);
            };
          }
        },
      },
    };
    setColorMode("light");
    assert.equal(hopeMode, "light");
    assert.equal(portalMounted, false);
    assert.equal(mockDocumentElement.dataset.olHopeSync, undefined);
    assert.equal(mockWindow.requestAnimationFrame, realRaf2);
    assert.equal(queuedRealRafs.length, 1, "unrelated rAF scheduled during sync-exit close must be preserved");
    queuedRealRafs[0](performance.now());
    assert.equal(unrelatedRan, true);

    // 3. Fallback when .hope-close-button is absent (mousedown + click on .hope-drawer__content-container)
    //    AND throwing first rAF callback must not prevent sibling exit callback from unmounting portal:
    let sawMouseDownOnContainer = false;
    let sawTs = 0;
    mockWindow.requestAnimationFrame = realRaf;
    mockWindow.OpenListPlugin = {
      fs: {},
      bus: {
        emit: (ev: string, payload: string) => {
          if (ev === "tool" && payload === "local_settings") {
            portalMounted = true;
            let exitListener: ((ev: Event) => void) | null = null;
            const container = {
              isConnected: true,
              className: "hope-drawer__content-container hope-drawer-slide-in-right-transition-enter-active",
              dispatchEvent: (ev: Event) => {
                if (ev.type === "mousedown") sawMouseDownOnContainer = true;
                if (ev.type === "click" && sawMouseDownOnContainer) {
                  container.className += " hope-drawer-slide-in-right-transition-exit hope-drawer-slide-in-right-transition-exit-active";
                  const raf = mockWindow.requestAnimationFrame as (cb: FrameRequestCallback) => number;
                  raf(() => {
                    throw new Error("unrelated boom");
                  });
                  raf((ts) => {
                    sawTs = ts;
                    (mockWindow.requestAnimationFrame as (cb: FrameRequestCallback) => number)(() => {
                      exitListener = () => {
                        portalMounted = false;
                        container.isConnected = false;
                        customElements.delete(".hope-drawer__content");
                        customElements.delete(".hope-drawer__content-container");
                        customElementLists.delete(drawerPairSelector);
                      };
                    });
                  });
                }
                if (ev.type === "transitionend" && exitListener) exitListener(ev);
                return true;
              },
            };
            const colorSvg = {
              dispatchEvent: (ev: Event) => {
                if (ev.type === "click") {
                  hopeMode = hopeMode === "light" ? "dark" : "light";
                  mockLocalStorage.setItem("hope-ui-color-mode", hopeMode);
                }
                return true;
              },
            };
            customElements.set(".hope-drawer__content", {
              querySelectorAll: (sel: string) => (sel === "svg" ? [colorSvg] : []),
              querySelector: () => null,
            });
            customElements.set(".hope-drawer__content-container", container);
            customElementLists.set(drawerPairSelector, [container]);
          }
        },
      },
    };
    setColorMode("dark");
    assert.equal(sawMouseDownOnContainer, true);
    assert.ok(sawTs > 0, "drained rAF callback should receive positive performance.now() timestamp");
    assert.equal(hopeMode, "dark");
    assert.equal(portalMounted, false);
    assert.equal(mockDocumentElement.dataset.olHopeSync, undefined);
    assert.equal(mockWindow.requestAnimationFrame, realRaf);

    // 4. Read-only window.requestAnimationFrame fallback: rapid toggles cancel stale rAFs,
    //    and stopThemeSync() mid-exit clears data-ol-hope-sync immediately yet flushes the zombie drawer on double-rAF:
    let nextRafId = 1;
    const activeRafs = new Map<number, FrameRequestCallback>();
    const cancelledIds: number[] = [];
    const readonlyRaf = (cb: FrameRequestCallback): number => {
      const id = nextRafId++;
      activeRafs.set(id, cb);
      return id;
    };
    const flushFrame = (): void => {
      const batch = Array.from(activeRafs.entries());
      activeRafs.clear();
      for (const [, cb] of batch) cb(performance.now());
    };
    Object.defineProperty(mockWindow, "requestAnimationFrame", {
      value: readonlyRaf,
      writable: false,
      configurable: true,
    });
    mockWindow.cancelAnimationFrame = (id: number) => {
      cancelledIds.push(id);
      activeRafs.delete(id);
    };
    try {
      mockWindow.OpenListPlugin = {
        fs: {},
        bus: {
          emit: (ev: string, payload: string) => {
            if (ev === "tool" && payload === "local_settings") mountDrawer(false);
          },
        },
      };
      setColorMode("light");
      assert.equal(portalMounted, true);
      assert.equal(mockDocumentElement.dataset.olHopeSync, "true");
      assert.deepEqual(cancelledIds, []);
      // Second toggle while exiting must cancel the prior cleanup rAF rather than leaking duplicate poll loops:
      setColorMode("dark");
      assert.ok(cancelledIds.length === 1 && cancelledIds[0] > 0, "rapid toggle must cancel exact prior hopeSyncCleanupRaf");
      flushFrame();
      flushFrame();
      assert.equal(portalMounted, false);
      assert.equal(mockDocumentElement.dataset.olHopeSync, undefined);

      // Now simulate destroy() (stopThemeSync) while a drawer is still mid-exit under read-only rAF:
      setColorMode("light");
      assert.equal(portalMounted, true);
      assert.equal(mockDocumentElement.dataset.olHopeSync, "true");
      stopThemeSync();
      assert.equal(mockDocumentElement.dataset.olHopeSync, undefined);
      flushFrame();
      flushFrame();
      assert.equal(portalMounted, false, "stopThemeSync() must flush exiting drawer instead of leaving zombie overlay");
    } finally {
      Object.defineProperty(mockWindow, "requestAnimationFrame", {
        value: undefined,
        writable: true,
        configurable: true,
      });
    }
  });
});

describe("base_path boundary stripping, /@* route parents and path encoding", () => {
  it("strips exact base_path (with or without leading slash) without corrupting sibling prefixes", () => {
    mockWindow.OPENLIST_CONFIG = { base_path: "/pan/" };
    assert.equal(normalizedBasePath(), "/pan");
    assert.equal(stripBasePath("/pan"), "/");
    assert.equal(stripBasePath("/pan/Documents/a.pdf"), "/Documents/a.pdf");
    // Sibling prefix "/pan2" must NOT be stripped!
    assert.equal(stripBasePath("/pan2/Documents"), "/pan2/Documents");

    // Missing leading slash in site config is normalized cleanly
    mockWindow.OPENLIST_CONFIG = { base_path: "pan/" };
    assert.equal(normalizedBasePath(), "/pan");
    assert.equal(stripBasePath("/pan/Photos"), "/Photos");

    mockWindow.OPENLIST_CONFIG = { base_path: "/" };
    assert.equal(normalizedBasePath(), "");
    assert.equal(stripBasePath("/Photos"), "/Photos");
  });

  it("strips non-ASCII base_path when browser location.pathname is percent-encoded", () => {
    mockWindow.OPENLIST_CONFIG = { base_path: "/网盘" };
    assert.equal(stripBasePath("/%E7%BD%91%E7%9B%98"), "/");
    assert.equal(stripBasePath("/%E7%BD%91%E7%9B%98/Photos/2026"), "/Photos/2026");
    assert.equal(stripBasePath("/%E7%BD%91%E7%9B%982/Photos"), "/%E7%BD%91%E7%9B%982/Photos");
  });

  it("resolves hash-routed `#/...` paths for static demos", () => {
    const loc = mockWindow.location as { pathname: string; hash: string };
    loc.pathname = "/OpenList-Glass/demo/";
    loc.hash = "#/Photos/2026?view=grid";
    assert.equal(getBridge().currentPath(), "/Photos/2026");
    assert.equal(getBridge().parentPath(), "/Photos");
  });

  it("returns null parentPath on system subroutes and share roots, including percent-encoded /%40*", () => {
    const loc = mockWindow.location as { pathname: string };
    const bridge = getBridge();

    loc.pathname = "/@media/video";
    assert.equal(bridge.parentPath(), null);

    loc.pathname = "/%40manage/storages";
    assert.equal(bridge.currentPath(), "/@manage/storages");
    assert.equal(bridge.parentPath(), null);

    loc.pathname = "/%40manag%65/users";
    assert.equal(bridge.currentPath(), "/@manage/users");
    assert.equal(bridge.parentPath(), null);

    loc.pathname = "/@%73/demo-share";
    assert.equal(bridge.currentPath(), "/@s/demo-share");
    assert.equal(bridge.parentPath(), null);

    loc.pathname = "/%40s/demo-share/Photos";
    assert.equal(bridge.parentPath(), "/@s/demo-share");
  });

  it("treats ordinary @-prefixed user folders and double-encoded /%2540manage as regular directories", () => {
    const loc = mockWindow.location as { pathname: string };
    const bridge = getBridge();

    for (const userDir of ["/@Inbox", "/@testing", "/@media-backup", "/@manager", "/%2540manage"]) {
      assert.equal(isSystemAtPath(userDir), false, `${userDir} must not match system route`);
      assert.equal(normalizeAtPath(userDir), userDir);
    }

    loc.pathname = "/@Inbox/Sub";
    assert.equal(bridge.currentPath(), "/@Inbox/Sub");
    assert.equal(bridge.parentPath(), "/@Inbox");

    loc.pathname = "/@Inbox";
    assert.equal(bridge.parentPath(), "/");
  });

  it("escapes %, ?, and # in raw directory names before router navigation", () => {
    assert.equal(encodeNavPath("/"), "/");
    assert.equal(encodeNavPath("/C# Notes/Q&A?/100% Done"), "/C%23 Notes/Q&A%3F/100%25 Done");
    assert.equal(encodeNavPath("/相册/2026"), "/相册/2026");
  });
});

describe("config and user preferences", () => {
  it("defaults swUrl to opt-in empty string and clamps numeric bounds", () => {
    mockWindow.OPENLIST_PWA_CONFIG = { wallpaperOpacity: 99, modules: { gestures: false } };
    const cfg = getSiteConfig();
    assert.equal(cfg.swUrl, "");
    assert.equal(cfg.wallpaperOpacity, 0.9);
    assert.equal(isModuleEnabled("gestures"), false);
    assert.equal(isModuleEnabled("lightbox"), true);

    const updated = updateUserPrefs({ desktopSidebarWidth: 999, platform: "apple" });
    assert.equal(updated.desktopSidebarWidth, 360);
    assert.equal(updated.platform, "apple");

    const small = updateUserPrefs({ desktopSidebarWidth: 50 });
    assert.equal(small.desktopSidebarWidth, 200);

    const reset = resetUserPrefs();
    assert.equal(reset.platform, "auto");
    assert.equal(getUserPrefs().desktopSidebarWidth, 256);
    assert.equal(hasStoredColorMode(), true);
  });

  it("preserves legacy hope-ui-color-mode when unrelated preferences are saved", () => {
    mockLocalStorage.setItem("hope-ui-color-mode", "dark");
    assert.equal(hasStoredColorMode(), false);
    const updated = updateUserPrefs({ desktopSidebarOpen: false });
    assert.equal(updated.colorMode, "dark");
    assert.equal(updated.desktopSidebarOpen, false);
  });

  it("preserves raw OpenList browser-password cookie without percent-decoding and falls back to ?pwd= when empty", () => {
    assert.equal(getFolderPassword(), "");
    // Fallback to ?pwd= when browser-password cookie is absent:
    (mockWindow.location as { search: string }).search = "?pwd=url%25pass";
    assert.equal(getFolderPassword(), "url%pass");

    // Active non-empty browser-password cookie wins over stale ?pwd= and preserves literal %XX sequences:
    mockDocument.cookie = "foo=1; browser-password=family%20pass%2599; bar=2";
    assert.equal(getFolderPassword(), "family%20pass%2599");
  });
});

describe("bridge media detection, Go nil-slice /api/fs/dirs & SVG refresh dispatch", () => {
  it("detects media library via header toggle button even when sidebar <aside> is closed on mobile", () => {
    const bridge = getBridge();
    let notified = 0;
    const unsub = bridge.onMediaEnabled(() => {
      notified += 1;
    });

    assert.equal(bridge.isMediaEnabled(), false);
    queryMatches.add('button[aria-label="media sidebar"]');
    assert.equal(bridge.probeMediaEnabled(), true);
    assert.equal(bridge.isMediaEnabled(), true);
    assert.equal(notified, 1);
    assert.equal(bridge.probeMediaEnabled(), true);
    assert.equal(notified, 1);
    unsub();
  });

  it("fetches /api/fs/dirs directly on OpenList v4.2.9 without OpenListPlugin and avoids double-decoding raw paths", async () => {
    const called: Array<{ url: string; body: unknown }> = [];
    fetchMock = async (url, init) => {
      called.push({ url, body: init?.body ? JSON.parse(String(init.body)) : null });
      return new Response(
        JSON.stringify({ code: 200, message: "success", data: [{ name: "Photos", modified: "" }] }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    };

    const dirs = await getBridge().listDirs("/%E7%9B%B8%E5%86%8C");
    assert.ok(Array.isArray(dirs));
    assert.equal(dirs.length, 1);
    assert.equal(dirs[0].name, "Photos");
    assert.equal(dirs[0].is_dir, true);
    assert.equal(called[0].url, "/api/fs/dirs");
    assert.deepEqual(called[0].body, { path: "/相册", password: "", force_root: false });

    // Raw filesystem path (`alreadyDecoded = true`) preserves literal `%20` / `%25`:
    await getBridge().listDirs("/100%25 Raw", true);
    assert.deepEqual(called[1].body, { path: "/100%25 Raw", password: "", force_root: false });
  });

  it("treats Go nil-slice `{ code: 200, data: null }` as empty `[]` without falling back to /api/fs/list", async () => {
    const calledUrls: string[] = [];
    fetchMock = async (url) => {
      calledUrls.push(url);
      return new Response(JSON.stringify({ code: 200, message: "success", data: null }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    };

    const dirs = await getBridge().listDirs("/Documents");
    assert.deepEqual(dirs, []);
    assert.deepEqual(calledUrls, ["/api/fs/dirs"]);
  });

  it("rejects non-JSON 200 text/html SPA catch-all on /api/fs/dirs without hammering /api/fs/list", async () => {
    const calledUrls: string[] = [];
    fetchMock = async (url) => {
      calledUrls.push(url);
      return new Response("<!doctype html><html></html>", {
        status: 200,
        headers: { "Content-Type": "text/html; charset=utf-8" },
      });
    };

    assert.equal(await getBridge().listDirs("/WrongBasePath"), null);
    assert.deepEqual(calledUrls, ["/api/fs/dirs"]);
  });

  it("returns `null` immediately on definitive auth/password failure `{ code: 403 }` or HTTP 502 without calling /api/fs/list, while falling back on HTTP 404", async () => {
    const calledUrls: string[] = [];
    fetchMock = async (url) => {
      calledUrls.push(url);
      return new Response(JSON.stringify({ code: 403, message: "password is incorrect", data: null }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    };

    assert.equal(await getBridge().listDirs("/Private"), null);
    assert.deepEqual(calledUrls, ["/api/fs/dirs"]);

    calledUrls.length = 0;
    fetchMock = async (url) => {
      calledUrls.push(url);
      return new Response("Bad Gateway", { status: 502 });
    };
    assert.equal(await getBridge().listDirs("/GatewayDown"), null);
    assert.deepEqual(calledUrls, ["/api/fs/dirs"]);

    calledUrls.length = 0;
    fetchMock = async (url) => {
      calledUrls.push(url);
      if (url.endsWith("/api/fs/dirs")) return new Response("Not Found", { status: 404 });
      return new Response(
        JSON.stringify({
          code: 200,
          data: {
            content: [
              { name: "SubDir", is_dir: true, size: 0 },
              { name: "Note.txt", is_dir: false, size: 12 },
            ],
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    };
    const fallbackDirs = await getBridge().listDirs("/Legacy");
    assert.deepEqual(calledUrls, ["/api/fs/dirs", "/api/fs/list"]);
    assert.deepEqual(fallbackDirs?.map((d) => d.name), ["SubDir"]);
  });

  it("dispatches bubbling MouseEvent on SVG `[tips='refresh']` without requiring HTMLElement.click()", () => {
    let dispatchedType = "";
    let dispatchedBubbles = false;
    customElements.set('[tips="refresh"]', {
      dispatchEvent: (ev: Event) => {
        dispatchedType = ev.type;
        dispatchedBubbles = ev.bubbles;
        return true;
      },
    });

    const ok = getBridge().triggerRefresh(false);
    assert.equal(ok, true);
    assert.equal(dispatchedType, "click");
    assert.equal(dispatchedBubbles, true);
  });
});

describe("i18n locale resolution", () => {
  it("prefers navigator.language over OpenList hardcoded html[lang=en] and defaults non-zh locales to en", () => {
    mockDocumentElement.lang = "en";
    setNavigator({ language: "zh-CN" });
    assert.equal(resolveLang(), "zh");

    mockDocumentElement.lang = "";
    setNavigator({ language: "ja-JP" });
    assert.equal(resolveLang(), "en");

    mockLocalStorage.setItem("lang", "en");
    assert.equal(resolveLang(), "en");

    mockWindow.OPENLIST_PWA_CONFIG = { lang: "zh" };
    invalidateConfigCache();
    assert.equal(resolveLang(), "zh");
  });
});

describe("bookmarks, special-character paths & multi-account isolation", () => {
  it("normalizes, toggles, deduplicates, and ignores manage/login/media/share and /%40* routes", () => {
    assert.equal(normalizeBookmarkPath("/%E7%9B%B8%E5%86%8C/"), "/相册");
    assert.equal(normalizeBookmarkPath("/%40manage/settings/"), "/@manage/settings");
    assert.equal(toggleFavorite("/@manage/settings"), false);
    assert.equal(toggleFavorite("/%40manag%65/settings"), false);
    assert.equal(toggleFavorite("/%40media/video"), false);
    assert.equal(toggleFavorite("/@%73/demo-share/Photos"), false);

    // Ordinary @-prefixed user folders CAN be starred and pushed to recent dirs:
    assert.equal(toggleFavorite("/@Inbox/Sub"), true);
    assert.equal(isFavorite("/@Inbox/Sub", true), true);
    removeFavorite("/@Inbox/Sub", true);

    assert.equal(toggleFavorite("/Photos/"), true);
    assert.equal(isFavorite("/Photos"), true);
    assert.equal(getFavorites().length, 1);

    removeFavorite("/Photos");
    assert.equal(isFavorite("/Photos"), false);

    pushRecentDir("/Documents");
    pushRecentDir("/Movies");
    pushRecentDir("/@Inbox");
    pushRecentDir("/Documents");
    pushRecentDir("/@manage");
    pushRecentDir("/%40media/music");
    pushRecentDir("/@s/demo-share/Photos");
    assert.deepEqual(
      getRecentDirs().map((d) => d.path),
      ["/Documents", "/@Inbox", "/Movies"],
    );

    removeRecentDir("/Movies/");
    assert.deepEqual(
      getRecentDirs().map((d) => d.path),
      ["/Documents", "/@Inbox"],
    );

    clearRecentDirs();
    assert.deepEqual(getRecentDirs(), []);
  });

  it("preserves literal ? (%3F), # (%23), and % (%25) in folder names without query truncation or double-decode", () => {
    assert.equal(normalizeBookmarkPath("/Docs/Q%3FA%231?view=grid#top"), "/Docs/Q?A#1");
    assert.equal(toggleFavorite("/Docs/Q%3FA%231?view=grid"), true);
    assert.equal(getFavorites()[0].path, "/Docs/Q?A#1");
    assert.equal(getFavorites()[0].label, "Q?A#1");

    // Double-encoded literal %40manage folder (/%2540manage -> /%40manage) CAN be starred & pushed to recent dirs:
    assert.equal(toggleFavorite("/%2540manage"), true);
    assert.equal(isFavorite("/%40manage", true), true);
    pushRecentDir("/%2540manage");
    assert.equal(getRecentDirs()[0].path, "/%40manage");
    removeFavorite("/%40manage", true);
    clearRecentDirs();

    // Deleting by alreadyDecoded raw path preserves `%20` / `?` without re-decoding:
    assert.equal(toggleFavorite("/Literal%20Folder", true), true);
    assert.equal(isFavorite("/Literal%20Folder", true), true);
    removeFavorite("/Literal%20Folder", true);
    assert.equal(isFavorite("/Literal%20Folder", true), false);
  });

  it("aligns non-ASCII base_path percent-encoding in History fallback navigate() without duplicate pushState", () => {
    delete mockWindow.OpenListPlugin;
    mockWindow.OPENLIST_CONFIG = { base_path: "/网盘" };
    const loc = mockWindow.location as { origin?: string; pathname: string };
    const origHist = mockWindow.history;
    const origDispatch = mockWindow.dispatchEvent;
    loc.origin = "https://nas.example.com";
    loc.pathname = "/%E7%BD%91%E7%9B%98/%E7%9B%B8%E5%86%8C";
    let pushCount = 0;
    mockWindow.history = {
      pushState: () => {
        pushCount += 1;
      },
    };
    mockWindow.dispatchEvent = () => true;
    try {
      getBridge().navigate("/%E7%9B%B8%E5%86%8C");
      assert.equal(pushCount, 0);
    } finally {
      mockWindow.history = origHist;
      mockWindow.dispatchEvent = origDispatch;
      mockWindow.OPENLIST_CONFIG = {};
      loc.pathname = "/";
    }
  });

  it("decouples favorites (persistent per stable JWT user + base_path) from recent dirs (purged on logout/switch)", () => {
    const makeJwt = (payload: Record<string, unknown>, sig: string): string => {
      const enc = (obj: unknown) =>
        Buffer.from(JSON.stringify(obj)).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
      return `${enc({ alg: "HS256", typ: "JWT" })}.${enc(payload)}.${sig}`;
    };

    const aliceTok1 = makeJwt({ username: "alice", exp: 1700000000 }, "sig-v1");
    const aliceTok2 = makeJwt({ username: "alice", exp: 1700172800 }, "sig-v2-renewed");
    const bobTok = makeJwt({ username: "bob", exp: 1700172800 }, "sig-bob");

    assert.equal(resolveStableUserId(aliceTok1), "u:alice");
    assert.equal(resolveStableUserId(aliceTok2), "u:alice");
    assert.equal(resolveStableUserId(bobTok), "u:bob");

    // 0. Guest visits a folder before login:
    pushRecentDir("/Public/GuestTrail");
    assert.deepEqual(getRecentDirs().map((r) => r.path), ["/Public/GuestTrail"]);

    // 1. Alice logs in and stars a private folder + visits a recent folder:
    mockLocalStorage.setItem("token", aliceTok1);
    syncAuthBookmarks();
    toggleFavorite("/Alpha/Tax-2026");
    pushRecentDir("/Alpha/Payroll");
    assert.deepEqual(getFavorites().map((f) => f.path), ["/Alpha/Tax-2026"]);
    assert.deepEqual(getRecentDirs().map((r) => r.path), ["/Alpha/Payroll"]);

    // 2. Alice's JWT renews (different exp & signature): Favorites AND Recent survive seamlessly:
    mockLocalStorage.setItem("token", aliceTok2);
    syncAuthBookmarks();
    assert.deepEqual(getFavorites().map((f) => f.path), ["/Alpha/Tax-2026"]);
    assert.deepEqual(getRecentDirs().map((r) => r.path), ["/Alpha/Payroll"]);

    // 3. Alice logs out: guest sees empty Favorites & empty Recent (both Alice & guest Recent purged):
    mockLocalStorage.removeItem("token");
    assert.equal(syncAuthBookmarks(), true);
    assert.deepEqual(getFavorites(), []);
    assert.deepEqual(getRecentDirs(), []);

    // 4. Bob logs in: completely isolated from Alice's Favorites:
    mockLocalStorage.setItem("token", bobTok);
    syncAuthBookmarks();
    assert.deepEqual(getFavorites(), []);
    toggleFavorite("/Bravo/Secret");
    pushRecentDir("/Bravo/Inbox");
    assert.deepEqual(getFavorites().map((f) => f.path), ["/Bravo/Secret"]);

    // 5. Alice logs back in with a fresh JWT: Alice's Favorites are restored, Bob's Recent purged:
    mockLocalStorage.setItem("token", aliceTok2);
    syncAuthBookmarks();
    assert.deepEqual(getFavorites().map((f) => f.path), ["/Alpha/Tax-2026"]);
    assert.deepEqual(getRecentDirs(), []);

    // 6. Multi-base_path isolation for the same Alice account:
    mockWindow.OPENLIST_CONFIG = { base_path: "/nas-b" };
    syncAuthBookmarks();
    assert.deepEqual(getFavorites(), []);
    toggleFavorite("/NasB/Archive");
    assert.deepEqual(getFavorites().map((f) => f.path), ["/NasB/Archive"]);
    mockWindow.OPENLIST_CONFIG = {};
    syncAuthBookmarks();
    assert.deepEqual(getFavorites().map((f) => f.path), ["/Alpha/Tax-2026"]);
  });
});

describe("media entry resolution, split API base & scoped PWA SW safety", () => {
  it("resolves dynamic media entry route from enabled types (respecting server order & book -> /@media/books)", () => {
    assert.equal(resolveMediaEntryFromTypes(["video", "music"]), "/@media/video");
    assert.equal(resolveMediaEntryFromTypes(["music"]), "/@media/music");
    assert.equal(resolveMediaEntryFromTypes(["image"]), "/@media/image");
    assert.equal(resolveMediaEntryFromTypes(["book"]), "/@media/books");
    assert.equal(resolveMediaEntryFromTypes(["book", "image"]), "/@media/books");
    assert.equal(resolveMediaEntryFromTypes(["unknown", "image"]), "/@media/image");
    assert.equal(resolveMediaEntryFromTypes([]), "/@media/video");
  });

  it("prefers OPENLIST_CONFIG.api over base_path for split frontend/backend deployments", () => {
    mockWindow.OPENLIST_CONFIG = { base_path: "/pan", api: "https://api.example.com/" };
    assert.equal(getApiBase(), "https://api.example.com");
    mockWindow.OPENLIST_CONFIG = { base_path: "/pan", api: "" };
    assert.equal(getApiBase(), "/pan");
  });

  it("enforces fail-closed SW scope matching, aligned registration scope, and base_path-isolated cache keys", () => {
    // Root deployment:
    mockWindow.OPENLIST_CONFIG = {};
    const loc = mockWindow.location as { href?: string; origin: string; pathname: string };
    loc.href = "https://pan.example.com/";
    assert.equal(belongsToCurrentAppScope({ scope: "https://pan.example.com/" }), true);
    assert.equal(belongsToCurrentAppScope({ scope: "https://pan.example.com/__ol_pwa__/" }), true);
    assert.equal(belongsToCurrentAppScope({ scope: "https://pan.example.com/blog/" }), false);
    assert.equal(belongsToCurrentAppScope({ scope: "https://evil.example.com/" }), false);
    assert.equal(belongsToCurrentAppScope({ scope: "" }), false);

    assert.equal(resolveSwScope("/sw.js", ""), "/");
    assert.equal(resolveSwScope("/assets/sw.js", "", "/"), "/");
    assert.equal(resolveSwScope("/blog/sw.js", ""), null);
    assert.equal(resolveSwScope("https://evil.example.com/sw.js", ""), null);

    // Sub-path deployment `/pan`:
    mockWindow.OPENLIST_CONFIG = { base_path: "/pan" };
    loc.href = "https://pan.example.com/pan/";
    assert.equal(belongsToCurrentAppScope({ scope: "https://pan.example.com/pan/" }), true);
    assert.equal(belongsToCurrentAppScope({ scope: "https://pan.example.com/pan" }), true);
    assert.equal(belongsToCurrentAppScope({ scope: "https://pan.example.com/pan2/" }), false);
    assert.equal(belongsToCurrentAppScope({ scope: "https://pan.example.com/" }), false);
    assert.equal(resolveSwScope("/pan/sw.js", "/pan"), "/pan/");
    assert.equal(resolveSwScope("/sw.js", "/pan"), "/pan/");
    assert.equal(resolveSwScope("/other/sw.js", "/pan"), null);

    // Non-ASCII base_path cache key must match percent-encoded URL pathname used by sw.js:
    const cjkRaw = cachePrefixForBase("/网盘");
    const cjkEncoded = cachePrefixForBase("/%E7%BD%91%E7%9B%98");
    assert.equal(cjkRaw, cjkEncoded);
    assert.deepEqual(selectScopedCacheKeys([`${cjkEncoded}v6`, "ol-pwa-shell-root-v6"], "/网盘"), [`${cjkEncoded}v6`]);

    // Cache Storage key isolation between root, /pan, and /drive:
    const panPrefix = cachePrefixForBase("/pan");
    const drivePrefix = cachePrefixForBase("/drive");
    assert.notEqual(panPrefix, drivePrefix);
    const allKeys = [
      `${panPrefix}v6`,
      `${drivePrefix}v6`,
      "ol-pwa-shell-root-v6",
      "ol-pwa-shell-v5",
      "unrelated-app-cache",
    ];
    assert.deepEqual(selectScopedCacheKeys(allKeys, "/pan"), [`${panPrefix}v6`]);
    assert.deepEqual(selectScopedCacheKeys(allKeys, ""), ["ol-pwa-shell-root-v6", "ol-pwa-shell-v5"]);
  });

  it("skips native toolbar probe on /@s/* share routes and returns false when reload is disallowed", () => {
    const loc = mockWindow.location as { pathname: string };
    loc.pathname = "/@s/demo-share";
    let clicked = 0;
    customElements.set('[tips="refresh"]', {
      dispatchEvent: () => {
        clicked += 1;
        return true;
      },
    });
    assert.equal(getBridge().triggerRefresh(false), false);
    assert.equal(clicked, 0);
  });
});
