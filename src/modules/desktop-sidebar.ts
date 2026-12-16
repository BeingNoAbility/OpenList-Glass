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
import { getUserPrefs, isModuleEnabled, subscribePrefs, updateUserPrefs } from "../core/config";
import { boolStr, el, focusQuiet, getPwaRoot, listen, lsGet, bindClick } from "../core/dom-root";
import { formatTruncated, t } from "../core/i18n";
import { icon } from "../core/icons";
import { isMobileViewport, watchMedia } from "../core/platform";
import {
  getCurrentDirPath,
  getCurrentFolderTargetPath,
  getCurrentRoute,
  getObjBoxEpoch,
  hasFolderContainer,
  isBrowsingRoute,
  onAppDomChange,
  onRouteChange,
} from "../core/route";
import * as SELECTORS from "../core/selectors";
import { isFolderAnchor, query, queryAll } from "../core/selectors";
import type { ModuleLifecycle } from "../types/config";
import type { OpenListObj } from "../types/openlist";
import { getAppearanceDrawer } from "./appearance-drawer";
import {
  activateFocusTrap,
  canHardReload,
  createDisposer,
  createScrim,
  ghostIconBtn,
  hasActiveFocusTrap,
  popOverlay,
  pushOverlay,
  setSheetOpenState,
  showToast,
  type Disposer,
  type Scrim,
} from "./ui-kit";
import { getInstallState, onInstallStateChange, promptInstall } from "./pwa";

const RECENT_MAX = 5;
const DESKTOP_MIN = 1120;
const MAX_TREE_ITEMS = 120;
const TOGGLE_CLEARANCE_X = 64;

let activeShortcutToggle: (() => boolean) | null = null;

/** Toggle the sidebar from Ctrl/Cmd+B on desktop (docked) or tablet (overlay drawer). */
export function toggleSidebarFromShortcut(): boolean {
  return activeShortcutToggle ? activeShortcutToggle() : false;
}

function extractFolderName(anchor: Element): string {
  const href = anchor.getAttribute("href") || "";
  if (href) {
    const clean = href.split("#")[0].split("?")[0].replace(/\/+$/, "");
    const leaf = clean.split("/").filter(Boolean).pop();
    if (leaf) {
      try {
        return decodeURIComponent(leaf);
      } catch {
        return leaf;
      }
    }
  }
  const nameNode = query(".name, [title]", anchor);
  return (nameNode?.getAttribute("title") || nameNode?.textContent || anchor.textContent || "").trim();
}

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
  let scrim: Scrim | null = null;
  let drawerTrap: Disposer | null = null;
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
  let tabletDrawerOpen = false;
  let lastBoxEpoch = -1;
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
    const sig = readAuthSignature();
    const sigChanged = sig !== lastAuthSig;
    if (sigChanged) {
      lastAuthSig = sig;
      resetDirState(tokenChanged);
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

  function isDesktopDocked(): boolean {
    return window.innerWidth >= DESKTOP_MIN && !isMobileViewport();
  }

  function isTabletDrawer(): boolean {
    return window.innerWidth < DESKTOP_MIN && !isMobileViewport();
  }

  function isSupportedViewport(): boolean {
    return !isMobileViewport();
  }

  function isOpen(): boolean {
    return getUserPrefs().desktopSidebarOpen;
  }

  function isSidebarActive(): boolean {
    if (!isBrowsingRoute()) return false;
    return (isDesktopDocked() && isOpen()) || (isTabletDrawer() && tabletDrawerOpen);
  }

  function setTabletDrawerOpen(next: boolean): void {
    if (next === tabletDrawerOpen) return;
    tabletDrawerOpen = next;
    if (next) {
      pushOverlay("sidebar-drawer", () => setTabletDrawerOpen(false), { exclusive: true });
    } else {
      popOverlay("sidebar-drawer");
    }
    applyState();
    if (next && isSidebarActive()) {
      lastBoxEpoch = -1;
      render();
    }
  }

  function navigateFromSidebar(path: string): void {
    if (tabletDrawerOpen) setTabletDrawerOpen(false);
    bridge.navigate(path);
  }

  function syncInstallButton(): void {
    if (!installBtn) return;
    installBtn.hidden = !getInstallState().canInstall;
  }

  function syncStarButton(): void {
    if (!starBtn) return;
    const starred = isFavorite(getCurrentFolderTargetPath());
    starBtn.setAttribute("aria-pressed", boolStr(starred));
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
    for (const k of ["--ol-header-live-h", "--ol-header-top", "--ol-header-pad"]) root.style.removeProperty(k);
    delete root.dataset.olHeaderPad;
  }

  function syncHeaderMetrics(): void {
    const root = document.documentElement;
    const mounted = isSupportedViewport() && isBrowsingRoute();
    const headerEl = mounted ? query<HTMLElement>(SELECTORS.header) : null;
    ensureHeaderObserver(headerEl);

    if (!mounted || !headerEl) {
      clearHeaderProperties();
      return;
    }

    const setVar = (k: string, val: string): void => {
      if (root.style.getPropertyValue(k) !== val) root.style.setProperty(k, val);
    };
    const rect = headerEl.getBoundingClientRect();
    if (rect.height > 0) {
      setVar("--ol-header-live-h", `${Math.round(rect.height)}px`);
      setVar("--ol-header-top", `${Math.max(0, Math.round(rect.top))}px`);
    }

    const active = isSidebarActive();
    const leftEl = !active ? query<HTMLElement>(SELECTORS.headerLeft, headerEl) : null;
    const leftX = leftEl ? Math.round(leftEl.getBoundingClientRect().left) : TOGGLE_CLEARANCE_X;
    if (leftX < TOGGLE_CLEARANCE_X) {
      root.dataset.olHeaderPad = "true";
      setVar("--ol-header-pad", `${Math.max(0, TOGGLE_CLEARANCE_X - leftX)}px`);
      return;
    }

    delete root.dataset.olHeaderPad;
    root.style.removeProperty("--ol-header-pad");
  }

  function applyState(): void {
    const root = document.documentElement;
    const browsing = isBrowsingRoute();
    const docked = isDesktopDocked() && browsing;
    const tablet = isTabletDrawer() && browsing;
    const mounted = docked || tablet;

    if (!tablet && tabletDrawerOpen) {
      tabletDrawerOpen = false;
      popOverlay("sidebar-drawer");
    }

    const active = docked ? isOpen() : tablet ? tabletDrawerOpen : false;
    const drawerActive = tablet && tabletDrawerOpen;
    const showToggle = mounted && !active;

    scrim?.setOpen(drawerActive);
    setSheetOpenState("sidebar-drawer", drawerActive);

    // Only report data-ol-sidebar="open" for desktop docked split layout;
    // tablet overlay drawer floats above content without shifting #root.
    root.dataset.olSidebar = docked && active ? "open" : "closed";
    const w = getUserPrefs().desktopSidebarWidth;
    root.style.setProperty("--ol-sidebar-w", `${w}px`);
    resizer?.setAttribute("aria-valuenow", String(w));

    const focusWasOnToggle = Boolean(toggleButton && toggleButton.contains(document.activeElement));
    // Update dataset flags before releasing the overlay focus trap so syncBackgroundInert()
    // un-inerts toggleButton right before focus returns to it.
    if (toggleButton) toggleButton.dataset.visible = boolStr(showToggle);
    if (sidebar) {
      sidebar.dataset.mode = tablet ? "drawer" : "docked";
      sidebar.dataset.mounted = boolStr(mounted);
      sidebar.dataset.open = boolStr(active);
      sidebar.setAttribute("aria-hidden", boolStr(!active));
      if (drawerActive) {
        sidebar.setAttribute("role", "dialog");
        sidebar.setAttribute("aria-modal", "true");
      } else {
        sidebar.removeAttribute("role");
        sidebar.removeAttribute("aria-modal");
      }
    }
    if (!drawerActive && drawerTrap) {
      drawerTrap();
      drawerTrap = null;
    }

    const trapped = hasActiveFocusTrap();
    if (toggleButton) toggleButton.inert = !showToggle || trapped;
    if (sidebar) {
      if (!active && sidebar.contains(document.activeElement)) {
        if (mounted) focusQuiet(toggleButton);
        else (document.activeElement as HTMLElement | null)?.blur?.();
      }
      sidebar.inert = !active || (trapped && !drawerActive);
      if (active && focusWasOnToggle && !drawerActive) {
        focusQuiet(query("button", sidebar));
      }
    }
    if (drawerActive && sidebar && !drawerTrap) {
      drawerTrap = activateFocusTrap(sidebar);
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
    const button = el(
      "button",
      { class: "ol-pwa-sidebar-item", "aria-current": isActive ? "page" : null, title: label },
      [icon(iconName), el("span", { class: "ol-pwa-sidebar-label", text: label })],
    );
    bindClick(button, onClick);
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
    const rm = el(
      "button",
      { class: "ol-pwa-sidebar-remove", "aria-label": `${removeLabel} ${label}`, title: removeLabel, ...removeAttr },
      icon("close"),
    );
    bindClick(rm, (event) => {
      event.stopPropagation();
      onRemove();
    });
    return el("div", { class: "ol-pwa-sidebar-row ol-pwa-sidebar-fav-row" }, [
      sidebarItem(label, iconName, onNav, isActive),
      rm,
    ]);
  }

  function ensureLoaded(path: string, force = false, silent = false): void {
    syncAuthCache();
    if (force) {
      if (!silent) dirCache.delete(path);
      failedPaths.delete(path);
    } else if (dirCache.has(path)) {
      return;
    }
    if (inflight.has(path)) return;

    failedPaths.delete(path);
    const epoch = cacheEpoch;
    const req = bridge
      .listDirs(path, true)
      .catch(() => null)
      .then((dirs) => {
        if (epoch !== cacheEpoch || !sidebar) return;
        inflight.delete(path);
        if (dirs === null) failedPaths.add(path);
        else {
          failedPaths.delete(path);
          dirCache.set(path, dirs);
        }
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
            "data-retry-path": path,
          },
          [icon("refresh"), el("span", { text: t("sidebar.retry") })],
        );
        bindClick(retryBtn, (event) => {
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
        "data-twisty-path": childPath,
        "data-expanded": boolStr(isExpanded),
        "aria-expanded": boolStr(isExpanded),
        "aria-label": `${isExpanded ? t("sidebar.collapseFolder") : t("sidebar.expandFolder")} ${dir.name}`,
      });
      twisty.appendChild(icon("chevronRight"));
      bindClick(twisty, (event) => {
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
          navigateFromSidebar(encodeNavPath(childPath));
          if (isSidebarActive()) render(undefined, childPath);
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
      sidebarItem(t("sidebar.root"), "home", () => navigateFromSidebar("/"), currentTarget === "/"),
    );
    if (bridge.isMediaEnabled()) {
      quickSection.appendChild(
        sidebarItem(
          t("nav.media"),
          "media",
          () => navigateFromSidebar(bridge.getMediaEntryPath()),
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
            () => navigateFromSidebar(encodeNavPath(dir.path)),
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
        "data-ol-recent-clear": "true",
        text: t("recent.clear"),
      });
      bindClick(clearBtn, () => {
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
            () => navigateFromSidebar(encodeNavPath(dir.path)),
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
    if (targetSel) query(targetSel, treeRoot)?.focus({ preventScroll: true });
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
    if (!isSupportedViewport()) return;
    syncHeaderMetrics();
    if (authChanged) {
      if (isSidebarActive()) render();
      return;
    }

    if (!isSidebarActive() || getCurrentRoute() !== "home" || !hasFolderContainer()) return;
    const epoch = getObjBoxEpoch();
    if (epoch === lastBoxEpoch) return;
    lastBoxEpoch = epoch;

    const curDir = normalizeDirPath(getCurrentDirPath());

    for (const candidate of [curDir, "/"]) {
      if (failedPaths.has(candidate) && !autoRetriedOnBox.has(candidate)) {
        autoRetriedOnBox.add(candidate);
        ensureLoaded(candidate, true);
        if (isSidebarActive()) syncTree();
      }
    }

    const box = query(SELECTORS.objBox);
    if (!box || query(SELECTORS.hopeSpinner, box)) return;
    const isImageView = query(SELECTORS.imageItem, box) !== null;
    const imageFolders = isImageView ? query(SELECTORS.imageFolders, box) : null;
    // Image View with folders hidden doesn't reflect the directory's folder set.
    if (isImageView && !imageFolders) return;

    const candidates = imageFolders
      ? queryAll<HTMLElement>(`a[href], ${SELECTORS.gridItem}`, imageFolders)
      : queryAll<HTMLElement>(`${SELECTORS.folderListAnchor}, ${SELECTORS.gridItem}`, box);
    const names = new Set<string>();
    for (const node of candidates) {
      if (imageFolders || isFolderAnchor(node)) {
        const name = extractFolderName(node);
        if (name) names.add(name);
      }
    }
    const sig = names.size > 0 ? Array.from(names).sort().join("\n") : "\0";
    if (curDir !== lastBoxSigPath) {
      lastBoxSigPath = curDir;
      lastBoxSig = sig;
      return;
    }
    if (lastBoxSig && sig !== lastBoxSig) {
      lastBoxSig = sig;
      if (isSidebarActive() && (curDir === "/" || expanded.has(curDir))) {
        // Silent background refresh keeps cached tree visible without "Loading..." flicker.
        ensureLoaded(curDir, true, true);
      } else {
        dirCache.delete(curDir);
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
        ghostIconBtn(
          "sidebar",
          t("sidebar.collapse"),
          () => {
            if (isTabletDrawer()) setTabletDrawerOpen(false);
            else updateUserPrefs({ desktopSidebarOpen: false });
          },
          { title: `${t("sidebar.collapse")} (Ctrl/Cmd + B)` },
        ),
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

    installBtn = ghostIconBtn("install", t("pwa.installTitle"), () => {
      if (isModuleEnabled("appearanceDrawer")) getAppearanceDrawer()?.open();
      else void promptInstall();
    });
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
          render();
          const route = getCurrentRoute();
          if ((route === "home" || route === "share") && hasFolderContainer()) {
            const ok = bridge.triggerRefresh(canHardReload());
            if (!ok) showToast(getPwaRoot(), t("refresh.playbackGuard"));
          }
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
    scrim = createScrim(root, () => setTabletDrawerOpen(false));
    sidebar = buildSidebar();
    root.appendChild(sidebar);
    attachResizer();

    toggleButton = el("button", {
      class: "ol-pwa-sidebar-toggle",
      "aria-label": t("sidebar.expand"),
      title: `${t("sidebar.expand")} (Ctrl/Cmd + B)`,
      "data-visible": "false",
    });
    toggleButton.appendChild(icon("sidebar"));
    bindClick(toggleButton, () => {
      if (isTabletDrawer()) setTabletDrawerOpen(true);
      else updateUserPrefs({ desktopSidebarOpen: true });
    });
    root.appendChild(toggleButton);

    activeShortcutToggle = () => {
      if (!isBrowsingRoute() || !isSupportedViewport()) return false;
      if (isDesktopDocked()) {
        updateUserPrefs({ desktopSidebarOpen: !isOpen() });
        return true;
      }
      if (isTabletDrawer()) {
        setTabletDrawerOpen(!tabletDrawerOpen);
        return true;
      }
      return false;
    };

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
      if (!metricsRaf && isSupportedViewport() && isBrowsingRoute()) {
        metricsRaf = window.requestAnimationFrame(() => {
          metricsRaf = 0;
          if (isSupportedViewport() && isBrowsingRoute()) syncHeaderMetrics();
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
        lastBoxEpoch = -1;
        if (tabletDrawerOpen) setTabletDrawerOpen(false);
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
    const onViewportChange = (): void => {
      lastBoxEpoch = -1;
      applyState();
      if (isSidebarActive()) render();
    };
    disposer.add(watchMedia(`(min-width: ${DESKTOP_MIN}px)`, onViewportChange));
    disposer.add(watchMedia("(max-width: 768px)", onViewportChange));
    disposer.add(
      subscribePrefs((prefs) => {
        const openedChanged = prefs.desktopSidebarOpen !== lastSidebarOpen;
        lastSidebarOpen = prefs.desktopSidebarOpen;
        applyState();
        if (openedChanged && isSidebarActive()) {
          lastBoxEpoch = -1;
          render();
        }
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
    activeShortcutToggle = null;
    if (tabletDrawerOpen) {
      tabletDrawerOpen = false;
      popOverlay("sidebar-drawer");
    }
    drawerTrap?.();
    drawerTrap = null;
    setSheetOpenState("sidebar-drawer", false);
    if (metricsRaf) {
      window.cancelAnimationFrame(metricsRaf);
      metricsRaf = 0;
    }
    headerObserver?.disconnect();
    headerObserver = null;
    observedHeader = null;
    disposer.dispose();
    scrim?.destroy();
    scrim = null;
    sidebar?.remove();
    toggleButton?.remove();
    sidebar = titleNode = toggleButton = body = quickSection = favSection = recentSection = treeRoot = resizer = installBtn = starBtn = null;
    resetDirState();
    expanded.clear();
    lastBoxEpoch = -1;
    lastBoxSigPath = "";
    lastBoxSig = "";
    delete document.documentElement.dataset.olSidebar;
    document.documentElement.style.removeProperty("--ol-sidebar-w");
    clearHeaderProperties();
  }

  return { id: "desktopSidebar", mount, unmount };
}
