import { listen, lsDel, lsGet, lsSet } from "./dom-root";
import type { ColorModePreference } from "../types/config";
import { getSiteConfig, getUserPrefs, HOPE_AUTO_SYNC_KEY, updateUserPrefs } from "./config";
import { query, SELECTORS } from "./selectors";
import { prefersDarkScheme } from "./platform";

const HOPE_COLOR_MODE_KEY = "hope-ui-color-mode";
const ACCENT_PROPS = [
  "--ol-accent",
  "--ol-accent-hover",
  "--ol-accent-raw",
  "--ol-accent-soft",
  "--ol-accent-soft-strong",
  "--ol-accent-fg",
  "--ol-accent-text",
  "--ol-accent-rgb",
] as const;

type ThemeListener = (theme: "light" | "dark") => void;

const listeners = new Set<ThemeListener>();

let currentTheme: "light" | "dark" = "light";
let observer: MutationObserver | null = null;
let mediaUnsubscribe: (() => void) | null = null;
let started = false;
let applyingInternal = false;
let bootingSystemMode = false;
let createdThemeMeta: HTMLMetaElement | null = null;
let originalThemeMetaContent: string | null = null;
let themeRaf = 0;
let lastWrittenHopeMode: "light" | "dark" | null = null;

export function setSystemBootGuard(active: boolean): void {
  bootingSystemMode = active;
}

function hasHopeDarkClass(node: Element | null): boolean {
  return !!node && node.classList.contains("hope-ui-dark");
}

function hasHopeLightClass(node: Element | null): boolean {
  return !!node && node.classList.contains("hope-ui-light");
}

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

function readHopeColorMode(): "light" | "dark" | null {
  const raw = lsGet(HOPE_COLOR_MODE_KEY);
  return raw === "light" || raw === "dark" ? raw : null;
}

function syncTheme(): void {
  if (!applyingInternal && bootingSystemMode && getUserPrefs().colorMode === "system") {
    const expected: "light" | "dark" = prefersDarkScheme() ? "dark" : "light";
    if (detectTheme() !== expected) {
      setColorMode("system");
      return;
    }
  }
  const next = detectTheme();
  const isDark = next === "dark";
  if (!applyingInternal) {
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
    if (lastWrittenHopeMode !== null && !bootingSystemMode) {
      const storedHope = readHopeColorMode();
      if (storedHope && storedHope === next && storedHope !== lastWrittenHopeMode) {
        lastWrittenHopeMode = storedHope;
        lsDel(HOPE_AUTO_SYNC_KEY);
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
  applyAccentColor();
  syncMetaThemeColor();
  for (const listener of listeners) {
    try {
      listener(currentTheme);
    } catch {
      /* ignore */
    }
  }
}

interface Rgb {
  r: number;
  g: number;
  b: number;
}

const clamp255 = (n: number): number => Math.max(0, Math.min(255, Math.round(n)));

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
    const rawParts = rgb[1].trim().split(/[,\s/]+/).filter(Boolean);
    if (rawParts.length === 3 || rawParts.length === 4) {
      const nums = rawParts.map(Number);
      if (nums.every((n) => Number.isFinite(n))) {
        return { r: clamp255(nums[0]), g: clamp255(nums[1]), b: clamp255(nums[2]) };
      }
    }
  }

  const cm = /^color-mix\(\s*in\s+srgb\s*,\s*(.+?)\s+(\d+(?:\.\d+)?)%\s*,\s*(.+)\)$/i.exec(value);
  if (cm) {
    const a = parseColor(cm[1]);
    const b = parseColor(cm[3]);
    if (a && b) {
      const m = mix(a, b, Math.max(0, Math.min(1, Number(cm[2]) / 100)));
      return { r: clamp255(m.r), g: clamp255(m.g), b: clamp255(m.b) };
    }
  }

  return null;
}

function toHex({ r, g, b }: Rgb): string {
  const part = (n: number): string => clamp255(n).toString(16).padStart(2, "0");
  return `#${part(r)}${part(g)}${part(b)}`;
}

function mix(a: Rgb, b: Rgb, w: number): Rgb {
  return { r: a.r * w + b.r * (1 - w), g: a.g * w + b.g * (1 - w), b: a.b * w + b.b * (1 - w) };
}

function luminance({ r, g, b }: Rgb): number {
  const ch = (v: number): number => {
    const c = clamp255(v) / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b);
}

export function resolveAccentColor(): string {
  const config = getSiteConfig();
  for (const candidate of [config.accentColor, window.OPENLIST_CONFIG?.main_color ?? "", "#0a84ff"]) {
    if (candidate && parseColor(candidate)) return candidate;
  }
  return "#0a84ff";
}

function contrastRatio(a: Rgb, b: Rgb): number {
  const l1 = luminance(a);
  const l2 = luminance(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

export function applyAccentColor(): void {
  const accent = parseColor(resolveAccentColor());
  if (!accent) return;

  const hex = toHex(accent);
  const isDark = currentTheme === "dark";
  const surface = isDark ? { r: 19, g: 22, b: 30 } : { r: 255, g: 255, b: 255 };
  const soft = mix(accent, surface, isDark ? 0.16 : 0.12);
  const softStrong = mix(accent, surface, isDark ? 0.24 : 0.19);
  const bgs: Rgb[] = [
    surface,
    isDark ? { r: 12, g: 14, b: 20 } : { r: 243, g: 245, b: 249 },
    isDark ? { r: 24, g: 21, b: 18 } : { r: 250, g: 246, b: 238 },
    mix(accent, isDark ? { r: 21, g: 24, b: 33 } : { r: 255, g: 255, b: 255 }, 0.14),
    soft,
    softStrong,
  ];
  const target = isDark ? { r: 255, g: 255, b: 255 } : { r: 8, g: 12, b: 20 };
  let textTone = accent;
  for (let i = 0; i < 16; i++) {
    if (bgs.every((bg) => contrastRatio(textTone, bg) >= 4.65)) break;
    textTone = mix(textTone, target, 0.76);
  }
  const accentLum = luminance(accent);
  const darkHover = (accentLum <= 0.179 && accentLum > 0.035) || accentLum > 0.45;
  const hover = mix(accent, darkHover ? { r: 0, g: 0, b: 0 } : { r: 255, g: 255, b: 255 }, 0.86);
  const style = document.documentElement.style;
  const pairs: ReadonlyArray<readonly [string, string]> = [
    ["--ol-accent", hex],
    ["--ol-accent-hover", toHex(hover)],
    ["--ol-accent-raw", hex],
    ["--ol-accent-soft", toHex(soft)],
    ["--ol-accent-soft-strong", toHex(softStrong)],
    ["--ol-accent-fg", luminance(accent) > 0.179 ? "#000000" : "#ffffff"],
    ["--ol-accent-text", toHex(textTone)],
    ["--ol-accent-rgb", `${clamp255(accent.r)} ${clamp255(accent.g)} ${clamp255(accent.b)}`],
  ];
  for (const [k, v] of pairs) style.setProperty(k, v);
}

export function clearThemeInlineStyles(): void {
  const style = document.documentElement.style;
  for (const prop of ACCENT_PROPS) style.removeProperty(prop);
  style.removeProperty("color-scheme");
  if (createdThemeMeta) {
    createdThemeMeta.remove();
    createdThemeMeta = null;
  } else if (originalThemeMetaContent !== null) {
    const existing = query<HTMLMetaElement>(SELECTORS.metaThemeColor);
    if (existing) existing.content = originalThemeMetaContent;
  }
  originalThemeMetaContent = null;
}

export function syncMetaThemeColor(): void {
  const chrome = getComputedStyle(document.documentElement).getPropertyValue("--ol-chrome-bg").trim();
  const parsed = parseColor(chrome);
  const color = parsed ? toHex(parsed) : currentTheme === "dark" ? "#14161b" : "#ffffff";

  let meta = query<HTMLMetaElement>(SELECTORS.metaThemeColor);
  if (!meta) {
    meta = document.createElement("meta");
    meta.name = "theme-color";
    document.head.appendChild(meta);
    createdThemeMeta = meta;
  } else if (!createdThemeMeta && originalThemeMetaContent === null) {
    originalThemeMetaContent = meta.getAttribute("content") ?? "";
  }
  if (meta.content !== color) meta.content = color;
}

export function setColorMode(mode: ColorModePreference): void {
  const dark = mode === "dark" || (mode === "system" && prefersDarkScheme());
  const resolved: "light" | "dark" = dark ? "dark" : "light";
  applyingInternal = true;
  lastWrittenHopeMode = resolved;
  try {
    lsSet(HOPE_COLOR_MODE_KEY, resolved);
    if (mode === "system") lsSet(HOPE_AUTO_SYNC_KEY, resolved);
    else lsDel(HOPE_AUTO_SYNC_KEY);
    const html = document.documentElement;
    const body = document.body;
    html.classList.toggle("hope-ui-dark", dark);
    html.classList.toggle("hope-ui-light", !dark);
    body?.classList.toggle("hope-ui-dark", dark);
    body?.classList.toggle("hope-ui-light", !dark);
    html.style.colorScheme = resolved;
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

  observer = new MutationObserver(syncTheme);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  if (document.body) observer.observe(document.body, { attributes: true, attributeFilter: ["class"] });

  if (typeof window.matchMedia === "function") {
    const mql = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = (): void => {
      if (getUserPrefs().colorMode === "system") setColorMode("system");
      else syncTheme();
    };
    mediaUnsubscribe = listen(mql, "change", onChange);
  }

  syncMetaThemeColor();
  themeRaf = window.requestAnimationFrame(() => {
    themeRaf = 0;
    if (started) syncMetaThemeColor();
  });
}

export function stopThemeSync(): void {
  if (themeRaf) {
    window.cancelAnimationFrame(themeRaf);
    themeRaf = 0;
  }
  observer?.disconnect();
  observer = null;
  mediaUnsubscribe?.();
  mediaUnsubscribe = null;
  started = false;
  applyingInternal = false;
  bootingSystemMode = false;
  lastWrittenHopeMode = null;
  listeners.clear();
}
