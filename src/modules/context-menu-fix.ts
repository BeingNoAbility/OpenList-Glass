import { listen } from "../core/dom-root";
import * as SELECTORS from "../core/selectors";
import { query, queryAll } from "../core/selectors";
import type { ManagedModuleLifecycle } from "./index";
import { createDisposer } from "./ui-kit";

/**
 * Normalizes upstream `solid-contextmenu` nested submenu behavior across touch,
 * hybrid touch+mouse, and desktop pointer devices:
 *   - suppresses disabled submenu triggers;
 *   - prevents touch synthetic `mouseenter + click` from self-cancelling on tap;
 *   - absorbs post-tap virtual-cursor `mouseleave` resets while cleaning up on real mouse takeover.
 */
export function createContextMenuFix(): ManagedModuleLifecycle {
  const disposer = createDisposer();

  let autoSub: Element | null = null;
  let tapTrigger: Element | null = null;
  let touchSub: Element | null = null;
  let autoAt = 0;
  let tapAt = 0;

  const parentItem = (el: Element): Element | null => el.parentElement?.closest(SELECTORS.ctxItem) ?? null;

  const dropSub = (el?: Element | null): void => {
    if (el && query(SELECTORS.ctxDirectSub, el)) el.dispatchEvent(new MouseEvent("mouseleave"));
  };

  const closeTouchSub = (keep?: EventTarget | null): void => {
    let cur = touchSub;
    touchSub = null;
    while (cur) {
      if (keep instanceof Node && cur.contains(keep)) {
        touchSub = cur;
        break;
      }
      dropSub(cur);
      cur = parentItem(cur);
    }
  };

  const clearMouseTouch = (e: Event): void => {
    const pt = (e as PointerEvent).pointerType;
    if (pt && pt !== "touch" && (tapTrigger || touchSub)) {
      autoSub = tapTrigger = null;
      closeTouchSub(e.target);
      touchSub = null;
    }
  };

  function mount(): void {
    const handlers: Array<[string, EventListener]> = [
      ["pointermove", clearMouseTouch],
      ["pointerdown", clearMouseTouch],
      [
        "contextmenu",
        () => {
          autoSub = tapTrigger = touchSub = null;
          for (const s of queryAll(SELECTORS.ctxSubmenu)) dropSub(s.parentElement);
        },
      ],
      [
        "touchstart",
        (e: Event) => {
          autoSub = null;
          tapAt = Date.now();
          const t = e.target;
          const row = t instanceof Element ? t.closest(SELECTORS.ctxItem) : null;
          closeTouchSub(t);
          if (row && touchSub === row) touchSub = parentItem(row);
          tapTrigger =
            row &&
            !row.matches(SELECTORS.ctxDisabled) &&
            !query(SELECTORS.ctxDirectSub, row) &&
            query(SELECTORS.ctxDirectArrow, row)
              ? row
              : null;
        },
      ],
      [
        "touchcancel",
        () => {
          tapTrigger = null;
        },
      ],
      [
        "mouseenter",
        (e: Event) => {
          const el = e.target;
          if (el instanceof Element && el.matches(SELECTORS.ctxItem)) {
            if (el.matches(SELECTORS.ctxDisabled)) e.stopImmediatePropagation();
            else if (!query(SELECTORS.ctxDirectSub, el) && query(SELECTORS.ctxDirectArrow, el)) {
              autoSub = el;
              autoAt = Date.now();
              if (el === tapTrigger && autoAt - tapAt < 500) touchSub = el;
            }
          }
        },
      ],
      [
        "click",
        (e: Event) => {
          const t = e.target;
          if (!(t instanceof Element)) return;
          const dis = t.closest(SELECTORS.ctxDisabled);
          const openSub = autoSub && query(SELECTORS.ctxDirectSub, autoSub);
          const row = t.closest(SELECTORS.ctxItem);
          if (
            dis ||
            (openSub &&
              autoSub!.contains(t) &&
              Date.now() - autoAt < 380 &&
              (tapTrigger === autoSub || !openSub.contains(t)))
          ) {
            if (!dis) autoSub = tapTrigger = null;
            e.preventDefault();
            e.stopPropagation();
          } else if (row && parentItem(row) && query(SELECTORS.ctxDirectArrow, row)) {
            if (query(SELECTORS.ctxDirectSub, row)) dropSub(row);
            else {
              row.dispatchEvent(new MouseEvent("mouseenter"));
              autoSub = null;
            }
            e.preventDefault();
            e.stopPropagation();
          }
        },
      ],
      [
        "mouseleave",
        (e: Event) => {
          const el = e.target;
          const rel = (e as MouseEvent).relatedTarget;
          if (
            touchSub &&
            el instanceof Element &&
            el.matches(SELECTORS.ctxItem) &&
            el.contains(touchSub) &&
            Date.now() - tapAt < 500 &&
            !el.parentElement?.contains(rel as Node)
          ) {
            e.stopImmediatePropagation();
          }
        },
      ],
    ];
    for (const [ev, fn] of handlers) {
      disposer.add(listen(document, ev, fn, true));
    }
  }

  function unmount(): void {
    disposer.dispose();
    autoSub = tapTrigger = touchSub = null;
    autoAt = tapAt = 0;
  }

  return { id: "contextMenuFix", mount, unmount };
}
