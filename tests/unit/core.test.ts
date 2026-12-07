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

const mockDocumentElement = {
  lang: "en",
  dataset: {} as Record<string, string>,
  classList: { contains: () => false, add: () => undefined, remove: () => undefined, toggle: () => false },
  style: { setProperty: () => undefined, removeProperty: () => undefined },
};

const mockWindow = {
  localStorage: mockLocalStorage,
  OPENLIST_CONFIG: {} as Record<string, string>,
  OPENLIST_PWA_CONFIG: {} as Record<string, unknown>,
  location: { pathname: "/", origin: "https://pan.example.com", search: "" },
  matchMedia: () => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined }),
};

const mockDocument = {
  documentElement: mockDocumentElement,
  body: null,
  cookie: "",
  querySelector: () => null,
};
Object.defineProperty(globalThis, "window", { value: mockWindow, configurable: true, writable: true });
Object.defineProperty(globalThis, "document", {
  value: mockDocument,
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
const { parseColor } = await import("../../src/core/theme-sync");
const { getFolderPassword, normalizedBasePath, stripBasePath } = await import("../../src/core/bridge");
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
  mockWindow.OPENLIST_CONFIG = {};
  mockWindow.OPENLIST_PWA_CONFIG = {};
  mockWindow.location.search = "";
  mockDocument.cookie = "";
  mockDocumentElement.lang = "en";
  invalidateConfigCache();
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

describe("color parsing", () => {
  it("parses 3/6/8-digit hex and rgb/rgba strings, rejecting garbage", () => {
    assert.deepEqual(parseColor("#0af"), { r: 0, g: 170, b: 255 });
    assert.deepEqual(parseColor("#1890ff"), { r: 24, g: 144, b: 255 });
    assert.deepEqual(parseColor("#1890ffcc"), { r: 24, g: 144, b: 255 });
    assert.deepEqual(parseColor("rgba(16, 19, 26, 0.8)"), { r: 16, g: 19, b: 26 });
    assert.equal(parseColor("not-a-color"), null);
    assert.equal(parseColor(""), null);
  });
});

describe("base_path boundary stripping", () => {
  it("strips exact base_path without corrupting sibling prefixes", () => {
    mockWindow.OPENLIST_CONFIG = { base_path: "/pan/" };
    assert.equal(normalizedBasePath(), "/pan");
    assert.equal(stripBasePath("/pan"), "/");
    assert.equal(stripBasePath("/pan/Documents/a.pdf"), "/Documents/a.pdf");
    // Sibling prefix "/pan2" must NOT be stripped!
    assert.equal(stripBasePath("/pan2/Documents"), "/pan2/Documents");

    mockWindow.OPENLIST_CONFIG = { base_path: "/" };
    assert.equal(normalizedBasePath(), "");
    assert.equal(stripBasePath("/Photos"), "/Photos");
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

  it("reads folder passwords from ?pwd= or OpenList browser-password cookie", () => {
    assert.equal(getFolderPassword(), "");
    mockDocument.cookie = "foo=1; browser-password=family%20pass; bar=2";
    assert.equal(getFolderPassword(), "family pass");
    mockWindow.location.search = "?pwd=urlpass";
    assert.equal(getFolderPassword(), "urlpass");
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
