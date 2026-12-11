import {
  clearRecentDirs,
  getFavorites,
  getRecentDirs,
  isFavorite,
  normalizeBookmarkPath,
  removeFavorite,
  removeRecentDir,
  subscribeBookmarks,
  toggleFavorite,
} from "../core/bookmarks";
import { encodeNavPath, getBridge, getFolderPassword } from "../core/bridge";
import { getUserPrefs, subscribePrefs, updateUserPrefs } from "../core/config";
import { el, getPwaRoot } from "../core/dom-root";
import { formatTruncated, t } from "../core/i18n";
import { icon } from "../core/icons";
import { isMobileViewport, watchMedia } from "../core/platform";
import {
  getCurrentDirPath,
  getCurrentFolderTargetPath,
  getCurrentRoute,
  hasFolderContainer,
  isBrowsingRoute,
  onAppDomChange,
  onRouteChange,
} from "../core/route";
import { SELECTORS, query, queryAll } from "../core/selectors";
import type { ModuleLifecycle } from "../types/config";
import type { OpenListObj } from "../types/openlist";
import { getAppearanceDrawer } from "./appearance-drawer";
import { createDisposer, showToast } from "./ui-kit";
import { getInstallState, onInstallStateChange } from "./pwa";

const RECENT_MAX = 5;
const DESKTOP_MIN = 1120;
const MAX_TREE_ITEMS = 120;
const TOGGLE_CLEARANCE_X = 64;

function resolveSiteTitle(): string {
  const raw = (document.title || "").trim();
  if (!raw || raw === "Loading...") return "OpenList";
  // OpenList sets `<title>FolderName | SiteTitle</title>` on nested routes.
  if (raw.includes(" | ")) {
    const tail = raw.split(" | ").pop()?.trim();
    if (tail) return tail;
  }
  return raw.split(" - ")[0].trim() || "OpenList";
}

function normalizeDirPath(raw: string): string {
  return normalizeBookmarkPath(raw);
}

export function readRecentDirs() {
  return getRecentDirs(RECENT_MAX);
}

export function createDesktopSidebar(): ModuleLifecycle {
  const bridge = getBridge();
  const disposer = createDisposer();
  const unsubs: Array<() => void> = [];

  let sidebar: HTMLElement | null = null;
  let titleNode: HTMLElement | null = null;
  let toggleButton: HTMLElement | null = null;
  let body: HTMLElement | null = null;
  let quickSection: HTMLElement | null = null;
  let favSection: HTMLElement | null = null;
  let recentSection: HTMLElement | null = null;
  let treeRoot: HTMLElement | null = null;
  let resizer: HTMLElement | null = null;
  let installBtn: HTMLButtonElement | null = null;
  let starBtn: HTMLButtonElement | null = null;

  let headerObserver: ResizeObserver | null = null;
  let observedHeader: HTMLElement | null = null;

  const expanded = new Set<string>();
  const dirCache = new Map<string, OpenListObj[]>();
  const failedPaths = new Set<string>();
  const inflight = new Map<string, Promise<void>>();
  const autoRetriedOnBox = new Set<string>();

  let cacheEpoch = 0;
  let lastAuthSig = "";
  let lastSidebarOpen = getUserPrefs().desktopSidebarOpen;
  let lastBoxSigPath = "";
  let lastBoxSig = "";

  function syncSiteTitle(): void {
    if (!titleNode) return;
    const next = resolveSiteTitle();
    if (titleNode.textContent !== next) titleNode.textContent = next;
  }

  function readAuthSignature(): string {
    let token = "";
    try {
      token = window.localStorage.getItem("token") || "";
    } catch {
      /* ignore */
    }
    return `${token}|${getFolderPassword()}`;
  }

  function resetDirState(): void {
    cacheEpoch += 1;
    dirCache.clear();
    failedPaths.clear();
    inflight.clear();
    autoRetriedOnBox.clear();
  }

  function syncAuthCache(): boolean {
    const sig = readAuthSignature();
    if (sig !== lastAuthSig) {
      lastAuthSig = sig;
      resetDirState();
      return true;
    }
    return false;
  }

  function expandAncestors(rawPath: string): void {
    const norm = normalizeDirPath(rawPath);
    if (!norm || norm === "/" || norm.startsWith("/@")) return;
    const parts = norm.split("/").filter(Boolean);
    let acc = "";
    for (let i = 0; i < parts.length - 1; i++) {
      acc += `/${parts[i]}`;
      expanded.add(acc);
    }
  }

  function isDesktop(): boolean {
    return window.innerWidth >= DESKTOP_MIN && !isMobileViewport();
  }

  function isVisibleRoute(): boolean {
    return isBrowsingRoute();
  }

  function isOpen(): boolean {
    return getUserPrefs().desktopSidebarOpen;
  }

  function isSidebarActive(): boolean {
    return isDesktop() && isVisibleRoute() && isOpen();
  }

  function syncInstallButton(): void {
    if (!installBtn) return;
    installBtn.hidden = !getInstallState().canInstall;
  }

  function syncStarButton(): void {
    if (!starBtn) return;
    const starred = isFavorite(getCurrentFolderTargetPath());
    starBtn.setAttribute("aria-pressed", starred ? "true" : "false");
    starBtn.title = starred ? t("fav.addedCurrent") : t("fav.addCurrent");
  }

  function ensureHeaderObserver(headerEl: HTMLElement | null): void {
    if (headerEl === observedHeader) return;
    headerObserver?.disconnect();
    observedHeader = headerEl;
    if (!headerEl || typeof ResizeObserver === "undefined") return;
    headerObserver = new ResizeObserver(() => {
      syncHeaderMetrics();
    });
    headerObserver.observe(headerEl);
  }

  function clearHeaderProperties(): void {
    const root = document.documentElement;
    root.style.removeProperty("--ol-header-live-h");
    root.style.removeProperty("--ol-header-top");
    root.style.removeProperty("--ol-header-pad");
    delete root.dataset.olHeaderPad;
  }

  function syncHeaderMetrics(): void {
    const root = document.documentElement;
    const mounted = isDesktop() && isVisibleRoute();
    const headerEl = query<HTMLElement>(SELECTORS.header);
    ensureHeaderObserver(mounted ? headerEl : null);

    if (!mounted || !headerEl) {
      clearHeaderProperties();
      return;
    }

    const rect = headerEl.getBoundingClientRect();
    if (rect.height > 0) {
      const nextH = `${Math.round(rect.height)}px`;
      const nextTop = `${Math.max(0, Math.round(rect.top))}px`;
      if (root.style.getPropertyValue("--ol-header-live-h") !== nextH) {
        root.style.setProperty("--ol-header-live-h", nextH);
      }
      if (root.style.getPropertyValue("--ol-header-top") !== nextTop) {
        root.style.setProperty("--ol-header-top", nextTop);
      }
    }

    if (!isOpen()) {
      const leftEl = query<HTMLElement>(SELECTORS.headerLeft, headerEl);
      if (leftEl) {
        const leftX = Math.round(leftEl.getBoundingClientRect().left);
        if (leftX < TOGGLE_CLEARANCE_X) {
          const pad = `${Math.max(0, TOGGLE_CLEARANCE_X - leftX)}px`;
          if (root.dataset.olHeaderPad !== "true") root.dataset.olHeaderPad = "true";
          if (root.style.getPropertyValue("--ol-header-pad") !== pad) {
            root.style.setProperty("--ol-header-pad", pad);
          }
          return;
        }
      }
    }

    if (root.dataset.olHeaderPad) delete root.dataset.olHeaderPad;
    root.style.removeProperty("--ol-header-pad");
  }

  function applyState(): void {
    const root = document.documentElement;
    const mounted = isDesktop() && isVisibleRoute();
    root.dataset.olSidebar = mounted && isOpen() ? "open" : "closed";
    root.style.setProperty("--ol-sidebar-w", `${getUserPrefs().desktopSidebarWidth}px`);

    if (sidebar) sidebar.dataset.mounted = mounted ? "true" : "false";
    if (sidebar) sidebar.dataset.open = mounted && isOpen() ? "true" : "false";
    if (toggleButton) toggleButton.dataset.visible = mounted && !isOpen() ? "true" : "false";
    if (sidebar) sidebar.setAttribute("aria-hidden", mounted && isOpen() ? "false" : "true");
    syncInstallButton();
    syncStarButton();
    syncHeaderMetrics();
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

  function removableRow(
    label: string,
    iconName: Parameters<typeof icon>[0],
    isActive: boolean,
    onNav: () => void,
    removeLabel: string,
    onRemove: () => void,
    removeAttr?: Record<string, string>,
  ): HTMLElement {
    const row = el("div", { class: "ol-pwa-sidebar-row ol-pwa-sidebar-fav-row" });
    row.appendChild(sidebarItem(label, iconName, onNav, isActive));
    const rm = el("button", {
      class: "ol-pwa-sidebar-remove",
      type: "button",
      "aria-label": `${removeLabel} ${label}`,
      title: removeLabel,
      ...removeAttr,
    });
    rm.appendChild(icon("close"));
    rm.addEventListener("click", (event) => {
      event.stopPropagation();
      onRemove();
    });
    row.appendChild(rm);
    return row;
  }

  function ensureLoaded(path: string, force = false): void {
    syncAuthCache();
    if (force) {
      dirCache.delete(path);
      failedPaths.delete(path);
    } else if (dirCache.has(path)) {
      return;
    }
    if (inflight.has(path)) return;

    failedPaths.delete(path);
    const epoch = cacheEpoch;
    const req = bridge
      .listDirs(path)
      .then((dirs) => {
        if (epoch !== cacheEpoch || !sidebar) return;
        inflight.delete(path);
        if (dirs === null) {
          failedPaths.add(path);
        } else {
          failedPaths.delete(path);
          dirCache.set(path, dirs);
        }
        if (isSidebarActive()) syncTree();
      })
      .catch(() => {
        if (epoch !== cacheEpoch || !sidebar) return;
        inflight.delete(path);
        failedPaths.add(path);
        if (isSidebarActive()) syncTree();
      });

    inflight.set(path, req);
  }

  function renderBranch(path: string, container: HTMLElement, depth: number, currentNormalized: string): void {
    container.replaceChildren();
    const cached = dirCache.get(path);

    if (!cached) {
      if (failedPaths.has(path)) {
        const retryBtn = el(
          "button",
          {
            class: "ol-pwa-sidebar-retry",
            type: "button",
            "data-retry-path": path,
          },
          [icon("refresh"), el("span", { text: t("sidebar.retry") })],
        );
        retryBtn.addEventListener("click", (event) => {
          event.stopPropagation();
          ensureLoaded(path, true);
          syncTree();
        });
        container.appendChild(retryBtn);
        return;
      }

      ensureLoaded(path);
      container.appendChild(
        el("div", {
          class: "ol-pwa-sidebar-empty ol-pwa-sidebar-loading",
          text: t("sidebar.loading"),
        }),
      );
      return;
    }

    if (cached.length === 0) {
      container.appendChild(el("div", { class: "ol-pwa-sidebar-empty", text: t("sidebar.empty") }));
      return;
    }

    const visibleDirs = cached.slice(0, MAX_TREE_ITEMS);
    for (const dir of visibleDirs) {
      const childPath = path === "/" ? `/${dir.name}` : `${path}/${dir.name}`;
      const isExpanded = expanded.has(childPath);
      const current = currentNormalized === normalizeDirPath(childPath);

      const node = el("div", { class: "ol-pwa-sidebar-tree" });
      const row = el("div", { class: "ol-pwa-sidebar-row" });

      const twisty = el("button", {
        class: "ol-pwa-sidebar-twisty",
        type: "button",
        "data-twisty-path": childPath,
        "data-expanded": isExpanded ? "true" : "false",
        "aria-expanded": isExpanded ? "true" : "false",
        "aria-label": `${isExpanded ? t("sidebar.collapseFolder") : t("sidebar.expandFolder")} ${dir.name}`,
      });
      twisty.appendChild(icon("chevronRight"));
      twisty.addEventListener("click", (event) => {
        event.stopPropagation();
        if (expanded.has(childPath)) {
          expanded.delete(childPath);
        } else {
          expanded.add(childPath);
          ensureLoaded(childPath);
        }
        syncTree(childPath);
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
        ensureLoaded(childPath);
        bridge.navigate(encodeNavPath(childPath));
        render();
      });

      row.appendChild(twisty);
      row.appendChild(button);
      node.appendChild(row);

      if (isExpanded) {
        const children = el("div", { class: "ol-pwa-sidebar-tree-children" });
        node.appendChild(children);
        renderBranch(childPath, children, depth + 1, currentNormalized);
      }

      container.appendChild(node);
    }

    if (cached.length > MAX_TREE_ITEMS) {
      container.appendChild(
        el("div", {
          class: "ol-pwa-sidebar-empty",
          text: formatTruncated(MAX_TREE_ITEMS, cached.length),
        }),
      );
    }
  }

  function syncSections(): void {
    if (!quickSection || !favSection || !recentSection) return;
    const currentTarget = normalizeDirPath(getCurrentFolderTargetPath());
    const currentRaw = normalizeDirPath(getCurrentDirPath());

    // 1. Quick entries
    quickSection.replaceChildren(
      el("div", { class: "ol-pwa-sidebar-section-label", text: t("sidebar.quick") }),
      sidebarItem(t("sidebar.root"), "home", () => bridge.navigate("/"), currentTarget === "/"),
    );
    if (bridge.isMediaEnabled()) {
      quickSection.appendChild(
        sidebarItem(
          t("sidebar.media"),
          "media",
          () => bridge.navigate("/@media/video"),
          currentRaw.startsWith("/@media"),
        ),
      );
    }

    // 2. Favorite directories (synced with mobile Favorites sheet)
    const favs = getFavorites();
    favSection.replaceChildren();
    favSection.hidden = favs.length === 0;
    if (favs.length > 0) {
      favSection.appendChild(el("div", { class: "ol-pwa-sidebar-section-label", text: t("sidebar.favorites") }));
      for (const dir of favs) {
        favSection.appendChild(
          removableRow(
            dir.path === "/" ? t("sidebar.root") : dir.label,
            "star",
            currentTarget === normalizeDirPath(dir.path),
            () => bridge.navigate(encodeNavPath(dir.path)),
            t("fav.remove"),
            () => {
              removeFavorite(dir.path);
              showToast(getPwaRoot(), t("fav.toastRemoved"));
            },
          ),
        );
      }
    }

    // 3. Recent directories (individually removable + one-click clear; no duplicate active pill)
    const recent = readRecentDirs();
    recentSection.replaceChildren();
    recentSection.hidden = recent.length === 0;
    if (recent.length > 0) {
      const clearBtn = el("button", {
        class: "ol-pwa-sidebar-clear",
        type: "button",
        "data-ol-recent-clear": "true",
        text: t("recent.clear"),
      });
      clearBtn.addEventListener("click", () => {
        clearRecentDirs();
        showToast(getPwaRoot(), t("recent.clearedToast"));
      });
      recentSection.appendChild(
        el("div", { class: "ol-pwa-sidebar-section-head" }, [
          el("div", { class: "ol-pwa-sidebar-section-label", text: t("sidebar.recent") }),
          clearBtn,
        ]),
      );
      for (const dir of recent) {
        recentSection.appendChild(
          removableRow(
            dir.label,
            "clock",
            false,
            () => bridge.navigate(encodeNavPath(dir.path)),
            t("recent.remove"),
            () => removeRecentDir(dir.path),
            { "data-recent-remove": dir.path },
          ),
        );
      }
    }
  }

  function syncTree(restoreTwistyPath?: string): void {
    if (!body || !treeRoot) return;
    const prevScrollTop = body.scrollTop;
    const currentTarget = normalizeDirPath(getCurrentFolderTargetPath());
    renderBranch("/", treeRoot, 0, currentTarget);
    body.scrollTop = prevScrollTop;

    if (restoreTwistyPath) {
      for (const btn of Array.from(treeRoot.querySelectorAll<HTMLButtonElement>(".ol-pwa-sidebar-twisty"))) {
        if (btn.getAttribute("data-twisty-path") === restoreTwistyPath) {
          btn.focus({ preventScroll: true });
          break;
        }
      }
    }
  }

  function render(restoreTwistyPath?: string): void {
    if (!body) return;
    syncAuthCache();
    syncSiteTitle();
    syncStarButton();
    syncSections();
    syncTree(restoreTwistyPath);
  }

  /** Detect same-tab auth updates, password unlocks, and folder mutations (`mkdir`/`rename`/`delete`). */
  function inspectAppDom(): void {
    syncHeaderMetrics();
    const authChanged = syncAuthCache();
    if (authChanged) {
      if (isSidebarActive()) render();
      return;
    }

    if (getCurrentRoute() !== "home" || !hasFolderContainer()) return;
    const curDir = normalizeDirPath(getCurrentDirPath());

    // If a previously failed directory (or root) just mounted a real folder view in `.obj-box`, auto-retry once.
    for (const candidate of [curDir, "/"]) {
      if (failedPaths.has(candidate) && !autoRetriedOnBox.has(candidate)) {
        autoRetriedOnBox.add(candidate);
        ensureLoaded(candidate, true);
        if (isSidebarActive()) syncTree();
      }
    }

    // Track `.obj-box` item list signature on the current folder so `mkdir`/`rename`/`delete` invalidates `dirCache`.
    const box = query(SELECTORS.objBox);
    if (!box) return;
    const items = queryAll<HTMLElement>(`${SELECTORS.listItem}, ${SELECTORS.gridItem}`, box);
    if (items.length === 0) return;
    const sig = items.map((item) => item.getAttribute("href") || item.textContent?.trim() || "").join("\n");
    if (curDir !== lastBoxSigPath) {
      lastBoxSigPath = curDir;
      lastBoxSig = sig;
      return;
    }
    if (lastBoxSig && sig !== lastBoxSig) {
      lastBoxSig = sig;
      dirCache.delete(curDir);
      if (isSidebarActive() && (curDir === "/" || expanded.has(curDir))) {
        ensureLoaded(curDir, true);
        syncTree();
      }
    }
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

  function iconBtn(
    iconName: Parameters<typeof icon>[0],
    label: string,
    onClick: () => void,
    extra?: Record<string, string>,
  ): HTMLButtonElement {
    const btn = el("button", {
      class: "ol-pwa-btn ol-pwa-btn--icon ol-pwa-btn--ghost",
      type: "button",
      "aria-label": label,
      title: label,
      ...extra,
    });
    btn.appendChild(icon(iconName));
    btn.addEventListener("click", onClick);
    return btn;
  }

  function buildSidebar(): HTMLElement {
    const node = el("aside", {
      class: "ol-pwa-sidebar",
      "data-mounted": "false",
      "data-open": "false",
      "aria-label": t("sidebar.aria"),
      "aria-hidden": "true",
    });

    titleNode = el("h2", { class: "ol-pwa-sidebar-title", text: resolveSiteTitle() });
    const head = el("div", { class: "ol-pwa-sidebar-head" }, [
      el("div", { class: "ol-pwa-sidebar-brand" }, [
        el("span", { class: "ol-pwa-sidebar-brand-dot", "aria-hidden": "true" }),
        titleNode,
      ]),
      iconBtn("sidebar", t("sidebar.collapse"), () => updateUserPrefs({ desktopSidebarOpen: false }), {
        title: `${t("sidebar.collapse")} (Ctrl/Cmd + B)`,
      }),
    ]);
    node.appendChild(head);

    quickSection = el("div", { class: "ol-pwa-sidebar-section" });
    favSection = el("div", { class: "ol-pwa-sidebar-section" });
    favSection.hidden = true;
    recentSection = el("div", { class: "ol-pwa-sidebar-section" });
    recentSection.hidden = true;

    treeRoot = el("div", { class: "ol-pwa-sidebar-tree" });
    const treeSection = el("div", { class: "ol-pwa-sidebar-section" }, [
      el("div", { class: "ol-pwa-sidebar-section-label", text: t("sidebar.dirs") }),
      treeRoot,
    ]);

    body = el("div", { class: "ol-pwa-sidebar-body" }, [quickSection, favSection, recentSection, treeSection]);
    node.appendChild(body);

    installBtn = iconBtn("install", t("pwa.installTitle"), () => getAppearanceDrawer()?.open());
    installBtn.hidden = !getInstallState().canInstall;

    starBtn = iconBtn(
      "star",
      t("fav.addCurrent"),
      () => {
        const added = toggleFavorite(getCurrentFolderTargetPath());
        syncStarButton();
        showToast(getPwaRoot(), added ? t("fav.toastAdded") : t("fav.toastRemoved"));
      },
      { "aria-pressed": "false" },
    );

    const foot = el("div", { class: "ol-pwa-sidebar-foot" }, [
      starBtn,
      iconBtn("refresh", t("sidebar.refresh"), () => {
        resetDirState();
        bridge.triggerRefresh(false);
        render();
      }),
      installBtn,
    ]);
    node.appendChild(foot);

    return node;
  }

  function mount(): void {
    lastAuthSig = readAuthSignature();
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

    const onStorage = (event: StorageEvent): void => {
      if (!event.key || event.key === "token" || event.key === "browser-password") {
        resetDirState();
        if (isSidebarActive()) render();
      }
    };
    const onFocus = (): void => {
      if (syncAuthCache() && isSidebarActive()) render();
    };
    const onResizeOrScroll = (): void => {
      if (isDesktop() && isVisibleRoute()) syncHeaderMetrics();
    };

    window.addEventListener("storage", onStorage);
    window.addEventListener("focus", onFocus);
    window.addEventListener("resize", onResizeOrScroll, { passive: true });
    window.addEventListener("scroll", onResizeOrScroll, { passive: true });
    disposer.add(() => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("resize", onResizeOrScroll);
      window.removeEventListener("scroll", onResizeOrScroll);
    });

    const titleEl = document.head?.getElementsByTagName("title")[0];
    if (titleEl) {
      const titleObserver = new MutationObserver(() => syncSiteTitle());
      titleObserver.observe(titleEl, { childList: true, characterData: true, subtree: true });
      disposer.add(() => titleObserver.disconnect());
    }

    unsubs.push(
      onRouteChange((route) => {
        autoRetriedOnBox.clear();
        applyState();
        syncSiteTitle();
        if (isBrowsingRoute(route)) {
          expandAncestors(getCurrentFolderTargetPath());
        }
        if (isSidebarActive()) render();
      }),
    );
    unsubs.push(onAppDomChange(inspectAppDom));
    unsubs.push(
      bridge.onMediaEnabled(() => {
        if (isSidebarActive()) syncSections();
      }),
    );
    unsubs.push(
      watchMedia(`(min-width: ${DESKTOP_MIN}px)`, () => {
        applyState();
        if (isSidebarActive()) render();
      }),
    );
    unsubs.push(
      subscribePrefs((prefs) => {
        const openedChanged = prefs.desktopSidebarOpen !== lastSidebarOpen;
        lastSidebarOpen = prefs.desktopSidebarOpen;
        applyState();
        if (openedChanged && isSidebarActive()) render();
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
        if (isSidebarActive()) syncSections();
      }),
    );

    applyState();
    if (isBrowsingRoute(getCurrentRoute())) {
      expandAncestors(getCurrentFolderTargetPath());
    }
    if (isSidebarActive()) render();
  }

  function unmount(): void {
    for (const unsub of unsubs) unsub();
    unsubs.length = 0;
    headerObserver?.disconnect();
    headerObserver = null;
    observedHeader = null;
    disposer.dispose();
    sidebar?.remove();
    toggleButton?.remove();
    sidebar = null;
    titleNode = null;
    toggleButton = null;
    body = null;
    quickSection = null;
    favSection = null;
    recentSection = null;
    treeRoot = null;
    resizer = null;
    installBtn = null;
    starBtn = null;
    resetDirState();
    expanded.clear();
    lastBoxSigPath = "";
    lastBoxSig = "";
    delete document.documentElement.dataset.olSidebar;
    document.documentElement.style.removeProperty("--ol-sidebar-w");
    clearHeaderProperties();
  }

  return { id: "desktopSidebar", mount, unmount };
}
