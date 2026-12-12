/**
 * Shared UI primitives for the theme's own chrome: scrim, toast, focus trap
 * helpers and the small `disposer` pattern every module uses.
 */

import { getBridge } from "../core/bridge";
import { el, getPwaRoot, listen, trapFocus } from "../core/dom-root";
import { icon } from "../core/icons";
import { getCurrentRoute, hasFolderContainer, onAppDomChange } from "../core/route";
import { hasVisibleHopeOverlay, query, SELECTORS } from "../core/selectors";

export type Disposer = () => void;

export function createDisposer(): { add(...items: Disposer[]): void; dispose(): void } {
  const fns: Disposer[] = [];
  return {
    add(...items) {
      fns.push(...items);
    },
    dispose() {
      while (fns.length) {
        const fn = fns.pop();
        try {
          fn?.();
        } catch {
          /* ignore */
        }
      }
    },
  };
}

export function buildSheetShell(
  cls: string,
  title: string,
  titleCls: string | null,
  ariaLabel: string,
  closeLabel: string,
  mobile: boolean,
  onClose: () => void,
): { node: HTMLElement; body: HTMLElement } {
  const body = el("div", { class: "ol-pwa-drawer-body" });
  const node = el(
    "aside",
    {
      class: `ol-pwa-sheet ${cls}`,
      "data-form": mobile ? "sheet" : "panel",
      "data-open": "false",
      role: "dialog",
      "aria-modal": "true",
      "aria-label": ariaLabel,
      "aria-hidden": "true",
    },
    [
      el("div", { class: "ol-pwa-sheet-handle", "aria-hidden": "true" }),
      el("div", { class: "ol-pwa-drawer-head" }, [
        el("h2", { class: titleCls, text: title }),
        ghostIconBtn("close", closeLabel, onClose),
      ]),
      body,
    ],
  );
  return { node, body };
}

export function ghostIconBtn(
  iconName: Parameters<typeof icon>[0],
  label: string,
  onClick: () => void,
  extra?: Record<string, string>,
): HTMLButtonElement {
  const btn = el("button", {
    class: "ol-pwa-btn ol-pwa-btn--icon ol-pwa-btn--ghost",
    type: "button",
    "aria-label": label,
    title: label,
    ...extra,
  });
  btn.appendChild(icon(iconName));
  btn.addEventListener("click", onClick);
  return btn;
}

/* --------------------------------- scrim ---------------------------------- */

export interface Scrim {
  node: HTMLElement;
  setOpen(open: boolean): void;
  destroy(): void;
}

export function createScrim(container: HTMLElement, onDismiss: () => void): Scrim {
  const node = el("div", {
    class: "ol-pwa-scrim",
    "data-open": "false",
    "data-ol-pwa": "true",
    "aria-hidden": "true",
  });

  const off = listen(node, "click", () => onDismiss());
  container.appendChild(node);

  return {
    node,
    setOpen(open: boolean) {
      node.dataset.open = open ? "true" : "false";
    },
    destroy() {
      off();
      node.remove();
    },
  };
}

/* --------------------------------- toast ---------------------------------- */

let toastNode: HTMLElement | null = null;
let toastTimer = 0;

export function ensureToastRegion(container: HTMLElement): HTMLElement {
  if (!toastNode || !toastNode.isConnected) {
    toastNode = el("div", { class: "ol-pwa-toast", "data-open": "false", role: "status", "aria-live": "polite" });
    container.appendChild(toastNode);
  }
  return toastNode;
}

export function showToast(container: HTMLElement, message: string, duration = 1800): void {
  const node = ensureToastRegion(container);
  node.textContent = message;
  node.dataset.open = "true";
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    if (toastNode) {
      toastNode.dataset.open = "false";
      toastNode.textContent = "";
    }
  }, duration);
}

export function captureFocusSelector(container: HTMLElement): string {
  const a = document.activeElement;
  if (!(a instanceof HTMLElement) || !container.contains(a)) return "";
  for (const k of ["id", "data-value", "data-fav-tab", "data-fav-path", "data-ol-fav-toggle", "data-ol-recent-clear", "role"]) {
    const v = a.getAttribute(k);
    if (v) return `[${k}="${CSS.escape(v)}"]`;
  }
  return a.tagName === "BUTTON" ? "button" : "";
}

/* ------------------------------- focus trap -------------------------------- */

const activeTraps = new Set<HTMLElement>();

export function hasActiveFocusTrap(): boolean {
  return activeTraps.size > 0;
}

export function syncBackgroundInert(): void {
  const topPanel = Array.from(activeTraps).pop() ?? null;
  const appRoot = query(SELECTORS.appRoot);
  if (appRoot instanceof HTMLElement) appRoot.inert = topPanel !== null;
  for (const child of Array.from(getPwaRoot().children)) {
    if (
      !(child instanceof HTMLElement) ||
      child.classList.contains("ol-pwa-scrim") ||
      child.getAttribute("role") === "status"
    ) {
      continue;
    }
    if (topPanel && child !== topPanel && !child.contains(topPanel)) {
      child.inert = true;
    } else if ("open" in child.dataset) {
      child.inert = child.dataset.open !== "true";
    } else if ("visible" in child.dataset) {
      child.inert = child.dataset.visible !== "true";
    }
  }
}

export function syncModalDom(
  id: string,
  node: HTMLElement,
  next: boolean,
  onClose: () => void,
  prevTrap: Disposer | null,
  scrim?: Scrim | null,
  beforeTrap?: () => void,
): Disposer | null {
  if (next) pushOverlay(id, onClose, { exclusive: true });
  else popOverlay(id);
  node.dataset.open = next ? "true" : "false";
  node.setAttribute("aria-hidden", next ? "false" : "true");
  node.inert = !next;
  if (scrim) {
    scrim.setOpen(next);
    setSheetOpenState(id, next);
  }
  if (next) {
    beforeTrap?.();
    return activateFocusTrap(node);
  }
  prevTrap?.();
  return null;
}

export function activateFocusTrap(panel: HTMLElement): Disposer {
  const previous = document.activeElement as HTMLElement | null;
  activeTraps.delete(panel);
  activeTraps.add(panel);
  syncBackgroundInert();
  const release = trapFocus(panel);

  if (!panel.hasAttribute("tabindex")) panel.setAttribute("tabindex", "-1");
  panel.focus({ preventScroll: true });

  return () => {
    release();
    activeTraps.delete(panel);
    syncBackgroundInert();
    if (
      previous &&
      previous.isConnected &&
      !previous.closest("[inert]") &&
      previous.getClientRects().length > 0 &&
      getComputedStyle(previous).visibility !== "hidden"
    ) {
      previous.focus({ preventScroll: true });
    } else if (activeTraps.size === 0) {
      query<HTMLElement>(
        '[data-visible="true"] button:not([hidden]), button[data-visible="true"], .ol-pwa-sidebar[data-open="true"] button',
      )?.focus({ preventScroll: true });
    }
  };
}

/* --------------------------------- helpers -------------------------------- */

export function isMacLike(): boolean {
  const platform = (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform;
  return /mac|iphone|ipad|ipod/i.test(platform || navigator.platform || navigator.userAgent);
}

export function raf(fn: () => void): number {
  return window.requestAnimationFrame(fn);
}

/* ---------------------- shared sheet & overlay stack ---------------------- */

const openSheets = new Set<string>();

interface OverlayEntry {
  id: string;
  close: () => void;
  exclusive: boolean;
}

const overlayStack: OverlayEntry[] = [];
let escapeListening = false;

function onGlobalEscape(event: KeyboardEvent): void {
  if (event.isComposing || event.keyCode === 229) return;
  if (event.key !== "Escape" || overlayStack.length === 0) return;
  const top = overlayStack[overlayStack.length - 1];
  if (top.id !== "lightbox" && hasVisibleHopeOverlay()) {
    return;
  }
  event.preventDefault();
  event.stopImmediatePropagation();
  top.close();
}

function syncEscapeListener(): void {
  if (overlayStack.length > 0 && !escapeListening) {
    escapeListening = true;
    document.addEventListener("keydown", onGlobalEscape, true);
  } else if (overlayStack.length === 0 && escapeListening) {
    escapeListening = false;
    document.removeEventListener("keydown", onGlobalEscape, true);
  }
}

export function pushOverlay(id: string, close: () => void, opts?: { exclusive?: boolean }): void {
  const exclusive = opts?.exclusive ?? true;
  if (exclusive) {
    for (const entry of overlayStack.slice()) {
      if (entry.id !== id && entry.exclusive) {
        try {
          entry.close();
        } catch {
          /* ignore */
        }
      }
    }
  }
  const existingIdx = overlayStack.findIndex((entry) => entry.id === id);
  if (existingIdx >= 0) overlayStack.splice(existingIdx, 1);
  overlayStack.push({ id, close, exclusive });
  syncEscapeListener();
}

export function popOverlay(id: string): void {
  const idx = overlayStack.findIndex((entry) => entry.id === id);
  if (idx >= 0) overlayStack.splice(idx, 1);
  syncEscapeListener();
}

export function setSheetOpenState(id: string, open: boolean): void {
  if (open) openSheets.add(id);
  else openSheets.delete(id);
  document.documentElement.dataset.olSheet = openSheets.size > 0 ? "true" : "false";
}

let cancelPendingSearch: (() => void) | null = null;

export function cancelPendingSearchOpen(): void {
  cancelPendingSearch?.();
  cancelPendingSearch = null;
}

export function requestSearchOpen(): void {
  const bridge = getBridge();
  cancelPendingSearchOpen();
  const route = getCurrentRoute();
  if ((route === "home" || route === "share") && hasFolderContainer()) {
    bridge.openSearch();
    return;
  }
  const target = route === "media" ? "/" : (bridge.parentPath() ?? "/");
  let timer = 0;
  const unsub = onAppDomChange(() => {
    const cur = getCurrentRoute();
    if ((cur === "home" || cur === "share") && hasFolderContainer() && !query(SELECTORS.objBox)?.querySelector(SELECTORS.hopeSpinner)) {
      cancelPendingSearchOpen();
      bridge.openSearch();
    }
  });
  cancelPendingSearch = () => {
    unsub();
    window.clearTimeout(timer);
  };
  timer = window.setTimeout(cancelPendingSearchOpen, 3000);
  bridge.navigate(target);
}

export function clearAllSheetStates(): void {
  cancelPendingSearchOpen();
  window.clearTimeout(toastTimer);
  toastNode = null;
  openSheets.clear();
  overlayStack.length = 0;
  activeTraps.clear();
  syncEscapeListener();
  const appRoot = query(SELECTORS.appRoot);
  if (appRoot instanceof HTMLElement) appRoot.inert = false;
  delete document.documentElement.dataset.olSheet;
}

export function attachSheetDragDismiss(
  sheet: HTMLElement,
  bodyEl: HTMLElement | null,
  onDismiss: () => void,
): Disposer {
  let active = false;
  let inBody = false;
  let startX = 0;
  let startY = 0;
  let dy = 0;

  const onStart = (event: TouchEvent): void => {
    if (sheet.dataset.form !== "sheet" || sheet.dataset.open !== "true") return;
    if (event.touches.length !== 1) return;
    inBody = Boolean(bodyEl && event.target instanceof Node && bodyEl.contains(event.target));
    if (inBody && bodyEl && bodyEl.scrollTop > 0) return;
    active = true;
    startX = event.touches[0].clientX;
    startY = event.touches[0].clientY;
    dy = 0;
  };

  const onMove = (event: TouchEvent): void => {
    if (!active || event.touches.length !== 1) return;
    if (inBody && bodyEl && bodyEl.scrollTop > 0) {
      active = false;
      dy = 0;
      sheet.style.transform = "";
      return;
    }
    const dx = event.touches[0].clientX - startX;
    const delta = event.touches[0].clientY - startY;
    if (dy === 0 && Math.abs(dx) > Math.abs(delta) && Math.abs(dx) > 8) {
      active = false;
      return;
    }
    if (delta <= 0) {
      if (dy > 0) {
        dy = 0;
        sheet.style.transform = "";
      }
      return;
    }
    dy = delta;
    if (dy > 6) {
      if (event.cancelable) event.preventDefault();
      sheet.style.transition = "none";
      sheet.style.transform = `translateY(${Math.round(dy)}px)`;
    }
  };

  const onEnd = (): void => {
    if (!active) return;
    active = false;
    sheet.style.transition = "";
    sheet.style.transform = "";
    if (dy >= 84) onDismiss();
    dy = 0;
  };

  const bindings: Array<[string, EventListener, boolean]> = [
    ["touchstart", onStart as EventListener, true],
    ["touchmove", onMove as EventListener, false],
    ["touchend", onEnd as EventListener, true],
    ["touchcancel", onEnd as EventListener, true],
  ];
  const offs = bindings.map(([ev, fn, passive]) => listen(sheet, ev, fn, { passive }));
  return () => offs.forEach((f) => f());
}

export function canHardReload(): boolean {
  return document.documentElement.dataset.olMusicBar !== "visible" && !query("audio, video");
}
