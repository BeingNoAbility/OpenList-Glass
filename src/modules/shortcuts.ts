import { getBridge } from "../core/bridge";
import { getUserPrefs, updateUserPrefs } from "../core/config";
import { el, getPwaRoot, listen } from "../core/dom-root";
import { t, type I18nKey } from "../core/i18n";
import { getCurrentRoute } from "../core/route";
import type { ModuleLifecycle } from "../types/config";
import { hasVisibleHopeOverlay, SELECTORS } from "../core/selectors";
import { getAppearanceDrawer } from "./appearance-drawer";
import { canHardReload, createDisposer, ghostIconBtn, isMacLike, requestSearchOpen, syncModalDom, type Disposer } from "./ui-kit";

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
  if (target instanceof HTMLElement && target.isContentEditable) return true;
  if (target.closest(SELECTORS.monacoEditor)) return true;
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  return target.closest("[contenteditable]") !== null;
}

export function createShortcuts(): ModuleLifecycle {
  const bridge = getBridge();
  const disposer = createDisposer();

  let dialog: HTMLElement | null = null;
  let releaseTrap: Disposer | null = null;
  let isOpen = false;

  function setDialogOpen(next: boolean): void {
    if (!dialog || next === isOpen) return;
    isOpen = next;
    releaseTrap = syncModalDom("shortcuts", dialog, next, () => setDialogOpen(false), releaseTrap);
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

    const card = el("div", { class: "ol-pwa-dialog-card" }, [
      el("div", { class: "ol-pwa-dialog-head" }, [
        el("h2", { text: t("shortcuts.title") }),
        ghostIconBtn("close", t("drawer.close"), () => setDialogOpen(false)),
      ]),
    ]);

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
    if (event.isComposing || event.keyCode === 229 || event.key === "Escape") return;
    const key = event.key;
    const lk = key.toLowerCase();
    const mod = event.metaKey || event.ctrlKey;
    const root = document.documentElement;
    const block = (): void => {
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    if (root.dataset.olLightbox === "open") {
      if (mod && lk === "k") block();
      return;
    }
    if (isTypingTarget(event.target) || hasVisibleHopeOverlay()) return;
    const route = getCurrentRoute();
    if (route === "manage" || route === "login") return;

    if (mod && key === ",") {
      event.preventDefault();
      getAppearanceDrawer()?.toggle();
      return;
    }
    if (!mod && (key === "?" || (event.shiftKey && key === "/"))) {
      event.preventDefault();
      setDialogOpen(!isOpen);
      return;
    }
    const isPlainR = !mod && !event.altKey && !event.shiftKey && lk === "r";
    if (isOpen || root.dataset.olSheet === "true") {
      if ((mod && (lk === "k" || lk === "b")) || (key === "ArrowLeft" && event.altKey) || isPlainR) block();
      return;
    }
    if (mod) {
      if (lk === "k") {
        block();
        requestSearchOpen();
      } else if (lk === "b") {
        event.preventDefault();
        updateUserPrefs({ desktopSidebarOpen: !getUserPrefs().desktopSidebarOpen });
      }
      return;
    }
    if (key === "ArrowLeft" && event.altKey) {
      event.preventDefault();
      bridge.navigateParent();
    } else if (isPlainR && route === "home") {
      event.preventDefault();
      bridge.triggerRefresh(canHardReload());
    }
  }

  function mount(): void {
    const root = getPwaRoot();
    dialog = buildDialog();
    root.appendChild(dialog);
    dialog.inert = true;

    disposer.add(listen(document, "keydown", onKeyDown as EventListener, true));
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
