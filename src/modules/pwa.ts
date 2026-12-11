import { getSiteConfig } from "../core/config";
import { el } from "../core/dom-root";
import { isStandalonePwa } from "../core/platform";
import { getBridge } from "../core/bridge";
import { t } from "../core/i18n";
import { metaByName, SELECTORS } from "../core/selectors";
import { syncMetaThemeColor } from "../core/theme-sync";
import type { ModuleLifecycle } from "../types/config";
import { createDisposer } from "./ui-kit";

export interface ManifestAudit {
  ok: boolean;
  secure: boolean;
  display: string | null;
  hasSvgIcon: boolean;
  has192: boolean;
  has512: boolean;
  problems: string[];
  manifestUrl: string | null;
}

export interface InstallState {
  canInstall: boolean;
  standalone: boolean;
  ios: boolean;
  iosOtherBrowser: boolean;
  installed: boolean;
}

type InstallListener = (state: InstallState) => void;

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const installListeners = new Set<InstallListener>();

let deferredPrompt: BeforeInstallPromptEvent | null = null;
let installState: InstallState = {
  canInstall: false,
  standalone: false,
  ios: false,
  iosOtherBrowser: false,
  installed: false,
};
let manifestAudit: ManifestAudit | null = null;

function isIosDevice(): boolean {
  const ua = navigator.userAgent;
  return /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
}

function isIosSafari(): boolean {
  if (!isIosDevice()) return false;
  // Chrome/Firefox/Edge on iOS cannot install PWAs — only Safari can.
  return !/CriOS|FxiOS|EdgiOS|OPiOS|mercury/i.test(navigator.userAgent);
}

function isIosOtherBrowser(): boolean {
  return isIosDevice() && !isIosSafari();
}

function computeState(): InstallState {
  return {
    canInstall: deferredPrompt !== null,
    standalone: isStandalonePwa(),
    ios: isIosSafari(),
    iosOtherBrowser: isIosOtherBrowser(),
    installed: isStandalonePwa() || installState.installed,
  };
}

function publishState(): void {
  installState = computeState();
  document.documentElement.dataset.olCanInstall = installState.canInstall ? "true" : "false";
  for (const listener of installListeners) {
    try {
      listener(installState);
    } catch (err) {
      console.warn("[ol-pwa] install listener failed", err);
    }
  }
}

export function getInstallState(): InstallState {
  return installState;
}

export function onInstallStateChange(listener: InstallListener): () => void {
  installListeners.add(listener);
  return () => installListeners.delete(listener);
}

export async function promptInstall(): Promise<"accepted" | "dismissed" | "unavailable"> {
  if (!deferredPrompt) return "unavailable";
  const prompt = deferredPrompt;
  deferredPrompt = null;
  try {
    await prompt.prompt();
    const choice = await prompt.userChoice;
    publishState();
    return choice.outcome;
  } catch (err) {
    console.warn("[ol-pwa] install prompt failed", err);
    publishState();
    return "unavailable";
  }
}

export function getManifestAudit(): ManifestAudit | null {
  return manifestAudit;
}

/* -------------------------------------------------------------------------- */
/*                              meta tag patches                              */
/* -------------------------------------------------------------------------- */

function ensureViewportFit(): void {
  let meta = document.querySelector<HTMLMetaElement>(SELECTORS.metaViewport);
  if (!meta) {
    meta = document.createElement("meta");
    meta.name = "viewport";
    meta.content = "width=device-width, initial-scale=1, viewport-fit=cover";
    document.head.appendChild(meta);
    return;
  }
  if (!/viewport-fit\s*=\s*cover/i.test(meta.content)) {
    meta.content = `${meta.content.replace(/\s*,\s*$/, "")}, viewport-fit=cover`;
  }
}

function ensureMeta(name: string, content: string): void {
  const existing = document.querySelector<HTMLMetaElement>(metaByName(name));
  if (existing) {
    if (existing.content !== content) existing.content = content;
    return;
  }
  const meta = el("meta", { name, content });
  document.head.appendChild(meta);
}

function ensureAppleTouchIcon(): void {
  if (document.querySelector(SELECTORS.linkAppleTouchIcon)) return;
  const shortcutHref = document.querySelector<HTMLLinkElement>(SELECTORS.linkShortcutIcon)?.href;
  // iOS does not accept SVG for apple-touch-icon; only reuse raster icons.
  const isRaster = shortcutHref && !/\.svg(\?|#|$)/i.test(shortcutHref);
  const href = isRaster ? shortcutHref : "https://res.oplist.org/logo/logo.png";
  document.head.appendChild(el("link", { rel: "apple-touch-icon", href }));
}

/* -------------------------------------------------------------------------- */
/*                             manifest health check                          */
/* -------------------------------------------------------------------------- */

export async function auditManifest(): Promise<ManifestAudit> {
  const link = document.querySelector<HTMLLinkElement>(SELECTORS.linkManifest);
  const secure = window.isSecureContext || location.hostname === "localhost" || location.hostname === "127.0.0.1";
  const result: ManifestAudit = {
    ok: false,
    secure,
    display: null,
    hasSvgIcon: false,
    has192: false,
    has512: false,
    problems: [],
    manifestUrl: link?.href ?? null,
  };

  if (!link) {
    result.problems.push("missing manifest");
    manifestAudit = result;
    return result;
  }
  if (!secure) result.problems.push("https required");

  try {
    const res = await fetch(link.href, { cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = (await res.json()) as {
      display?: string;
      icons?: Array<{ src?: string; sizes?: string; type?: string; purpose?: string }>;
    };

    result.display = json.display ?? null;
    const display = (json.display ?? "").toLowerCase();
    if (!["standalone", "minimal-ui", "fullscreen", "window-controls-overlay"].includes(display)) {
      result.problems.push(`display=${json.display ?? "unset"}`);
    }

    for (const icon of json.icons ?? []) {
      const src = (icon.src ?? "").toLowerCase();
      const sizes = (icon.sizes ?? "").toLowerCase();
      const type = (icon.type ?? "").toLowerCase();
      // OpenList's Go backend emits sizes:"any" even for PNG logos; only real SVGs count as vector icons.
      if (type.includes("svg") || /\.svg(\?|#|$)/.test(src)) result.hasSvgIcon = true;
      const numeric = sizes.split(/\s+/).map((s) => Number.parseInt(s, 10)).filter(Number.isFinite);
      for (const size of numeric) {
        if (size >= 192) result.has192 = true;
        if (size >= 512) result.has512 = true;
      }
    }

    if (!result.hasSvgIcon && !result.has192) result.problems.push("missing 192px/svg icon");
    if (!result.hasSvgIcon && !result.has512) result.problems.push("missing 512px/svg icon");
  } catch (err) {
    result.problems.push(`manifest error: ${(err as Error).message}`);
  }

  result.ok = result.problems.length === 0;
  manifestAudit = result;
  document.documentElement.dataset.olManifestOk = result.ok ? "true" : "false";
  publishState();
  return result;
}

/* -------------------------------------------------------------------------- */
/*                        safe service worker registration                    */
/* -------------------------------------------------------------------------- */

async function unregisterServiceWorkers(): Promise<void> {
  if (!("serviceWorker" in navigator)) return;
  try {
    const regs = await navigator.serviceWorker.getRegistrations();
    await Promise.all(regs.map((reg) => reg.unregister()));
    document.documentElement.dataset.olSw = "unregistered";
  } catch (err) {
    console.warn("[ol-pwa] service worker unregister failed", err);
  }
}

async function probeAndRegisterServiceWorker(swUrl: string): Promise<void> {
  if (!window.isSecureContext || !("serviceWorker" in navigator)) return;

  try {
    // Go's `noRoute` answers unknown paths with 200 + text/html (index.html).
    // Registering blindly would throw a DOMException in the console, so probe
    // the response type first.
    const res = await fetch(swUrl, { method: "HEAD", cache: "no-store" });
    const contentType = (res.headers.get("content-type") || "").toLowerCase();
    if (!res.ok || !contentType.includes("javascript")) {
      document.documentElement.dataset.olSw = "unavailable";
      return;
    }

    // Derive scope from swUrl's directory so sub-path deployments (e.g. /pan/sw.js)
    // do not fail with SecurityError when requesting scope "/".
    const resolved = new URL(swUrl, window.location.href);
    const scopeDir = resolved.pathname.slice(0, resolved.pathname.lastIndexOf("/") + 1) || "/";
    const registration = await navigator.serviceWorker.register(swUrl, { scope: scopeDir });
    document.documentElement.dataset.olSw = "registered";

    registration.addEventListener("updatefound", () => {
      const installing = registration.installing;
      if (!installing) return;
      installing.addEventListener("statechange", () => {
        if (installing.state === "installed" && navigator.serviceWorker.controller) {
          document.documentElement.dataset.olSwUpdate = "ready";
          // Ask the waiting SW to take over on next reload / navigation cleanly.
          installing.postMessage({ type: "SKIP_WAITING" });
          getBridge().notify("info", t("pwa.updateReady"));
        }
      });
    });
  } catch (err) {
    document.documentElement.dataset.olSw = "error";
    console.warn("[ol-pwa] service worker registration skipped", err);
  }
}

/* -------------------------------------------------------------------------- */
/*                                    module                                  */
/* -------------------------------------------------------------------------- */

export function createPwaModule(): ModuleLifecycle {
  const disposer = createDisposer();

  function mount(): void {
    ensureViewportFit();
    ensureMeta("mobile-web-app-capable", "yes");
    ensureMeta("apple-mobile-web-app-capable", "yes");
    // Use "default" so status bar ink stays legible in both Light and Dark modes alongside meta[name="theme-color"].
    ensureMeta("apple-mobile-web-app-status-bar-style", "default");
    ensureAppleTouchIcon();

    // Claim an early beforeinstallprompt captured by the pre-paint / dist_dir bootstrap
    // before this deferred bundle finished loading.
    if (window.__OL_PWA_DEFERRED_PROMPT__ && !deferredPrompt) {
      deferredPrompt = window.__OL_PWA_DEFERRED_PROMPT__ as BeforeInstallPromptEvent;
      window.__OL_PWA_DEFERRED_PROMPT__ = null;
    }

    const onBeforeInstall = (event: Event): void => {
      event.preventDefault();
      deferredPrompt = event as BeforeInstallPromptEvent;
      publishState();
    };
    const onInstalled = (): void => {
      deferredPrompt = null;
      installState.installed = true;
      publishState();
      document.documentElement.dataset.olInstalled = "true";
      getBridge().notify("success", t("pwa.installedToast"));
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onInstalled);
    disposer.add(() => window.removeEventListener("beforeinstallprompt", onBeforeInstall));
    disposer.add(() => window.removeEventListener("appinstalled", onInstalled));

    publishState();
    syncMetaThemeColor();

    void auditManifest().then((audit) => {
      if (!audit.ok) {
        console.info("[ol-pwa] manifest audit:", audit.problems.join("; "));
      }
    });

    const { swUrl } = getSiteConfig();
    if (swUrl.toLowerCase() === "unregister") {
      void unregisterServiceWorkers();
    } else if (swUrl) {
      void probeAndRegisterServiceWorker(swUrl);
    } else {
      document.documentElement.dataset.olSw = "disabled";
    }
  }

  function unmount(): void {
    disposer.dispose();
    deferredPrompt = null;
    manifestAudit = null;
    installState = {
      canInstall: false,
      standalone: false,
      ios: false,
      iosOtherBrowser: false,
      installed: false,
    };
    installListeners.clear();
  }

  return { id: "pwa", mount, unmount };
}

export { isIosSafari };
