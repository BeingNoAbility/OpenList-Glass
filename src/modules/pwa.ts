import { getSiteConfig } from "../core/config";
import { boolStr, el, emitSet, fnv1aHex, getPwaRoot, listen } from "../core/dom-root";
import { isLocalOrSecure, isStandalonePwa } from "../core/platform";
import { getBridge, normalizedBasePath } from "../core/bridge";
import { t } from "../core/i18n";
import * as SELECTORS from "../core/selectors";
import { metaByName, query } from "../core/selectors";
import { syncMetaThemeColor } from "../core/theme-sync";
import type { ModuleLifecycle } from "../types/config";
import { createDisposer, showToast } from "./ui-kit";

export interface InstallState {
  canInstall: boolean;
  standalone: boolean;
  ios: boolean;
  iosOtherBrowser: boolean;
  installed: boolean;
  swUpdateReady: boolean;
}

type InstallListener = (state: InstallState) => void;

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const installListeners = new Set<InstallListener>();
const createdHeadNodes: HTMLElement[] = [];
const savedMetaContents: Array<[HTMLMetaElement, string]> = [];

let mountEpoch = 0;
let mounted = false;
let deferredPrompt: BeforeInstallPromptEvent | null = null;
let waitingWorker: ServiceWorker | null = null;
let reloadingForUpdate = false;

const EMPTY_INSTALL: InstallState = {
  canInstall: false,
  standalone: false,
  ios: false,
  iosOtherBrowser: false,
  installed: false,
  swUpdateReady: false,
};
let installState: InstallState = { ...EMPTY_INSTALL };

function computeState(): InstallState {
  const ua = navigator.userAgent;
  const iosDev = /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  const ios = iosDev && !/CriOS|FxiOS|EdgiOS|OPiOS|mercury/i.test(ua);
  const standalone = isStandalonePwa();
  return {
    canInstall: deferredPrompt !== null,
    standalone,
    ios,
    iosOtherBrowser: iosDev && !ios,
    installed: standalone || installState.installed,
    swUpdateReady: waitingWorker !== null,
  };
}

function publishState(): void {
  installState = computeState();
  if (mounted) {
    document.documentElement.dataset.olCanInstall = boolStr(installState.canInstall);
  }
  emitSet(installListeners, installState);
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
  } catch {
    publishState();
    return "unavailable";
  }
}

/**
 * Activate a waiting Service Worker update by sending `SKIP_WAITING` and reloading
 * once `controllerchange` fires.
 */
export function applySwUpdate(): boolean {
  if (!waitingWorker) return false;
  if (waitingWorker.state === "redundant") {
    waitingWorker = null;
    delete document.documentElement.dataset.olSwUpdate;
    publishState();
    return false;
  }
  if (waitingWorker.state === "activating" || waitingWorker.state === "activated") {
    window.location.reload();
    return true;
  }
  reloadingForUpdate = true;
  try {
    waitingWorker.postMessage({ type: "SKIP_WAITING" });
    return true;
  } catch {
    reloadingForUpdate = false;
    return false;
  }
}

/* -------------------------------------------------------------------------- */
/*                              meta tag patches                              */
/* -------------------------------------------------------------------------- */

function patchMeta(name: string, compute: (prev: string) => string, fallback: string): void {
  const existing = query<HTMLMetaElement>(metaByName(name));
  if (existing) {
    const next = compute(existing.content);
    if (existing.content !== next) {
      if (!savedMetaContents.some(([m]) => m === existing)) {
        savedMetaContents.push([existing, existing.getAttribute("content") ?? ""]);
      }
      existing.content = next;
    }
    return;
  }
  const meta = el("meta", { name, content: fallback });
  document.head.appendChild(meta);
  createdHeadNodes.push(meta);
}

function ensureViewportFit(): void {
  patchMeta(
    "viewport",
    (c) => (/viewport-fit\s*=\s*cover/i.test(c) ? c : `${c.replace(/\s*,\s*$/, "")}, viewport-fit=cover`),
    "width=device-width, initial-scale=1, viewport-fit=cover",
  );
}

function ensureMeta(name: string, content: string): void {
  patchMeta(name, () => content, content);
}

function ensureAppleTouchIcon(): void {
  if (query(SELECTORS.linkAppleTouchIcon)) return;
  const shortcutHref = query<HTMLLinkElement>(SELECTORS.linkShortcutIcon)?.href;
  if (shortcutHref && !/\.svg(\?|#|$)/i.test(shortcutHref)) {
    const link = el("link", { rel: "apple-touch-icon", href: shortcutHref });
    document.head.appendChild(link);
    createdHeadNodes.push(link);
  }
}

/* -------------------------------------------------------------------------- */
/*                             manifest health check                          */
/* -------------------------------------------------------------------------- */

export async function auditManifest(epoch = mountEpoch): Promise<boolean> {
  const link = query<HTMLLinkElement>(SELECTORS.linkManifest);
  const secure = isLocalOrSecure();
  let ok = false;

  if (link && secure) {
    try {
      const res = await fetch(link.href, { cache: "no-store" });
      if (res.ok) {
        const json = (await res.json()) as {
          display?: string;
          icons?: Array<{ src?: string; sizes?: string; type?: string }>;
        };
        const display = (json.display ?? "").toLowerCase();
        const validDisplay = ["standalone", "minimal-ui", "fullscreen", "window-controls-overlay"].includes(display);
        let hasSvg = false;
        let has192 = false;
        let has512 = false;
        for (const ic of json.icons ?? []) {
          const src = (ic.src ?? "").toLowerCase();
          if ((ic.type ?? "").toLowerCase().includes("svg") || /\.svg(\?|#|$)/.test(src)) hasSvg = true;
          for (const part of (ic.sizes ?? "").split(/\s+/)) {
            const sz = Number.parseInt(part, 10);
            if (sz >= 192) has192 = true;
            if (sz >= 512) has512 = true;
          }
        }
        ok = validDisplay && (hasSvg || (has192 && has512));
      }
    } catch {
      ok = false;
    }
  }

  if (mounted && epoch === mountEpoch) {
    document.documentElement.dataset.olManifestOk = boolStr(ok);
    publishState();
  }
  return ok;
}

/* -------------------------------------------------------------------------- */
/*                        safe service worker registration                    */
/* -------------------------------------------------------------------------- */

function canonicalScopeBase(base: string): string {
  if (!base) return "";
  try {
    return new URL(`${base}/`, "http://x").pathname.replace(/\/+$/, "");
  } catch {
    return base;
  }
}

/** Compute the cache key prefix owned by this OpenList deployment's `base_path` (matching sw.js URL pathname). */
export function cachePrefixForBase(base = normalizedBasePath()): string {
  const canon = canonicalScopeBase(base);
  return canon ? `ol-pwa-shell-s-${fnv1aHex(canon)}-` : "ol-pwa-shell-root-";
}

/** Determine which Cache Storage keys belong to this deployment (preserving sibling subpath apps). */
export function selectScopedCacheKeys(keys: readonly string[], base = normalizedBasePath()): string[] {
  const prefix = cachePrefixForBase(base);
  return keys.filter((k) => {
    if (k.startsWith(prefix)) return true;
    // Root deployment also cleans up legacy unscoped `ol-pwa-shell-v1..v5` caches.
    if (!base && /^ol-pwa-shell-v\d+$/.test(k)) return true;
    return false;
  });
}

/**
 * Fail-closed scope check: returns true ONLY when a SW registration's scope belongs
 * to the current OpenList `base_path`, never touching sibling apps on the same origin.
 */
export function belongsToCurrentAppScope(reg: Pick<ServiceWorkerRegistration, "scope">): boolean {
  try {
    if (!reg || typeof reg.scope !== "string" || !reg.scope.trim()) return false;
    const origin = window.location.origin;
    if (!origin || origin === "null") return false;
    const base = normalizedBasePath();
    const expectedScope = new URL(`${base || ""}/`, origin).pathname;
    const parsedScope = new URL(reg.scope, origin);
    if (parsedScope.origin !== origin) return false;
    const scopePath = parsedScope.pathname;
    if (base) {
      const bareScope = expectedScope.slice(0, -1);
      return scopePath === expectedScope || scopePath === bareScope || scopePath.startsWith(expectedScope);
    }
    // Root deployment (`base === ""`): unregister root-scoped or `__ol_pwa__` SWs without killing sibling subpath apps (e.g. `/blog/`).
    return scopePath === "/" || scopePath.startsWith("/__ol_pwa__/");
  } catch {
    return false;
  }
}

/**
 * Resolve a safe, same-origin registration scope aligned with `base_path` so registration
 * and `unregisterScopedServiceWorkers()` never drift apart. Returns `null` if invalid/cross-origin.
 */
export function resolveSwScope(
  swUrl: string,
  base = normalizedBasePath(),
  swAllowedHeader?: string | null,
): string | null {
  try {
    const origin = window.location.origin;
    if (!origin || origin === "null") return null;
    const resolved = new URL(swUrl, window.location.href);
    if (resolved.origin !== origin) return null;
    const expectedScope = new URL(`${base || ""}/`, origin).pathname;
    const scriptDir = resolved.pathname.slice(0, resolved.pathname.lastIndexOf("/") + 1) || "/";

    let allowedScope = "";
    if (swAllowedHeader && swAllowedHeader.trim()) {
      const parsedAllowed = new URL(swAllowedHeader.trim(), origin);
      if (parsedAllowed.origin === origin) {
        allowedScope = parsedAllowed.pathname.endsWith("/") ? parsedAllowed.pathname : `${parsedAllowed.pathname}/`;
      }
    }

    if (base) {
      if (scriptDir === expectedScope || scriptDir.startsWith(expectedScope)) {
        return allowedScope === expectedScope ? expectedScope : scriptDir;
      }
      if (expectedScope.startsWith(scriptDir)) return expectedScope;
      if (allowedScope && (allowedScope === expectedScope || expectedScope.startsWith(allowedScope))) {
        return expectedScope;
      }
      return null;
    }

    if (allowedScope === "/") return "/";
    if (scriptDir === "/" || scriptDir.startsWith("/__ol_pwa__/")) return scriptDir;
    return null;
  } catch {
    return null;
  }
}

/**
 * Scoped Service Worker rollback (`swUrl: "unregister"`).
 * Exported so `main.ts` can execute rollback even when `modules.pwa` is disabled,
 * and cleans up only this deployment's `ol-pwa-shell-*` Cache Storage entries.
 */
export async function unregisterScopedServiceWorkers(): Promise<void> {
  const markUnregistered = (): void => {
    if (document.documentElement.classList.contains("ol-pwa-active")) {
      document.documentElement.dataset.olSw = "unregistered";
    }
  };
  if (!("serviceWorker" in navigator)) {
    markUnregistered();
    return;
  }
  try {
    const regs = (await navigator.serviceWorker.getRegistrations()).filter(belongsToCurrentAppScope);
    for (const reg of regs) {
      for (const worker of [reg.active, reg.waiting, reg.installing]) {
        worker?.postMessage({ type: "OL_PWA_UNREGISTER" });
      }
    }
    await Promise.all(regs.map((reg) => reg.unregister()));
    if ("caches" in window) {
      const keys = await window.caches.keys();
      await Promise.all(selectScopedCacheKeys(keys).map((k) => window.caches.delete(k)));
    }
    waitingWorker = null;
    delete document.documentElement.dataset.olSwUpdate;
    if (mounted) publishState();
    markUnregistered();
  } catch {
    /* ignore */
  }
}

async function probeAndRegisterServiceWorker(
  swUrl: string,
  epoch: number,
  onCleanup: (fn: () => void) => void,
): Promise<void> {
  if (!window.isSecureContext || !("serviceWorker" in navigator)) {
    if (mounted && epoch === mountEpoch) document.documentElement.dataset.olSw = "unavailable";
    return;
  }

  try {
    const resolved = new URL(swUrl, window.location.href);
    if (resolved.origin !== window.location.origin) {
      if (mounted && epoch === mountEpoch) document.documentElement.dataset.olSw = "unavailable";
      return;
    }

    const res = await fetch(resolved.href, { method: "HEAD", cache: "no-store" });
    if (!mounted || epoch !== mountEpoch) return;
    const contentType = (res.headers.get("content-type") || "").toLowerCase();
    if (!res.ok || !contentType.includes("javascript")) {
      document.documentElement.dataset.olSw = "unavailable";
      return;
    }

    const scopeDir = resolveSwScope(resolved.href, normalizedBasePath(), res.headers.get("service-worker-allowed"));
    if (!scopeDir) {
      document.documentElement.dataset.olSw = "unavailable";
      return;
    }

    onCleanup(
      listen(navigator.serviceWorker, "controllerchange", () => {
        if (reloadingForUpdate) {
          reloadingForUpdate = false;
          window.location.reload();
        } else if (waitingWorker) {
          waitingWorker = null;
          delete document.documentElement.dataset.olSwUpdate;
          publishState();
        }
      }),
    );

    const registration = await navigator.serviceWorker.register(resolved.href, { scope: scopeDir });
    if (!mounted || epoch !== mountEpoch) return;
    document.documentElement.dataset.olSw = "registered";

    const notifyWaiting = (worker: ServiceWorker): void => {
      if (!mounted || epoch !== mountEpoch) return;
      waitingWorker = worker;
      document.documentElement.dataset.olSwUpdate = "ready";
      publishState();
      showToast(getPwaRoot(), t("pwa.updateReady"), 12000, {
        label: t("pwa.updateAction"),
        onClick: () => {
          applySwUpdate();
        },
      });
    };

    // Detect an already-waiting SW left over from a previous visit / reload.
    if (registration.waiting && navigator.serviceWorker.controller) {
      notifyWaiting(registration.waiting);
    }

    const onUpdateFound = (): void => {
      if (!mounted || epoch !== mountEpoch) return;
      const installing = registration.installing;
      if (!installing) return;
      const onStateChange = (): void => {
        if (mounted && epoch === mountEpoch && installing.state === "installed" && navigator.serviceWorker.controller) {
          notifyWaiting(registration.waiting ?? installing);
        }
      };
      onCleanup(listen(installing, "statechange", onStateChange));
    };
    onCleanup(listen(registration, "updatefound", onUpdateFound));
  } catch {
    if (mounted && epoch === mountEpoch) {
      document.documentElement.dataset.olSw = "error";
    }
  }
}

/* -------------------------------------------------------------------------- */
/*                                    module                                  */
/* -------------------------------------------------------------------------- */

export function createPwaModule(): ModuleLifecycle {
  const disposer = createDisposer();

  function mount(): void {
    mounted = true;
    const epoch = ++mountEpoch;
    ensureViewportFit();
    for (const [k, v] of [
      ["mobile-web-app-capable", "yes"],
      ["apple-mobile-web-app-capable", "yes"],
      ["apple-mobile-web-app-status-bar-style", "default"],
    ] as const) {
      ensureMeta(k, v);
    }
    ensureAppleTouchIcon();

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
      installState = { ...installState, canInstall: false, installed: true };
      publishState();
      getBridge().notify("success", t("pwa.installedToast"));
    };

    disposer.add(listen(window, "beforeinstallprompt", onBeforeInstall));
    disposer.add(listen(window, "appinstalled", onInstalled));

    publishState();
    syncMetaThemeColor();
    void auditManifest(epoch);

    const swUrl = getSiteConfig().swUrl;
    if (swUrl.toLowerCase() === "unregister") {
      void unregisterScopedServiceWorkers();
    } else if (swUrl) {
      void probeAndRegisterServiceWorker(swUrl, epoch, (fn) => disposer.add(fn));
    } else {
      document.documentElement.dataset.olSw = "disabled";
    }
  }

  function unmount(): void {
    mounted = false;
    mountEpoch += 1;
    disposer.dispose();
    while (createdHeadNodes.length) createdHeadNodes.pop()?.remove();
    while (savedMetaContents.length) {
      const pair = savedMetaContents.pop();
      if (pair) pair[0].content = pair[1];
    }
    deferredPrompt = null;
    waitingWorker = null;
    reloadingForUpdate = false;
    installState = { ...EMPTY_INSTALL };
    installListeners.clear();
  }

  return { id: "pwa", mount, unmount };
}
