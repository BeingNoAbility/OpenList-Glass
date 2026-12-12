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
import { encodeNavPath, getBridge, getFolderPassword, isSystemAtPath } from "../core/bridge";
import { getUserPrefs, subscribePrefs, updateUserPrefs } from "../core/config";
import { el, getPwaRoot, listen, lsGet } from "../core/dom-root";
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
import { createDisposer, ghostIconBtn, hasActiveFocusTrap, showToast } from "./ui-kit";
import { getInstallState, onInstallStateChange } from "./pwa";

const RECENT_MAX = 5;
const DESKTOP_MIN = 1120;
const MAX_TREE_ITEMS = 120;
const TOGGLE_CLEARANCE_X = 64;

function resolveSiteTitle(): string {
  const raw = (document.title || "").trim();
  if (!raw || raw === "Loading...") return "OpenList";
  if (raw.includes(" | ")) {
    const tail = raw.split(" | ").pop()?.trim();
    if (tail) return tail;
  }
  return raw.split(" - ")[0].trim() || "OpenList";
}

function normalizeDirPath(raw: string, alreadyDecoded = false): string {
  return normalizeBookmarkPath(raw, alreadyDecoded);
}

export function readRecentDirs() {
  return getRecentDirs(RECENT_MAX);
}

export function createDesktopSidebar(): ModuleLifecycle {
  const bridge = getBridge();
  const disposer = createDisposer();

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
  let metricsRaf = 0;

  const expanded = new Set<string>();
  const dirCache = new Map<string, OpenListObj[]>();
  const failedPaths = new Set<string>();
  const inflight = new Map<string, Promise<void>>();
  const autoRetriedOnBox = new Set<string>();

  let cacheEpoch = 0;
  let lastAuthSig = "";
  let lastToken = "";
  let lastSidebarOpen = getUserPrefs().desktopSidebarOpen;
  let lastBoxSigPath = "";
  let lastBoxSig = "";

  function syncSiteTitle(): void {
    if (!titleNode) return;
    const next = resolveSiteTitle();
    if (titleNode.textContent !== next) titleNode.textContent = next;
  }

  function readToken(): string {
    return lsGet("token") || "";
  }

  function readAuthSignature(): string {
    return `${readToken()}|${getFolderPassword()}`;
  }

  function purgeHiddenDom(clearTree = false): void {
    if (isSidebarActive()) return;
    favSection?.replaceChildren();
    recentSection?.replaceChildren();
    if (favSection) favSection.hidden = true;
    if (recentSection) recentSection.hidden = true;
    if (clearTree) treeRoot?.replaceChildren();
  }

  function resetDirState(clearExpanded = false): void {
    cacheEpoch += 1;
    dirCache.clear();
    failedPaths.clear();
    inflight.clear();
    autoRetriedOnBox.clear();
    if (clearExpanded) expanded.clear();
    purgeHiddenDom(true);
  }

  function syncAuthCache(): boolean {
    const token = readToken();
    const prevToken = lastToken;
    const tokenChanged = token !== prevToken;
    lastToken = token;
    const sig = `${token}|${getFolderPassword()}`;
    const sigChanged = sig !== lastAuthSig;
    if (sigChanged) {
      lastAuthSig = sig;
      resetDirState(tokenChanged);
    }
    if (prevToken && !token) {
      clearRecentDirs();
    }
    return sigChanged;
  }

  function expandAncestors(rawPath: string): void {
    const norm = normalizeDirPath(rawPath);
    if (!norm || norm === "/" || isSystemAtPath(norm, true)) return;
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
    const headerEl = mounted ? query<HTMLElement>(SELECTORS.header) : null;
    ensureHeaderObserver(headerEl);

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
    const active = mounted && isOpen();
    root.dataset.olSidebar = active ? "open" : "closed";
    const w = getUserPrefs().desktopSidebarWidth;
    root.style.setProperty("--ol-sidebar-w", `${w}px`);
    resizer?.setAttribute("aria-valuenow", String(w));

    const focusWasOnToggle = Boolean(toggleButton && toggleButton.contains(document.activeElement));
    const trapped = hasActiveFocusTrap();
    if (toggleButton) {
      const showToggle = mounted && !isOpen();
      toggleButton.dataset.visible = showToggle ? "true" : "false";
      toggleButton.inert = !showToggle || trapped;
    }
    if (sidebar) {
      if (!active && sidebar.contains(document.activeElement)) {
        if (mounted) toggleButton?.focus({ preventScroll: true });
        else (document.activeElement as HTMLElement | null)?.blur?.();
      }
      sidebar.dataset.mounted = mounted ? "true" : "false";
      sidebar.dataset.open = active ? "true" : "false";
      sidebar.setAttribute("aria-hidden", active ? "false" : "true");
      sidebar.inert = !active || trapped;
      if (active && focusWasOnToggle) {
        sidebar.querySelector<HTMLElement>("button")?.focus({ preventScroll: true });
      }
    }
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
      .listDirs(path, true)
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
      const current = currentNormalized === normalizeDirPath(childPath, true);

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

      const button = sidebarItem(
        dir.name,
        "folder",
        () => {
          expanded.add(childPath);
          ensureLoaded(childPath);
          bridge.navigate(encodeNavPath(childPath));
          render(undefined, childPath);
        },
        current,
      );
      button.dataset.path = childPath;

      row.appendChild(twisty);
      row.appendChild(button);
      node.appendChild(row);

      if (isExpanded) {
        const children = el("div", {
          class:
            depth >= 5
              ? "ol-pwa-sidebar-tree-children ol-pwa-sidebar-tree-children--flat"
              : "ol-pwa-sidebar-tree-children",
        });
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

    quickSection.replaceChildren(
      el("div", { class: "ol-pwa-sidebar-section-label", text: t("sidebar.quick") }),
      sidebarItem(t("sidebar.root"), "home", () => bridge.navigate("/"), currentTarget === "/"),
    );
    if (bridge.isMediaEnabled()) {
      quickSection.appendChild(
        sidebarItem(
          t("nav.media"),
          "media",
          () => bridge.navigate("/@media/video"),
          currentRaw.startsWith("/@media"),
        ),
      );
    }

    const hadFavFocus = favSection.contains(document.activeElement);
    const hadRecentFocus = recentSection.contains(document.activeElement);
    const favs = getFavorites();
    favSection.replaceChildren();
    favSection.hidden = favs.length === 0;
    if (favs.length > 0) {
      favSection.appendChild(el("div", { class: "ol-pwa-sidebar-section-label", text: t("nav.favorites") }));
      for (const dir of favs) {
        favSection.appendChild(
          removableRow(
            dir.path === "/" ? t("sidebar.root") : dir.label,
            "star",
            currentTarget === dir.path,
            () => bridge.navigate(encodeNavPath(dir.path)),
            t("fav.remove"),
            () => {
              removeFavorite(dir.path, true);
              showToast(getPwaRoot(), t("fav.toastRemoved"));
            },
          ),
        );
      }
    }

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
          el("div", { class: "ol-pwa-sidebar-section-label", text: t("fav.tabRecent") }),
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
            () => removeRecentDir(dir.path, true),
            { "data-recent-remove": dir.path },
          ),
        );
      }
    }
    const focusSec = hadFavFocus ? favSection : hadRecentFocus ? recentSection : null;
    if (focusSec) {
      (focusSec.querySelector<HTMLElement>(".ol-pwa-sidebar-remove") ??
        sidebar?.querySelector<HTMLElement>(".ol-pwa-sidebar-item"))?.focus({ preventScroll: true });
    }
  }

  function syncTree(restoreTwistyPath?: string, restoreItemPath?: string): void {
    if (!body || !treeRoot) return;
    const active = treeRoot.contains(document.activeElement) ? (document.activeElement as HTMLElement) : null;
    const itemPath = restoreItemPath ?? active?.dataset.path;
    const twistyPath = restoreTwistyPath ?? active?.dataset.twistyPath;
    const prevScrollTop = body.scrollTop;
    const currentTarget = normalizeDirPath(getCurrentFolderTargetPath());
    renderBranch("/", treeRoot, 0, currentTarget);
    body.scrollTop = prevScrollTop;

    const targetSel = itemPath
      ? `.ol-pwa-sidebar-item[data-path="${CSS.escape(itemPath)}"]`
      : twistyPath
        ? `.ol-pwa-sidebar-twisty[data-twisty-path="${CSS.escape(twistyPath)}"]`
        : "";
    if (targetSel) treeRoot.querySelector<HTMLElement>(targetSel)?.focus({ preventScroll: true });
  }

  function render(restoreTwistyPath?: string, restoreItemPath?: string): void {
    if (!body) return;
    syncAuthCache();
    syncSiteTitle();
    syncStarButton();
    syncSections();
    syncTree(restoreTwistyPath, restoreItemPath);
  }

  function inspectAppDom(): void {
    const authChanged = syncAuthCache();
    if (!isDesktop()) return;
    syncHeaderMetrics();
    if (authChanged) {
      if (isSidebarActive()) render();
      return;
    }

    if (!isSidebarActive() || getCurrentRoute() !== "home" || !hasFolderContainer()) return;
    const curDir = normalizeDirPath(getCurrentDirPath());

    for (const candidate of [curDir, "/"]) {
      if (failedPaths.has(candidate) && !autoRetriedOnBox.has(candidate)) {
        autoRetriedOnBox.add(candidate);
        ensureLoaded(candidate, true);
        if (isSidebarActive()) syncTree();
      }
    }

    const box = query(SELECTORS.objBox);
    if (!box || box.querySelector(SELECTORS.hopeSpinner)) return;
    const items = queryAll<HTMLElement>(`${SELECTORS.folderListAnchor}, ${SELECTORS.gridItem}`, box);
    const sig = items.length
      ? items.map((item) => item.getAttribute("href") || item.textContent?.trim() || "").join("\n")
      : "\0";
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
      "aria-valuemin": "200",
      "aria-valuemax": "360",
      "aria-valuenow": String(getUserPrefs().desktopSidebarWidth),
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
      const rounded = Math.round(next);
      document.documentElement.style.setProperty("--ol-sidebar-w", `${rounded}px`);
      resizer?.setAttribute("aria-valuenow", String(rounded));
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

    const rEvents: Array<[string, EventListener]> = [
      ["pointerdown", onPointerDown as EventListener],
      ["pointermove", onPointerMove as EventListener],
      ["pointerup", onPointerUp as EventListener],
      ["pointercancel", onPointerUp as EventListener],
      ["keydown", onKeyDown as EventListener],
    ];
    const rNode = resizer;
    for (const [ev, fn] of rEvents) disposer.add(listen(rNode, ev, fn));
  }

  function buildSidebar(): HTMLElement {
    const node = el("aside", {
      class: "ol-pwa-sidebar",
      "data-mounted": "false",
      "data-open": "false",
      "aria-label": t("sidebar.aria"),
      "aria-hidden": "true",
    });
    node.inert = true;

    titleNode = el("h2", { class: "ol-pwa-sidebar-title", text: resolveSiteTitle() });
    node.appendChild(
      el("div", { class: "ol-pwa-sidebar-head" }, [
        el("div", { class: "ol-pwa-sidebar-brand" }, [
          el("span", { class: "ol-pwa-sidebar-brand-dot", "aria-hidden": "true" }),
          titleNode,
        ]),
        ghostIconBtn("sidebar", t("sidebar.collapse"), () => updateUserPrefs({ desktopSidebarOpen: false }), {
          title: `${t("sidebar.collapse")} (Ctrl/Cmd + B)`,
        }),
      ]),
    );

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

    installBtn = ghostIconBtn("install", t("pwa.installTitle"), () => getAppearanceDrawer()?.open());
    installBtn.hidden = !getInstallState().canInstall;

    starBtn = ghostIconBtn(
      "star",
      t("fav.addCurrent"),
      () => {
        const added = toggleFavorite(getCurrentFolderTargetPath());
        syncStarButton();
        showToast(getPwaRoot(), added ? t("fav.toastAdded") : t("fav.toastRemoved"));
      },
      { "aria-pressed": "false" },
    );

    node.appendChild(
      el("div", { class: "ol-pwa-sidebar-foot" }, [
        starBtn,
        ghostIconBtn("refresh", t("sidebar.refresh"), () => {
          resetDirState();
          bridge.triggerRefresh(false);
          render();
        }),
        installBtn,
      ]),
    );

    return node;
  }

  function mount(): void {
    lastToken = readToken();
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
        syncAuthCache();
        resetDirState();
        if (isSidebarActive()) render();
      }
    };
    const onFocus = (): void => {
      if (syncAuthCache() && isSidebarActive()) render();
    };
    const onResizeOrScroll = (): void => {
      if (!metricsRaf && isDesktop() && isVisibleRoute()) {
        metricsRaf = window.requestAnimationFrame(() => {
          metricsRaf = 0;
          if (isDesktop() && isVisibleRoute()) syncHeaderMetrics();
        });
      }
    };

    const wEvents: Array<[string, EventListener, boolean?]> = [
      ["storage", onStorage as EventListener],
      ["focus", onFocus as EventListener],
      ["resize", onResizeOrScroll as EventListener, true],
      ["scroll", onResizeOrScroll as EventListener, true],
    ];
    for (const [ev, fn, pas] of wEvents) disposer.add(listen(window, ev, fn, pas ? { passive: true } : undefined));

    const titleEl = document.head?.getElementsByTagName("title")[0];
    if (titleEl) {
      const titleObserver = new MutationObserver(() => syncSiteTitle());
      titleObserver.observe(titleEl, { childList: true, characterData: true, subtree: true });
      disposer.add(() => titleObserver.disconnect());
    }

    disposer.add(
      onRouteChange((route) => {
        syncAuthCache();
        autoRetriedOnBox.clear();
        applyState();
        syncSiteTitle();
        if (isBrowsingRoute(route)) {
          expandAncestors(getCurrentFolderTargetPath());
        } else {
          purgeHiddenDom(true);
        }
        if (isSidebarActive()) render();
      }),
    );
    disposer.add(onAppDomChange(inspectAppDom));
    disposer.add(
      bridge.onMediaEnabled(() => {
        if (isSidebarActive()) syncSections();
      }),
    );
    disposer.add(
      watchMedia(`(min-width: ${DESKTOP_MIN}px)`, () => {
        applyState();
        if (isSidebarActive()) render();
      }),
    );
    disposer.add(
      subscribePrefs((prefs) => {
        const openedChanged = prefs.desktopSidebarOpen !== lastSidebarOpen;
        lastSidebarOpen = prefs.desktopSidebarOpen;
        applyState();
        if (openedChanged && isSidebarActive()) render();
      }),
    );
    disposer.add(
      onInstallStateChange(() => {
        syncInstallButton();
      }),
    );
    disposer.add(
      subscribeBookmarks(() => {
        const authChanged = syncAuthCache();
        syncStarButton();
        if (isSidebarActive()) {
          if (authChanged) render();
          else syncSections();
        } else {
          purgeHiddenDom(authChanged);
        }
      }),
    );

    applyState();
    if (isBrowsingRoute(getCurrentRoute())) {
      expandAncestors(getCurrentFolderTargetPath());
    }
    if (isSidebarActive()) render();
  }

  function unmount(): void {
    if (metricsRaf) {
      window.cancelAnimationFrame(metricsRaf);
      metricsRaf = 0;
    }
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
