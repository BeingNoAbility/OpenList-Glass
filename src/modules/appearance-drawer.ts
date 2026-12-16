import {
  getSiteConfig,
  getUserPrefs,
  resetUserPrefs,
  subscribePrefs,
  updateUserPrefs,
} from "../core/config";
import { boolStr, el, emitSet, focusQuiet, getPwaRoot, bindClick } from "../core/dom-root";
import { t } from "../core/i18n";
import { icon } from "../core/icons";
import { isLocalOrSecure, isMobileViewport, isTouchDevice, watchMedia } from "../core/platform";
import { query } from "../core/selectors";
import { setColorMode, getCurrentTheme, onThemeChange } from "../core/theme-sync";
import type { BackdropPreset, ColorModePreference, DensityMode, ModuleLifecycle, PlatformPreset } from "../types/config";
import {
  attachSheetDragDismiss,
  buildSheetShell,
  captureFocusSelector,
  createDisposer,
  createScrim,
  syncModalDom,
  setSheetOpenState,
  type Disposer,
} from "./ui-kit";
import { applySwUpdate, getInstallState, onInstallStateChange, promptInstall } from "./pwa";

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
      "data-value": value,
      "aria-pressed": boolStr(value === current),
      text: label,
    });
    bindClick(button, () => {
      for (const sibling of Array.from(wrap.children)) {
        sibling.setAttribute("aria-pressed", boolStr(sibling === button));
      }
      onSelect(value);
    });
    wrap.appendChild(button);
  }
  return wrap;
}

export function createAppearanceDrawer(): ModuleLifecycle {
  const disposer = createDisposer();

  let scrim: ReturnType<typeof createScrim> | null = null;
  let panel: HTMLElement | null = null;
  let body: HTMLElement | null = null;
  let releaseTrap: Disposer | null = null;
  let isOpen = false;
  let internalPrefWrite = false;
  const withInternal = (fn: () => void): void => {
    internalPrefWrite = true;
    try {
      fn();
    } finally {
      internalPrefWrite = false;
    }
  };
  const writePref = (patch: Parameters<typeof updateUserPrefs>[0]): void => withInternal(() => updateUserPrefs(patch));

  function setOpen(next: boolean): void {
    if (!panel || !scrim || next === isOpen) return;
    isOpen = next;
    releaseTrap = syncModalDom("appearance", panel, next, () => setOpen(false), releaseTrap, scrim);

    emitSet(openListeners, next);
  }

  function renderField(label: string, control: HTMLElement, hint?: string): HTMLElement {
    if (control.getAttribute("role") === "group") control.setAttribute("aria-label", label);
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

    if (state.swUpdateReady) {
      const updateBtn = el(
        "button",
        { class: "ol-pwa-btn ol-pwa-btn--primary", type: "button", "data-ol-sw-update": "true" },
        [icon("refresh"), el("span", { text: t("pwa.updateAction") })],
      );
      bindClick(updateBtn, () => {
        applySwUpdate();
      });
      return card(t("pwa.updateReady"), t("pwa.updateDesc"), updateBtn);
    }

    if (state.standalone) return card(t("pwa.standaloneTitle"), t("pwa.standaloneDesc"));

    if (state.canInstall) {
      const button = el("button", { class: "ol-pwa-btn ol-pwa-btn--primary", type: "button" }, [
        icon("install"),
        el("span", { text: t("pwa.installBtn") }),
      ]);
      bindClick(button, async () => {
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

    const secure = isLocalOrSecure();
    return card(
      t("pwa.installTitle"),
      secure ? t("pwa.browserHint") : t("pwa.httpDesc"),
      el("div", { class: "ol-pwa-field-hint", text: t("pwa.httpsHint") }),
    );
  }

  function render(restoreSelector?: string): void {
    if (!body) return;
    const targetSel = restoreSelector || (isOpen ? captureFocusSelector(body) : "");
    const prefs = getUserPrefs();
    const site = getSiteConfig();
    body.replaceChildren();

    if (site.allowUserCustomization) {
      const addSeg = <T extends string>(
        label: string,
        opts: Array<[T, string]>,
        cur: T,
        onPick: (v: T) => void,
        hint?: string,
      ): void => {
        body!.appendChild(
          renderField(
            label,
            segmented(opts, cur, (v) => {
              onPick(v);
              render(`button[data-value="${v}"]`);
            }),
            hint,
          ),
        );
      };
      addSeg<PlatformPreset>(
        t("drawer.platform"),
        [["auto", t("drawer.auto")], ["apple", "Apple"], ["material", "Material"], ["fluent", "Fluent"]],
        prefs.platform,
        (v) => writePref({ platform: v }),
        t("drawer.platformHint"),
      );
      addSeg<ColorModePreference>(
        t("drawer.colorMode"),
        [["system", t("drawer.system")], ["light", t("drawer.light")], ["dark", t("drawer.dark")]],
        prefs.colorMode,
        (v) => {
          writePref({ colorMode: v });
          setColorMode(v);
        },
        `${t("drawer.currentThemePrefix")}${getCurrentTheme() === "dark" ? t("drawer.dark") : t("drawer.light")}`,
      );
      addSeg<BackdropPreset>(
        t("drawer.backdrop"),
        [
          ["aurora", t("drawer.backdropAurora")],
          ["mesh", t("drawer.backdropMesh")],
          ["paper", t("drawer.backdropPaper")],
          ["clean", t("drawer.backdropClean")],
        ],
        prefs.backdrop,
        (v) => writePref({ backdrop: v }),
        t("drawer.backdropHint"),
      );
      addSeg<DensityMode>(
        t("drawer.density"),
        [["comfortable", t("drawer.comfortable")], ["compact", t("drawer.compact")]],
        prefs.density,
        (v) => writePref({ density: v }),
      );

      if (isTouchDevice() && (site.enablePullToRefresh || site.enableSwipeBack)) {
        const toggle = el("div", {
          class: "ol-pwa-switch",
          role: "switch",
          tabindex: "0",
          "aria-checked": boolStr(prefs.gesturesEnabled),
          "aria-label": t("drawer.gestures"),
        });
        toggle.appendChild(el("span", { class: "ol-pwa-field-label", text: t("drawer.gestures") }));
        toggle.appendChild(el("span", { class: "ol-pwa-switch-track" }));
        const flip = (): void => {
          const next = !getUserPrefs().gesturesEnabled;
          writePref({ gesturesEnabled: next });
          toggle.setAttribute("aria-checked", boolStr(next));
        };
        bindClick(toggle, flip);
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
      body.appendChild(el("div", { class: "ol-pwa-field-hint", text: t("drawer.customDisabled") }));
    }

    body.appendChild(installCard());

    if (site.allowUserCustomization) {
      const reset = el("button", { class: "ol-pwa-btn", type: "button", "data-ol-reset": "true" }, [
        icon("reset"),
        el("span", { text: t("drawer.reset") }),
      ]);
      bindClick(reset, () => {
        withInternal(resetUserPrefs);
        setColorMode("system");
        render('[data-ol-reset="true"]');
      });
      body.appendChild(reset);
    }

    if (targetSel && isOpen) {
      focusQuiet(query(targetSel, body) ?? panel);
    }
  }

  function buildPanel(): HTMLElement {
    const shell = buildSheetShell(
      "ol-pwa-drawer",
      t("drawer.title"),
      "ol-pwa-drawer-title",
      t("drawer.aria"),
      t("drawer.close"),
      isMobileViewport(),
      () => setOpen(false),
    );
    body = shell.body;
    return shell.node;
  }

  function mount(): void {
    const root = getPwaRoot();
    panel = buildPanel();
    panel.inert = true;
    scrim = createScrim(root, () => setOpen(false));
    root.appendChild(panel);
    disposer.add(attachSheetDragDismiss(panel, body, () => setOpen(false)));

    disposer.add(
      watchMedia("(max-width: 768px)", () => {
        if (panel) panel.dataset.form = isMobileViewport() ? "sheet" : "panel";
      }),
    );
    disposer.add(
      subscribePrefs(() => {
        if (isOpen && !internalPrefWrite) render();
      }),
    );
    disposer.add(
      onThemeChange(() => {
        if (isOpen) render();
      }),
    );
    disposer.add(
      onInstallStateChange(() => {
        if (isOpen) render();
      }),
    );

    render();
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
    disposer.dispose();
    releaseTrap?.();
    scrim?.destroy();
    panel?.remove();
    releaseTrap = scrim = panel = body = drawer = null;
    isOpen = false;
    openListeners.clear();
    setSheetOpenState("appearance", false);
  }

  return { id: "appearanceDrawer", mount, unmount };
}
