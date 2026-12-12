import { lsGet, lsSet } from "./dom-root";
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

/** Records the value auto-written to `hope-ui-color-mode` while in `"system"` mode. */
export const HOPE_AUTO_SYNC_KEY = "ol_pwa_hope_synced";

type PrefsListener = (prefs: UserPreferences) => void;

const PLATFORMS: readonly PlatformPreset[] = ["auto", "apple", "material", "fluent"];
const COLOR_MODES: readonly ColorModePreference[] = ["system", "light", "dark"];
const DENSITIES: readonly DensityMode[] = ["comfortable", "compact"];
const BACKDROPS: readonly BackdropPreset[] = ["aurora", "mesh", "paper", "clean"];
const GLASS_LEVELS: readonly GlassStrength[] = ["off", "subtle", "normal", "strong"];
const LANGS: readonly LangPreference[] = ["auto", "zh", "en"];

const listeners = new Set<PrefsListener>();

let cachedSiteConfig: ResolvedConfig | null = null;
let cachedPrefs: UserPreferences | null = null;

function oneOf<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(value as T) ? (value as T) : fallback;
}

function isColorMode(value: unknown): value is ColorModePreference {
  return COLOR_MODES.includes(value as ColorModePreference);
}

function clampOpacity(value: unknown, fallback: number): number {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? Math.min(0.9, Math.max(0.05, n)) : fallback;
}

function clampSidebarWidth(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n)
    ? Math.min(SIDEBAR_MAX_WIDTH, Math.max(SIDEBAR_MIN_WIDTH, Math.round(n)))
    : DEFAULT_PREFS.desktopSidebarWidth;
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

  const base = { ...DEFAULT_CONFIG, modules };
  for (const k of [
    "backdropMotion",
    "hideFooter",
    "enableSwipeBack",
    "enablePullToRefresh",
    "desktopSidebarDefaultOpen",
    "allowUserCustomization",
  ] as const) {
    base[k] = asBoolean(raw[k], base[k]);
  }
  cachedSiteConfig = {
    ...base,
    platform: oneOf(raw.platform, PLATFORMS, base.platform),
    density: oneOf(raw.density, DENSITIES, base.density),
    backdrop: oneOf(raw.backdrop, BACKDROPS, base.backdrop),
    glassStrength: oneOf(raw.glassStrength, GLASS_LEVELS, base.glassStrength),
    lang: oneOf(raw.lang, LANGS, base.lang),
    accentColor: asString(raw.accentColor, base.accentColor),
    wallpaperUrl: asString(raw.wallpaperUrl, base.wallpaperUrl),
    wallpaperOpacity: clampOpacity(raw.wallpaperOpacity, base.wallpaperOpacity),
    swUrl: asString(raw.swUrl, base.swUrl).trim(),
  };

  return cachedSiteConfig;
}

function readStoredPrefs(): Partial<UserPreferences> {
  try {
    const parsed: unknown = JSON.parse(lsGet(PREFS_STORAGE_KEY) || "{}");
    return !parsed || typeof parsed !== "object" ? {} : (parsed as Partial<UserPreferences>);
  } catch {
    return {};
  }
}

function persistPrefs(prefs: UserPreferences): void {
  lsSet(PREFS_STORAGE_KEY, JSON.stringify(prefs));
}

export function hasStoredColorMode(): boolean {
  return isColorMode(readStoredPrefs().colorMode);
}

function sanitizePrefs(source: Partial<UserPreferences>, base: UserPreferences): UserPreferences {
  return {
    platform: oneOf(source.platform, PLATFORMS, base.platform),
    colorMode: oneOf(source.colorMode, COLOR_MODES, base.colorMode),
    density: oneOf(source.density, DENSITIES, base.density),
    backdrop: oneOf(source.backdrop, BACKDROPS, base.backdrop),
    gesturesEnabled: asBoolean(source.gesturesEnabled, base.gesturesEnabled),
    desktopSidebarOpen: asBoolean(source.desktopSidebarOpen, base.desktopSidebarOpen),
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

/**
 * Read a genuine pre-existing user `hope-ui-color-mode` ("light" | "dark"),
 * ignoring values that were auto-written by our own `"system"` color-mode sync.
 */
export function readLegacyHopeColorMode(): "light" | "dark" | null {
  const raw = lsGet("hope-ui-color-mode");
  return (raw === "light" || raw === "dark") && lsGet(HOPE_AUTO_SYNC_KEY) !== raw ? raw : null;
}

export function getUserPrefs(): UserPreferences {
  if (!cachedPrefs) {
    const stored = readStoredPrefs();
    const base = defaultPrefsForSite();
    if (!isColorMode(stored.colorMode)) {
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
