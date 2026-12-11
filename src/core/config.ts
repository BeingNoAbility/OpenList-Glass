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
    swUrl: asString(raw.swUrl, DEFAULT_CONFIG.swUrl).trim(),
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

export function hasStoredColorMode(): boolean {
  return isColorMode(readStoredPrefs().colorMode);
}

function sanitizePrefs(source: Partial<UserPreferences>, base: UserPreferences): UserPreferences {
  return {
    platform: isPlatformPreset(source.platform) ? source.platform : base.platform,
    colorMode: isColorMode(source.colorMode) ? source.colorMode : base.colorMode,
    density: isDensity(source.density) ? source.density : base.density,
    backdrop: isBackdrop(source.backdrop) ? source.backdrop : base.backdrop,
    gesturesEnabled: typeof source.gesturesEnabled === "boolean" ? source.gesturesEnabled : base.gesturesEnabled,
    desktopSidebarOpen:
      typeof source.desktopSidebarOpen === "boolean" ? source.desktopSidebarOpen : base.desktopSidebarOpen,
    desktopSidebarWidth:
      source.desktopSidebarWidth === undefined ? base.desktopSidebarWidth : clampSidebarWidth(source.desktopSidebarWidth),
  };
}

function defaultPrefsForSite(): UserPreferences {
  const site = getSiteConfig();
  return {
    platform: site.platform,
    colorMode: "system",
    density: site.density,
    backdrop: site.backdrop,
    gesturesEnabled: true,
    desktopSidebarOpen: site.desktopSidebarDefaultOpen,
    desktopSidebarWidth: DEFAULT_PREFS.desktopSidebarWidth,
  };
}

function emitPrefs(prefs: UserPreferences): void {
  for (const listener of listeners) {
    try {
      listener(prefs);
    } catch (err) {
      console.warn("[ol-pwa] prefs listener failed", err);
    }
  }
}

function readLegacyHopeColorMode(): ColorModePreference | null {
  try {
    const raw = window.localStorage.getItem("hope-ui-color-mode");
    return raw === "light" || raw === "dark" ? raw : null;
  } catch {
    return null;
  }
}

export function getUserPrefs(): UserPreferences {
  if (!cachedPrefs) {
    const stored = readStoredPrefs();
    const base = defaultPrefsForSite();
    if (!isColorMode(stored.colorMode)) {
      // Preserve an existing Hope UI dark/light selection when the visitor edits
      // unrelated preferences (e.g. toggling the sidebar) before touching color mode.
      const legacy = readLegacyHopeColorMode();
      if (legacy) base.colorMode = legacy;
    }
    cachedPrefs = sanitizePrefs(stored, base);
  }
  return cachedPrefs;
}

export function updateUserPrefs(partial: Partial<UserPreferences>): UserPreferences {
  cachedPrefs = sanitizePrefs(partial, getUserPrefs());
  persistPrefs(cachedPrefs);
  emitPrefs(cachedPrefs);
  return cachedPrefs;
}

export function resetUserPrefs(): UserPreferences {
  cachedPrefs = defaultPrefsForSite();
  persistPrefs(cachedPrefs);
  emitPrefs(cachedPrefs);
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
