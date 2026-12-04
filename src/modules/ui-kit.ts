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
