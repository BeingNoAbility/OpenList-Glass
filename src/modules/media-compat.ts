import { getBridge } from "../core/bridge";
import { getPwaRoot, listen, PWA_ROOT_ID } from "../core/dom-root";
import * as SELECTORS from "../core/selectors";
import { MUSIC_BAR_CANDIDATES } from "../core/selectors";
import { onRouteChange } from "../core/route";
import type { ModuleLifecycle } from "../types/config";
import { createDisposer } from "./ui-kit";

/**
 * The native media library ships a persistent bottom music bar rendered at the
 * App root with inline styles (`position: fixed; bottom: 0; z-index: 150`).
 * Querying only shallow top-level App `div`s keeps measurement O(1) even on
 * directories with thousands of items.
 */
function findMusicBar(): HTMLElement | null {
  const candidates = document.querySelectorAll<HTMLElement>(MUSIC_BAR_CANDIDATES);
  for (let i = 0; i < candidates.length; i++) {
    const node = candidates[i];
    const style = node.getAttribute("style");
    if (!style || !/position\s*:\s*fixed/i.test(style) || !/bottom\s*:\s*0(px)?\s*(;|$)/i.test(style) || !/z-index\s*:\s*"?1\d\d/i.test(style) || node.closest(`#${PWA_ROOT_ID}`)) continue;
    const rect = node.getBoundingClientRect();
    if (rect.height > 0 && rect.height < 220) return node;
  }
  return null;
}

export function createMediaCompat(): ModuleLifecycle {
  const bridge = getBridge();
  const disposer = createDisposer();

  let observer: MutationObserver | null = null;
  let markedBar: HTMLElement | null = null;
  let barHeight = 0;
  let pendingRaf = 0;

  function syncMarkedBar(bar: HTMLElement | null): void {
    if (markedBar && markedBar !== bar) {
      delete markedBar.dataset.olMusicBar;
      markedBar = null;
    }
    if (bar) {
      bar.dataset.olMusicBar = "true";
      markedBar = bar;
    }
  }

  function shouldWatch(): boolean {
    const route = document.documentElement.dataset.olRoute;
    if (route === "manage" || route === "login") return false;
    return route === "media" || bridge.isMediaEnabled();
  }

  function applyOffset(height: number): void {
    if (height === barHeight) return;
    barHeight = height;
    const root = document.documentElement;
    root.style.setProperty("--ol-music-bar-offset", `${Math.round(height)}px`);
    root.dataset.olMusicBar = height > 0 ? "visible" : "hidden";
  }

  function measure(): void {
    if (!shouldWatch()) {
      syncMarkedBar(null);
      applyOffset(0);
      return;
    }
    const bar = findMusicBar();
    syncMarkedBar(bar);
    applyOffset(bar ? bar.getBoundingClientRect().height : 0);
  }

  function scheduleMeasure(): void {
    if (!shouldWatch()) {
      syncMarkedBar(null);
      if (barHeight !== 0) applyOffset(0);
      return;
    }
    if (pendingRaf) return;
    pendingRaf = window.requestAnimationFrame(() => {
      pendingRaf = 0;
      measure();
    });
  }

  function startObserver(): void {
    if (observer) return;
    observer = new MutationObserver((records) => {
      const relevant = records.some((rec) => {
        const target = rec.target instanceof Element ? rec.target : rec.target.parentElement;
        return !target || (!target.closest(`#${PWA_ROOT_ID}`) && !target.closest(SELECTORS.objBox));
      });
      if (relevant) scheduleMeasure();
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["style"],
    });
  }

  function stopObserver(): void {
    observer?.disconnect();
    observer = null;
  }

  function syncWatchState(): void {
    if (shouldWatch()) {
      startObserver();
      scheduleMeasure();
    } else {
      stopObserver();
      syncMarkedBar(null);
      applyOffset(0);
    }
  }

  function mount(): void {
    getPwaRoot();
    syncWatchState();
    disposer.add(stopObserver, onRouteChange(syncWatchState), bridge.onMediaEnabled(syncWatchState), listen(window, "resize", () => { if (shouldWatch()) scheduleMeasure(); }));
  }

  function unmount(): void {
    if (pendingRaf) {
      window.cancelAnimationFrame(pendingRaf);
      pendingRaf = 0;
    }
    disposer.dispose();
    observer = null;
    syncMarkedBar(null);
    barHeight = 0;
    document.documentElement.style.removeProperty("--ol-music-bar-offset");
    delete document.documentElement.dataset.olMusicBar;
  }

  return { id: "mediaCompat", mount, unmount };
}
