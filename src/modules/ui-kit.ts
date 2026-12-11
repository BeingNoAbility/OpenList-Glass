/**
 * Shared UI primitives for the theme's own chrome: scrim, toast, focus trap
 * helpers and the small `disposer` pattern every module uses.
 */

import { el, trapFocus } from "../core/dom-root";

export type Disposer = () => void;

export function createDisposer(): { add(fn: Disposer): void; dispose(): void } {
  const fns: Disposer[] = [];
  return {
    add(fn) {
      fns.push(fn);
    },
    dispose() {
      while (fns.length) {
        const fn = fns.pop();
        try {
          fn?.();
        } catch (err) {
          console.warn("[ol-pwa] disposer failed", err);
        }
      }
    },
  };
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

  const onClick = (): void => onDismiss();
  node.addEventListener("click", onClick);
  container.appendChild(node);

  return {
    node,
    setOpen(open: boolean) {
      node.dataset.open = open ? "true" : "false";
    },
    destroy() {
      node.removeEventListener("click", onClick);
      node.remove();
    },
  };
}

/* --------------------------------- toast ---------------------------------- */

let toastNode: HTMLElement | null = null;
let toastTimer = 0;

export function showToast(container: HTMLElement, message: string, duration = 1800): void {
  if (!toastNode || !toastNode.isConnected) {
    toastNode = el("div", { class: "ol-pwa-toast", "data-open": "false", role: "status", "aria-live": "polite" });
    container.appendChild(toastNode);
  }
  toastNode.textContent = message;
  toastNode.dataset.open = "true";
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    if (toastNode) toastNode.dataset.open = "false";
  }, duration);
}

/* ------------------------------- focus trap -------------------------------- */

export function activateFocusTrap(panel: HTMLElement): Disposer {
  const previous = document.activeElement as HTMLElement | null;
  const release = trapFocus(panel);

  // Focus the dialog surface itself rather than the first control: focusing the
  // close button immediately paints a focus ring and reads as an accidental hover.
  if (!panel.hasAttribute("tabindex")) panel.setAttribute("tabindex", "-1");
  panel.focus({ preventScroll: true });

  return () => {
    release();
    previous?.focus?.();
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
  if (event.key !== "Escape" || overlayStack.length === 0) return;
  const top = overlayStack[overlayStack.length - 1];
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

/**
 * Push an overlay onto the Escape stack. When `exclusive` is true, any other
 * open exclusive overlay (e.g. Favorites sheet when opening Appearance drawer)
 * is dismissed first so two drawers/scrims never stack.
 */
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

/** Ref-counted `data-ol-sheet` coordinator so drawers & sheets never clobber each other. */
export function setSheetOpenState(id: string, open: boolean): void {
  if (open) openSheets.add(id);
  else openSheets.delete(id);
  if (openSheets.size > 0) {
    document.documentElement.dataset.olSheet = "true";
  } else {
    document.documentElement.dataset.olSheet = "false";
  }
}

export function clearAllSheetStates(): void {
  openSheets.clear();
  overlayStack.length = 0;
  syncEscapeListener();
  delete document.documentElement.dataset.olSheet;
}

/**
 * Enable tactile downward swipe-to-dismiss on bottom sheets (`data-form="sheet"`).
 * Engages when dragging the top handle/header or when the scrollable body is at top.
 */
export function attachSheetDragDismiss(
  sheet: HTMLElement,
  bodyEl: HTMLElement | null,
  onDismiss: () => void,
): Disposer {
  let active = false;
  let startY = 0;
  let dy = 0;

  const onStart = (event: TouchEvent): void => {
    if (sheet.dataset.form !== "sheet" || sheet.dataset.open !== "true") return;
    if (event.touches.length !== 1) return;
    const inBody = bodyEl && event.target instanceof Node && bodyEl.contains(event.target);
    if (inBody && bodyEl.scrollTop > 0) return;
    active = true;
    startY = event.touches[0].clientY;
    dy = 0;
  };

  const onMove = (event: TouchEvent): void => {
    if (!active || event.touches.length !== 1) return;
    const delta = event.touches[0].clientY - startY;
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
  for (const [ev, fn, passive] of bindings) sheet.addEventListener(ev, fn, { passive });

  return () => {
    for (const [ev, fn] of bindings) sheet.removeEventListener(ev, fn);
  };
}
