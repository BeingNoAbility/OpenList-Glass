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
import { encodeNavPath, getBridge } from "../core/bridge";
import { el, getPwaRoot } from "../core/dom-root";
import { t } from "../core/i18n";
import { icon } from "../core/icons";
import { isMobileViewport, watchMedia } from "../core/platform";
import { getCurrentFolderTargetPath, onRouteChange } from "../core/route";
import {
  activateFocusTrap,
  attachSheetDragDismiss,
  createDisposer,
  createScrim,
  popOverlay,
  pushOverlay,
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
let disposer = createDisposer();
const unsubs: Array<() => void> = [];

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
  if (next) {
    pushOverlay("favorites", () => setFavOpen(false), { exclusive: true });
  } else {
    popOverlay("favorites");
  }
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
  notifyOpen(next);
}

function renderFavSheet(restoreSelector?: string): void {
  if (!favBody) return;
  const bridge = getBridge();
  favBody.replaceChildren();

  const current = normalizeBookmarkPath(getCurrentFolderTargetPath());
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
      [icon("star"), el("span", { text: starred ? t("fav.addedCurrent") : t("fav.addCurrent") })],
    );
    starBtn.addEventListener("click", () => {
      toggleFavorite(current);
      renderFavSheet('[data-ol-fav-toggle="true"]');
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
      renderFavSheet(`[data-fav-tab="${key}"]`);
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
        bridge.navigate(encodeNavPath(item.path));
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

  if (restoreSelector && favOpen) {
    favBody.querySelector<HTMLElement>(restoreSelector)?.focus({ preventScroll: true });
  }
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

export function mountFavoritesSheet(): void {
  if (mounted) return;
  mounted = true;
  disposer = createDisposer();

  const root = getPwaRoot();
  favScrim = createScrim(root, () => setFavOpen(false));
  favSheet = buildFavSheet();
  favSheet.setAttribute("inert", "");
  root.appendChild(favSheet);
  disposer.add(attachSheetDragDismiss(favSheet, favBody, () => setFavOpen(false)));

  const onOpenFavEvent = (): void => setFavOpen(!favOpen);
  document.addEventListener("ol-pwa:open-favorites", onOpenFavEvent);
  disposer.add(() => document.removeEventListener("ol-pwa:open-favorites", onOpenFavEvent));

  unsubs.push(
    onRouteChange(() => {
      if (favOpen) renderFavSheet();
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
  handle = null;
  favOpen = false;
  openListeners.clear();
  setSheetOpenState("favorites", false);
}
