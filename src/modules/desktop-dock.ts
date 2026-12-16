import { isModuleEnabled, subscribePrefs } from "../core/config";
import { boolStr, el, fireClick, getPwaRoot } from "../core/dom-root";
import { t } from "../core/i18n";
import { isMobileViewport, watchMedia } from "../core/platform";
import { getCurrentRoute, onAppDomChange, onRouteChange } from "../core/route";
import * as SELECTORS from "../core/selectors";
import { query } from "../core/selectors";
import { getAppearanceDrawer } from "./appearance-drawer";
import { getFavoritesSheet } from "./favorites-sheet";
import type { ManagedModuleLifecycle } from "./index";
import { createDisposer, ghostIconBtn, hasActiveFocusTrap } from "./ui-kit";

/**
 * Desktop & tablet unified bottom-right dock (`.ol-pwa-launcher`).
 * Decoupled from `appearanceDrawer` so disabling `modules.appearanceDrawer`
 * never hides Favorites or native More tools on desktop/tablet viewports.
 */
export function createDesktopDock(): ManagedModuleLifecycle {
  const disposer = createDisposer();

  let launcher: HTMLElement | null = null;
  let favBtn: HTMLButtonElement | null = null;
  let appearanceBtn: HTMLButtonElement | null = null;
  let moreBtn: HTMLButtonElement | null = null;
  let moreDivider: HTMLElement | null = null;
  let moreSyncTimer = 0;

  function syncMoreState(): void {
    const box = query(SELECTORS.leftToolbarBox);
    const hasTools = Boolean(box);
    const toolsOpen = Boolean(box && query(SELECTORS.leftToolbar, box));
    if (moreBtn) {
      moreBtn.hidden = !hasTools;
      moreBtn.setAttribute("aria-expanded", boolStr(toolsOpen));
    }
    const hasLeading = Boolean((favBtn && !favBtn.hidden) || (appearanceBtn && !appearanceBtn.hidden));
    if (moreDivider) moreDivider.hidden = !hasTools || !hasLeading;
  }

  function syncLauncher(): void {
    if (!launcher) return;
    const route = getCurrentRoute();
    const hiddenRoute = route === "manage" || route === "login";
    const mobile = isMobileViewport();

    const showFav =
      Boolean(getFavoritesSheet()) &&
      route !== "share" &&
      document.documentElement.dataset.olSidebar !== "open";
    const showAppearance = isModuleEnabled("appearanceDrawer");

    if (favBtn) favBtn.hidden = !showFav;
    if (appearanceBtn) appearanceBtn.hidden = !showAppearance;
    syncMoreState();

    const hasAnyControl = showFav || showAppearance || Boolean(moreBtn && !moreBtn.hidden);
    const visible = !hiddenRoute && !(mobile && isModuleEnabled("bottomNav")) && hasAnyControl;
    launcher.dataset.visible = boolStr(visible);
    launcher.setAttribute("aria-hidden", boolStr(!visible));
    launcher.inert = !visible || hasActiveFocusTrap();

    if (visible && !mobile) document.documentElement.dataset.olDock = "right";
    else delete document.documentElement.dataset.olDock;
  }

  function mount(): void {
    const root = getPwaRoot();
    launcher = el("div", {
      class: "ol-pwa-launcher",
      "data-visible": "false",
      "aria-hidden": "true",
    });
    favBtn = ghostIconBtn(
      "star",
      t("fav.title"),
      () => {
        document.dispatchEvent(new CustomEvent("ol-pwa:open-favorites"));
      },
      { "data-ol-action": "favorites" },
    );
    appearanceBtn = ghostIconBtn(
      "palette",
      t("drawer.aria"),
      () => {
        getAppearanceDrawer()?.open();
      },
      { "data-ol-action": "appearance", title: `${t("drawer.aria")} (Ctrl/Cmd + ,)` },
    );
    moreDivider = el("span", { class: "ol-pwa-launcher-sep", "aria-hidden": "true" });
    moreBtn = ghostIconBtn(
      "more",
      t("nav.more"),
      () => {
        const box = query(SELECTORS.leftToolbarBox);
        if (!box) return;
        const trigger = query<Element>(SELECTORS.toolbarToggle, box) ?? query<Element>(SELECTORS.moreTip, box);
        if (trigger) fireClick(trigger);
        window.clearTimeout(moreSyncTimer);
        moreSyncTimer = window.setTimeout(syncMoreState, 40);
      },
      { "data-ol-action": "more" },
    );
    launcher.append(favBtn, appearanceBtn, moreDivider, moreBtn);
    root.appendChild(launcher);

    const sidebarAttrObserver = new MutationObserver(() => syncLauncher());
    sidebarAttrObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-ol-sidebar", "data-ol-route"],
    });
    disposer.add(() => sidebarAttrObserver.disconnect());
    disposer.add(onAppDomChange(() => syncLauncher()));
    disposer.add(watchMedia("(max-width: 768px)", () => syncLauncher()));
    disposer.add(watchMedia("(min-width: 1120px)", () => syncLauncher()));
    disposer.add(onRouteChange(() => syncLauncher()));
    disposer.add(subscribePrefs(() => syncLauncher()));

    syncLauncher();
  }

  function unmount(): void {
    window.clearTimeout(moreSyncTimer);
    moreSyncTimer = 0;
    disposer.dispose();
    launcher?.remove();
    launcher = favBtn = appearanceBtn = moreBtn = moreDivider = null;
    delete document.documentElement.dataset.olDock;
  }

  return { id: "desktopDock", mount, unmount };
}
