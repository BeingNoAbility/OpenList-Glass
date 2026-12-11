import { getBridge } from "../core/bridge";
import { getPwaRoot, el } from "../core/dom-root";
import { t } from "../core/i18n";
import { icon } from "../core/icons";
import { isMobileViewport, watchMedia } from "../core/platform";
import { getCurrentDirPath, getCurrentRoute, onRouteChange } from "../core/route";
import { SELECTORS, query } from "../core/selectors";
import type { ModuleLifecycle, RouteKind } from "../types/config";
import { getAppearanceDrawer, onDrawerOpenChange } from "./appearance-drawer";
import { getFavoritesSheet, onFavoritesOpenChange } from "./favorites-sheet";
import { createDisposer } from "./ui-kit";
import { getInstallState, onInstallStateChange } from "./pwa";

interface TabItem {
  key: string;
  label: string;
  iconName: Parameters<typeof icon>[0];
  onClick(): void;
  isActive(): boolean;
  badge?: boolean;
}

const HIDDEN_ROUTES: RouteKind[] = ["manage", "login"];

export function createBottomNav(): ModuleLifecycle {
  let bar: HTMLElement | null = null;
  let renderedTabSignature = "";
  const tabElements = new Map<
    string,
    {
      button: HTMLButtonElement;
      iconWrap: HTMLElement;
      labelEl: HTMLElement;
      iconName: TabItem["iconName"];
      handler: () => void;
    }
  >();

  const disposer = createDisposer();
  const unsubs: Array<() => void> = [];
  const bridge = getBridge();

  function buildTabs(): TabItem[] {
    const path = getCurrentDirPath();
    const inSubdir = path !== "/" && path.replace(/\/+$/, "") !== "";
    const favOpen = getFavoritesSheet()?.isOpen() ?? false;

    const tabs: TabItem[] = [
      {
        key: "back",
        label: inSubdir ? t("nav.back") : t("nav.files"),
        iconName: inSubdir ? "back" : "folder",
        onClick: () => {
          if (inSubdir) bridge.navigateParent();
          else bridge.navigate("/");
        },
        isActive: () => !inSubdir && getCurrentRoute() === "home" && !favOpen,
      },
      {
        key: "search",
        label: t("nav.search"),
        iconName: "search",
        onClick: () => bridge.openSearch(),
        isActive: () => false,
      },
    ];

    if (bridge.isMediaEnabled() || getCurrentRoute() === "media") {
      const onMedia = getCurrentRoute() === "media";
      tabs.push({
        key: "media",
        label: t("nav.media"),
        iconName: "media",
        onClick: () => bridge.navigate(onMedia ? "/" : "/@media/video"),
        isActive: () => onMedia && !favOpen,
      });
    }

    tabs.push(
      {
        key: "favorites",
        label: t("nav.favorites"),
        iconName: "star",
        onClick: () => getFavoritesSheet()?.toggle(),
        isActive: () => getFavoritesSheet()?.isOpen() ?? false,
      },
      {
        key: "appearance",
        label: t("nav.appearance"),
        iconName: "palette",
        onClick: () => getAppearanceDrawer()?.open(),
        isActive: () => getAppearanceDrawer()?.isOpen() ?? false,
        badge: getInstallState().canInstall,
      },
    );

    return tabs;
  }

  function render(): void {
    if (!bar) return;
    const tabs = buildTabs();
    const signature = tabs.map((tab) => tab.key).join("|");

    // Patch buttons in-place when the tab set hasn't changed, preserving focus & press animations.
    if (signature === renderedTabSignature && tabElements.size === tabs.length) {
      for (const tab of tabs) {
        const entry = tabElements.get(tab.key);
        if (!entry) continue;
        entry.handler = tab.onClick;
        if (entry.iconName !== tab.iconName) {
          entry.iconWrap.replaceChildren(icon(tab.iconName));
          entry.iconName = tab.iconName;
        }
        entry.labelEl.textContent = tab.label;
        entry.button.setAttribute("aria-label", tab.label);
        if (tab.isActive()) entry.button.setAttribute("aria-current", "page");
        else entry.button.removeAttribute("aria-current");

        const existingBadge = entry.button.querySelector(".ol-pwa-tabbar-badge");
        if (tab.badge && !existingBadge) {
          entry.button.appendChild(el("span", { class: "ol-pwa-tabbar-badge", "aria-hidden": "true" }));
        } else if (!tab.badge && existingBadge) {
          existingBadge.remove();
        }
      }
      return;
    }

    renderedTabSignature = signature;
    tabElements.clear();
    bar.replaceChildren();
    for (const tab of tabs) {
      const iconWrap = el("span", { class: "ol-pwa-tabbar-icon" }, icon(tab.iconName));
      const labelEl = el("span", { class: "ol-pwa-tabbar-label", text: tab.label });
      const button = el(
        "button",
        {
          class: "ol-pwa-tabbar-item",
          type: "button",
          "data-ol-pwa-tab": tab.key,
          "aria-current": tab.isActive() ? "page" : null,
          "aria-label": tab.label,
        },
        [iconWrap, labelEl],
      );

      if (tab.badge) {
        button.appendChild(el("span", { class: "ol-pwa-tabbar-badge", "aria-hidden": "true" }));
      }

      const entry = { button, iconWrap, labelEl, iconName: tab.iconName, handler: tab.onClick };
      tabElements.set(tab.key, entry);
      button.addEventListener("click", () => {
        entry.handler();
        window.setTimeout(update, 0);
      });
      bar.appendChild(button);
    }
  }

  function update(): void {
    if (!bar) return;
    const route = getCurrentRoute();
    const visible = isMobileViewport() && !HIDDEN_ROUTES.includes(route);
    bar.dataset.visible = visible ? "true" : "false";
    render();
  }

  function mount(): void {
    const root = getPwaRoot();
    bar = el("nav", {
      class: "ol-pwa-tabbar",
      "data-visible": "false",
      role: "navigation",
      "aria-label": t("nav.aria"),
    });
    root.appendChild(bar);

    update();

    // Native iOS feel: hide the bar while scrolling down, reveal on scroll up.
    let lastY = window.scrollY;
    let ticking = false;

    unsubs.push(
      onRouteChange(() => {
        // Always reveal the tab bar on route transitions so entering a short non-scrollable
        // folder can never strand the bar offscreen.
        if (bar) bar.dataset.collapsed = "false";
        lastY = window.scrollY;
        update();
      }),
    );
    unsubs.push(bridge.onMediaEnabled(() => update()));
    unsubs.push(onDrawerOpenChange(() => update()));
    unsubs.push(onFavoritesOpenChange(() => update()));
    unsubs.push(watchMedia("(max-width: 768px)", () => update()));
    unsubs.push(
      onInstallStateChange(() => {
        if (bar) update();
      }),
    );

    const onScroll = (): void => {
      if (ticking) return;
      ticking = true;
      window.requestAnimationFrame(() => {
        ticking = false;
        if (!bar || bar.dataset.visible !== "true") return;
        const y = window.scrollY;
        const delta = y - lastY;
        if (Math.abs(delta) < 8) return;
        bar.dataset.collapsed = y > 120 && delta > 0 ? "true" : "false";
        lastY = y;
      });
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    disposer.add(() => window.removeEventListener("scroll", onScroll));

    document.documentElement.style.setProperty(
      "--ol-tabbar-h",
      `${bar.getBoundingClientRect().height || 60}px`,
    );
    disposer.add(() => document.documentElement.style.removeProperty("--ol-tabbar-h"));
  }

  function unmount(): void {
    for (const unsub of unsubs) unsub();
    unsubs.length = 0;
    disposer.dispose();
    bar?.remove();
    bar = null;
    renderedTabSignature = "";
    tabElements.clear();
  }

  return { id: "bottomNav", mount, unmount };
}

/** Exported for tests: is the bar currently painted? */
export function isBottomNavVisible(): boolean {
  const node = query<HTMLElement>(SELECTORS.pwaTabbar);
  return !!node && node.dataset.visible === "true";
}
