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
import { encodeNavPath, getBridge, isSystemAtPath } from "../core/bridge";
import { el, getPwaRoot, listen } from "../core/dom-root";
import { t } from "../core/i18n";
import { icon } from "../core/icons";
import { isMobileViewport, watchMedia } from "../core/platform";
import { getCurrentFolderTargetPath, getCurrentRoute, onRouteChange } from "../core/route";
import {
  attachSheetDragDismiss,
  buildSheetShell,
  captureFocusSelector,
  createDisposer,
  createScrim,
  ghostIconBtn,
  syncModalDom,
  setSheetOpenState,
  showToast,
  type Disposer,
} from "./ui-kit";

export interface FavoritesSheetHandle {
  open(): void;
  close(): void;
  toggle(): void;
  isOpen(): boolean;
}

let mounted = false;
let handle: FavoritesSheetHandle | null = null;
const openListeners = new Set<(open: boolean) => void>();

export function getFavoritesSheet(): FavoritesSheetHandle | null {
  return handle;
}

export function onFavoritesOpenChange(listener: (open: boolean) => void): () => void {
  openListeners.add(listener);
  return () => openListeners.delete(listener);
}

let favSheet: HTMLElement | null = null;
let favBody: HTMLElement | null = null;
let favScrim: ReturnType<typeof createScrim> | null = null;
let releaseTrap: Disposer | null = null;
let favOpen = false;
let favTab: "favorites" | "recent" = "favorites";
let internalBookmarkWrite = false;
let disposer = createDisposer();

function notifyOpen(next: boolean): void {
  for (const listener of openListeners) {
    try {
      listener(next);
    } catch {
      /* ignore */
    }
  }
}

function setFavOpen(next: boolean): void {
  if (!favSheet || !favScrim || next === favOpen) return;
  favOpen = next;
  releaseTrap = syncModalDom("favorites", favSheet, next, () => setFavOpen(false), releaseTrap, favScrim, () => renderFavSheet());
  notifyOpen(next);
}

function runInternalBookmarkWrite(fn: () => void): void {
  internalBookmarkWrite = true;
  try {
    fn();
  } finally {
    internalBookmarkWrite = false;
  }
}

function renderFavSheet(restoreSelector?: string, fallbackSelector?: string): void {
  if (!favBody) return;
  const targetSel = restoreSelector || (favOpen ? captureFocusSelector(favBody) : "");
  const fbSel = fallbackSelector || `[data-fav-tab="${favTab}"]`;
  const bridge = getBridge();
  favBody.replaceChildren();

  const current = normalizeBookmarkPath(getCurrentFolderTargetPath());
  const route = getCurrentRoute();
  const canStar = route !== "share" && !isSystemAtPath(current, true);

  if (canStar) {
    const actionRow = el("div", { class: "ol-pwa-fav-actions" });
    const starred = isFavorite(current, true);
    const starBtn = el(
      "button",
      {
        class: starred ? "ol-pwa-btn" : "ol-pwa-btn ol-pwa-btn--primary",
        type: "button",
        "data-ol-fav-toggle": "true",
        "aria-pressed": starred ? "true" : "false",
      },
      [icon("star"), el("span", { text: starred ? t("fav.addedCurrent") : t("fav.addCurrent") })],
    );
    starBtn.addEventListener("click", () => {
      runInternalBookmarkWrite(() => toggleFavorite(current, true));
      renderFavSheet('[data-ol-fav-toggle="true"]');
    });
    actionRow.appendChild(starBtn);

    if (current !== "/") {
      const homeBtn = el("button", { class: "ol-pwa-btn", type: "button" }, [
        icon("home"),
        el("span", { text: t("sidebar.root") }),
      ]);
      homeBtn.addEventListener("click", () => {
        setFavOpen(false);
        bridge.navigate("/");
      });
      actionRow.appendChild(homeBtn);
    }

    favBody.appendChild(actionRow);
  }

  const seg = el("div", { class: "ol-pwa-segmented", role: "tablist" });
  const tabsOrder = ["favorites", "recent"] as const;
  for (const key of tabsOrder) {
    const selected = favTab === key;
    const btn = el("button", {
      id: `ol-pwa-tab-${key}`,
      type: "button",
      role: "tab",
      "data-fav-tab": key,
      "aria-selected": selected ? "true" : "false",
      "aria-controls": "ol-pwa-fav-panel",
      tabindex: selected ? "0" : "-1",
      text: key === "favorites" ? t("fav.tabFavorites") : t("fav.tabRecent"),
    });
    btn.addEventListener("click", () => {
      favTab = key;
      renderFavSheet(`[data-fav-tab="${key}"]`);
    });
    btn.addEventListener("keydown", (ev) => {
      if (ev.key === "ArrowLeft" || ev.key === "ArrowRight") {
        ev.preventDefault();
        ev.stopPropagation();
        const nextKey = key === "favorites" ? "recent" : "favorites";
        favTab = nextKey;
        renderFavSheet(`[data-fav-tab="${nextKey}"]`);
      }
    });
    seg.appendChild(btn);
  }
  favBody.appendChild(seg);

  const list = el("div", {
    id: "ol-pwa-fav-panel",
    class: "ol-pwa-fav-list",
    role: "tabpanel",
    "aria-labelledby": `ol-pwa-tab-${favTab}`,
  });
  const items = favTab === "favorites" ? getFavorites() : getRecentDirs(8);

  if (favTab === "recent" && items.length > 0) {
    const clearBtn = el("button", {
      class: "ol-pwa-sidebar-clear",
      type: "button",
      "data-ol-recent-clear": "true",
      text: t("recent.clear"),
    });
    clearBtn.addEventListener("click", () => {
      runInternalBookmarkWrite(() => clearRecentDirs());
      renderFavSheet('[data-fav-tab="recent"]');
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
    for (let rowIdx = 0; rowIdx < items.length; rowIdx++) {
      const item = items[rowIdx];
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
        bridge.navigate(encodeNavPath(item.path));
      });
      row.appendChild(navBtn);

      const isFav = favTab === "favorites";
      const rmTitle = isFav ? t("fav.remove") : t("recent.remove");
      const itemName = item.path === "/" ? t("sidebar.root") : item.label;
      row.appendChild(
        ghostIconBtn(
          "close",
          `${rmTitle} ${itemName}`,
          () => {
            runInternalBookmarkWrite(() => {
              if (isFav) removeFavorite(item.path, true);
              else removeRecentDir(item.path, true);
            });
            const nextIdx = Math.min(rowIdx + 1, items.length - 1);
            renderFavSheet(
              `.ol-pwa-fav-row:nth-child(${Math.max(1, nextIdx)}) button.ol-pwa-btn--icon`,
              `[data-fav-tab="${favTab}"]`,
            );
          },
          isFav ? { title: rmTitle } : { title: rmTitle, "data-recent-remove": item.path },
        ),
      );

      list.appendChild(row);
    }
  }

  favBody.appendChild(list);

  if (targetSel && favOpen) {
    (
      favBody.querySelector<HTMLElement>(targetSel) ??
      (fbSel ? favBody.querySelector<HTMLElement>(fbSel) : null) ??
      favSheet
    )?.focus({ preventScroll: true });
  }
}

function buildFavSheet(): HTMLElement {
  const shell = buildSheetShell(
    "ol-pwa-fav-sheet",
    t("fav.title"),
    null,
    t("fav.title"),
    t("drawer.close"),
    isMobileViewport(),
    () => setFavOpen(false),
  );
  favBody = shell.body;
  return shell.node;
}

export function mountFavoritesSheet(): void {
  if (mounted) return;
  mounted = true;
  disposer = createDisposer();

  const root = getPwaRoot();
  favScrim = createScrim(root, () => setFavOpen(false));
  favSheet = buildFavSheet();
  favSheet.inert = true;
  root.appendChild(favSheet);
  disposer.add(attachSheetDragDismiss(favSheet, favBody, () => setFavOpen(false)));

  disposer.add(listen(document, "ol-pwa:open-favorites", () => setFavOpen(!favOpen)));

  disposer.add(
    onRouteChange(() => {
      if (favOpen) renderFavSheet();
    }),
  );
  disposer.add(
    subscribeBookmarks(() => {
      if (internalBookmarkWrite) return;
      if (favOpen) renderFavSheet();
      else favBody?.replaceChildren();
    }),
  );
  disposer.add(
    watchMedia("(max-width: 768px)", () => {
      if (favSheet) favSheet.dataset.form = isMobileViewport() ? "sheet" : "panel";
    }),
  );

  handle = {
    open: () => setFavOpen(true),
    close: () => setFavOpen(false),
    toggle: () => setFavOpen(!favOpen),
    isOpen: () => favOpen,
  };
}

export function unmountFavoritesSheet(): void {
  if (!mounted) return;
  setFavOpen(false);
  mounted = false;
  disposer.dispose();
  releaseTrap?.();
  releaseTrap = null;
  favScrim?.destroy();
  favScrim = null;
  favSheet?.remove();
  favSheet = null;
  favBody = null;
  handle = null;
  favOpen = false;
  openListeners.clear();
  setSheetOpenState("favorites", false);
}
