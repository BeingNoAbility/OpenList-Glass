import {
  getFavorites,
  getRecentDirs,
  isFavorite,
  normalizeBookmarkPath,
  pushRecentDir,
  subscribeBookmarks,
  toggleFavorite,
} from "../core/bookmarks";
import { getBridge } from "../core/bridge";
import { getUserPrefs, subscribePrefs, updateUserPrefs } from "../core/config";
import { el, getPwaRoot } from "../core/dom-root";
import { formatTruncated, t } from "../core/i18n";
import { icon } from "../core/icons";
import { isMobileViewport, watchMedia } from "../core/platform";
import { getCurrentDirPath, isBrowsingRoute, onRouteChange } from "../core/route";
import { SELECTORS, query } from "../core/selectors";
import type { ModuleLifecycle } from "../types/config";
import type { OpenListObj } from "../types/openlist";
import { getAppearanceDrawer } from "./appearance-drawer";
import { createDisposer } from "./ui-kit";
import { getInstallState, onInstallStateChange } from "./pwa";

const RECENT_MAX = 5;
const DESKTOP_MIN = 1120;
const MAX_TREE_ITEMS = 120;

function normalizeDirPath(raw: string): string {
  return normalizeBookmarkPath(raw);
}

/**
 * OpenList mounts its own media-library sidebar as an unclassed `<aside>` inside
 * `#root` whenever the media library is enabled — on *every* route, not just
 * `/@media`. Two side rails would look broken, so the theme's sidebar yields.
 */
function nativeSidebarPresent(): boolean {
  const aside = query<HTMLElement>(SELECTORS.nativeSidebar);
  if (!aside) return false;
  return aside.getBoundingClientRect().width > 0;
}

export function readRecentDirs() {
  return getRecentDirs(RECENT_MAX);
}

export function createDesktopSidebar(): ModuleLifecycle {
  const bridge = getBridge();
  const disposer = createDisposer();
  const unsubs: Array<() => void> = [];

  let sidebar: HTMLElement | null = null;
  let toggleButton: HTMLElement | null = null;
  let body: HTMLElement | null = null;
  let resizer: HTMLElement | null = null;
  let installBtn: HTMLButtonElement | null = null;
  let starBtn: HTMLButtonElement | null = null;

  const expanded = new Set<string>();
  const dirCache = new Map<string, OpenListObj[]>();

  function isDesktop(): boolean {
    return window.innerWidth >= DESKTOP_MIN && !isMobileViewport();
  }

  function isVisibleRoute(): boolean {
    return isBrowsingRoute();
  }

  /**
   * Two rails never look right. On file routes the native media-library sidebar
   * is pure media navigation, so the theme's file-tree sidebar takes the rail and
   * the native one is collapsed by CSS (see layout.css). On `/@media` the media
   * sidebar owns the rail and the theme sidebar steps aside entirely.
   */
  function nativeSidebarHasRail(): boolean {
    return nativeSidebarPresent() && document.documentElement.dataset.olRoute === "media";
  }

  function isOpen(): boolean {
    return getUserPrefs().desktopSidebarOpen;
  }

  function syncInstallButton(): void {
    if (!installBtn) return;
    installBtn.hidden = !getInstallState().canInstall;
  }

  function syncStarButton(): void {
    if (!starBtn) return;
    const starred = isFavorite(getCurrentDirPath());
    starBtn.setAttribute("aria-pressed", starred ? "true" : "false");
    starBtn.title = starred ? t("fav.addedCurrent") : t("fav.addCurrent");
  }

  function applyState(): void {
    const root = document.documentElement;
    const mounted = isDesktop() && isVisibleRoute() && !nativeSidebarHasRail();
    root.dataset.olSidebar = mounted && isOpen() ? "open" : "closed";
    root.style.setProperty("--ol-sidebar-w", `${getUserPrefs().desktopSidebarWidth}px`);

    if (sidebar) sidebar.dataset.mounted = mounted ? "true" : "false";
    if (sidebar) sidebar.dataset.open = mounted && isOpen() ? "true" : "false";
    if (toggleButton) toggleButton.dataset.visible = mounted && !isOpen() ? "true" : "false";
    if (sidebar) sidebar.setAttribute("aria-hidden", mounted && isOpen() ? "false" : "true");
    syncInstallButton();
    syncStarButton();
  }

  function sidebarItem(
    label: string,
    iconName: Parameters<typeof icon>[0],
    onClick: () => void,
    isActive: boolean,
  ): HTMLElement {
    const button = el("button", {
      class: "ol-pwa-sidebar-item",
      type: "button",
      "aria-current": isActive ? "page" : null,
      title: label,
    });
    button.appendChild(icon(iconName));
    button.appendChild(el("span", { class: "ol-pwa-sidebar-label", text: label }));
    button.addEventListener("click", onClick);
    return button;
  }

  async function loadChildren(path: string): Promise<OpenListObj[]> {
    const cached = dirCache.get(path);
    if (cached) return cached;
    const dirs = await bridge.listDirs(path);
    // Do not cache transient null failures (e.g. plugin not ready yet).
    if (dirs === null) return [];
    dirCache.set(path, dirs);
    return dirs;
  }

  function renderTreeChildren(path: string, container: HTMLElement, depth: number): void {
    void loadChildren(path).then((dirs) => {
      if (!container.isConnected) return;
      container.replaceChildren();
      if (dirs.length === 0) {
        container.appendChild(el("div", { class: "ol-pwa-sidebar-empty", text: t("sidebar.empty") }));
        return;
      }

      const currentNormalized = normalizeDirPath(getCurrentDirPath());
      const visibleDirs = dirs.slice(0, MAX_TREE_ITEMS);

      for (const dir of visibleDirs) {
        const childPath = path === "/" ? `/${dir.name}` : `${path}/${dir.name}`;
        const isExpanded = expanded.has(childPath);
        const current = currentNormalized === normalizeDirPath(childPath);

        const node = el("div", { class: "ol-pwa-sidebar-tree" });
        const row = el("div", { class: "ol-pwa-sidebar-row" });

        const twisty = el("button", {
          class: "ol-pwa-sidebar-twisty",
          type: "button",
          "data-expanded": isExpanded ? "true" : "false",
          "aria-expanded": isExpanded ? "true" : "false",
          "aria-label": `${isExpanded ? t("sidebar.collapseFolder") : t("sidebar.expandFolder")} ${dir.name}`,
        });
        twisty.appendChild(icon("chevronRight"));
        twisty.addEventListener("click", (event) => {
          event.stopPropagation();
          if (expanded.has(childPath)) expanded.delete(childPath);
          else expanded.add(childPath);
          render();
        });

        const button = el("button", {
          class: "ol-pwa-sidebar-item",
          type: "button",
          "aria-current": current ? "page" : null,
          "data-path": childPath,
          title: dir.name,
        });
        button.appendChild(icon("folder"));
        button.appendChild(el("span", { class: "ol-pwa-sidebar-label", text: dir.name }));
        button.addEventListener("click", () => {
          expanded.add(childPath);
          bridge.navigate(childPath);
          render();
        });

        row.appendChild(twisty);
        row.appendChild(button);
        node.appendChild(row);

        if (isExpanded) {
          const children = el("div", { class: "ol-pwa-sidebar-tree-children" });
          node.appendChild(children);
          renderTreeChildren(childPath, children, depth + 1);
        }

        container.appendChild(node);
      }

      if (dirs.length > MAX_TREE_ITEMS) {
        container.appendChild(
          el("div", {
            class: "ol-pwa-sidebar-empty",
            text: formatTruncated(MAX_TREE_ITEMS, dirs.length),
          }),
        );
      }
    });
  }

  function render(): void {
    if (!body) return;
    body.replaceChildren();
    const currentNormalized = normalizeDirPath(getCurrentDirPath());

    // Quick entries
    const quick = el("div", { class: "ol-pwa-sidebar-section" });
    quick.appendChild(el("div", { class: "ol-pwa-sidebar-section-label", text: t("sidebar.quick") }));
    quick.appendChild(
      sidebarItem(t("sidebar.root"), "home", () => bridge.navigate("/"), currentNormalized === "/"),
    );
    if (bridge.isMediaEnabled()) {
      quick.appendChild(
        sidebarItem(
          t("sidebar.media"),
          "media",
          () => bridge.navigate("/@media/video"),
          currentNormalized.startsWith("/@media"),
        ),
      );
    }
    body.appendChild(quick);

    // Favorite directories (synced with mobile Favorites sheet)
    const favs = getFavorites();
    if (favs.length > 0) {
      const favSection = el("div", { class: "ol-pwa-sidebar-section" });
      favSection.appendChild(el("div", { class: "ol-pwa-sidebar-section-label", text: t("sidebar.favorites") }));
      for (const dir of favs) {
        favSection.appendChild(
          sidebarItem(
            dir.path === "/" ? t("sidebar.root") : dir.label,
            "star",
            () => bridge.navigate(dir.path),
            currentNormalized === normalizeDirPath(dir.path),
          ),
        );
      }
      body.appendChild(favSection);
    }

    // Recent directories
    const recent = readRecentDirs();
    if (recent.length > 0) {
      const recentSection = el("div", { class: "ol-pwa-sidebar-section" });
      recentSection.appendChild(el("div", { class: "ol-pwa-sidebar-section-label", text: t("sidebar.recent") }));
      for (const dir of recent) {
        recentSection.appendChild(
          sidebarItem(
            dir.label,
            "clock",
            () => bridge.navigate(dir.path),
            currentNormalized === normalizeDirPath(dir.path),
          ),
        );
      }
      body.appendChild(recentSection);
    }

    // Directory tree
    const tree = el("div", { class: "ol-pwa-sidebar-section" });
    tree.appendChild(el("div", { class: "ol-pwa-sidebar-section-label", text: t("sidebar.dirs") }));
    const treeRoot = el("div", { class: "ol-pwa-sidebar-tree" });
    tree.appendChild(treeRoot);
    body.appendChild(tree);
    renderTreeChildren("/", treeRoot, 0);
  }

  function attachResizer(): void {
    if (!sidebar) return;
    resizer = el("div", {
      class: "ol-pwa-sidebar-resizer",
      role: "separator",
      "aria-orientation": "vertical",
      "aria-label": t("sidebar.resize"),
      tabindex: "0",
    });
    sidebar.appendChild(resizer);

    let dragging = false;
    let startX = 0;
    let startWidth = 0;

    const onPointerDown = (event: PointerEvent): void => {
      dragging = true;
      startX = event.clientX;
      startWidth = getUserPrefs().desktopSidebarWidth;
      resizer?.setAttribute("data-dragging", "true");
      resizer?.setPointerCapture(event.pointerId);
      event.preventDefault();
    };

    const onPointerMove = (event: PointerEvent): void => {
      if (!dragging) return;
      const next = Math.min(360, Math.max(200, startWidth + (event.clientX - startX)));
      document.documentElement.style.setProperty("--ol-sidebar-w", `${Math.round(next)}px`);
    };

    const onPointerUp = (event: PointerEvent): void => {
      if (!dragging) return;
      dragging = false;
      resizer?.removeAttribute("data-dragging");
      resizer?.releasePointerCapture(event.pointerId);
      const width = Number.parseFloat(
        getComputedStyle(document.documentElement).getPropertyValue("--ol-sidebar-w"),
      );
      updateUserPrefs({ desktopSidebarWidth: Math.round(width) });
    };

    const onKeyDown = (event: KeyboardEvent): void => {
      const current = getUserPrefs().desktopSidebarWidth;
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        event.preventDefault();
        const next = current + (event.key === "ArrowRight" ? 16 : -16);
        updateUserPrefs({ desktopSidebarWidth: next });
      }
    };

    resizer.addEventListener("pointerdown", onPointerDown);
    resizer.addEventListener("pointermove", onPointerMove);
    resizer.addEventListener("pointerup", onPointerUp);
    resizer.addEventListener("pointercancel", onPointerUp);
    resizer.addEventListener("keydown", onKeyDown);

    disposer.add(() => {
      resizer?.removeEventListener("pointerdown", onPointerDown);
      resizer?.removeEventListener("pointermove", onPointerMove);
      resizer?.removeEventListener("pointerup", onPointerUp);
      resizer?.removeEventListener("pointercancel", onPointerUp);
      resizer?.removeEventListener("keydown", onKeyDown);
    });
  }

  function buildSidebar(): HTMLElement {
    const node = el("aside", {
      class: "ol-pwa-sidebar",
      "data-mounted": "false",
      "data-open": "false",
      "aria-label": t("sidebar.aria"),
      "aria-hidden": "true",
    });

    const siteTitle = (document.title || "OpenList").split(" - ")[0].trim() || "OpenList";
    const head = el("div", { class: "ol-pwa-sidebar-head" }, [
      el("div", { class: "ol-pwa-sidebar-brand" }, [
        el("span", { class: "ol-pwa-sidebar-brand-dot", "aria-hidden": "true" }),
        el("h2", { class: "ol-pwa-sidebar-title", text: siteTitle }),
      ]),
    ]);
    const collapse = el("button", {
      class: "ol-pwa-btn ol-pwa-btn--icon ol-pwa-btn--ghost",
      type: "button",
      "aria-label": t("sidebar.collapse"),
      title: `${t("sidebar.collapse")} (Ctrl/Cmd + B)`,
    });
    collapse.appendChild(icon("sidebar"));
    collapse.addEventListener("click", () => {
      updateUserPrefs({ desktopSidebarOpen: false });
    });
    head.appendChild(collapse);
    node.appendChild(head);

    body = el("div", { class: "ol-pwa-sidebar-body" });
    node.appendChild(body);

    const foot = el("div", { class: "ol-pwa-sidebar-foot" });
    const appearance = el("button", {
      class: "ol-pwa-btn ol-pwa-btn--icon ol-pwa-btn--ghost",
      type: "button",
      "data-ol-action": "appearance",
      "aria-label": t("drawer.aria"),
      title: `${t("drawer.aria")} (Ctrl/Cmd + ,)`,
    });
    appearance.appendChild(icon("palette"));
    appearance.addEventListener("click", () => getAppearanceDrawer()?.open());
    foot.appendChild(appearance);

    installBtn = el("button", {
      class: "ol-pwa-btn ol-pwa-btn--icon ol-pwa-btn--ghost",
      type: "button",
      "aria-label": t("pwa.installTitle"),
      title: t("pwa.installTitle"),
    });
    installBtn.appendChild(icon("install"));
    installBtn.hidden = !getInstallState().canInstall;
    installBtn.addEventListener("click", () => getAppearanceDrawer()?.open());
    foot.appendChild(installBtn);

    starBtn = el("button", {
      class: "ol-pwa-btn ol-pwa-btn--icon ol-pwa-btn--ghost",
      type: "button",
      "aria-label": t("fav.addCurrent"),
      title: t("fav.addCurrent"),
      "aria-pressed": "false",
    });
    starBtn.appendChild(icon("star"));
    starBtn.addEventListener("click", () => {
      toggleFavorite(getCurrentDirPath());
      syncStarButton();
    });
    foot.appendChild(starBtn);

    const refresh = el("button", {
      class: "ol-pwa-btn ol-pwa-btn--icon ol-pwa-btn--ghost",
      type: "button",
      "aria-label": t("sidebar.refresh"),
      title: t("sidebar.refresh"),
    });
    refresh.appendChild(icon("refresh"));
    refresh.addEventListener("click", () => {
      dirCache.clear();
      bridge.triggerRefresh();
      render();
    });
    foot.appendChild(refresh);
    node.appendChild(foot);

    return node;
  }

  function mount(): void {
    const root = getPwaRoot();
    sidebar = buildSidebar();
    root.appendChild(sidebar);
    attachResizer();

    toggleButton = el("button", {
      class: "ol-pwa-sidebar-toggle",
      type: "button",
      "aria-label": t("sidebar.expand"),
      title: `${t("sidebar.expand")} (Ctrl/Cmd + B)`,
      "data-visible": "false",
    });
    toggleButton.appendChild(icon("sidebar"));
    toggleButton.addEventListener("click", () => {
      updateUserPrefs({ desktopSidebarOpen: true });
    });
    root.appendChild(toggleButton);

    unsubs.push(
      onRouteChange(() => {
        applyState();
        const path = getCurrentDirPath();
        if (path && path !== "/" && !path.startsWith("/@")) pushRecentDir(path);
        if (isDesktop() && isVisibleRoute() && isOpen()) render();
      }),
    );
    unsubs.push(
      watchMedia(`(min-width: ${DESKTOP_MIN}px)`, () => {
        applyState();
        if (isDesktop() && isVisibleRoute() && isOpen()) render();
      }),
    );
    unsubs.push(
      subscribePrefs(() => {
        applyState();
        if (isDesktop() && isVisibleRoute() && isOpen()) render();
      }),
    );
    unsubs.push(
      onInstallStateChange(() => {
        syncInstallButton();
      }),
    );
    unsubs.push(
      subscribeBookmarks(() => {
        syncStarButton();
        if (isDesktop() && isVisibleRoute() && isOpen()) render();
      }),
    );

    applyState();
    const path = getCurrentDirPath();
    if (path && path !== "/" && !path.startsWith("/@")) pushRecentDir(path);
    if (isDesktop() && isVisibleRoute() && isOpen()) render();
  }

  function unmount(): void {
    for (const unsub of unsubs) unsub();
    unsubs.length = 0;
    disposer.dispose();
    sidebar?.remove();
    toggleButton?.remove();
    sidebar = null;
    toggleButton = null;
    body = null;
    resizer = null;
    installBtn = null;
    starBtn = null;
    dirCache.clear();
    expanded.clear();
    delete document.documentElement.dataset.olSidebar;
    document.documentElement.style.removeProperty("--ol-sidebar-w");
  }

  return { id: "desktopSidebar", mount, unmount };
}
