import { getBridge } from "../core/bridge";
import { getSiteConfig, getUserPrefs, subscribePrefs } from "../core/config";
import { el, getPwaRoot, listen } from "../core/dom-root";
import { icon } from "../core/icons";
import { isTouchDevice } from "../core/platform";
import { getCurrentRoute, hasFolderContainer } from "../core/route";
import { hasVisibleHopeOverlay, isInsideNoGesture } from "../core/selectors";
import type { ModuleLifecycle } from "../types/config";
import { canHardReload, createDisposer, hasActiveFocusTrap } from "./ui-kit";

const PULL_THRESHOLD = 72;
const PULL_LOCK_DISTANCE = 12;
const PULL_LOCK_RATIO = 1.6;
const PULL_MAX_TRAVEL = 96;

const SWIPE_LOCK_DISTANCE = 14;
const SWIPE_LOCK_RATIO = 1.8;
const SWIPE_THRESHOLD = 84;
const SWIPE_MAX_TRAVEL = 120;

type GestureMode = "none" | "pull" | "swipe";

function hasScrolledAncestor(target: EventTarget | null, axis: "x" | "y"): boolean {
  let node = target instanceof Element ? target : null;
  while (node && node !== document.body && node !== document.documentElement) {
    if (axis === "y") {
      if (node.scrollTop > 0 && node.scrollHeight > node.clientHeight + 1) return true;
    } else if (node.scrollLeft > 0 && node.scrollWidth > node.clientWidth + 2) {
      return true;
    }
    node = node.parentElement;
  }
  return false;
}

export function createGestures(): ModuleLifecycle {
  const bridge = getBridge();
  const disposer = createDisposer();

  let ptr: HTMLElement | null = null;
  let bubble: HTMLElement | null = null;

  let mode: GestureMode = "none";
  let startX = 0;
  let startY = 0;
  let startTarget: EventTarget | null = null;
  let tracking = false;
  let offMove: (() => void) | null = null;
  let refreshing = false;
  let refreshTimer = 0;

  function attachTouchMove(): void {
    if (!offMove) offMove = listen(document, "touchmove", onTouchMove as EventListener, { passive: false });
  }

  function detachTouchMove(): void {
    offMove?.();
    offMove = null;
  }

  function gesturesEnabled(): boolean {
    const site = getSiteConfig();
    if (!getUserPrefs().gesturesEnabled) return false;
    if (!isTouchDevice()) return false;
    const route = getCurrentRoute();
    if (route === "manage" || route === "login") return false;
    return site.enablePullToRefresh || site.enableSwipeBack;
  }

  function canPullOnRoute(): boolean {
    const route = getCurrentRoute();
    return (route === "home" || route === "share") && hasFolderContainer();
  }

  function pullEligible(target: EventTarget | null): boolean {
    return getSiteConfig().enablePullToRefresh && canPullOnRoute() && window.scrollY <= 0 && !hasScrolledAncestor(target, "y");
  }

  function swipeEligible(x: number, target: EventTarget | null): boolean {
    return getSiteConfig().enableSwipeBack && swipeHotZone(x) && bridge.parentPath() !== null && !hasScrolledAncestor(target, "x");
  }

  function swipeHotZone(x: number): boolean {
    // Only intercept edge-swipe back in installed PWA standalone mode.
    // In mobile browsers (Edge, Safari, Chrome), yield 100% to native browser/OS navigation.
    if (document.documentElement.dataset.olStandalone !== "true") return false;
    return x >= 0 && x <= 36;
  }

  function hasOpenOverlay(): boolean {
    return hasActiveFocusTrap() || hasVisibleHopeOverlay();
  }

  function reset(): void {
    mode = "none";
    tracking = false;
    startTarget = null;
    detachTouchMove();
    if (ptr) {
      ptr.dataset.active = "false";
      ptr.dataset.armed = "false";
      ptr.dataset.refreshing = "false";
      ptr.style.transform = "";
    }
    if (bubble) {
      bubble.dataset.active = "false";
      bubble.dataset.armed = "false";
      bubble.style.transform = "";
      bubble.style.opacity = "";
    }
  }

  function onTouchStart(event: TouchEvent): void {
    if (refreshing) return;
    if (!gesturesEnabled()) return;
    if (hasOpenOverlay()) return;
    if (event.touches.length !== 1) return;
    if (isInsideNoGesture(event.target)) return;

    const touch = event.touches[0];
    // Yield bottom 64px to Edge/mobile browser bottom bar & our dock.
    if (touch.clientY > window.innerHeight - 64) return;
    if (!pullEligible(event.target) && !swipeEligible(touch.clientX, event.target)) return;

    startX = touch.clientX;
    startY = touch.clientY;
    startTarget = event.target;
    tracking = true;
    mode = "none";
    attachTouchMove();
  }

  function onTouchMove(event: TouchEvent): void {
    if (!tracking || refreshing) return;
    if (event.touches.length !== 1) {
      reset();
      return;
    }

    const touch = event.touches[0];
    const dx = touch.clientX - startX;
    const dy = touch.clientY - startY;

    if (mode === "none") {
      const pullCandidate =
        pullEligible(startTarget) && dy > PULL_LOCK_DISTANCE && Math.abs(dy) > Math.abs(dx) * PULL_LOCK_RATIO;
      const swipeCandidate =
        swipeEligible(startX, startTarget) && dx > SWIPE_LOCK_DISTANCE && Math.abs(dx) > Math.abs(dy) * SWIPE_LOCK_RATIO;

      if (pullCandidate) mode = "pull";
      else if (swipeCandidate) mode = "swipe";
      else if (Math.abs(dx) > 24 || Math.abs(dy) > 24) {
        tracking = false;
        detachTouchMove();
        return;
      } else {
        return;
      }
    }

    if (mode === "pull") {
      if (window.scrollY > 0 || dy <= 0 || hasScrolledAncestor(startTarget, "y")) {
        reset();
        return;
      }
      if (event.cancelable) event.preventDefault();
      const travel = Math.min(dy * 0.45, PULL_MAX_TRAVEL);
      if (ptr) {
        ptr.dataset.active = "true";
        ptr.dataset.armed = travel >= PULL_THRESHOLD * 0.45 ? "true" : "false";
        ptr.style.transform = `translateY(${Math.round(travel)}px)`;
      }
      return;
    }

    if (mode === "swipe") {
      if (event.cancelable) event.preventDefault();
      const travel = Math.min(dx * 0.55, SWIPE_MAX_TRAVEL);
      if (bubble) {
        bubble.dataset.active = "true";
        bubble.dataset.armed = travel >= SWIPE_THRESHOLD * 0.55 ? "true" : "false";
        bubble.style.transform = `translateX(${Math.round(travel)}px)`;
      }
    }
  }

  function onTouchEnd(event: TouchEvent): void {
    if (!tracking) return;
    const activeMode = mode;
    const touch = event.changedTouches[0];
    const dx = touch ? touch.clientX - startX : 0;
    const dy = touch ? touch.clientY - startY : 0;

    tracking = false;
    mode = "none";
    startTarget = null;
    detachTouchMove();

    if (activeMode === "pull") {
      const travel = Math.min(dy * 0.45, PULL_MAX_TRAVEL);
      if (travel >= PULL_THRESHOLD * 0.45) {
        refreshing = true;
        if (ptr) {
          ptr.dataset.refreshing = "true";
          ptr.dataset.armed = "false";
          ptr.style.transform = `translateY(${Math.round(PULL_THRESHOLD * 0.45)}px)`;
        }
        bridge.triggerRefresh(canHardReload());
        window.clearTimeout(refreshTimer);
        refreshTimer = window.setTimeout(() => {
          refreshTimer = 0;
          refreshing = false;
          reset();
        }, 620);
        return;
      }
      reset();
      return;
    }

    if (activeMode === "swipe") {
      const travel = Math.min(dx * 0.55, SWIPE_MAX_TRAVEL);
      if (travel >= SWIPE_THRESHOLD * 0.55) {
        bridge.navigateParent();
      }
      reset();
      return;
    }

    reset();
  }

  function onTouchCancel(): void {
    reset();
  }

  function mount(): void {
    if (!isTouchDevice()) return;

    const root = getPwaRoot();

    ptr = el("div", {
      class: "ol-pwa-ptr",
      "data-active": "false",
      "data-armed": "false",
      "data-refreshing": "false",
      "aria-hidden": "true",
    });
    ptr.appendChild(icon("refresh"));
    root.appendChild(ptr);

    bubble = el("div", {
      class: "ol-pwa-swipe-bubble",
      "data-active": "false",
      "data-armed": "false",
      "aria-hidden": "true",
    });
    bubble.appendChild(icon("back"));
    root.appendChild(bubble);

    const touchBindings: Array<[string, EventListener]> = [
      ["touchstart", onTouchStart as EventListener],
      ["touchend", onTouchEnd as EventListener],
      ["touchcancel", onTouchCancel as EventListener],
    ];
    disposer.add(detachTouchMove);
    for (const [ev, fn] of touchBindings) disposer.add(listen(document, ev, fn, { passive: true }));

    disposer.add(
      subscribePrefs(() => {
        if (!getUserPrefs().gesturesEnabled) reset();
      }),
    );
  }

  function unmount(): void {
    if (refreshTimer) {
      window.clearTimeout(refreshTimer);
      refreshTimer = 0;
    }
    disposer.dispose();
    ptr?.remove();
    bubble?.remove();
    ptr = null;
    bubble = null;
    reset();
    refreshing = false;
  }

  return { id: "gestures", mount, unmount };
}
