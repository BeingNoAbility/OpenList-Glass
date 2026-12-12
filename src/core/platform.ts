import { boolStr, listen } from "./dom-root";
import type { ResolvedPlatform } from "../types/config";

const MOBILE_MEDIA = "(max-width: 768px)";
const STANDALONE_MEDIA = "(display-mode: standalone)";
const TOUCH_MEDIA = "(hover: none) and (pointer: coarse)";

interface UserAgentDataLike {
  platform?: string;
  mobile?: boolean;
}

function uaData(): UserAgentDataLike | undefined {
  const nav = navigator as Navigator & { userAgentData?: UserAgentDataLike };
  return nav.userAgentData;
}

/**
 * Detect the host OS family.
 *
 * iPadOS 13+ masquerades as macOS in the UA string, so a Macintosh UA with
 * `maxTouchPoints > 1` must be treated as an Apple tablet.
 */
export function detectOsPlatform(): ResolvedPlatform {
  const ua = navigator.userAgent || "";
  const platformHint = (uaData()?.platform || "").toLowerCase();
  const touchPoints = navigator.maxTouchPoints ?? 0;
  const isMacLike = /macintosh|mac os x|macos/i.test(ua) || platformHint.includes("mac");

  if (/iphone|ipod|ipad/i.test(ua) || platformHint === "ios") return "apple";
  if (isMacLike && touchPoints > 1) return "apple";
  if (isMacLike) return "apple";
  if (/android/i.test(ua) || platformHint === "android") return "material";
  if (/cros/i.test(ua) || platformHint === "chrome os" || platformHint === "chromeos") return "material";
  return "fluent";
}

export function isStandalonePwa(): boolean {
  if (typeof window.matchMedia === "function" && window.matchMedia(STANDALONE_MEDIA).matches) return true;
  const nav = navigator as Navigator & { standalone?: boolean };
  if (nav.standalone === true) return true;
  return false;
}

export function isMobileViewport(): boolean {
  return typeof window.matchMedia === "function" && window.matchMedia(MOBILE_MEDIA).matches;
}

export function isTouchDevice(): boolean {
  if (typeof window.matchMedia === "function" && window.matchMedia(TOUCH_MEDIA).matches) return true;
  return (navigator.maxTouchPoints ?? 0) > 0 && !isDesktopPointer();
}

function isDesktopPointer(): boolean {
  return typeof window.matchMedia === "function" && window.matchMedia("(pointer: fine)").matches;
}

export function prefersDarkScheme(): boolean {
  return typeof window.matchMedia === "function" && window.matchMedia("(prefers-color-scheme: dark)").matches;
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
