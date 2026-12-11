import type { ColorModePreference } from "../types/config";
import { getSiteConfig, getUserPrefs, updateUserPrefs } from "./config";
import { SELECTORS } from "./selectors";
import { prefersDarkScheme } from "./platform";

const HOPE_COLOR_MODE_KEY = "hope-ui-color-mode";

type ThemeListener = (theme: "light" | "dark") => void;

const listeners = new Set<ThemeListener>();

let currentTheme: "light" | "dark" = "light";
let observer: MutationObserver | null = null;
let mediaUnsubscribe: (() => void) | null = null;
let started = false;
let applyingInternal = false;
let lastWrittenHopeMode: "light" | "dark" | null = null;

function hasHopeDarkClass(node: Element | null): boolean {
  return !!node && node.classList.contains("hope-ui-dark");
}

function hasHopeLightClass(node: Element | null): boolean {
  return !!node && node.classList.contains("hope-ui-light");
}

/**
 * The single source of truth for dark mode: Hope UI's own class name.
 *
 * Hope UI toggles `.hope-ui-dark` / `.hope-ui-light` exclusively on `document.body`,
 * never on `document.documentElement`. Give `body` priority whenever it carries
 * either class so a native Dark → Light switch is never shadowed by a stale class
 * left on `<html>`.
 */
export function detectTheme(): "light" | "dark" {
  const body = document.body;
  if (body) {
    if (hasHopeDarkClass(body)) return "dark";
    if (hasHopeLightClass(body)) return "light";
  }
  return hasHopeDarkClass(document.documentElement) ? "dark" : "light";
}

export function getCurrentTheme(): "light" | "dark" {
  return currentTheme;
}

export function onThemeChange(listener: ThemeListener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function emitTheme(): void {
  for (const listener of listeners) {
    try {
      listener(currentTheme);
    } catch (err) {
      console.warn("[ol-pwa] theme listener failed", err);
    }
  }
}

function readHopeColorMode(): "light" | "dark" | null {
  try {
    const raw = window.localStorage.getItem(HOPE_COLOR_MODE_KEY);
    return raw === "light" || raw === "dark" ? raw : null;
  } catch {
    return null;
  }
}

function syncTheme(): void {
  const next = detectTheme();
  const isDark = next === "dark";
  if (!applyingInternal) {
    // Keep <html> classes in lockstep with Hope UI's mutations on <body>.
    const html = document.documentElement;
    if (hasHopeDarkClass(html) !== isDark || hasHopeLightClass(html) !== !isDark) {
      applyingInternal = true;
      try {
        html.classList.toggle("hope-ui-dark", isDark);
        html.classList.toggle("hope-ui-light", !isDark);
        html.style.colorScheme = next;
      } finally {
        applyingInternal = false;
      }
    }
    if (lastWrittenHopeMode !== null) {
      const storedHope = readHopeColorMode();
      if (storedHope && storedHope === next && storedHope !== lastWrittenHopeMode) {
        // The user clicked OpenList's native light/dark toggle — mirror it into user prefs
        // so the Appearance drawer and subsequent page loads agree with Hope UI.
        lastWrittenHopeMode = storedHope;
        if (getUserPrefs().colorMode !== storedHope) {
          updateUserPrefs({ colorMode: storedHope });
        }
      }
    }
  }
  if (next === currentTheme && document.documentElement.dataset.olTheme === next) {
    syncMetaThemeColor();
    return;
  }
  currentTheme = next;
  document.documentElement.dataset.olTheme = next;
  // Accent tints are mixed against the *current* surface, so they must be
  // recomputed whenever the theme flips — otherwise a dark page keeps the
  // light-mode highlight colour (and vice versa).
  applyAccentColor();
  syncMetaThemeColor();
  emitTheme();
}

/* -------------------------------------------------------------------------- */
/*                                  Colours                                   */
/* -------------------------------------------------------------------------- */

interface Rgb {
  r: number;
  g: number;
  b: number;
}

export function parseColor(input: string): Rgb | null {
  const value = input.trim();
  if (!value) return null;

  const hex = /^#?([\da-f]{3,8})$/i.exec(value);
  if (hex) {
    const raw = hex[1];
    if (raw.length === 3 || raw.length === 4) {
      const [r, g, b] = [raw[0], raw[1], raw[2]].map((c) => parseInt(c + c, 16));
      return { r, g, b };
    }
    if (raw.length === 6 || raw.length === 8) {
      return {
        r: parseInt(raw.slice(0, 2), 16),
        g: parseInt(raw.slice(2, 4), 16),
        b: parseInt(raw.slice(4, 6), 16),
      };
    }
    return null;
  }

  const rgb = /^rgba?\(([^)]+)\)$/i.exec(value);
  if (rgb) {
    const parts = rgb[1].split(/[,\s/]+/).filter(Boolean).map(Number);
    if (parts.length >= 3 && parts.slice(0, 3).every((n) => Number.isFinite(n))) {
      return { r: parts[0], g: parts[1], b: parts[2] };
    }
  }

  return null;
}

function toHex({ r, g, b }: Rgb): string {
  const part = (n: number): string => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0");
  return `#${part(r)}${part(g)}${part(b)}`;
}

function mix(a: Rgb, b: Rgb, weight: number): Rgb {
  return {
    r: a.r * weight + b.r * (1 - weight),
    g: a.g * weight + b.g * (1 - weight),
    b: a.b * weight + b.b * (1 - weight),
  };
}

/** Relative luminance per WCAG — used to pick a readable foreground. */
function luminance({ r, g, b }: Rgb): number {
  const channel = (v: number): number => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

export function resolveAccentColor(): string {
  const config = getSiteConfig();
  const candidates = [
    config.accentColor,
    window.OPENLIST_CONFIG?.main_color ?? "",
    "#0a84ff",
  ];
  for (const candidate of candidates) {
    if (candidate && parseColor(candidate)) return candidate;
  }
  return "#0a84ff";
}

/** Write `--ol-accent*` custom properties derived from the accent colour. */
export function applyAccentColor(): void {
  const accentRaw = resolveAccentColor();
  const accent = parseColor(accentRaw);
  const root = document.documentElement;
  if (!accent) return;

  const isDark = currentTheme === "dark";
  const surface = isDark ? { r: 24, g: 26, b: 32 } : { r: 255, g: 255, b: 255 };
  const accentSoft = mix(accent, surface, isDark ? 0.26 : 0.14);
  const accentSoftStrong = mix(accent, surface, isDark ? 0.38 : 0.22);
  const accentFg = luminance(accent) > 0.55 ? "#101114" : "#ffffff";

  root.style.setProperty("--ol-accent", toHex(accent));
  root.style.setProperty("--ol-accent-raw", accentRaw);
  root.style.setProperty("--ol-accent-soft", toHex(accentSoft));
  root.style.setProperty("--ol-accent-soft-strong", toHex(accentSoftStrong));
  root.style.setProperty("--ol-accent-fg", accentFg);
  root.style.setProperty("--ol-accent-rgb", `${Math.round(accent.r)} ${Math.round(accent.g)} ${Math.round(accent.b)}`);
}

/* -------------------------------------------------------------------------- */
/*                              meta theme-color                              */
/* -------------------------------------------------------------------------- */

/** Keep the OS status bar in lockstep with the chrome background. */
export function syncMetaThemeColor(): void {
  const styles = getComputedStyle(document.documentElement);
  const chrome = styles.getPropertyValue("--ol-chrome-bg").trim();
  const parsed = parseColor(chrome);
  const color = parsed ? toHex(parsed) : currentTheme === "dark" ? "#14161b" : "#ffffff";

  let meta = document.querySelector<HTMLMetaElement>(SELECTORS.metaThemeColor);
  if (!meta) {
    meta = document.createElement("meta");
    meta.name = "theme-color";
    document.head.appendChild(meta);
  }
  if (meta.content !== color) meta.content = color;
}

/* -------------------------------------------------------------------------- */
/*                                Colour mode                                 */
/* -------------------------------------------------------------------------- */

function writeHopeColorMode(resolved: "light" | "dark"): void {
  try {
    window.localStorage.setItem(HOPE_COLOR_MODE_KEY, resolved);
  } catch {
    // ignore
  }
}

function applyHopeDarkClass(dark: boolean): void {
  const html = document.documentElement;
  const body = document.body;
  html.classList.toggle("hope-ui-dark", dark);
  html.classList.toggle("hope-ui-light", !dark);
  body?.classList.toggle("hope-ui-dark", dark);
  body?.classList.toggle("hope-ui-light", !dark);
  html.style.colorScheme = dark ? "dark" : "light";
}

/**
 * Switch light/dark, staying in sync with Hope UI.
 *
 * Hope UI persists the choice under `hope-ui-color-mode` and reflects it with
 * the `.hope-ui-dark` class. We write both, so the native components and the
 * theme never disagree.
 */
export function setColorMode(mode: ColorModePreference): void {
  const dark = mode === "dark" || (mode === "system" && prefersDarkScheme());
  const resolved: "light" | "dark" = dark ? "dark" : "light";
  applyingInternal = true;
  lastWrittenHopeMode = resolved;
  try {
    // Hope UI only understands "light" | "dark" in hope-ui-color-mode; writing "system"
    // causes Hope UI to fall back to light mode after late hydration in a fresh PWA.
    writeHopeColorMode(resolved);
    applyHopeDarkClass(dark);
    syncTheme();
  } finally {
    applyingInternal = false;
  }
}

export function startThemeSync(): void {
  if (started) return;
  started = true;

  currentTheme = detectTheme();
  document.documentElement.dataset.olTheme = currentTheme;
  applyAccentColor();

  // Only watch `class` (for `.hope-ui-dark`) — watching `style` would re-fire
  // on every sidebar resize frame or CSS custom-property write.
  observer = new MutationObserver(() => syncTheme());
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  if (document.body) {
    observer.observe(document.body, { attributes: true, attributeFilter: ["class"] });
  }

  if (typeof window.matchMedia === "function") {
    const mql = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = (): void => {
      if (getUserPrefs().colorMode === "system") setColorMode("system");
      else syncTheme();
    };
    mql.addEventListener("change", onChange);
    mediaUnsubscribe = () => mql.removeEventListener("change", onChange);
  }

  syncMetaThemeColor();
  window.requestAnimationFrame(() => syncMetaThemeColor());
}

export function stopThemeSync(): void {
  observer?.disconnect();
  observer = null;
  mediaUnsubscribe?.();
  mediaUnsubscribe = null;
  started = false;
  applyingInternal = false;
  lastWrittenHopeMode = null;
  listeners.clear();
}
