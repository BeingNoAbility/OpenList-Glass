/**
 * Safe DOM helpers. All theme UI is created here — never with `innerHTML` —
 * so that user-provided strings (file names, directory names, site titles)
 * can never become markup.
 */

export const PWA_ROOT_ID = "ol-pwa-root";
const PWA_ROOT_ATTR = "data-ol-pwa";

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

  if (attrs) {
    for (const [key, value] of Object.entries(attrs)) {
      if (value === null || value === undefined || value === false) continue;
      if (key === "class") {
        node.className = String(value);
      } else if (key === "text") {
        node.textContent = String(value);
      } else if (key === "html") {
        // Explicitly unsupported: keeps the XSS guarantee honest.
        throw new Error("[ol-pwa] raw html is not allowed in el()");
      } else if (key.startsWith("on") && typeof value === "string") {
        // Never accept inline handler strings.
        throw new Error("[ol-pwa] inline handler strings are not allowed in el()");
      } else if (key === "style" && typeof value === "string") {
        node.setAttribute("style", value);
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
  if (typeof children === "string") {
    parent.appendChild(document.createTextNode(children));
    return;
  }
  parent.appendChild(children);
}

/** Inline SVG helper: builds icons from trusted, hard-coded path data only. */
export function svgIcon(pathData: string, opts?: { viewBox?: string; strokeWidth?: number }): SVGSVGElement {
  const SVG_NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", opts?.viewBox ?? "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", String(opts?.strokeWidth ?? 1.8));
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  svg.classList.add("ol-pwa-icon");

  const path = document.createElementNS(SVG_NS, "path");
  path.setAttribute("d", pathData);
  svg.appendChild(path);
  return svg;
}

/** Create or reuse the single theme container that sits next to `#root`. */
export function getPwaRoot(): HTMLElement {
  const existing = document.getElementById(PWA_ROOT_ID);
  if (existing) return existing;

  const root = document.createElement("div");
  root.id = PWA_ROOT_ID;
  root.setAttribute(PWA_ROOT_ATTR, "true");
  // Attach to <body> as a sibling of #root — never inside it (SolidJS owns that subtree).
  document.body.appendChild(root);
  return root;
}

export function removePwaRoot(): void {
  document.getElementById(PWA_ROOT_ID)?.remove();
}

export function setAttr(node: Element, name: string, value: AttrValue): void {
  if (value === null || value === undefined || value === false) node.removeAttribute(name);
  else node.setAttribute(name, value === true ? "" : String(value));
}

export function toggleClass(node: Element, className: string, on: boolean): void {
  node.classList.toggle(className, on);
}

/** Run `fn` once the DOM is parsed. */
export function onDomReady(fn: () => void): void {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", fn, { once: true });
  } else {
    fn();
  }
}

/** Focus trap helper used by the drawer / shortcuts dialog. */
export function trapFocus(container: HTMLElement): () => void {
  const SELECTOR =
    'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key !== "Tab") return;
    const focusables = Array.from(container.querySelectorAll<HTMLElement>(SELECTOR)).filter(
      (node) => node.offsetParent !== null || node === document.activeElement,
    );
    if (focusables.length === 0) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    const active = document.activeElement;

    if (event.shiftKey && (active === first || !container.contains(active))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  };

  container.addEventListener("keydown", onKeyDown);
  return () => container.removeEventListener("keydown", onKeyDown);
}
