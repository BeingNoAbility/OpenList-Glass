import { getBridge } from "../core/bridge";
import { getUserPrefs, updateUserPrefs } from "../core/config";
import { el, getPwaRoot } from "../core/dom-root";
import { t, type I18nKey } from "../core/i18n";
import { icon } from "../core/icons";
import { getCurrentRoute } from "../core/route";
import type { ModuleLifecycle } from "../types/config";
import { SELECTORS } from "../core/selectors";
import { getAppearanceDrawer } from "./appearance-drawer";
import { activateFocusTrap, createDisposer, isMacLike, type Disposer } from "./ui-kit";

const SHORTCUTS: Array<{ keys: string[]; labelKey: I18nKey }> = [
  { keys: ["Cmd/Ctrl", "K"], labelKey: "shortcuts.search" },
  { keys: ["Alt", "←"], labelKey: "shortcuts.parent" },
  { keys: ["Cmd/Ctrl", "B"], labelKey: "shortcuts.sidebar" },
  { keys: ["Cmd/Ctrl", ","], labelKey: "shortcuts.appearance" },
  { keys: ["Shift", "?"], labelKey: "shortcuts.help" },
  { keys: ["R"], labelKey: "shortcuts.refresh" },
  { keys: ["Esc"], labelKey: "shortcuts.close" },
];

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  if (target.closest(SELECTORS.monacoEditor)) return true;
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  return target.closest('[contenteditable="true"]') !== null;
}

export function createShortcuts(): ModuleLifecycle {
  const bridge = getBridge();
  const disposer = createDisposer();

  let dialog: HTMLElement | null = null;
  let releaseTrap: Disposer | null = null;
  let isOpen = false;

  function setDialogOpen(next: boolean): void {
    if (!dialog) return;
    if (next === isOpen) return;
    isOpen = next;
    dialog.dataset.open = next ? "true" : "false";
    dialog.setAttribute("aria-hidden", next ? "false" : "true");
    if (next) {
      dialog.removeAttribute("inert");
      releaseTrap = activateFocusTrap(dialog);
    } else {
      releaseTrap?.();
      releaseTrap = null;
      dialog.setAttribute("inert", "");
    }
  }

  function buildDialog(): HTMLElement {
    const node = el("div", {
      class: "ol-pwa-dialog",
      "data-open": "false",
      role: "dialog",
      "aria-modal": "true",
      "aria-label": t("shortcuts.aria"),
      "aria-hidden": "true",
    });

    const card = el("div", { class: "ol-pwa-dialog-card" });
    const head = el("div", { class: "ol-pwa-dialog-head" }, [
      el("h2", { class: "ol-pwa-dialog-title", text: t("shortcuts.title") }),
    ]);
    const close = el("button", {
      class: "ol-pwa-btn ol-pwa-btn--icon ol-pwa-btn--ghost",
      type: "button",
      "aria-label": t("drawer.close"),
    });
    close.appendChild(icon("close"));
    close.addEventListener("click", () => setDialogOpen(false));
    head.appendChild(close);
    card.appendChild(head);

    const mac = isMacLike();
    for (const shortcut of SHORTCUTS) {
      const row = el("div", { class: "ol-pwa-shortcut-row" });
      row.appendChild(el("span", { text: t(shortcut.labelKey) }));
      const keys = el("span", { class: "ol-pwa-kbd-group" });
      for (const key of shortcut.keys) {
        const display = key === "Cmd/Ctrl" ? (mac ? "⌘" : "Ctrl") : key === "Alt" ? (mac ? "⌥" : "Alt") : key;
        keys.appendChild(el("kbd", { class: "ol-pwa-kbd", text: display }));
      }
      row.appendChild(keys);
      card.appendChild(row);
    }

    node.appendChild(card);
    node.addEventListener("click", (event) => {
      if (event.target === node) setDialogOpen(false);
    });
    return node;
  }

  function onKeyDown(event: KeyboardEvent): void {
    const key = event.key;

    // Escape always closes theme-owned overlays first.
    if (key === "Escape") {
      if (isOpen) {
        event.preventDefault();
        setDialogOpen(false);
        return;
      }
      const drawer = getAppearanceDrawer();
      if (drawer?.isOpen()) {
        event.preventDefault();
        drawer.close();
      }
      return;
    }

    if (isTypingTarget(event.target)) return;

    // Never hijack admin/login routes (dist_dir overlay loads on /@manage too).
    const route = getCurrentRoute();
    if (route === "manage" || route === "login") return;

    const mod = event.metaKey || event.ctrlKey;

    if (mod && (key === "k" || key === "K")) {
      event.preventDefault();
      bridge.openSearch();
      return;
    }

    if (mod && (key === "b" || key === "B")) {
      event.preventDefault();
      const prefs = getUserPrefs();
      updateUserPrefs({ desktopSidebarOpen: !prefs.desktopSidebarOpen });
      return;
    }

    if (mod && key === ",") {
      event.preventDefault();
      getAppearanceDrawer()?.toggle();
      return;
    }

    if (mod) return;

    if (key === "?" || (event.shiftKey && key === "/")) {
      event.preventDefault();
      setDialogOpen(!isOpen);
      return;
    }

    if (key === "ArrowLeft" && event.altKey) {
      event.preventDefault();
      bridge.navigateParent();
      return;
    }

    if ((key === "r" || key === "R") && route === "home") {
      if (event.shiftKey || event.altKey) return;
      event.preventDefault();
      bridge.triggerRefresh();
    }
  }

  function mount(): void {
    const root = getPwaRoot();
    dialog = buildDialog();
    root.appendChild(dialog);
    dialog.setAttribute("inert", "");

    document.addEventListener("keydown", onKeyDown);
    disposer.add(() => document.removeEventListener("keydown", onKeyDown));
  }

  function unmount(): void {
    setDialogOpen(false);
    disposer.dispose();
    releaseTrap?.();
    releaseTrap = null;
    dialog?.remove();
    dialog = null;
    isOpen = false;
  }

  return { id: "shortcuts", mount, unmount };
}

export function isShortcutDialogOpen(): boolean {
  return !!document.querySelector<HTMLElement>(SELECTORS.pwaDialogOpen);
}
