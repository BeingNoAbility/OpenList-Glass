import {
  getSiteConfig,
  getUserPrefs,
  isModuleEnabled,
  resetUserPrefs,
  subscribePrefs,
  updateUserPrefs,
} from "../core/config";
import { el, getPwaRoot } from "../core/dom-root";
import { t } from "../core/i18n";
import { icon } from "../core/icons";
import { isMobileViewport, isStandalonePwa, isTouchDevice, watchMedia } from "../core/platform";
import { getCurrentRoute, onRouteChange } from "../core/route";
import { query, SELECTORS } from "../core/selectors";
import { setColorMode, getCurrentTheme, onThemeChange } from "../core/theme-sync";
import type { BackdropPreset, ColorModePreference, DensityMode, ModuleLifecycle, PlatformPreset } from "../types/config";
import {
  activateFocusTrap,
  attachSheetDragDismiss,
  createDisposer,
  createScrim,
  setSheetOpenState,
  type Disposer,
} from "./ui-kit";
import { getInstallState, onInstallStateChange, promptInstall } from "./pwa";

interface DrawerHandle {
  open(): void;
  close(): void;
  toggle(): void;
  isOpen(): boolean;
  node(): HTMLElement | null;
}

let drawer: DrawerHandle | null = null;
const openListeners = new Set<(open: boolean) => void>();

export function getAppearanceDrawer(): DrawerHandle | null {
  return drawer;
}

export function onDrawerOpenChange(listener: (open: boolean) => void): () => void {
  openListeners.add(listener);
  return () => openListeners.delete(listener);
}

function segmented<T extends string>(
  options: Array<[T, string]>,
  current: T,
  onSelect: (value: T) => void,
): HTMLElement {
  const wrap = el("div", { class: "ol-pwa-segmented", role: "group" });
  for (const [value, label] of options) {
    const button = el("button", {
      type: "button",
      "data-value": value,
      "aria-pressed": value === current ? "true" : "false",
      text: label,
    });
    button.addEventListener("click", () => {
      for (const sibling of Array.from(wrap.children)) {
        sibling.setAttribute("aria-pressed", sibling === button ? "true" : "false");
      }
      onSelect(value);
    });
    wrap.appendChild(button);
  }
  return wrap;
}

export function createAppearanceDrawer(): ModuleLifecycle {
  const disposer = createDisposer();
  const unsubs: Array<() => void> = [];

  let scrim: ReturnType<typeof createScrim> | null = null;
  let panel: HTMLElement | null = null;
  let body: HTMLElement | null = null;
  let launcher: HTMLElement | null = null;
  let favBtn: HTMLButtonElement | null = null;
  let moreBtn: HTMLButtonElement | null = null;
  let moreDivider: HTMLElement | null = null;
  let releaseTrap: Disposer | null = null;
  let isOpen = false;
  let previouslyFocused: HTMLElement | null = null;

  function syncMoreState(): void {
    const box = query(SELECTORS.leftToolbarBox);
    const hasTools = Boolean(box);
    const toolsOpen = Boolean(box && query(SELECTORS.leftToolbar, box));
    if (moreBtn) {
      moreBtn.hidden = !hasTools;
      moreBtn.setAttribute("aria-expanded", toolsOpen ? "true" : "false");
    }
    if (moreDivider) moreDivider.hidden = !hasTools;
  }

  function syncLauncher(): void {
    if (!launcher) return;
    const route = getCurrentRoute();
    const hiddenRoute = route === "manage" || route === "login";
    const mobile = isMobileViewport();
    const visible = !hiddenRoute && !(mobile && isModuleEnabled("bottomNav"));
    launcher.dataset.visible = visible ? "true" : "false";
    launcher.setAttribute("aria-hidden", visible ? "false" : "true");

    if (visible && !mobile) document.documentElement.dataset.olDock = "right";
    else delete document.documentElement.dataset.olDock;

    if (favBtn) {
      // Sidebar already shows Favorites directly when open; expose the Favorites button
      // on mid-viewports, collapsed sidebar, or /@media & /@s/.
      favBtn.hidden = document.documentElement.dataset.olSidebar === "open";
    }
    syncMoreState();
  }

  function setOpen(next: boolean): void {
    if (!panel || !scrim) return;
    if (next === isOpen) return;
    isOpen = next;
    panel.dataset.open = next ? "true" : "false";
    panel.setAttribute("aria-hidden", next ? "false" : "true");
    scrim.setOpen(next);

    // The native floating orb / multi-select bar must not paint over the sheet.
    setSheetOpenState("appearance", next);

    if (next) {
      previouslyFocused = document.activeElement as HTMLElement | null;
      panel.removeAttribute("inert");
      releaseTrap = activateFocusTrap(panel);
    } else {
      releaseTrap?.();
      releaseTrap = null;
      panel.setAttribute("inert", "");
      previouslyFocused?.focus?.();
      previouslyFocused = null;
    }

    for (const listener of openListeners) {
      try {
        listener(next);
      } catch {
        /* ignore */
      }
    }
  }

  function renderField(label: string, control: HTMLElement, hint?: string): HTMLElement {
    return el("div", { class: "ol-pwa-field" }, [
      el("div", { class: "ol-pwa-field-label", text: label }),
      control,
      hint ? el("div", { class: "ol-pwa-field-hint", text: hint }) : null,
    ]);
  }

  function installCard(): HTMLElement {
    const state = getInstallState();
    const card = (title: string, desc?: string, extra?: HTMLElement): HTMLElement =>
      el("div", { class: "ol-pwa-install-card" }, [
        el("div", { class: "ol-pwa-install-title", text: title }),
        desc ? el("div", { class: "ol-pwa-install-desc", text: desc }) : null,
        extra ?? null,
      ]);

    if (state.standalone) return card(t("pwa.standaloneTitle"), t("pwa.standaloneDesc"));

    if (state.canInstall) {
      const button = el("button", { class: "ol-pwa-btn ol-pwa-btn--primary", type: "button" }, [
        icon("install"),
        el("span", { text: t("pwa.installBtn") }),
      ]);
      button.addEventListener("click", async () => {
        if ((await promptInstall()) === "accepted") setOpen(false);
      });
      return card(t("pwa.installTitle"), t("pwa.installDesc"), button);
    }

    if (state.ios) {
      return card(
        t("pwa.iosTitle"),
        undefined,
        el("ol", { class: "ol-pwa-install-steps" }, [
          el("li", { text: t("pwa.iosStep1") }),
          el("li", { text: t("pwa.iosStep2") }),
          el("li", { text: t("pwa.iosStep3") }),
        ]),
      );
    }

    if (state.iosOtherBrowser) return card(t("pwa.iosOtherTitle"), t("pwa.iosOtherDesc"));

    const secure = window.isSecureContext || location.hostname === "localhost" || location.hostname === "127.0.0.1";
    return card(
      t("pwa.installTitle"),
      secure ? t("pwa.browserHint") : t("pwa.httpDesc"),
      el("div", { class: "ol-pwa-field-hint", text: t("pwa.httpsHint") }),
    );
  }

  function render(): void {
    if (!body) return;
    const prefs = getUserPrefs();
    const site = getSiteConfig();
    body.replaceChildren();

    if (site.allowUserCustomization) {
      body.appendChild(
        renderField(
          t("drawer.platform"),
          segmented<PlatformPreset>(
            [
              ["auto", t("drawer.auto")],
              ["apple", "Apple"],
              ["material", "Material"],
              ["fluent", "Fluent"],
            ],
            prefs.platform,
            (value) => {
              updateUserPrefs({ platform: value });
              render();
            },
          ),
          t("drawer.platformHint"),
        ),
      );

      body.appendChild(
        renderField(
          t("drawer.colorMode"),
          segmented<ColorModePreference>(
            [
              ["system", t("drawer.system")],
              ["light", t("drawer.light")],
              ["dark", t("drawer.dark")],
            ],
            prefs.colorMode,
            (value) => {
              updateUserPrefs({ colorMode: value });
              setColorMode(value);
              render();
            },
          ),
          `${t("drawer.currentThemePrefix")}${getCurrentTheme() === "dark" ? t("drawer.dark") : t("drawer.light")}`,
        ),
      );

      body.appendChild(
        renderField(
          t("drawer.backdrop"),
          segmented<BackdropPreset>(
            [
              ["aurora", t("drawer.backdropAurora")],
              ["mesh", t("drawer.backdropMesh")],
              ["paper", t("drawer.backdropPaper")],
              ["clean", t("drawer.backdropClean")],
            ],
            prefs.backdrop,
            (value) => {
              updateUserPrefs({ backdrop: value });
              render();
            },
          ),
          t("drawer.backdropHint"),
        ),
      );

      body.appendChild(
        renderField(
          t("drawer.density"),
          segmented<DensityMode>(
            [
              ["comfortable", t("drawer.comfortable")],
              ["compact", t("drawer.compact")],
            ],
            prefs.density,
            (value) => {
              updateUserPrefs({ density: value });
              render();
            },
          ),
        ),
      );

      // Gestures toggle — only show on touch-capable devices where pull/swipe apply.
      if (isTouchDevice() && (site.enablePullToRefresh || site.enableSwipeBack)) {
        const toggle = el("div", {
          class: "ol-pwa-switch",
          role: "switch",
          tabindex: "0",
          "aria-checked": prefs.gesturesEnabled ? "true" : "false",
          "aria-label": t("drawer.gestures"),
        });
        toggle.appendChild(el("span", { class: "ol-pwa-field-label", text: t("drawer.gestures") }));
        toggle.appendChild(el("span", { class: "ol-pwa-switch-track" }));
        const flip = (): void => {
          const next = !getUserPrefs().gesturesEnabled;
          updateUserPrefs({ gesturesEnabled: next });
          toggle.setAttribute("aria-checked", next ? "true" : "false");
        };
        toggle.addEventListener("click", flip);
        toggle.addEventListener("keydown", (event) => {
          const key = (event as KeyboardEvent).key;
          if (key === "Enter" || key === " ") {
            event.preventDefault();
            flip();
          }
        });
        body.appendChild(
          el("div", { class: "ol-pwa-field" }, [
            toggle,
            el("div", { class: "ol-pwa-field-hint", text: t("drawer.gesturesHint") }),
          ]),
        );
      }
    } else {
      body.appendChild(
        el("div", { class: "ol-pwa-field-hint", text: t("drawer.customDisabled") }),
      );
    }

    body.appendChild(installCard());

    if (site.allowUserCustomization) {
      const reset = el("button", { class: "ol-pwa-btn", type: "button" }, [
        icon("reset"),
        el("span", { text: t("drawer.reset") }),
      ]);
      reset.addEventListener("click", () => {
        resetUserPrefs();
        setColorMode("system");
        render();
      });
      body.appendChild(reset);
    }
  }

  function buildPanel(): HTMLElement {
    const node = el("aside", {
      class: "ol-pwa-drawer",
      "data-form": isMobileViewport() ? "sheet" : "panel",
      "data-open": "false",
      role: "dialog",
      "aria-modal": "true",
      "aria-label": t("drawer.aria"),
      "aria-hidden": "true",
    });

    const handle = el("div", { class: "ol-pwa-sheet-handle", "aria-hidden": "true" });
    node.appendChild(handle);

    const head = el("div", { class: "ol-pwa-drawer-head" }, [
      el("h2", { class: "ol-pwa-drawer-title", text: t("drawer.title") }),
    ]);

    const close = el("button", {
      class: "ol-pwa-btn ol-pwa-btn--icon ol-pwa-btn--ghost",
      type: "button",
      "aria-label": t("drawer.close"),
    });
    close.appendChild(icon("close"));
    close.addEventListener("click", () => setOpen(false));
    head.appendChild(close);
    node.appendChild(head);

    body = el("div", { class: "ol-pwa-drawer-body" });
    node.appendChild(body);

    return node;
  }

  function mount(): void {
    const root = getPwaRoot();
    panel = buildPanel();
    panel.setAttribute("inert", "");
    scrim = createScrim(root, () => setOpen(false));
    root.appendChild(panel);
    disposer.add(attachSheetDragDismiss(panel, body, () => setOpen(false)));

    // Compact bottom-left launcher fills the 769-1119px tablet/half-screen gap
    // and remains reachable when the desktop sidebar is collapsed or on /@media & /@s/.
    const makeLauncherBtn = (
      iconName: Parameters<typeof icon>[0],
      action: string,
      label: string,
      onClick: () => void,
      title = label,
    ): HTMLButtonElement => {
      const btn = el("button", {
        class: "ol-pwa-btn ol-pwa-btn--icon ol-pwa-btn--ghost",
        type: "button",
        "data-ol-action": action,
        "aria-label": label,
        title,
      });
      btn.appendChild(icon(iconName));
      btn.addEventListener("click", onClick);
      return btn;
    };

    // Unified bottom-right floating dock on desktop & tablet (>=769px):
    // merges Appearance, Favorites (when sidebar is closed), and OpenList's native
    // "more" toolbar trigger into one cohesive glass pill right where right-side panels open.
    launcher = el("div", {
      class: "ol-pwa-launcher",
      "data-visible": "false",
      "aria-hidden": "true",
    });
    if (isModuleEnabled("bottomNav")) {
      favBtn = makeLauncherBtn("star", "favorites", t("fav.title"), () => {
        document.dispatchEvent(new CustomEvent("ol-pwa:open-favorites"));
      });
      launcher.appendChild(favBtn);
    }
    launcher.appendChild(
      makeLauncherBtn(
        "palette",
        "appearance",
        t("drawer.aria"),
        () => {
          render();
          setOpen(true);
        },
        `${t("drawer.aria")} (Ctrl/Cmd + ,)`,
      ),
    );
    moreDivider = el("span", { class: "ol-pwa-launcher-sep", "aria-hidden": "true" });
    moreBtn = makeLauncherBtn("more", "more", t("nav.more"), () => {
      const box = query(SELECTORS.leftToolbarBox);
      if (!box) return;
      const trigger =
        query<Element>(SELECTORS.toolbarToggle, box) ??
        query<Element>(SELECTORS.moreTip, box);
      // OpenList renders `.toolbar-toggle` & `[tips="more"]` as SVGElement (no `.click()` method).
      // Dispatch a bubbling MouseEvent so SolidJS's delegated click handler fires cleanly on both SVG & HTML buttons.
      trigger?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
      window.setTimeout(syncMoreState, 40);
    });
    launcher.append(moreDivider, moreBtn);
    root.appendChild(launcher);

    const sidebarAttrObserver = new MutationObserver(() => syncLauncher());
    sidebarAttrObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-ol-sidebar", "data-ol-route"],
    });
    disposer.add(() => sidebarAttrObserver.disconnect());

    // Keep More button state synced when OpenList mounts/toggles `.left-toolbar-box`.
    const appRoot = query(SELECTORS.appRoot);
    if (appRoot) {
      const toolObserver = new MutationObserver(() => syncMoreState());
      toolObserver.observe(appRoot, { childList: true, subtree: true });
      disposer.add(() => toolObserver.disconnect());
    }

    // Keep the sheet/panel form and fallback launcher in sync with the viewport.
    unsubs.push(
      watchMedia("(max-width: 768px)", () => {
        if (panel) panel.dataset.form = isMobileViewport() ? "sheet" : "panel";
        syncLauncher();
      }),
    );
    unsubs.push(
      watchMedia("(min-width: 1120px)", () => syncLauncher()),
    );
    unsubs.push(onRouteChange(() => syncLauncher()));

    unsubs.push(
      subscribePrefs(() => {
        if (isOpen) render();
        syncLauncher();
      }),
    );
    unsubs.push(
      onThemeChange(() => {
        if (isOpen) render();
      }),
    );
    unsubs.push(
      onInstallStateChange(() => {
        if (isOpen) render();
      }),
    );

    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape" && isOpen) {
        event.preventDefault();
        setOpen(false);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    disposer.add(() => document.removeEventListener("keydown", onKeyDown));

    render();
    syncLauncher();
    drawer = {
      open() {
        render();
        setOpen(true);
      },
      close() {
        setOpen(false);
      },
      toggle() {
        if (isOpen) setOpen(false);
        else {
          render();
          setOpen(true);
        }
      },
      isOpen() {
        return isOpen;
      },
      node() {
        return panel;
      },
    };
  }

  function unmount(): void {
    setOpen(false);
    for (const unsub of unsubs) unsub();
    unsubs.length = 0;
    disposer.dispose();
    releaseTrap?.();
    releaseTrap = null;
    scrim?.destroy();
    scrim = null;
    launcher?.remove();
    launcher = null;
    favBtn = null;
    moreBtn = null;
    moreDivider = null;
    delete document.documentElement.dataset.olDock;
    panel?.remove();
    panel = null;
    body = null;
    drawer = null;
    isOpen = false;
    openListeners.clear();
    setSheetOpenState("appearance", false);
  }

  return { id: "appearanceDrawer", mount, unmount };
}

export { isStandalonePwa as _drawerIsStandalone };
