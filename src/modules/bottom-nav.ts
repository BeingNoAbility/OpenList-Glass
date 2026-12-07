import {
  clearRecentDirs,
  getFavorites,
  getRecentDirs,
  isFavorite,
  normalizeBookmarkPath,
  pushRecentDir,
  removeFavorite,
  removeRecentDir,
  subscribeBookmarks,
  toggleFavorite,
} from "../core/bookmarks";
import { getBridge } from "../core/bridge";
import { getPwaRoot, el } from "../core/dom-root";
import { t } from "../core/i18n";
import { icon } from "../core/icons";
import { isMobileViewport, watchMedia } from "../core/platform";
import { getCurrentDirPath, getCurrentRoute, onRouteChange } from "../core/route";
import { SELECTORS, query } from "../core/selectors";
import type { ModuleLifecycle, RouteKind } from "../types/config";
import { getAppearanceDrawer, onDrawerOpenChange } from "./appearance-drawer";
import {
  activateFocusTrap,
  attachSheetDragDismiss,
  createDisposer,
  createScrim,
  setSheetOpenState,
  showToast,
  type Disposer,
} from "./ui-kit";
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
  let favSheet: HTMLElement | null = null;
  let favBody: HTMLElement | null = null;
  let favScrim: ReturnType<typeof createScrim> | null = null;
  let releaseTrap: Disposer | null = null;
  let favOpen = false;
  let favTab: "favorites" | "recent" = "favorites";

  const disposer = createDisposer();
  const unsubs: Array<() => void> = [];
  const bridge = getBridge();

  function setFavOpen(next: boolean): void {
    if (!favSheet || !favScrim || next === favOpen) return;
    favOpen = next;
    favSheet.dataset.open = next ? "true" : "false";
    favSheet.setAttribute("aria-hidden", next ? "false" : "true");
    favScrim.setOpen(next);
    setSheetOpenState("favorites", next);

    if (next) {
      favSheet.removeAttribute("inert");
      renderFavSheet();
      releaseTrap = activateFocusTrap(favSheet);
    } else {
      releaseTrap?.();
      releaseTrap = null;
      favSheet.setAttribute("inert", "");
    }
    update();
  }

  function renderFavSheet(): void {
    if (!favBody) return;
    favBody.replaceChildren();

    const current = normalizeBookmarkPath(getCurrentDirPath());
    const canStar = !current.startsWith("/@manage") && !current.startsWith("/@login");

    if (canStar) {
      const actionRow = el("div", { class: "ol-pwa-fav-actions" });
      const starred = isFavorite(current);
      const starBtn = el(
        "button",
        {
          class: starred ? "ol-pwa-btn" : "ol-pwa-btn ol-pwa-btn--primary",
          type: "button",
          "data-ol-fav-toggle": "true",
          "aria-pressed": starred ? "true" : "false",
        },
        [
          icon("star"),
          el("span", { text: starred ? t("fav.addedCurrent") : t("fav.addCurrent") }),
        ],
      );
      starBtn.addEventListener("click", () => {
        toggleFavorite(current);
        renderFavSheet();
      });
      actionRow.appendChild(starBtn);

      if (current !== "/") {
        const homeBtn = el("button", { class: "ol-pwa-btn", type: "button" }, [
          icon("home"),
          el("span", { text: t("fav.home") }),
        ]);
        homeBtn.addEventListener("click", () => {
          setFavOpen(false);
          bridge.navigate("/");
        });
        actionRow.appendChild(homeBtn);
      }

      favBody.appendChild(actionRow);
    }

    // Segmented tab switch: Favorites / Recent
    const seg = el("div", { class: "ol-pwa-segmented", role: "tablist" });
    for (const key of ["favorites", "recent"] as const) {
      const btn = el("button", {
        type: "button",
        role: "tab",
        "data-fav-tab": key,
        "aria-selected": favTab === key ? "true" : "false",
        text: key === "favorites" ? t("fav.tabFavorites") : t("fav.tabRecent"),
      });
      btn.addEventListener("click", () => {
        favTab = key;
        renderFavSheet();
      });
      seg.appendChild(btn);
    }
    favBody.appendChild(seg);

    const list = el("div", { class: "ol-pwa-fav-list" });
    const items = favTab === "favorites" ? getFavorites() : getRecentDirs(8);

    if (favTab === "recent" && items.length > 0) {
      const clearBtn = el("button", {
        class: "ol-pwa-sidebar-clear",
        type: "button",
        "data-ol-recent-clear": "true",
        text: t("recent.clear"),
      });
      clearBtn.addEventListener("click", () => {
        clearRecentDirs();
        renderFavSheet();
        showToast(getPwaRoot(), t("recent.clearedToast"));
      });
      favBody.appendChild(el("div", { class: "ol-pwa-recent-bar" }, [clearBtn]));
    }

    if (items.length === 0) {
      list.appendChild(
        el("div", {
          class: "ol-pwa-fav-empty",
          text: favTab === "favorites" ? t("fav.emptyFavorites") : t("fav.emptyRecent"),
        }),
      );
    } else {
      for (const item of items) {
        const row = el("div", { class: "ol-pwa-fav-row" });
        const navBtn = el("button", {
          class: "ol-pwa-fav-item",
          type: "button",
          "data-fav-path": item.path,
        });
        navBtn.appendChild(icon(favTab === "favorites" ? "star" : "clock"));
        navBtn.appendChild(
          el("span", { class: "ol-pwa-fav-meta" }, [
            el("span", {
              class: "ol-pwa-fav-name",
              text: item.path === "/" ? t("sidebar.root") : item.label,
            }),
            el("span", { class: "ol-pwa-fav-path", text: item.path }),
          ]),
        );
        navBtn.addEventListener("click", () => {
          setFavOpen(false);
          bridge.navigate(item.path);
        });
        row.appendChild(navBtn);

        const isFav = favTab === "favorites";
        const rmBtn = el("button", {
          class: "ol-pwa-btn ol-pwa-btn--icon ol-pwa-btn--ghost",
          type: "button",
          "aria-label": isFav ? t("fav.remove") : t("recent.remove"),
          ...(isFav ? {} : { "data-recent-remove": item.path }),
        });
        rmBtn.appendChild(icon("close"));
        rmBtn.addEventListener("click", () => {
          if (isFav) removeFavorite(item.path);
          else removeRecentDir(item.path);
          renderFavSheet();
        });
        row.appendChild(rmBtn);

        list.appendChild(row);
      }
    }

    favBody.appendChild(list);
  }

  function buildFavSheet(): HTMLElement {
    const node = el("aside", {
      class: "ol-pwa-sheet ol-pwa-fav-sheet",
      "data-form": isMobileViewport() ? "sheet" : "panel",
      "data-open": "false",
      role: "dialog",
      "aria-modal": "true",
      "aria-label": t("fav.title"),
      "aria-hidden": "true",
    });

    node.appendChild(el("div", { class: "ol-pwa-sheet-handle", "aria-hidden": "true" }));

    const head = el("div", { class: "ol-pwa-drawer-head" }, [
      el("h2", { class: "ol-pwa-sheet-title", text: t("fav.title") }),
    ]);
    const close = el("button", {
      class: "ol-pwa-btn ol-pwa-btn--icon ol-pwa-btn--ghost",
      type: "button",
      "aria-label": t("drawer.close"),
    });
    close.appendChild(icon("close"));
    close.addEventListener("click", () => setFavOpen(false));
    head.appendChild(close);
    node.appendChild(head);

    favBody = el("div", { class: "ol-pwa-drawer-body" });
    node.appendChild(favBody);
    return node;
  }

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
        onClick: () => setFavOpen(!favOpen),
        isActive: () => favOpen,
      },
      {
        key: "appearance",
        label: t("nav.appearance"),
        iconName: "palette",
        onClick: () => {
          setFavOpen(false);
          getAppearanceDrawer()?.open();
        },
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

    favScrim = createScrim(root, () => setFavOpen(false));
    favSheet = buildFavSheet();
    favSheet.setAttribute("inert", "");
    root.appendChild(favSheet);
    disposer.add(attachSheetDragDismiss(favSheet, favBody, () => setFavOpen(false)));

    const onOpenFavEvent = (): void => setFavOpen(!favOpen);
    document.addEventListener("ol-pwa:open-favorites", onOpenFavEvent);
    disposer.add(() => document.removeEventListener("ol-pwa:open-favorites", onOpenFavEvent));

    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape" && favOpen) {
        event.preventDefault();
        setFavOpen(false);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    disposer.add(() => document.removeEventListener("keydown", onKeyDown));

    update();
    if (getCurrentRoute() === "home") pushRecentDir(getCurrentDirPath());

    // Native iOS feel: hide the bar while scrolling down, reveal on scroll up.
    let lastY = window.scrollY;
    let ticking = false;

    unsubs.push(
      onRouteChange((route) => {
        if (route === "home") pushRecentDir(getCurrentDirPath());
        // Always reveal the tab bar on route transitions so entering a short non-scrollable
        // folder can never strand the bar offscreen.
        if (bar) bar.dataset.collapsed = "false";
        lastY = window.scrollY;
        update();
        if (favOpen) renderFavSheet();
      }),
    );
    unsubs.push(
      onDrawerOpenChange(() => {
        update();
      }),
    );
    unsubs.push(
      subscribeBookmarks(() => {
        if (favOpen) renderFavSheet();
      }),
    );
    unsubs.push(
      watchMedia("(max-width: 768px)", () => {
        if (favSheet) favSheet.dataset.form = isMobileViewport() ? "sheet" : "panel";
        update();
      }),
    );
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
    setFavOpen(false);
    for (const unsub of unsubs) unsub();
    unsubs.length = 0;
    disposer.dispose();
    releaseTrap?.();
    releaseTrap = null;
    favScrim?.destroy();
    favScrim = null;
    favSheet?.remove();
    favSheet = null;
    favBody = null;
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
