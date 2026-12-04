import {
  getSiteConfig,
  getUserPrefs,
  resetUserPrefs,
  subscribePrefs,
  updateUserPrefs,
} from "../core/config";
import { el, getPwaRoot } from "../core/dom-root";
import { t } from "../core/i18n";
import { icon } from "../core/icons";
import { isMobileViewport, isStandalonePwa, watchMedia } from "../core/platform";
import { setColorMode, getCurrentTheme, onThemeChange } from "../core/theme-sync";
import type { BackdropPreset, ColorModePreference, DensityMode, ModuleLifecycle, PlatformPreset } from "../types/config";
import { activateFocusTrap, createDisposer, createScrim, type Disposer } from "./ui-kit";
import { getInstallState, getManifestAudit, onInstallStateChange, promptInstall } from "./pwa";

function platformOptions(): Array<{ value: PlatformPreset; label: string }> {
  return [
    { value: "auto", label: t("drawer.auto") },
    { value: "apple", label: "Apple" },
    { value: "material", label: "Material" },
    { value: "fluent", label: "Fluent" },
  ];
}

function colorOptions(): Array<{ value: ColorModePreference; label: string }> {
  return [
    { value: "system", label: t("drawer.system") },
    { value: "light", label: t("drawer.light") },
    { value: "dark", label: t("drawer.dark") },
  ];
}

function densityOptions(): Array<{ value: DensityMode; label: string }> {
  return [
    { value: "comfortable", label: t("drawer.comfortable") },
    { value: "compact", label: t("drawer.compact") },
  ];
}

function backdropOptions(): Array<{ value: BackdropPreset; label: string }> {
  return [
    { value: "aurora", label: t("drawer.backdropAurora") },
    { value: "mesh", label: t("drawer.backdropMesh") },
    { value: "paper", label: t("drawer.backdropPaper") },
    { value: "clean", label: t("drawer.backdropClean") },
  ];
}

interface DrawerHandle {
  open(): void;
  close(): void;
  toggle(): void;
  isOpen(): boolean;
  node(): HTMLElement | null;
}

let drawer: DrawerHandle | null = null;

export function getAppearanceDrawer(): DrawerHandle | null {
  return drawer;
}

function segmented<T extends string>(
  options: Array<{ value: T; label: string }>,
  current: T,
  onSelect: (value: T) => void,
): HTMLElement {
  const wrap = el("div", { class: "ol-pwa-segmented", role: "group" });
  for (const option of options) {
    const button = el("button", {
      type: "button",
      "data-value": option.value,
      "aria-pressed": option.value === current ? "true" : "false",
      text: option.label,
    });
    button.addEventListener("click", () => {
      for (const sibling of Array.from(wrap.children)) {
        sibling.setAttribute("aria-pressed", sibling === button ? "true" : "false");
      }
      onSelect(option.value);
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
  let releaseTrap: Disposer | null = null;
  let isOpen = false;
  let previouslyFocused: HTMLElement | null = null;

  function setOpen(next: boolean): void {
    if (!panel || !scrim) return;
    if (next === isOpen) return;
    isOpen = next;
    panel.dataset.open = next ? "true" : "false";
    panel.setAttribute("aria-hidden", next ? "false" : "true");
    scrim.setOpen(next);

    // The native floating orb / multi-select bar must not paint over the sheet.
    document.documentElement.dataset.olSheet = next ? "true" : "false";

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
    const audit = getManifestAudit();

    if (state.standalone) {
      return el("div", { class: "ol-pwa-install-card" }, [
        el("div", { class: "ol-pwa-install-title", text: t("pwa.standaloneTitle") }),
        el("div", {
          class: "ol-pwa-install-desc",
          text: t("pwa.standaloneDesc"),
        }),
      ]);
    }

    if (state.canInstall) {
      const card = el("div", { class: "ol-pwa-install-card" }, [
        el("div", { class: "ol-pwa-install-title", text: t("pwa.installTitle") }),
        el("div", {
          class: "ol-pwa-install-desc",
          text: t("pwa.installDesc"),
        }),
      ]);
      const button = el("button", { class: "ol-pwa-btn ol-pwa-btn--primary", type: "button" }, [
        icon("install"),
        el("span", { text: t("pwa.installBtn") }),
      ]);
      button.addEventListener("click", async () => {
        const outcome = await promptInstall();
        if (outcome === "accepted") setOpen(false);
      });
      card.appendChild(button);
      return card;
    }

    if (state.ios) {
      const card = el("div", { class: "ol-pwa-install-card" }, [
        el("div", { class: "ol-pwa-install-title", text: t("pwa.iosTitle") }),
        el("ol", { class: "ol-pwa-install-steps" }, [
          el("li", { text: t("pwa.iosStep1") }),
          el("li", { text: t("pwa.iosStep2") }),
          el("li", { text: t("pwa.iosStep3") }),
        ]),
      ]);
      return card;
    }

    const problems = audit?.problems.length
      ? audit.problems.join("；")
      : t("pwa.unavailable");
    return el("div", { class: "ol-pwa-install-card" }, [
      el("div", { class: "ol-pwa-install-title", text: t("pwa.installTitle") }),
      el("div", { class: "ol-pwa-install-desc", text: problems }),
      el("div", {
        class: "ol-pwa-field-hint",
        text: t("pwa.httpsHint"),
      }),
    ]);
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
          segmented(platformOptions(), prefs.platform, (value) => {
            updateUserPrefs({ platform: value });
            render();
          }),
          t("drawer.platformHint"),
        ),
      );

      body.appendChild(
        renderField(
          t("drawer.colorMode"),
          segmented(colorOptions(), prefs.colorMode, (value) => {
            updateUserPrefs({ colorMode: value });
            setColorMode(value);
            render();
          }),
          `${t("drawer.currentThemePrefix")}${getCurrentTheme() === "dark" ? t("drawer.dark") : t("drawer.light")}`,
        ),
      );

      body.appendChild(
        renderField(
          t("drawer.backdrop"),
          segmented(backdropOptions(), prefs.backdrop, (value) => {
            updateUserPrefs({ backdrop: value });
            render();
          }),
          t("drawer.backdropHint"),
        ),
      );

      body.appendChild(
        renderField(
          t("drawer.density"),
          segmented(densityOptions(), prefs.density, (value) => {
            updateUserPrefs({ density: value });
            render();
          }),
        ),
      );

      // Gestures toggle (only meaningful where they are enabled by the site).
      if (site.enablePullToRefresh || site.enableSwipeBack) {
        const toggle = el("div", {
          class: "ol-pwa-switch",
          role: "switch",
          tabindex: "0",
          "aria-checked": prefs.gesturesEnabled ? "true" : "false",
          "aria-label": t("drawer.gestures"),
        });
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
          renderField(t("drawer.gestures"), toggle, t("drawer.gesturesHint")),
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

    // Keep the sheet/panel form in sync with the viewport.
    unsubs.push(
      watchMedia("(max-width: 768px)", () => {
        if (!panel) return;
        panel.dataset.form = isMobileViewport() ? "sheet" : "panel";
      }),
    );

    unsubs.push(
      subscribePrefs(() => {
        if (isOpen) render();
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
    panel?.remove();
    panel = null;
    body = null;
    drawer = null;
    isOpen = false;
    delete document.documentElement.dataset.olSheet;
  }

  return { id: "appearanceDrawer", mount, unmount };
}

export { isStandalonePwa as _drawerIsStandalone };
