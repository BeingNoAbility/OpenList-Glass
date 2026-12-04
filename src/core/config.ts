import {
  DEFAULT_CONFIG,
  DEFAULT_PREFS,
  MODULE_NAMES,
  PREFS_STORAGE_KEY,
  SIDEBAR_MAX_WIDTH,
  SIDEBAR_MIN_WIDTH,
  type BackdropPreset,
  type ColorModePreference,
  type DensityMode,
  type GlassStrength,
  type LangPreference,
  type ModuleName,
  type OpenListPwaConfig,
  type PlatformPreset,
  type ResolvedConfig,
  type UserPreferences,
} from "../types/config";

type PrefsListener = (prefs: UserPreferences) => void;

const listeners = new Set<PrefsListener>();

let cachedSiteConfig: ResolvedConfig | null = null;
let cachedPrefs: UserPreferences | null = null;

function isPlatformPreset(value: unknown): value is PlatformPreset {
  return value === "auto" || value === "apple" || value === "material" || value === "fluent";
}

function isColorMode(value: unknown): value is ColorModePreference {
  return value === "system" || value === "light" || value === "dark";
}

function isDensity(value: unknown): value is DensityMode {
  return value === "comfortable" || value === "compact";
}

function isBackdrop(value: unknown): value is BackdropPreset {
  return value === "aurora" || value === "mesh" || value === "paper" || value === "clean";
}

function isGlassStrength(value: unknown): value is GlassStrength {
  return value === "off" || value === "subtle" || value === "normal" || value === "strong";
}

function isLang(value: unknown): value is LangPreference {
  return value === "auto" || value === "zh" || value === "en";
}

function clampOpacity(value: unknown, fallback: number): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(0.9, Math.max(0.05, n));
}

function clampSidebarWidth(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return DEFAULT_PREFS.desktopSidebarWidth;
  return Math.min(SIDEBAR_MAX_WIDTH, Math.max(SIDEBAR_MIN_WIDTH, Math.round(n)));
}

function asString(value: unknown, fallback: string): string {
  return typeof value === "string" ? value : fallback;
}

function asBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

/** Merge defaults, then the site-level `window.OPENLIST_PWA_CONFIG`. */
export function getSiteConfig(): ResolvedConfig {
  if (cachedSiteConfig) return cachedSiteConfig;

  const raw: OpenListPwaConfig = window.OPENLIST_PWA_CONFIG ?? {};
  const rawModules = raw.modules ?? {};
  const modules = { ...DEFAULT_CONFIG.modules };

  for (const name of MODULE_NAMES) {
    const flag = rawModules[name];
    if (typeof flag === "boolean") modules[name] = flag;
  }

  cachedSiteConfig = {
    platform: isPlatformPreset(raw.platform) ? raw.platform : DEFAULT_CONFIG.platform,
    density: isDensity(raw.density) ? raw.density : DEFAULT_CONFIG.density,
    backdrop: isBackdrop(raw.backdrop) ? raw.backdrop : DEFAULT_CONFIG.backdrop,
    backdropMotion: asBoolean(raw.backdropMotion, DEFAULT_CONFIG.backdropMotion),
    glassStrength: isGlassStrength(raw.glassStrength) ? raw.glassStrength : DEFAULT_CONFIG.glassStrength,
    lang: isLang(raw.lang) ? raw.lang : DEFAULT_CONFIG.lang,
    accentColor: asString(raw.accentColor, DEFAULT_CONFIG.accentColor),
    wallpaperUrl: asString(raw.wallpaperUrl, DEFAULT_CONFIG.wallpaperUrl),
    wallpaperOpacity: clampOpacity(raw.wallpaperOpacity, DEFAULT_CONFIG.wallpaperOpacity),
    hideFooter: asBoolean(raw.hideFooter, DEFAULT_CONFIG.hideFooter),
    enableSwipeBack: asBoolean(raw.enableSwipeBack, DEFAULT_CONFIG.enableSwipeBack),
    enablePullToRefresh: asBoolean(raw.enablePullToRefresh, DEFAULT_CONFIG.enablePullToRefresh),
    desktopSidebarDefaultOpen: asBoolean(
      raw.desktopSidebarDefaultOpen,
      DEFAULT_CONFIG.desktopSidebarDefaultOpen,
    ),
    allowUserCustomization: asBoolean(raw.allowUserCustomization, DEFAULT_CONFIG.allowUserCustomization),
    swUrl: asString(raw.swUrl, DEFAULT_CONFIG.swUrl) || DEFAULT_CONFIG.swUrl,
    modules,
  };

  return cachedSiteConfig;
}

function readStoredPrefs(): Partial<UserPreferences> {
  try {
    const raw = window.localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return {};
    return parsed as Partial<UserPreferences>;
  } catch {
    // Private mode / disabled storage / malformed JSON — fall back to defaults.
    return {};
  }
}

function persistPrefs(prefs: UserPreferences): void {
  try {
    window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Storage unavailable: preferences simply do not survive the session.
  }
}

export function getUserPrefs(): UserPreferences {
  if (cachedPrefs) return cachedPrefs;

  const site = getSiteConfig();
  const stored = readStoredPrefs();

  cachedPrefs = {
    platform: isPlatformPreset(stored.platform) ? stored.platform : site.platform,
    colorMode: isColorMode(stored.colorMode) ? stored.colorMode : "system",
    density: isDensity(stored.density) ? stored.density : site.density,
    backdrop: isBackdrop(stored.backdrop) ? stored.backdrop : site.backdrop,
    gesturesEnabled: asBoolean(stored.gesturesEnabled, true),
    desktopSidebarOpen: asBoolean(stored.desktopSidebarOpen, site.desktopSidebarDefaultOpen),
    desktopSidebarWidth: clampSidebarWidth(stored.desktopSidebarWidth),
  };

  return cachedPrefs;
}

export function updateUserPrefs(partial: Partial<UserPreferences>): UserPreferences {
  const current = getUserPrefs();
  const next: UserPreferences = {
    platform: isPlatformPreset(partial.platform) ? partial.platform : current.platform,
    colorMode: isColorMode(partial.colorMode) ? partial.colorMode : current.colorMode,
    density: isDensity(partial.density) ? partial.density : current.density,
    backdrop: isBackdrop(partial.backdrop) ? partial.backdrop : current.backdrop,
    gesturesEnabled:
      typeof partial.gesturesEnabled === "boolean" ? partial.gesturesEnabled : current.gesturesEnabled,
    desktopSidebarOpen:
      typeof partial.desktopSidebarOpen === "boolean"
        ? partial.desktopSidebarOpen
        : current.desktopSidebarOpen,
    desktopSidebarWidth:
      partial.desktopSidebarWidth === undefined
        ? current.desktopSidebarWidth
        : clampSidebarWidth(partial.desktopSidebarWidth),
  };

  cachedPrefs = next;
  persistPrefs(next);
  for (const listener of listeners) {
    try {
      listener(next);
    } catch (err) {
      console.warn("[ol-pwa] prefs listener failed", err);
    }
  }
  return next;
}

export function resetUserPrefs(): UserPreferences {
  const site = getSiteConfig();
  cachedPrefs = {
    platform: site.platform,
    colorMode: "system",
    density: site.density,
    backdrop: site.backdrop,
    gesturesEnabled: true,
    desktopSidebarOpen: site.desktopSidebarDefaultOpen,
    desktopSidebarWidth: DEFAULT_PREFS.desktopSidebarWidth,
  };
  persistPrefs(cachedPrefs);
  for (const listener of listeners) {
    try {
      listener(cachedPrefs);
    } catch (err) {
      console.warn("[ol-pwa] prefs listener failed", err);
    }
  }
  return cachedPrefs;
}

export function subscribePrefs(listener: PrefsListener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function isModuleEnabled(name: ModuleName): boolean {
  return getSiteConfig().modules[name] !== false;
}

/** Test / hot-reload helper: forget memoized config. */
export function invalidateConfigCache(): void {
  cachedSiteConfig = null;
  cachedPrefs = null;
}
