import { getPwaRoot, PWA_ROOT_ID } from "../core/dom-root";
import { MUSIC_BAR_CANDIDATE_TAG } from "../core/selectors";
import { onRouteChange } from "../core/route";
import type { ModuleLifecycle } from "../types/config";
import { createDisposer } from "./ui-kit";

/**
 * The native media library ships a persistent bottom music bar rendered with
 * inline styles (position: fixed; bottom: 0). It is not addressable by class,
 * so we locate it structurally and publish its height as `--ol-music-bar-offset`,
 * which the tab bar and page padding consume.
 */
function findMusicBar(): HTMLElement | null {
  const candidates = Array.from(
    document.querySelectorAll<HTMLElement>(MUSIC_BAR_CANDIDATE_TAG),
  );
  for (const node of candidates) {
    const style = node.getAttribute("style");
    if (!style) continue;
    if (!/position\s*:\s*fixed/i.test(style)) continue;
    if (!/bottom\s*:\s*0(px)?\s*(;|$)/i.test(style)) continue;
    if (!/z-index\s*:\s*"?1[0-9]{2}/i.test(style)) continue;
    if (node.closest(`#${PWA_ROOT_ID}`)) continue;
    // Heuristic: the player bar is full-width and short.
    const rect = node.getBoundingClientRect();
    if (rect.height > 0 && rect.height < 220) return node;
  }
  return null;
}

export function createMediaCompat(): ModuleLifecycle {
  const disposer = createDisposer();
  const unsubs: Array<() => void> = [];

  let observer: MutationObserver | null = null;
  let barHeight = 0;
  let pendingRaf = 0;

  function applyOffset(height: number): void {
    if (height === barHeight) return;
    barHeight = height;
    const root = document.documentElement;
    root.style.setProperty("--ol-music-bar-offset", `${Math.round(height)}px`);
    root.dataset.olMusicBar = height > 0 ? "visible" : "hidden";
  }

  function measure(): void {
    const route = document.documentElement.dataset.olRoute;
    if (route !== "media") {
      applyOffset(0);
      return;
    }
    const bar = findMusicBar();
    applyOffset(bar ? bar.getBoundingClientRect().height : 0);
  }

  function scheduleMeasure(): void {
    if (document.documentElement.dataset.olRoute !== "media") {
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
    observer = new MutationObserver(() => {
      scheduleMeasure();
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

  function syncRouteState(): void {
    if (document.documentElement.dataset.olRoute === "media") {
      startObserver();
      scheduleMeasure();
    } else {
      stopObserver();
      applyOffset(0);
    }
  }

  function mount(): void {
    // Ensure our own root exists so CSS custom properties are inherited from <html>.
    getPwaRoot();

    syncRouteState();
    disposer.add(() => stopObserver());

    unsubs.push(
      onRouteChange(() => {
        syncRouteState();
      }),
    );

    const onResize = (): void => {
      if (document.documentElement.dataset.olRoute === "media") scheduleMeasure();
    };
    window.addEventListener("resize", onResize);
    disposer.add(() => window.removeEventListener("resize", onResize));
  }

  function unmount(): void {
    if (pendingRaf) {
      window.cancelAnimationFrame(pendingRaf);
      pendingRaf = 0;
    }
    for (const unsub of unsubs) unsub();
    unsubs.length = 0;
    disposer.dispose();
    observer = null;
    barHeight = 0;
    document.documentElement.style.removeProperty("--ol-music-bar-offset");
    delete document.documentElement.dataset.olMusicBar;
  }

  return { id: "mediaCompat", mount, unmount };
}
