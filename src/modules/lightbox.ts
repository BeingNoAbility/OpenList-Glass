import {
  decodeApiPath,
  getApiBase,
  getAuthHeaders,
  getBridge,
  getFolderPassword,
  normalizedBasePath,
  stripBasePath,
} from "../core/bridge";
import { el, getPwaRoot } from "../core/dom-root";
import { t } from "../core/i18n";
import { icon } from "../core/icons";
import { getCurrentRoute } from "../core/route";
import { query, queryAll, SELECTORS } from "../core/selectors";
import type { ModuleLifecycle } from "../types/config";
import { activateFocusTrap, createDisposer, popOverlay, pushOverlay, type Disposer } from "./ui-kit";

const IMAGE_EXT_RE = /\.(jpe?g|png|webp|gif|avif|bmp|svg)$/i;
const DISMISS_DISTANCE = 96;
const SWIPE_DISTANCE = 60;
const DOUBLE_TAP_MS = 320;
const DOUBLE_TAP_DIST = 44;

interface GalleryItem {
  name: string;
  href: string;
  rawUrl: string;
  resolved?: boolean;
  size?: number;
}

function stripQueryHash(url: string): string {
  return url.split("#")[0].split("?")[0];
}

function isImagePath(path: string): boolean {
  return IMAGE_EXT_RE.test(stripQueryHash(path));
}

function decodeSegment(seg: string): string {
  try {
    return decodeURIComponent(seg);
  } catch {
    return seg;
  }
}

function encodePathSegments(path: string): string {
  return path
    .split("/")
    .map((seg) => (seg ? encodeURIComponent(decodeSegment(seg)) : ""))
    .join("/");
}

function buildDirectUrl(logicalPath: string, sign?: string): string {
  const base = normalizedBasePath();
  const clean = stripBasePath(stripQueryHash(logicalPath));
  const path = clean.startsWith("/") ? clean : `/${clean}`;
  const encoded = encodePathSegments(path);
  const queryStr = sign ? `?sign=${encodeURIComponent(sign)}` : "";
  return `${base}/d${encoded}${queryStr}`;
}

function isCrossOriginUrl(rawUrl: string): boolean {
  try {
    return new URL(rawUrl, window.location.href).origin !== window.location.origin;
  } catch {
    return false;
  }
}

function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0 || !Number.isFinite(bytes)) return "";
  const units = ["B", "KB", "MB", "GB"];
  let value = bytes;
  let u = 0;
  while (value >= 1024 && u < units.length - 1) {
    value /= 1024;
    u += 1;
  }
  return `${value >= 10 || u === 0 ? Math.round(value) : value.toFixed(1)} ${units[u]}`;
}

function isMultiSelectActive(box: Element): boolean {
  return box.querySelector(SELECTORS.hopeCheckbox) !== null;
}

/**
 * Upstream OpenList only enables double-click-to-open while checkbox selection mode
 * (`checkbox-open === "true"`) is active — never permanently while unchecked.
 */
function isDoubleClickOpenMode(): boolean {
  try {
    return (
      window.localStorage.getItem("checkbox-open") === "true" &&
      window.localStorage.getItem("open_item_on_checkbox") === "dblclick"
    );
  } catch {
    return false;
  }
}

function isInteractiveChild(target: EventTarget | null, item: Element): boolean {
  if (!(target instanceof Element)) return false;
  const hit = target.closest('input, button, [role="checkbox"], .hope-checkbox, label');
  return hit !== null && hit !== item && item.contains(hit);
}

/** Extract logical OpenList path from an Image View `<img src="...">` URL. */
function logicalPathFromImageSrc(src: string, fallbackDir: string): { href: string; name: string } {
  try {
    const parsed = new URL(src, window.location.origin);
    let rel = stripBasePath(parsed.pathname);
    if (rel.startsWith("/d/") || rel.startsWith("/p/")) {
      rel = rel.slice(2);
    }
    const decoded = decodeApiPath(rel);
    const name = decodeSegment(decoded.split("/").pop() || "image");
    if (parsed.origin === window.location.origin && decoded && decoded !== "/") {
      return { href: decoded, name };
    }
    const dir = fallbackDir === "/" ? "" : fallbackDir.replace(/\/+$/, "");
    return { href: `${dir}/${name}`, name };
  } catch {
    const name = decodeSegment(stripQueryHash(src).split("/").pop() || "image");
    const dir = fallbackDir === "/" ? "" : fallbackDir.replace(/\/+$/, "");
    return { href: `${dir}/${name}`, name };
  }
}

/**
 * Native-style image Lightbox mounted strictly inside `#ol-pwa-root`.
 *
 * Covers List View (`.list-item`), Grid View (`.grid-item`), and Image View (`.image-item`)
 * while loading only the active image (+1 adjacent preload on settle) instead of decoding
 * dozens of full-res images concurrently.
 */
export function createLightbox(): ModuleLifecycle {
  const bridge = getBridge();
  const disposer = createDisposer();

  let rootNode: HTMLElement | null = null;
  let stage: HTMLElement | null = null;
  let imgEl: HTMLImageElement | null = null;
  let spinner: HTMLElement | null = null;
  let errorBox: HTMLElement | null = null;
  let titleEl: HTMLElement | null = null;
  let counterEl: HTMLElement | null = null;
  let prevBtn: HTMLButtonElement | null = null;
  let nextBtn: HTMLButtonElement | null = null;
  let zoomBtn: HTMLButtonElement | null = null;
  let downloadLink: HTMLAnchorElement | null = null;

  let items: GalleryItem[] = [];
  let index = 0;
  let open = false;
  let loadSeq = 0;
  let preloadImgs: HTMLImageElement[] = [];
  let releaseTrap: Disposer | null = null;
  let historyPushed = false;
  let closingFromPopstate = false;
  let tapTimer = 0;

  // Transform state (zoom, pan & rotation)
  let scale = 1;
  let panX = 0;
  let panY = 0;
  let rotateDeg = 0;

  // Touch gesture state
  let touchMode: "none" | "dismiss" | "swipe" | "pan" | "pinch" = "none";
  let startX = 0;
  let startY = 0;
  let lastTapAt = 0;
  let lastTapX = 0;
  let lastTapY = 0;
  let lastTouchAt = 0;
  let dragX = 0;
  let dragY = 0;
  let startPanX = 0;
  let startPanY = 0;
  let pinchStartDist = 0;
  let pinchStartScale = 1;
  let pinchStartMidX = 0;
  let pinchStartMidY = 0;
  let mouseDragging = false;
  let mouseMoved = false;
  let previousFocus: HTMLElement | null = null;

  function clampPan(nx: number, ny: number): [number, number] {
    if (!imgEl || scale <= 1.01) return [0, 0];
    const rotated = Math.abs(rotateDeg % 180) === 90;
    const rawW = imgEl.offsetWidth || window.innerWidth * 0.8;
    const rawH = imgEl.offsetHeight || window.innerHeight * 0.7;
    const baseW = rotated ? rawH : rawW;
    const baseH = rotated ? rawW : rawH;
    const maxX = Math.max(40, (baseW * scale - window.innerWidth) / 2 + 48);
    const maxY = Math.max(40, (baseH * scale - window.innerHeight) / 2 + 48);
    return [
      Math.max(-maxX, Math.min(maxX, nx)),
      Math.max(-maxY, Math.min(maxY, ny)),
    ];
  }

  function applyTransform(animate = false): void {
    if (!imgEl) return;
    imgEl.style.transition = animate ? "transform 220ms cubic-bezier(0.22, 1, 0.36, 1)" : "none";
    const tx = panX + dragX;
    const ty = panY + dragY;
    const dismissScale =
      touchMode === "dismiss" && dragY > 0
        ? Math.max(0.82, 1 - Math.min(dragY / 360, 1) * 0.16)
        : 1;
    const rot = rotateDeg ? ` rotate(${rotateDeg}deg)` : "";
    imgEl.style.transform = `translate3d(${Math.round(tx)}px, ${Math.round(ty)}px, 0) scale(${(scale * dismissScale).toFixed(3)})${rot}`;
    if (rootNode) {
      if (touchMode === "dismiss" && dragY > 0) {
        const bgAlpha = Math.max(0.25, 0.94 - Math.min(dragY / 320, 1) * 0.68);
        rootNode.style.setProperty("--ol-lb-alpha", bgAlpha.toFixed(2));
      } else {
        rootNode.style.removeProperty("--ol-lb-alpha");
      }
    }
  }

  function syncZoomButton(zoomed: boolean): void {
    if (!zoomBtn) return;
    zoomBtn.setAttribute("aria-pressed", zoomed ? "true" : "false");
    const label = zoomed ? t("lb.zoomOut") : t("lb.zoom");
    zoomBtn.setAttribute("aria-label", label);
    zoomBtn.title = label;
    zoomBtn.replaceChildren(icon(zoomed ? "zoomOut" : "zoomIn"));
  }

  function resetTransform(animate = false): void {
    scale = 1;
    panX = 0;
    panY = 0;
    rotateDeg = 0;
    dragX = 0;
    dragY = 0;
    touchMode = "none";
    applyTransform(animate);
    if (stage) {
      stage.dataset.zoomed = "false";
      stage.dataset.dragging = "false";
    }
    syncZoomButton(false);
  }

  function setZoom(nextScale: number, animate = true, focalX?: number, focalY?: number): void {
    const prevScale = scale;
    scale = Math.max(1, Math.min(4, nextScale));
    if (scale <= 1.01) {
      scale = 1;
      panX = 0;
      panY = 0;
    } else if (focalX !== undefined && focalY !== undefined && prevScale > 0) {
      // Shift pan toward pointer/tap focal point relative to viewport center.
      const ratio = scale / prevScale;
      const ox = focalX - window.innerWidth / 2;
      const oy = focalY - window.innerHeight / 2;
      panX = ox - (ox - panX) * ratio;
      panY = oy - (oy - panY) * ratio;
    }
    [panX, panY] = clampPan(panX, panY);
    dragX = 0;
    dragY = 0;
    applyTransform(animate);
    const zoomed = scale > 1.01;
    if (stage) stage.dataset.zoomed = zoomed ? "true" : "false";
    syncZoomButton(zoomed);
  }

  function rotateBy(deltaDeg: number): void {
    rotateDeg = (rotateDeg + deltaDeg) % 360;
    [panX, panY] = clampPan(panX, panY);
    applyTransform(true);
  }

  function clearPreloads(): void {
    for (const im of preloadImgs) {
      im.src = "";
    }
    preloadImgs = [];
  }

  async function resolveRawUrlViaApi(rawLogicalPath: string): Promise<{ url: string; size?: number } | null> {
    const logicalPath = decodeApiPath(rawLogicalPath);
    const pwd = getFolderPassword();
    const extract = (res: unknown): { url: string; size?: number } | null => {
      if (!res || typeof res !== "object") return null;
      const obj = res as {
        raw_url?: string;
        sign?: string;
        size?: number;
        data?: { raw_url?: string; sign?: string; size?: number };
      };
      const data = obj.data && typeof obj.data === "object" ? obj.data : obj;
      const size = typeof data.size === "number" ? data.size : undefined;
      if (typeof data.raw_url === "string" && data.raw_url.trim()) {
        return { url: data.raw_url.trim(), size };
      }
      if (typeof data.sign === "string" && data.sign.trim()) {
        return { url: buildDirectUrl(logicalPath, data.sign.trim()), size };
      }
      return null;
    };

    const plugin = bridge.getPlugin();
    if (plugin?.fs?.get) {
      try {
        const hit = extract(await plugin.fs.get(logicalPath, pwd));
        if (hit) return hit;
      } catch {
        /* fall through to direct API fetch */
      }
    }

    try {
      const resp = await window.fetch(`${getApiBase()}/api/fs/get`, {
        method: "POST",
        headers: getAuthHeaders(),
        body: JSON.stringify({ path: logicalPath, password: pwd }),
      });
      if (!resp.ok) return null;
      return extract(await resp.json());
    } catch {
      return null;
    }
  }

  function preloadAdjacent(currentIdx: number, seq: number): void {
    clearPreloads();
    const targets = [currentIdx + 1, currentIdx - 1].filter(
      (i) => i >= 0 && i < items.length && i !== currentIdx,
    );
    for (const i of targets) {
      const entry = items[i];
      if (entry.resolved) {
        const im = new Image();
        im.decoding = "async";
        im.src = entry.rawUrl;
        preloadImgs.push(im);
      } else {
        // Lazily resolve only immediate ±1 neighbors via lightweight single-item fs/get
        // after active image settles — never fires a heavy per_page:0 directory dump.
        void resolveRawUrlViaApi(entry.href).then((hit) => {
          if (!open || seq !== loadSeq || !items[i]) return;
          const url = hit?.url || entry.rawUrl;
          items[i] = { ...entry, rawUrl: url, resolved: true, size: hit?.size ?? entry.size };
          const im = new Image();
          im.decoding = "async";
          im.src = url;
          preloadImgs.push(im);
        });
      }
    }
  }

  function syncMeta(): void {
    const item = items[index];
    if (!item || !titleEl || !counterEl) return;
    titleEl.textContent = item.name;
    const sizeText = formatBytes(item.size);
    counterEl.textContent = sizeText ? `${index + 1} / ${items.length} · ${sizeText}` : `${index + 1} / ${items.length}`;
    if (downloadLink) {
      downloadLink.href = item.rawUrl;
      downloadLink.download = item.name;
      // Browsers ignore the `download` attribute on cross-origin cloud storage URLs (OSS/S3/Aliyun/OneDrive);
      // open cross-origin links in a new tab so clicking Download never navigates away from OpenList.
      if (isCrossOriginUrl(item.rawUrl)) {
        downloadLink.target = "_blank";
      } else {
        downloadLink.removeAttribute("target");
      }
    }
  }

  function renderCurrent(): void {
    if (!imgEl || !spinner || !errorBox || !titleEl || !counterEl) return;
    const item = items[index];
    if (!item) return;

    resetTransform(false);
    syncMeta();
    if (prevBtn) prevBtn.disabled = index <= 0;
    if (nextBtn) nextBtn.disabled = index >= items.length - 1;

    errorBox.hidden = true;
    spinner.hidden = false;
    imgEl.hidden = false;
    imgEl.style.opacity = "0";
    imgEl.alt = item.name;

    const seq = ++loadSeq;
    let triedFsGet = Boolean(item.resolved);

    imgEl.onload = () => {
      if (seq !== loadSeq || !imgEl || !spinner) return;
      spinner.hidden = true;
      imgEl.hidden = false;
      imgEl.style.opacity = "1";
      preloadAdjacent(index, seq);
    };
    imgEl.onerror = () => {
      if (seq !== loadSeq || !imgEl || !spinner || !errorBox) return;
      if (!triedFsGet) {
        triedFsGet = true;
        void resolveRawUrlViaApi(item.href).then((hit) => {
          if (seq !== loadSeq || !imgEl || !spinner || !errorBox) return;
          if (hit?.url && hit.url !== imgEl.src) {
            items[index] = { ...item, rawUrl: hit.url, resolved: true, size: hit.size ?? item.size };
            syncMeta();
            imgEl.src = hit.url;
            return;
          }
          spinner.hidden = true;
          imgEl.hidden = true;
          errorBox.hidden = false;
        });
        return;
      }
      spinner.hidden = true;
      imgEl.hidden = true;
      errorBox.hidden = false;
    };

    if (!item.resolved) {
      triedFsGet = true;
      void resolveRawUrlViaApi(item.href).then((hit) => {
        if (seq !== loadSeq || !imgEl) return;
        const targetUrl = hit?.url || item.rawUrl;
        items[index] = { ...item, rawUrl: targetUrl, resolved: true, size: hit?.size ?? item.size };
        syncMeta();
        imgEl.src = targetUrl;
      });
    } else {
      imgEl.src = item.rawUrl;
    }
  }

  function step(delta: number): void {
    const next = index + delta;
    if (next < 0 || next >= items.length) return;
    index = next;
    renderCurrent();
  }

  function openNativePage(): void {
    const item = items[index];
    if (!item) return;
    const target = item.href;
    // Prevent close() from calling history.back() while we navigate to the file route.
    historyPushed = false;
    close();
    bridge.navigate(target);
  }

  function openGallery(gallery: GalleryItem[], startIndex: number): void {
    if (!rootNode || gallery.length === 0) return;
    items = gallery;
    index = Math.max(0, Math.min(startIndex, gallery.length - 1));
    open = true;
    previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;

    pushOverlay("lightbox", close, { exclusive: false });
    rootNode.dataset.open = "true";
    delete rootNode.dataset.chromeHidden;
    rootNode.setAttribute("aria-hidden", "false");
    rootNode.inert = false;
    document.documentElement.dataset.olLightbox = "open";
    renderCurrent();
    releaseTrap?.();
    releaseTrap = activateFocusTrap(rootNode);
    try {
      window.history.pushState({ olPwaLb: true }, "");
      historyPushed = true;
    } catch {
      historyPushed = false;
    }
  }

  function close(): void {
    if (!open || !rootNode) return;
    open = false;
    popOverlay("lightbox");
    loadSeq += 1;
    window.clearTimeout(tapTimer);
    clearPreloads();
    if (imgEl) {
      imgEl.onload = null;
      imgEl.onerror = null;
      imgEl.src = "";
    }
    resetTransform(false);
    releaseTrap?.();
    releaseTrap = null;
    rootNode.dataset.open = "false";
    delete rootNode.dataset.chromeHidden;
    rootNode.setAttribute("aria-hidden", "true");
    rootNode.inert = true;
    delete document.documentElement.dataset.olLightbox;
    previousFocus?.focus?.();
    previousFocus = null;
    if (historyPushed && !closingFromPopstate) {
      historyPushed = false;
      try {
        if ((window.history.state as { olPwaLb?: boolean } | null)?.olPwaLb) {
          window.history.back();
        }
      } catch {
        /* ignore */
      }
    } else {
      historyPushed = false;
    }
  }

  function collectDomImages(): GalleryItem[] {
    const box = query(SELECTORS.objBox);
    if (!box) return [];

    // 1. Image View (`.image-item`): each tile already embeds a signed `<img>` src.
    const imageTiles = queryAll<HTMLElement>(SELECTORS.imageItem, box);
    if (imageTiles.length > 0) {
      const currentDir = bridge.currentPath();
      const tiles: GalleryItem[] = [];
      for (const tile of imageTiles) {
        const im = tile.querySelector<HTMLImageElement>("img");
        const src = im?.getAttribute("src") || im?.currentSrc || "";
        if (!src) continue;
        const { href, name } = logicalPathFromImageSrc(src, currentDir);
        tiles.push({ name, href, rawUrl: src, resolved: true });
      }
      if (tiles.length > 0) return tiles;
    }

    // 2. List View (`.list-item`) and Grid View (`.grid-item`)
    const anchors = queryAll<HTMLAnchorElement>(`${SELECTORS.listItem}, ${SELECTORS.gridItem}`, box);
    const result: GalleryItem[] = [];
    for (const a of anchors) {
      const hrefAttr = a.getAttribute("href") || "";
      if (!hrefAttr || !isImagePath(hrefAttr)) continue;
      let pathname = hrefAttr;
      try {
        pathname = new URL(hrefAttr, window.location.origin).pathname;
      } catch {
        /* keep hrefAttr */
      }
      const logicalPath = decodeApiPath(stripBasePath(stripQueryHash(pathname)));
      const nameNode = a.querySelector<HTMLElement>(".name");
      const rawName = (nameNode?.textContent || logicalPath.split("/").pop() || "").trim();
      const name = decodeSegment(rawName);
      const explicitRaw = a.getAttribute("data-ol-raw");
      result.push({
        name,
        href: logicalPath,
        rawUrl: explicitRaw || buildDirectUrl(logicalPath),
        resolved: Boolean(explicitRaw),
      });
    }
    return result;
  }

  function onDocumentClick(event: MouseEvent): void {
    if (event.defaultPrevented || event.button !== 0) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    // Never hijack share routes (/@s/<sid> uses /sd/<sid>/ and share tokens) or manage/media/login.
    const route = getCurrentRoute();
    if (route !== "home" && route !== "file") return;
    if (!(event.target instanceof Element)) return;

    const box = query(SELECTORS.objBox);
    if (!box) return;
    // Respect OpenList native multi-select checkboxes and active double-click open mode.
    if (isMultiSelectActive(box) || isDoubleClickOpenMode()) return;

    // 1. Check Image View tiles first
    const imageTile = event.target.closest<HTMLElement>(`${SELECTORS.objBox} ${SELECTORS.imageItem}`);
    if (imageTile) {
      if (isInteractiveChild(event.target, imageTile)) return;
      const im = imageTile.querySelector<HTMLImageElement>("img");
      const clickedSrc = im?.getAttribute("src") || im?.currentSrc || "";
      if (!clickedSrc) return;
      const gallery = collectDomImages();
      const startIdx = gallery.findIndex((it) => it.rawUrl === clickedSrc);
      if (startIdx < 0) return;
      event.preventDefault();
      event.stopPropagation();
      openGallery(gallery, startIdx);
      return;
    }

    // 2. List & Grid anchors
    const anchor = event.target.closest<HTMLAnchorElement>(
      `${SELECTORS.objBox} ${SELECTORS.listItem}, ${SELECTORS.objBox} ${SELECTORS.gridItem}`,
    );
    if (!anchor) return;
    if (isInteractiveChild(event.target, anchor)) return;

    const hrefAttr = anchor.getAttribute("href") || "";
    if (!hrefAttr || !isImagePath(hrefAttr)) return;

    const gallery = collectDomImages();
    if (gallery.length === 0) return;

    let clickedPath = hrefAttr;
    try {
      clickedPath = decodeApiPath(stripBasePath(stripQueryHash(new URL(hrefAttr, window.location.origin).pathname)));
    } catch {
      clickedPath = decodeApiPath(stripBasePath(stripQueryHash(hrefAttr)));
    }
    const startIdx = gallery.findIndex((it) => it.href === clickedPath);
    if (startIdx < 0) return;

    event.preventDefault();
    event.stopPropagation();
    openGallery(gallery, startIdx);
  }

  function onKeyDown(event: KeyboardEvent): void {
    if (!open) return;
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      step(-1);
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      step(1);
    } else if (event.key === "+" || event.key === "=") {
      event.preventDefault();
      setZoom(scale + 0.6);
    } else if (event.key === "-") {
      event.preventDefault();
      setZoom(scale - 0.6);
    } else if (event.key === "0") {
      event.preventDefault();
      resetTransform(true);
    } else if (event.key === "r" || event.key === "R") {
      event.preventDefault();
      event.stopPropagation();
      rotateBy(event.shiftKey ? -90 : 90);
    }
  }

  function touchDistance(t1: Touch, t2: Touch): number {
    return Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
  }

  function onTouchStart(event: TouchEvent): void {
    if (!open) return;
    lastTouchAt = Date.now();
    if (event.touches.length === 2) {
      lastTapAt = 0;
      touchMode = "pinch";
      pinchStartDist = touchDistance(event.touches[0], event.touches[1]);
      pinchStartScale = scale;
      pinchStartMidX = (event.touches[0].clientX + event.touches[1].clientX) / 2;
      pinchStartMidY = (event.touches[0].clientY + event.touches[1].clientY) / 2;
      startPanX = panX;
      startPanY = panY;
      return;
    }
    if (event.touches.length !== 1) return;

    const t0 = event.touches[0];
    const now = Date.now();
    if (
      now - lastTapAt < DOUBLE_TAP_MS &&
      Math.hypot(t0.clientX - lastTapX, t0.clientY - lastTapY) < DOUBLE_TAP_DIST
    ) {
      lastTapAt = 0;
      window.clearTimeout(tapTimer);
      setZoom(scale > 1.05 ? 1 : 2.2, true, t0.clientX, t0.clientY);
      touchMode = "none";
      return;
    }
    lastTapAt = now;
    lastTapX = t0.clientX;
    lastTapY = t0.clientY;

    startX = t0.clientX;
    startY = t0.clientY;
    dragX = 0;
    dragY = 0;
    startPanX = panX;
    startPanY = panY;
    touchMode = scale > 1.05 ? "pan" : "none";
  }

  function onTouchMove(event: TouchEvent): void {
    if (!open) return;
    if (touchMode === "pinch" && event.touches.length === 2) {
      if (event.cancelable) event.preventDefault();
      const dist = touchDistance(event.touches[0], event.touches[1]);
      if (pinchStartDist > 0) {
        const nextScale = Math.max(1, Math.min(4, pinchStartScale * (dist / pinchStartDist)));
        const midX = (event.touches[0].clientX + event.touches[1].clientX) / 2;
        const midY = (event.touches[0].clientY + event.touches[1].clientY) / 2;
        scale = nextScale;
        if (scale <= 1.01) {
          panX = 0;
          panY = 0;
        } else {
          const ratio = nextScale / pinchStartScale;
          const ox = pinchStartMidX - window.innerWidth / 2;
          const oy = pinchStartMidY - window.innerHeight / 2;
          const nextPanX = ox - (ox - startPanX) * ratio + (midX - pinchStartMidX);
          const nextPanY = oy - (oy - startPanY) * ratio + (midY - pinchStartMidY);
          [panX, panY] = clampPan(nextPanX, nextPanY);
        }
        applyTransform(false);
        const zoomed = scale > 1.01;
        if (stage) stage.dataset.zoomed = zoomed ? "true" : "false";
        syncZoomButton(zoomed);
      }
      return;
    }
    if (event.touches.length !== 1) return;
    const t0 = event.touches[0];
    const dx = t0.clientX - startX;
    const dy = t0.clientY - startY;
    if (Math.abs(dx) > 8 || Math.abs(dy) > 8) lastTapAt = 0;

    if (touchMode === "pan") {
      if (event.cancelable) event.preventDefault();
      [panX, panY] = clampPan(startPanX + dx, startPanY + dy);
      applyTransform(false);
      return;
    }

    if (touchMode === "none" && (Math.abs(dx) > 10 || Math.abs(dy) > 10)) {
      touchMode = Math.abs(dy) > Math.abs(dx) * 1.15 && dy > 0 ? "dismiss" : "swipe";
    }

    if (touchMode === "dismiss") {
      if (event.cancelable) event.preventDefault();
      dragX = dx * 0.25;
      dragY = Math.max(0, dy);
      applyTransform(false);
    } else if (touchMode === "swipe") {
      if (event.cancelable) event.preventDefault();
      dragX = dx;
      dragY = 0;
      applyTransform(false);
    }
  }

  function onTouchEnd(): void {
    if (!open) return;
    if (touchMode === "dismiss") {
      if (dragY >= DISMISS_DISTANCE) {
        close();
        return;
      }
      dragX = 0;
      dragY = 0;
      touchMode = "none";
      applyTransform(true);
      return;
    }
    if (touchMode === "swipe") {
      const dx = dragX;
      dragX = 0;
      dragY = 0;
      touchMode = "none";
      if (dx <= -SWIPE_DISTANCE && index < items.length - 1) {
        step(1);
        return;
      }
      if (dx >= SWIPE_DISTANCE && index > 0) {
        step(-1);
        return;
      }
      applyTransform(true);
      return;
    }
    if (touchMode === "pinch" && scale <= 1.05) {
      setZoom(1, true);
    }
    touchMode = "none";
  }

  function onWheel(event: WheelEvent): void {
    if (!open) return;
    event.preventDefault();
    const factor = event.deltaY < 0 ? 1.18 : 0.85;
    setZoom(scale * factor, false, event.clientX, event.clientY);
  }

  function onMouseDown(event: MouseEvent): void {
    if (!open || event.button !== 0 || scale <= 1.05) return;
    event.preventDefault();
    mouseDragging = true;
    mouseMoved = false;
    startX = event.clientX;
    startY = event.clientY;
    startPanX = panX;
    startPanY = panY;
    if (stage) stage.dataset.dragging = "true";
  }

  function onMouseMove(event: MouseEvent): void {
    if (!mouseDragging) return;
    const dx = event.clientX - startX;
    const dy = event.clientY - startY;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) mouseMoved = true;
    [panX, panY] = clampPan(startPanX + dx, startPanY + dy);
    applyTransform(false);
  }

  function onMouseUp(): void {
    if (!mouseDragging) return;
    mouseDragging = false;
    if (stage) stage.dataset.dragging = "false";
    if (mouseMoved) {
      window.setTimeout(() => {
        mouseMoved = false;
      }, 60);
    }
  }

  function buildDom(): HTMLElement {
    const node = el("div", {
      class: "ol-pwa-lightbox",
      "data-open": "false",
      "data-ol-no-gesture": "true",
      role: "dialog",
      "aria-modal": "true",
      "aria-hidden": "true",
      "aria-label": t("lb.aria"),
      tabindex: "-1",
    });
    node.inert = true;

    const topBar = el("div", { class: "ol-pwa-lb-bar" });
    const meta = el("div", { class: "ol-pwa-lb-meta" });
    titleEl = el("span", { class: "ol-pwa-lb-title" });
    counterEl = el("span", { class: "ol-pwa-lb-counter" });
    meta.appendChild(titleEl);
    meta.appendChild(counterEl);

    const actions = el("div", { class: "ol-pwa-lb-actions" });

    const makeBtn = (
      iconName: Parameters<typeof icon>[0],
      label: string,
      onClick: () => void,
      extra?: Record<string, string>,
    ): HTMLButtonElement => {
      const btn = el("button", { class: "ol-pwa-lb-btn", type: "button", "aria-label": label, title: label, ...extra });
      btn.appendChild(icon(iconName));
      btn.addEventListener("click", onClick);
      return btn;
    };

    zoomBtn = makeBtn("zoomIn", t("lb.zoom"), () => setZoom(scale > 1.05 ? 1 : 2.2, true), { "aria-pressed": "false" });
    const rotateBtn = makeBtn("rotateRight", t("lb.rotate"), () => rotateBy(90), { "data-ol-lb-rotate": "true" });

    downloadLink = el("a", {
      class: "ol-pwa-lb-btn",
      href: "#",
      download: "",
      rel: "noopener noreferrer",
      "aria-label": t("lb.download"),
      title: t("lb.download"),
    });
    downloadLink.appendChild(icon("download"));

    actions.append(
      zoomBtn,
      rotateBtn,
      downloadLink,
      makeBtn("externalLink", t("lb.openNative"), openNativePage),
      makeBtn("close", t("lb.close"), close),
    );
    topBar.appendChild(meta);
    topBar.appendChild(actions);

    stage = el("div", { class: "ol-pwa-lb-stage" });
    spinner = el("div", { class: "ol-pwa-lb-spinner", "aria-hidden": "true" });

    imgEl = el("img", {
      class: "ol-pwa-lb-img",
      decoding: "async",
      draggable: "false",
      alt: "",
    });
    imgEl.addEventListener("click", () => {
      if (mouseMoved || !rootNode) return;
      window.clearTimeout(tapTimer);
      tapTimer = window.setTimeout(() => {
        if (!open || !rootNode) return;
        if (rootNode.dataset.chromeHidden === "true") delete rootNode.dataset.chromeHidden;
        else rootNode.dataset.chromeHidden = "true";
      }, DOUBLE_TAP_MS);
    });
    imgEl.addEventListener("dblclick", (event) => {
      window.clearTimeout(tapTimer);
      if (Date.now() - lastTouchAt < 650) return;
      setZoom(scale > 1.05 ? 1 : 2.2, true, event.clientX, event.clientY);
    });

    errorBox = el("div", { class: "ol-pwa-lb-error" });
    errorBox.hidden = true;
    errorBox.appendChild(el("p", { text: t("lb.failed") }));
    const fallbackBtn = el("button", {
      class: "ol-pwa-btn ol-pwa-btn--primary",
      type: "button",
      text: t("lb.openNative"),
    });
    fallbackBtn.addEventListener("click", openNativePage);
    errorBox.appendChild(fallbackBtn);

    stage.appendChild(spinner);
    stage.appendChild(imgEl);
    stage.appendChild(errorBox);

    stage.addEventListener("click", (e) => {
      if (mouseMoved) return;
      if (e.target === stage) close();
    });
    stage.addEventListener("wheel", onWheel, { passive: false });
    stage.addEventListener("mousedown", onMouseDown);
    stage.addEventListener("touchstart", onTouchStart, { passive: true });
    stage.addEventListener("touchmove", onTouchMove, { passive: false });
    stage.addEventListener("touchend", onTouchEnd, { passive: true });
    stage.addEventListener("touchcancel", onTouchEnd, { passive: true });

    prevBtn = el("button", {
      class: "ol-pwa-lb-nav ol-pwa-lb-nav--prev",
      type: "button",
      "aria-label": t("lb.prev"),
    });
    prevBtn.appendChild(icon("chevronLeft"));
    prevBtn.addEventListener("click", () => step(-1));

    nextBtn = el("button", {
      class: "ol-pwa-lb-nav ol-pwa-lb-nav--next",
      type: "button",
      "aria-label": t("lb.next"),
    });
    nextBtn.appendChild(icon("chevronRight"));
    nextBtn.addEventListener("click", () => step(1));

    const hint = el("div", { class: "ol-pwa-lb-hint", text: t("lb.swipeHint") });

    node.appendChild(topBar);
    node.appendChild(stage);
    node.appendChild(prevBtn);
    node.appendChild(nextBtn);
    node.appendChild(hint);
    return node;
  }

  function mount(): void {
    const pwaRoot = getPwaRoot();
    rootNode = buildDom();
    pwaRoot.appendChild(rootNode);

    const onPopState = (): void => {
      if (!open) return;
      closingFromPopstate = true;
      close();
      closingFromPopstate = false;
    };

    const winBindings: Array<[string, EventListener]> = [
      ["mousemove", onMouseMove as EventListener],
      ["mouseup", onMouseUp as EventListener],
      ["popstate", onPopState as EventListener],
    ];
    document.addEventListener("click", onDocumentClick, true);
    document.addEventListener("keydown", onKeyDown, true);
    for (const [ev, fn] of winBindings) window.addEventListener(ev, fn);
    disposer.add(() => {
      document.removeEventListener("click", onDocumentClick, true);
      document.removeEventListener("keydown", onKeyDown, true);
      for (const [ev, fn] of winBindings) window.removeEventListener(ev, fn);
    });
    disposer.add(
      bridge.onPathnameChange(() => {
        if (open) {
          historyPushed = false;
          close();
        }
      }),
    );
  }

  function unmount(): void {
    historyPushed = false;
    close();
    disposer.dispose();
    rootNode?.remove();
    rootNode = null;
    stage = null;
    imgEl = null;
    spinner = null;
    errorBox = null;
    titleEl = null;
    counterEl = null;
    prevBtn = null;
    nextBtn = null;
    zoomBtn = null;
    downloadLink = null;
  }

  return { id: "lightbox", mount, unmount };
}
