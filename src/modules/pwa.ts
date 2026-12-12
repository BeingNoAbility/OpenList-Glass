import { getSiteConfig } from "../core/config";
import { el, listen } from "../core/dom-root";
import { isStandalonePwa } from "../core/platform";
import { getBridge, normalizedBasePath } from "../core/bridge";
import { t } from "../core/i18n";
import { metaByName, query, SELECTORS } from "../core/selectors";
import { syncMetaThemeColor } from "../core/theme-sync";
import type { ModuleLifecycle } from "../types/config";
import { createDisposer } from "./ui-kit";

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
const createdHeadNodes: HTMLElement[] = [];
const savedMetaContents: Array<[HTMLMetaElement, string]> = [];

let mountEpoch = 0;
let mounted = false;
let deferredPrompt: BeforeInstallPromptEvent | null = null;
const EMPTY_INSTALL: InstallState = {
  canInstall: false,
  standalone: false,
  ios: false,
  iosOtherBrowser: false,
  installed: false,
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
  };
}

function publishState(): void {
  installState = computeState();
  if (mounted) {
    document.documentElement.dataset.olCanInstall = installState.canInstall ? "true" : "false";
  }
  for (const listener of installListeners) {
    try {
      listener(installState);
    } catch {
      /* ignore */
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
  } catch {
    publishState();
    return "unavailable";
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
  const secure = window.isSecureContext || location.hostname === "localhost" || location.hostname === "127.0.0.1";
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
    document.documentElement.dataset.olManifestOk = ok ? "true" : "false";
    publishState();
  }
  return ok;
}

/* -------------------------------------------------------------------------- */
/*                        safe service worker registration                    */
/* -------------------------------------------------------------------------- */

function belongsToCurrentAppScope(reg: ServiceWorkerRegistration): boolean {
  try {
    const base = normalizedBasePath();
    const origin = window.location.origin || "http://localhost";
    const expectedScope = new URL(`${base || ""}/`, origin).pathname;
    const scopePath = new URL(reg.scope, origin).pathname;
    if (base) {
      return scopePath === expectedScope || scopePath.startsWith(expectedScope);
    }
    // Root deployment (`base === ""`): unregister root-scoped or `__ol_pwa__` SWs without killing sibling subpath apps (e.g. `/blog/`).
    return scopePath === "/" || scopePath.startsWith("/__ol_pwa__/");
  } catch {
    return true;
  }
}

/**
 * Scoped Service Worker rollback (`swUrl: "unregister"`).
 * Exported so `main.ts` can execute rollback even when `modules.pwa` is disabled,
 * and cleans up `ol-pwa-shell-*` Cache Storage entries left by our SW.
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
      await Promise.all(keys.filter((k) => k.startsWith("ol-pwa-shell-")).map((k) => window.caches.delete(k)));
    }
    markUnregistered();
  } catch {
    /* ignore */
  }
}

async function probeAndRegisterServiceWorker(swUrl: string, epoch: number, onCleanup: (fn: () => void) => void): Promise<void> {
  if (!window.isSecureContext || !("serviceWorker" in navigator)) {
    if (mounted && epoch === mountEpoch) document.documentElement.dataset.olSw = "unavailable";
    return;
  }

  try {
    const res = await fetch(swUrl, { method: "HEAD", cache: "no-store" });
    if (!mounted || epoch !== mountEpoch) return;
    const contentType = (res.headers.get("content-type") || "").toLowerCase();
    if (!res.ok || !contentType.includes("javascript")) {
      document.documentElement.dataset.olSw = "unavailable";
      return;
    }

    const resolved = new URL(swUrl, window.location.href);
    const scopeDir = resolved.pathname.slice(0, resolved.pathname.lastIndexOf("/") + 1) || "/";
    const registration = await navigator.serviceWorker.register(swUrl, { scope: scopeDir });
    if (!mounted || epoch !== mountEpoch) return;
    document.documentElement.dataset.olSw = "registered";

    const onUpdateFound = (): void => {
      if (!mounted || epoch !== mountEpoch) return;
      const installing = registration.installing;
      if (!installing) return;
      const onStateChange = (): void => {
        if (mounted && epoch === mountEpoch && installing.state === "installed" && navigator.serviceWorker.controller) {
          document.documentElement.dataset.olSwUpdate = "ready";
          getBridge().notify("info", t("pwa.updateReady"));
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
    installState = { ...EMPTY_INSTALL };
    installListeners.clear();
  }

  return { id: "pwa", mount, unmount };
}
