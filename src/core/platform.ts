import { boolStr, listen } from "./dom-root";
import type { ResolvedPlatform } from "../types/config";

const MOBILE_MEDIA = "(max-width: 768px)";
const STANDALONE_MEDIA = "(display-mode: standalone)";
const TOUCH_MEDIA = "(hover: none) and (pointer: coarse)";

interface UserAgentDataLike {
  platform?: string;
  mobile?: boolean;
}

/**
 * Detect the host OS family.
 *
 * iPadOS 13+ masquerades as macOS in the UA string, so a Macintosh UA with
 * `maxTouchPoints > 1` must be treated as an Apple tablet.
 */
export function detectOsPlatform(): ResolvedPlatform {
  const ua = navigator.userAgent || "";
  const hint = (navigator as Navigator & { userAgentData?: UserAgentDataLike }).userAgentData?.platform || "";
  if (/iphone|ipod|ipad|macintosh|mac os x|macos/i.test(ua) || /mac|\bios\b/i.test(hint)) return "apple";
  if (/android|cros/i.test(ua) || /android|chrome ?os/i.test(hint)) return "material";
  if (!/win|linux/i.test(ua + hint) && /mac|iphone|ipad|ipod/i.test(navigator.platform || "")) return "apple";
  return "fluent";
}

const matches = (query: string): boolean =>
  typeof window.matchMedia === "function" && window.matchMedia(query).matches;

export function isStandalonePwa(): boolean {
  return matches(STANDALONE_MEDIA) || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

export function isMobileViewport(): boolean {
  return matches(MOBILE_MEDIA);
}

export function isTouchDevice(): boolean {
  return matches(TOUCH_MEDIA) || ((navigator.maxTouchPoints ?? 0) > 0 && !matches("(pointer: fine)"));
}

export function prefersDarkScheme(): boolean {
  return matches("(prefers-color-scheme: dark)");
}

/** Resolve the effective platform from the user preference + OS detection. */
export function resolvePlatform(preset: "auto" | ResolvedPlatform): ResolvedPlatform {
  return preset === "auto" ? detectOsPlatform() : preset;
}

/** Mirror platform/density/standalone/touch state onto `<html>` data attributes. */
export function applyPlatformAttributes(platform: ResolvedPlatform, density: "comfortable" | "compact"): void {
  const root = document.documentElement;
  root.dataset.olPlatform = platform;
  root.dataset.olDensity = density;
  root.dataset.olStandalone = boolStr(isStandalonePwa());
  root.dataset.olTouch = boolStr(isTouchDevice());
}

export function watchMedia(query: string, cb: (matches: boolean) => void): () => void {
  if (typeof window.matchMedia !== "function") return () => undefined;
  const mql = window.matchMedia(query);
  const handler = (event: MediaQueryListEvent): void => cb(event.matches);
  return listen(mql, "change", handler as EventListener);
}

export function isLocalOrSecure(): boolean {
  return window.isSecureContext || location.hostname === "localhost" || location.hostname === "127.0.0.1";
}
