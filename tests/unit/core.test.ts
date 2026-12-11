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

const mockDocumentElement = {
  lang: "en",
  dataset: {} as Record<string, string>,
  classList: htmlClassList,
  style: {
    colorScheme: "light",
    setProperty: () => undefined,
    removeProperty: () => undefined,
  },
};

const mockBody = {
  classList: bodyClassList,
};

let queryMatches = new Set<string>();
let customElements = new Map<string, unknown>();
let fetchMock: ((url: string, init?: RequestInit) => Promise<Response>) | null = null;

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
  matchMedia: () => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined }),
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
  createElement: () => ({ name: "", content: "" }),
  querySelector: (selector: string) => {
    if (customElements.has(selector)) return customElements.get(selector) as Element;
    return queryMatches.has(selector) ? ({} as Element) : null;
  },
};
Object.defineProperty(globalThis, "window", { value: mockWindow, configurable: true, writable: true });
Object.defineProperty(globalThis, "document", {
  value: mockDocument,
  configurable: true,
  writable: true,
});
Object.defineProperty(globalThis, "getComputedStyle", {
  value: () => ({ getPropertyValue: () => "" }),
  configurable: true,
  writable: true,
});

function setNavigator(props: { userAgent?: string; language?: string; maxTouchPoints?: number; platform?: string }): void {
  Object.defineProperty(globalThis, "navigator", {
    value: {
      userAgent: props.userAgent ?? "",
      language: props.language ?? "zh-CN",
      maxTouchPoints: props.maxTouchPoints ?? 0,
      userAgentData: props.platform ? { platform: props.platform } : undefined,
    },
    configurable: true,
    writable: true,
  });
}

setNavigator({ userAgent: "Mozilla/5.0 (X11; Linux x86_64)", language: "zh-CN" });

const { detectOsPlatform, resolvePlatform } = await import("../../src/core/platform");
const { detectTheme, parseColor, setColorMode } = await import("../../src/core/theme-sync");
const {
  encodeNavPath,
  getBridge,
  getFolderPassword,
  invalidateBridgeCache,
  normalizedBasePath,
  stripBasePath,
} = await import("../../src/core/bridge");
const {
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
  removeFavorite,
  removeRecentDir,
  toggleFavorite,
} = await import("../../src/core/bookmarks");

beforeEach(() => {
  storageMap.clear();
  htmlClassList.clear();
  bodyClassList.clear();
  queryMatches = new Set<string>();
  customElements = new Map<string, unknown>();
  fetchMock = null;
  mockWindow.OPENLIST_CONFIG = {};
  mockWindow.OPENLIST_PWA_CONFIG = {};
  delete mockWindow.OpenListPlugin;
  const loc = mockWindow.location as { pathname: string; search: string; hash: string };
  loc.pathname = "/";
  loc.search = "";
  loc.hash = "";
  mockDocument.cookie = "";
  mockDocumentElement.lang = "en";
  mockDocumentElement.dataset = {};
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
});

describe("color parsing and Hope UI theme sync", () => {
  it("parses 3/6/8-digit hex and rgb/rgba strings, rejecting garbage", () => {
    assert.deepEqual(parseColor("#0af"), { r: 0, g: 170, b: 255 });
    assert.deepEqual(parseColor("#1890ff"), { r: 24, g: 144, b: 255 });
    assert.deepEqual(parseColor("#1890ffcc"), { r: 24, g: 144, b: 255 });
    assert.deepEqual(parseColor("rgba(16, 19, 26, 0.8)"), { r: 16, g: 19, b: 26 });
    assert.equal(parseColor("not-a-color"), null);
    assert.equal(parseColor(""), null);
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
});

describe("base_path boundary stripping and path encoding", () => {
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

  it("resolves hash-routed `#/...` paths for static demos", () => {
    const loc = mockWindow.location as { pathname: string; hash: string };
    loc.pathname = "/OpenList-Glass/demo/";
    loc.hash = "#/Photos/2026?view=grid";
    assert.equal(getBridge().currentPath(), "/Photos/2026");
    assert.equal(getBridge().parentPath(), "/Photos");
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

  it("reads folder passwords from ?pwd= or OpenList browser-password cookie", () => {
    assert.equal(getFolderPassword(), "");
    mockDocument.cookie = "foo=1; browser-password=family%20pass; bar=2";
    assert.equal(getFolderPassword(), "family pass");
    (mockWindow.location as { search: string }).search = "?pwd=urlpass";
    assert.equal(getFolderPassword(), "urlpass");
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
    // Latching behavior: subsequent probes do not fire duplicate notifications.
    assert.equal(bridge.probeMediaEnabled(), true);
    assert.equal(notified, 1);
    unsub();
  });

  it("fetches /api/fs/dirs directly on OpenList v4.2.9 without OpenListPlugin", async () => {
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

  it("returns `null` immediately on definitive auth/password failure `{ code: 403 }` without calling /api/fs/list", async () => {
    const calledUrls: string[] = [];
    fetchMock = async (url) => {
      calledUrls.push(url);
      return new Response(JSON.stringify({ code: 403, message: "password is incorrect", data: null }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    };

    const dirs = await getBridge().listDirs("/Private");
    assert.equal(dirs, null);
    assert.deepEqual(calledUrls, ["/api/fs/dirs"]);
  });

  it("dispatches bubbling MouseEvent on SVG `[tips='refresh']` without requiring HTMLElement.click()", () => {
    let dispatchedType = "";
    let dispatchedBubbles = false;
    // Simulate an SVGElement that has `dispatchEvent` but NO `.click()` method.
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

    // Non-zh/non-en locales fall back to English (never force Chinese on international users)
    mockDocumentElement.lang = "";
    setNavigator({ language: "ja-JP" });
    assert.equal(resolveLang(), "en");

    // Explicit OpenList localStorage lang takes precedence over navigator.language
    mockLocalStorage.setItem("lang", "en");
    assert.equal(resolveLang(), "en");

    // Explicit site config overrides everything
    mockWindow.OPENLIST_PWA_CONFIG = { lang: "zh" };
    invalidateConfigCache();
    assert.equal(resolveLang(), "zh");
  });
});

describe("bookmarks and recent dirs", () => {
  it("normalizes, toggles, deduplicates, and ignores manage/login routes", () => {
    assert.equal(normalizeBookmarkPath("/%E7%9B%B8%E5%86%8C/"), "/相册");
    assert.equal(toggleFavorite("/@manage/settings"), false);

    assert.equal(toggleFavorite("/Photos/"), true);
    assert.equal(isFavorite("/Photos"), true);
    assert.equal(getFavorites().length, 1);

    removeFavorite("/Photos");
    assert.equal(isFavorite("/Photos"), false);

    pushRecentDir("/Documents");
    pushRecentDir("/Movies");
    pushRecentDir("/Documents");
    pushRecentDir("/@manage");
    assert.deepEqual(
      getRecentDirs().map((d) => d.path),
      ["/Documents", "/Movies"],
    );

    removeRecentDir("/Movies/");
    assert.deepEqual(
      getRecentDirs().map((d) => d.path),
      ["/Documents"],
    );

    clearRecentDirs();
    assert.deepEqual(getRecentDirs(), []);
  });
});
