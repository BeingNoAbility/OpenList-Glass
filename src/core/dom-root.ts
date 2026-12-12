/**
 * Safe DOM helpers. All theme UI is created here — never with `innerHTML` —
 * so that user-provided strings (file names, directory names, site titles)
 * can never become markup.
 */

export const PWA_ROOT_ID = "ol-pwa-root";

export type AttrValue = string | number | boolean | null | undefined;
export type AttrMap = Record<string, AttrValue>;
export type Child = Node | string | null | undefined | false;

/** Create an element with attributes and children, without touching `innerHTML`. */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs?: AttrMap | null,
  children?: Child | Child[],
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (tag === "button") (node as HTMLButtonElement).type = "button";

  if (attrs) {
    for (const [key, value] of Object.entries(attrs)) {
      if (value === null || value === undefined || value === false) continue;
      if (key === "class") {
        node.className = String(value);
      } else if (key === "text") {
        node.textContent = String(value);
      } else if (key === "html" || (key.startsWith("on") && typeof value === "string")) {
        throw new Error("unsafe attr");
      } else {
        node.setAttribute(key, value === true ? "" : String(value));
      }
    }
  }

  appendChildren(node, children);
  return node;
}

export function appendChildren(parent: Node, children?: Child | Child[]): void {
  if (children === null || children === undefined || children === false) return;
  if (Array.isArray(children)) {
    for (const child of children) appendChildren(parent, child);
    return;
  }
  parent.appendChild(typeof children === "string" ? document.createTextNode(children) : children);
}

/** Inline SVG helper: builds icons from trusted, hard-coded path data only. */
export function svgIcon(pathData: string): SVGSVGElement {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  for (const [k, v] of [["viewBox", "0 0 24 24"], ["aria-hidden", "true"], ["focusable", "false"], ["class", "ol-pwa-icon"]]) {
    svg.setAttribute(k, v);
  }
  const path = document.createElementNS(ns, "path");
  path.setAttribute("d", pathData);
  svg.appendChild(path);
  return svg;
}

/** Create or reuse the single theme container that sits next to `#root`. */
export function getPwaRoot(): HTMLElement {
  const existing = document.getElementById(PWA_ROOT_ID);
  if (existing) return existing;

  const root = el("div", { id: PWA_ROOT_ID, "data-ol-pwa": "true" });
  root.style.display = "none";
  root.addEventListener("keydown", (ev) => {
    if (!ev.ctrlKey && !ev.metaKey && !ev.altKey && ev.key !== "Escape" && ev.key !== "Tab") {
      ev.stopPropagation();
    }
  });
  document.body.appendChild(root);
  return root;
}

/** Remove the theme root node completely on teardown. */
export function removePwaRoot(): void {
  document.getElementById(PWA_ROOT_ID)?.remove();
}

export function lsGet(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function lsSet(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* ignore */
  }
}

export function lsDel(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch {
    /* ignore */
  }
}

export function listen(
  target: EventTarget,
  type: string,
  fn: EventListenerOrEventListenerObject,
  opts?: boolean | AddEventListenerOptions,
): () => void {
  target.addEventListener(type, fn, opts);
  return () => target.removeEventListener(type, fn, opts);
}

/** Run `fn` once the DOM is parsed. */
export function onDomReady(fn: () => void): () => void {
  if (document.readyState === "loading") {
    return listen(document, "DOMContentLoaded", fn, { once: true });
  }
  fn();
  return () => {};
}

/** Document-level focus trap so re-rendered child controls can never drop Tab focus behind a modal scrim. */
export function trapFocus(container: HTMLElement): () => void {
  const SELECTOR = ':is(a[href], button, input, select, textarea, [tabindex]):not([disabled]):not([tabindex="-1"])';

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key !== "Tab" || !container.isConnected) return;
    const focusables = Array.from(container.querySelectorAll<HTMLElement>(SELECTOR)).filter(
      (node) =>
        !node.closest("[inert]") &&
        node.getClientRects().length > 0 &&
        getComputedStyle(node).visibility !== "hidden",
    );
    if (focusables.length === 0) {
      event.preventDefault();
      focusQuiet(container);
      return;
    }
    const idx = focusables.indexOf(document.activeElement as HTMLElement);
    if (event.shiftKey) {
      if (idx <= 0) {
        event.preventDefault();
        focusables[focusables.length - 1].focus();
      }
    } else if (idx < 0 || idx === focusables.length - 1) {
      event.preventDefault();
      focusables[0].focus();
    }
  };

  return listen(document, "keydown", onKeyDown as EventListener, true);
}

export function focusQuiet(node: Element | null | undefined): void {
  (node as HTMLElement | null | undefined)?.focus?.({ preventScroll: true });
}

export function bindClick(target: EventTarget, fn: (ev: MouseEvent) => void): () => void {
  return listen(target, "click", fn as EventListener);
}

export function boolStr(v: unknown): "true" | "false" {
  return v ? "true" : "false";
}
