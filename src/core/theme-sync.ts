import { emitSet, fireClick, focusQuiet, lsDel, lsGet, lsSet } from "./dom-root";
import type { ColorModePreference } from "../types/config";
import { getBridge } from "./bridge";
import { getSiteConfig, getUserPrefs, HOPE_AUTO_SYNC_KEY, HOPE_COLOR_MODE_KEY, updateUserPrefs } from "./config";
import * as SELECTORS from "./selectors";
import { query, queryAll } from "./selectors";
import { prefersDarkScheme, watchMedia } from "./platform";

const ACCENT_PROPS = [
  "--ol-accent",
  "--ol-accent-hover",
  "--ol-accent-solid",
  "--ol-accent-solid-hover",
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
let hopeSyncCleanupTimer = 0;
let hopeSyncCleanupRaf = 0;
let lastWrittenHopeMode: "light" | "dark" | null = null;
/** Tracks Hope UI's internal SolidJS `colorMode()` signal value once observed. */
let hopeSignalMode: "light" | "dark" | null = null;
/** Set when a theme change could not yet reach Hope UI (e.g. early boot or `/@login`/`/@manage`). */
let hopeSyncPending = false;

export function setSystemBootGuard(active: boolean): void {
  bootingSystemMode = active;
}

function hasHopeClass(node: Element | null, dark: boolean): boolean {
  return Boolean(node?.classList.contains(dark ? "hope-ui-dark" : "hope-ui-light"));
}

function detectBodyHopeMode(): "light" | "dark" | null {
  const b = document.body;
  return hasHopeClass(b, true) ? "dark" : hasHopeClass(b, false) ? "light" : null;
}

export function detectTheme(): "light" | "dark" {
  return detectBodyHopeMode() ?? (hasHopeClass(document.documentElement, true) ? "dark" : "light");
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

/** True only when real OpenList Hope UI (Stitches) is mounted in this document. */
function isHopeRuntimePresent(): boolean {
  const b = document.body;
  if (!b || typeof getComputedStyle !== "function") return false;
  if (query(SELECTORS.mediaColorModeToggle)) return true;
  if (!detectBodyHopeMode()) return false;
  try {
    return getComputedStyle(b).getPropertyValue("--hope-colors-neutral1").trim() !== "";
  } catch {
    return false;
  }
}

function setHopeClasses(node: Element | null, dark: boolean): void {
  if (!node) return;
  node.classList.toggle("hope-ui-dark", dark);
  node.classList.toggle("hope-ui-light", !dark);
}

function driveDrawerColorToggle(drawer: HTMLElement, target: "light" | "dark"): boolean {
  const svgs = drawer.querySelectorAll("svg");
  return Boolean(svgs.length && driveToggleToTarget(svgs[svgs.length - 1], target));
}

function driveToggleToTarget(trigger: Element, target: "light" | "dark"): boolean {
  const prevLs = lsGet(HOPE_COLOR_MODE_KEY);
  lsDel(HOPE_COLOR_MODE_KEY);
  fireClick(trigger);
  let written = readHopeColorMode();
  if (!written) {
    if (prevLs !== null) lsSet(HOPE_COLOR_MODE_KEY, prevLs);
    return false;
  }
  if (written !== target) {
    // Hope's signal was already at `target` and our first click flipped away; flip back immediately.
    fireClick(trigger);
    written = readHopeColorMode();
  }
  if (written !== target) return false;
  hopeSignalMode = target;
  return true;
}

const hopeDrawer = (): HTMLElement | null => query<HTMLElement>(SELECTORS.hopeDrawerContent);

function cancelHopeSyncCleanup(): void {
  window.clearTimeout(hopeSyncCleanupTimer);
  hopeSyncCleanupTimer = 0;
  if (hopeSyncCleanupRaf) {
    window.cancelAnimationFrame?.(hopeSyncCleanupRaf);
    hopeSyncCleanupRaf = 0;
  }
}

function onDoubleRaf(cb: () => void): boolean {
  const raf = window.requestAnimationFrame as typeof window.requestAnimationFrame | undefined;
  if (!raf) return false;
  hopeSyncCleanupRaf = raf(() => {
    hopeSyncCleanupRaf = raf(() => {
      hopeSyncCleanupRaf = 0;
      cb();
    });
  });
  return true;
}

function flushExitingHopeDrawer(): void {
  for (const n of queryAll<HTMLElement>(`${SELECTORS.hopeDrawerOverlay}, ${SELECTORS.hopeDrawerContainer}`)) {
    if (n.isConnected !== false && n.className.includes("-exit-")) n.dispatchEvent(new Event("transitionend"));
  }
}

function scheduleHopeSyncCleanup(): void {
  cancelHopeSyncCleanup();
  const ds = document.documentElement.dataset;
  if (!hopeDrawer()) {
    delete ds.olHopeSync;
    return;
  }
  let left = 8;
  const poll = (): void => {
    flushExitingHopeDrawer();
    if (!hopeDrawer() || --left <= 0) {
      delete ds.olHopeSync;
      hopeSyncCleanupTimer = 0;
    } else {
      hopeSyncCleanupTimer = window.setTimeout(poll, 32);
    }
  };
  if (!onDoubleRaf(() => ds.olHopeSync === "true" && poll())) {
    hopeSyncCleanupTimer = window.setTimeout(poll, 48);
  }
}

function closeHopeDrawerSync(target: Element, needsMouseDown = false): void {
  const raf = window.requestAnimationFrame as typeof window.requestAnimationFrame | undefined;
  const q: FrameRequestCallback[] = [];
  let patched = false;
  if (raf) {
    const hook: typeof window.requestAnimationFrame = (cb) => q.push(cb);
    try {
      window.requestAnimationFrame = hook;
      patched = window.requestAnimationFrame === hook;
    } catch {
      /* ignore */
    }
  }
  const drain = (): void => emitSet(q.splice(0), performance.now());
  try {
    if (needsMouseDown) fireClick(target, "mousedown");
    fireClick(target);
    flushExitingHopeDrawer();
    if (patched && hopeDrawer()) {
      drain();
      window.requestAnimationFrame = raf!;
      patched = false;
      drain();
      flushExitingHopeDrawer();
    }
  } finally {
    if (patched) window.requestAnimationFrame = raf!;
    for (const cb of q.splice(0)) raf!.call(window, cb);
  }
}

/**
 * Keep Hope UI's internal SolidJS `colorMode()` signal in sync during live light/dark
 * switches so `/@media/*` inline styles, Monaco editor themes, and native `SwitchColorMode`
 * controls never desync or require double clicks.
 */
function syncHopeRuntimeSignal(target: "light" | "dark"): boolean {
  if (!isHopeRuntimePresent()) return false;
  if (hopeSignalMode === target && !hopeSyncPending) return true;

  // 1. Fast path: MediaSidebar's mounted toggle button (works even when <aside> is CSS-hidden, zero flicker).
  const mediaToggle = query<Element>(SELECTORS.mediaColorModeToggle);
  if (mediaToggle && driveToggleToTarget(mediaToggle, target)) return true;

  const ds = document.documentElement.dataset;

  // 2. If Hope UI's LocalSettings drawer is already open (or mid-exit during rapid toggling), drive its SwitchColorMode SVG directly.
  const openDrawer = hopeDrawer();
  if (openDrawer) {
    const isLocalSettings =
      ds.olHopeSync === "true" ||
      Boolean(openDrawer.querySelector("#open_item_on_checkbox, #show_folder_in_image_view, #position_of_header_navbar"));
    if (!isLocalSettings) return false;
    const ok = driveDrawerColorToggle(openDrawer, target);
    if (ds.olHopeSync === "true") scheduleHopeSyncCleanup();
    return ok;
  }

  const route = ds.olRoute;
  if (route === "manage" || route === "login") return false;

  const prevFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const openMediaBtn = route === "media" ? query<Element>(SELECTORS.mediaSidebarToggle) : null;
  if (route === "media" && !openMediaBtn) return false;

  // 3 & 4. Mobile `/@media/*` collapsed MediaSidebar OR fallback LocalSettings drawer:
  //        open transiently without paint/animation, toggle SwitchColorMode, and close synchronously.
  let ok = false;
  ds.olHopeSync = "true";
  try {
    if (openMediaBtn) {
      fireClick(openMediaBtn);
      const toggle = query<Element>(SELECTORS.mediaColorModeToggle);
      if (toggle) ok = driveToggleToTarget(toggle, target);
      const closeMediaBtn = query<Element>(SELECTORS.mediaSidebarCollapse);
      if (closeMediaBtn) fireClick(closeMediaBtn);
    } else {
      getBridge().openLocalSettings();
      const drawer = hopeDrawer();
      if (drawer) {
        ok = driveDrawerColorToggle(drawer, target);
        const closeBtn = query<Element>(SELECTORS.hopeCloseButton, drawer);
        const closeTarget = closeBtn ?? query<Element>(SELECTORS.hopeDrawerContainer);
        if (closeTarget) closeHopeDrawerSync(closeTarget, !closeBtn);
      }
    }
  } finally {
    if (prevFocus?.isConnected) focusQuiet(prevFocus);
    scheduleHopeSyncCleanup();
  }
  return ok;
}

/** Flush any deferred Hope UI runtime signal sync once entering a route/DOM with a reachable toggle. */
export function reconcileHopeThemeSignal(): void {
  if (!started || !hopeSyncPending || applyingInternal) return;
  applyingInternal = true;
  try {
    if (syncHopeRuntimeSignal(currentTheme)) {
      hopeSyncPending = false;
    }
  } finally {
    observer?.takeRecords();
    applyingInternal = false;
  }
}

function syncTheme(): void {
  if (!applyingInternal) {
    const bodyMode = detectBodyHopeMode();
    if (bodyMode) hopeSignalMode = bodyMode;
  }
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
    if (hasHopeClass(html, true) !== isDark || hasHopeClass(html, false) !== !isDark) {
      applyingInternal = true;
      try {
        setHopeClasses(html, isDark);
        html.style.colorScheme = next;
      } finally {
        observer?.takeRecords();
        applyingInternal = false;
      }
    }
    if (lastWrittenHopeMode !== null && !bootingSystemMode) {
      const storedHope = readHopeColorMode();
      if (storedHope && storedHope === next && storedHope !== lastWrittenHopeMode) {
        lastWrittenHopeMode = storedHope;
        hopeSignalMode = storedHope;
        hopeSyncPending = false;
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
  emitSet(listeners, currentTheme);
}

interface Rgb {
  r: number;
  g: number;
  b: number;
}

const rgb = (r: number, g: number, b: number): Rgb => ({ r, g, b });
const WHITE = rgb(255, 255, 255);
const BLACK = rgb(0, 0, 0);

const clamp255 = (n: number): number => Math.max(0, Math.min(255, Math.round(n)));
const clampRgb = (r: number, g: number, b: number): Rgb => rgb(clamp255(r), clamp255(g), clamp255(b));

export function parseColor(input: string): Rgb | null {
  const value = input.trim();
  if (!value) return null;

  const hex = /^#?([\da-f]{3,8})$/i.exec(value);
  if (hex) {
    const raw = hex[1];
    const len = raw.length;
    if (len === 3 || len === 4) {
      const [r, g, b] = [0, 1, 2].map((i) => parseInt(raw[i] + raw[i], 16));
      return rgb(r, g, b);
    }
    if (len === 6 || len === 8) {
      const [r, g, b] = [0, 2, 4].map((i) => parseInt(raw.slice(i, i + 2), 16));
      return rgb(r, g, b);
    }
    return null;
  }

  const rgbMatch = /^rgba?\(([^)]+)\)$/i.exec(value);
  if (rgbMatch) {
    const rawParts = rgbMatch[1].trim().split(/[,\s/]+/).filter(Boolean);
    if (rawParts.length === 3 || rawParts.length === 4) {
      const nums = rawParts.map(Number);
      if (nums.every(Number.isFinite)) return clampRgb(nums[0], nums[1], nums[2]);
    }
  }

  const cm = /^color-mix\(\s*in\s+srgb\s*,\s*(.+?)\s+(\d+(?:\.\d+)?)%\s*,\s*(.+)\)$/i.exec(value);
  if (cm) {
    const a = parseColor(cm[1]);
    const b = parseColor(cm[3]);
    if (a && b) {
      const m = mix(a, b, Math.max(0, Math.min(1, Number(cm[2]) / 100)));
      return clampRgb(m.r, m.g, m.b);
    }
  }

  return null;
}

function toHex({ r, g, b }: Rgb): string {
  const part = (n: number): string => clamp255(n).toString(16).padStart(2, "0");
  return `#${part(r)}${part(g)}${part(b)}`;
}

function mix(a: Rgb, b: Rgb, w: number): Rgb {
  return rgb(a.r * w + b.r * (1 - w), a.g * w + b.g * (1 - w), a.b * w + b.b * (1 - w));
}

function luminance({ r, g, b }: Rgb): number {
  const ch = (v: number): number => {
    const c = clamp255(v) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b);
}

export function resolveAccentColor(): string {
  return [getSiteConfig().accentColor, window.OPENLIST_CONFIG?.main_color ?? ""].find((c) => c && parseColor(c)) || "#0a84ff";
}

export function contrastRatio(a: Rgb, b: Rgb): number {
  const l1 = luminance(a);
  const l2 = luminance(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

export function applyAccentColor(): void {
  const accent = parseColor(resolveAccentColor());
  if (!accent) return;

  const hex = toHex(accent);
  const isDark = currentTheme === "dark";
  const surface = isDark ? rgb(19, 22, 30) : WHITE;
  const soft = mix(accent, surface, isDark ? 0.16 : 0.12);
  const softStrong = mix(accent, surface, isDark ? 0.24 : 0.19);
  const bgs: Rgb[] = [
    surface,
    isDark ? rgb(12, 14, 20) : rgb(243, 245, 249),
    isDark ? rgb(24, 21, 18) : rgb(250, 246, 238),
    mix(accent, isDark ? rgb(21, 24, 33) : WHITE, 0.14),
    soft,
    softStrong,
  ];
  const target = isDark ? WHITE : rgb(8, 12, 20);
  let textTone = accent;
  for (let i = 0; i < 16; i++) {
    if (bgs.every((bg) => contrastRatio(textTone, bg) >= 4.65)) break;
    textTone = mix(textTone, target, 0.76);
  }

  const accentLum = luminance(accent);
  const darkHover = (accentLum <= 0.179 && accentLum > 0.035) || accentLum > 0.45;
  const hover = mix(accent, darkHover ? BLACK : WHITE, 0.86);

  // Solid primary buttons / Material 3 FAB / active filled controls:
  // For dark and medium-bright accents (incl. #1890ff & #0a84ff), use crisp white foreground
  // paired with an accessible deepened accent fill (>= 4.65:1 WCAG AA). Only switch to dark
  // foreground on genuinely light/pastel accents (luminance > 0.42, e.g. yellow/lime/pastel).
  let solidFill = accent;
  let accentFg = "#ffffff";
  if (accentLum > 0.42) {
    accentFg = "#000000";
  } else {
    for (let i = 0; i < 24 && contrastRatio(solidFill, WHITE) < 4.65; i++) {
      solidFill = mix(solidFill, BLACK, 0.9);
    }
  }
  const solidLum = luminance(solidFill);
  const solidHover =
    accentFg === "#000000"
      ? mix(solidFill, BLACK, 0.9)
      : solidLum > 0.035
        ? mix(solidFill, BLACK, 0.88)
        : mix(solidFill, WHITE, 0.86);

  const style = document.documentElement.style;
  const vals = [
    hex,
    toHex(hover),
    toHex(solidFill),
    toHex(solidHover),
    hex,
    toHex(soft),
    toHex(softStrong),
    accentFg,
    toHex(textTone),
    `${clamp255(accent.r)} ${clamp255(accent.g)} ${clamp255(accent.b)}`,
  ];
  ACCENT_PROPS.forEach((k, i) => style.setProperty(k, vals[i]));
}

export function clearThemeInlineStyles(): void {
  const style = document.documentElement.style;
  for (const prop of ACCENT_PROPS) style.removeProperty(prop);
  style.removeProperty("color-scheme");
  delete document.documentElement.dataset.olHopeSync;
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
    const synced = syncHopeRuntimeSignal(resolved);
    hopeSyncPending = !synced && isHopeRuntimePresent();
    lsSet(HOPE_COLOR_MODE_KEY, resolved);
    if (mode === "system") lsSet(HOPE_AUTO_SYNC_KEY, resolved);
    else lsDel(HOPE_AUTO_SYNC_KEY);
    const html = document.documentElement;
    setHopeClasses(html, dark);
    setHopeClasses(document.body, dark);
    html.style.colorScheme = resolved;
    syncTheme();
  } finally {
    observer?.takeRecords();
    applyingInternal = false;
  }
}

export function startThemeSync(): void {
  if (started) return;
  started = true;

  hopeSignalMode = detectBodyHopeMode();
  currentTheme = detectTheme();
  document.documentElement.dataset.olTheme = currentTheme;
  applyAccentColor();

  observer = new MutationObserver(syncTheme);
  const obsOpts = { attributes: true, attributeFilter: ["class"] };
  observer.observe(document.documentElement, obsOpts);
  if (document.body) observer.observe(document.body, obsOpts);

  mediaUnsubscribe = watchMedia("(prefers-color-scheme: dark)", () => {
    if (getUserPrefs().colorMode === "system") setColorMode("system");
    else syncTheme();
  });

  syncMetaThemeColor();
  themeRaf = window.requestAnimationFrame(() => {
    themeRaf = 0;
    if (started) syncMetaThemeColor();
  });
}

export function stopThemeSync(): void {
  window.cancelAnimationFrame?.(themeRaf);
  themeRaf = 0;
  cancelHopeSyncCleanup();
  const ds = document.documentElement.dataset;
  const wasSyncing = ds.olHopeSync === "true";
  delete ds.olHopeSync;
  if (wasSyncing && hopeDrawer()) {
    flushExitingHopeDrawer();
    if (hopeDrawer()) onDoubleRaf(flushExitingHopeDrawer);
  }
  observer?.disconnect();
  observer = null;
  mediaUnsubscribe?.();
  mediaUnsubscribe = null;
  started = applyingInternal = bootingSystemMode = hopeSyncPending = false;
  lastWrittenHopeMode = hopeSignalMode = null;
  listeners.clear();
}
