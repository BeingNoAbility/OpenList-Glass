import { getBridge } from "../core/bridge";
import { updateUserPrefs } from "../core/config";
import { getPwaRoot, el } from "../core/dom-root";
import { t } from "../core/i18n";
import { icon } from "../core/icons";
import { isMobileViewport, watchMedia } from "../core/platform";
import { getCurrentDirPath, getCurrentRoute, onRouteChange } from "../core/route";
import { SELECTORS, query } from "../core/selectors";
import { getCurrentTheme, onThemeChange, setColorMode } from "../core/theme-sync";
import type { ModuleLifecycle, RouteKind } from "../types/config";
import { getAppearanceDrawer } from "./appearance-drawer";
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
  let badgeDot: HTMLElement | null = null;
  const disposer = createDisposer();
  const unsubs: Array<() => void> = [];

  const bridge = getBridge();

  function buildTabs(): TabItem[] {
    const path = getCurrentDirPath();
    const inSubdir = path !== "/" && path.replace(/\/+$/, "") !== "";

    const tabs: TabItem[] = [
      {
        key: "back",
        label: inSubdir ? t("nav.back") : t("nav.files"),
        iconName: inSubdir ? "back" : "folder",
        onClick: () => {
          if (inSubdir) bridge.navigateParent();
          else bridge.navigate("/");
        },
        isActive: () => !inSubdir && getCurrentRoute() === "home",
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
        isActive: () => onMedia,
      });
    }

    const isDark = getCurrentTheme() === "dark";
    tabs.push(
      {
        key: "theme",
        label: isDark ? t("nav.light") : t("nav.dark"),
        iconName: isDark ? "sun" : "moon",
        onClick: () => {
          const next = getCurrentTheme() === "dark" ? "light" : "dark";
          updateUserPrefs({ colorMode: next });
          setColorMode(next);
        },
        isActive: () => false,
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
    bar.replaceChildren();
    for (const tab of buildTabs()) {
      const button = el(
        "button",
        {
          class: "ol-pwa-tabbar-item",
          type: "button",
          "data-ol-pwa-tab": tab.key,
          "aria-current": tab.isActive() ? "page" : null,
          "aria-label": tab.label,
        },
        [
          el("span", { class: "ol-pwa-tabbar-icon" }, icon(tab.iconName)),
          el("span", { class: "ol-pwa-tabbar-label", text: tab.label }),
        ],
      );

      if (tab.badge) {
        badgeDot = el("span", { class: "ol-pwa-tabbar-badge", "aria-hidden": "true" });
        button.appendChild(badgeDot);
      }

      button.addEventListener("click", () => {
        tab.onClick();
        // Tabs that only open a dialog should not look "selected".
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

    unsubs.push(onRouteChange(() => update()));
    unsubs.push(onThemeChange(() => update()));
    unsubs.push(watchMedia("(max-width: 768px)", () => update()));
    unsubs.push(
      onInstallStateChange(() => {
        if (bar) update();
      }),
    );

    // Native iOS feel: hide the bar while scrolling down, reveal on scroll up.
    let lastY = window.scrollY;
    let ticking = false;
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

    // Keep the toolbar orb / center toolbar clear of the bar even when the
    // native stylesheet uses inline styles for `bottom`.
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
    badgeDot = null;
  }

  return { id: "bottomNav", mount, unmount };
}

/** Exported for tests: is the bar currently painted? */
export function isBottomNavVisible(): boolean {
  const node = query<HTMLElement>(SELECTORS.pwaTabbar);
  return !!node && node.dataset.visible === "true";
}
