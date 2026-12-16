import {
  decodeApiPath,
  encodeNavPath,
  getApiBase,
  getBridge,
  getFolderPassword,
  getUserBasePath,
  postFsJson,
  stripBasePath,
} from "../core/bridge";
import { boolStr, el, focusQuiet, getPwaRoot, listen, lsGet, bindClick } from "../core/dom-root";
import { t } from "../core/i18n";
import { icon } from "../core/icons";
import { getCurrentPath, getCurrentRoute, onRouteChange } from "../core/route";
import * as SELECTORS from "../core/selectors";
import { isFolderAnchor, query, queryAll } from "../core/selectors";
import type { ModuleLifecycle } from "../types/config";
import type { OpenListObj } from "../types/openlist";
import { activateFocusTrap, createDisposer, ghostIconBtn, popOverlay, pushOverlay, type Disposer } from "./ui-kit";

const IMAGE_EXT_RE = /\.(jpe?g|jfif|png|webp|gif|avif|bmp|ico|heic|svg)$/i;
const SAFE_MEDIA_URL_RE = /^(https?:\/\/|\/(?!\/)|\.\/|blob:|data:image\/)/i;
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
  tileIndex?: number;
  listDir?: string;
}

type ApiResolveResult = { kind: "ok"; url: string; size?: number } | { kind: "dir" } | null;

function stripQueryHash(url: string): string {
  return url.split("#")[0].split("?")[0];
}

function isImagePath(path: string): boolean {
  return IMAGE_EXT_RE.test(stripQueryHash(path));
}

function isSafeMediaUrl(url: string): boolean {
  return SAFE_MEDIA_URL_RE.test(url.trim());
}

function decodeSegment(seg: string): string {
  try {
    return decodeURIComponent(seg);
  } catch {
    return seg;
  }
}

function encodePathSegments(decodedPath: string): string {
  return decodedPath
    .split("/")
    .map((seg) => (seg ? encodeURIComponent(seg) : ""))
    .join("/");
}

function buildDirectUrl(decodedLogicalPath: string, sign?: string, userBasePath = ""): string {
  const apiBase = getApiBase();
  const clean = decodedLogicalPath || "/";
  const logical = clean.startsWith("/") ? clean : `/${clean}`;
  const fullPath = userBasePath ? `${userBasePath}${logical === "/" ? "" : logical}` : logical;
  const encoded = encodePathSegments(fullPath);
  const queryStr = sign ? `?sign=${encodeURIComponent(sign)}` : "";
  return `${apiBase}/d${encoded}${queryStr}`;
}

function isCrossOriginUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl, window.location.href);
    return (parsed.protocol === "http:" || parsed.protocol === "https:") && parsed.origin !== window.location.origin;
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
  return query(SELECTORS.hopeCheckbox, box) !== null;
}

/**
 * Upstream OpenList only enables double-click-to-open while checkbox selection mode
 * (`checkbox-open === "true"`) is active — never permanently while unchecked.
 */
function isDoubleClickOpenMode(): boolean {
  return lsGet("checkbox-open") === "true" && lsGet("open_item_on_checkbox") === "dblclick";
}

function isInteractiveChild(target: EventTarget | null, item: Element): boolean {
  if (!(target instanceof Element)) return false;
  const hit = target.closest('input, button, [role="checkbox"], .hope-checkbox, label');
  return hit !== null && hit !== item && item.contains(hit);
}

/**
 * Derive logical frontend path for an Image View (`.image-item`) tile.
 * Always anchor on `currentDir` rather than `/d/<user_base_path>/...` so accounts
 * with a non-root `base_path` never double-prefix `/api/fs/get` or router paths.
 */
function resolveImageTileInfo(
  src: string,
  currentDir: string,
  explicitName?: string | null,
): { href: string; name: string; resolved: boolean } {
  let isDirectRaw = false;
  let urlTail = "";
  try {
    const parsed = new URL(src, window.location.origin);
    const rel = stripBasePath(parsed.pathname);
    isDirectRaw = parsed.origin === window.location.origin && rel.startsWith("/d/");
    urlTail = decodeSegment(parsed.pathname.split("/").filter(Boolean).pop() || "");
  } catch {
    urlTail = decodeSegment(stripQueryHash(src).split("/").filter(Boolean).pop() || "");
  }
  const cleanExplicit = (explicitName || "").trim();
  const name = cleanExplicit || urlTail || "image";
  const dir = currentDir === "/" ? "" : currentDir.replace(/\/+$/, "");
  return {
    href: `${dir}/${name}`,
    name,
    resolved: isDirectRaw,
  };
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
  let topBarEl: HTMLElement | null = null;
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
  let pendingIgnorePop = 0;
  let pendingAfterPop: (() => void) | null = null;
  let pendingAfterPopTimer = 0;
  let tapTimer = 0;
  let suppressClickUntil = 0;
  let openedAtPath = "";
  let cachedDirList: { dir: string; content: OpenListObj[] } | null = null;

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

  function getRotationFitScale(): number {
    if (!imgEl || !stage || Math.abs(rotateDeg % 180) !== 90) return 1;
    const w = imgEl.offsetWidth;
    const h = imgEl.offsetHeight;
    const sw = stage.clientWidth - 24;
    const sh = stage.clientHeight - 24;
    if (w <= 0 || h <= 0 || sw <= 0 || sh <= 0) return 1;
    return Math.min(1, sw / h, sh / w);
  }

  function clampPan(nx: number, ny: number): [number, number] {
    if (!imgEl || scale <= 1.01) return [0, 0];
    const rotated = Math.abs(rotateDeg % 180) === 90;
    const fit = getRotationFitScale();
    const rawW = (imgEl.offsetWidth || window.innerWidth * 0.8) * fit;
    const rawH = (imgEl.offsetHeight || window.innerHeight * 0.7) * fit;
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
    const effScale = scale * getRotationFitScale() * dismissScale;
    const rot = rotateDeg ? ` rotate(${rotateDeg}deg)` : "";
    imgEl.style.transform = `translate3d(${Math.round(tx)}px, ${Math.round(ty)}px, 0) scale(${effScale.toFixed(3)})${rot}`;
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
    zoomBtn.setAttribute("aria-pressed", boolStr(zoomed));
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
    if (stage) stage.dataset.zoomed = boolStr(zoomed);
    syncZoomButton(zoomed);
  }

  function rotateBy(deltaDeg: number): void {
    rotateDeg += deltaDeg;
    [panX, panY] = clampPan(panX, panY);
    applyTransform(true);
  }

  function clearPreloads(): void {
    for (const im of preloadImgs) {
      im.src = "";
    }
    preloadImgs = [];
  }

  function clearPendingAfterPop(): void {
    window.clearTimeout(pendingAfterPopTimer);
    pendingAfterPopTimer = 0;
    pendingAfterPop = null;
  }

  function runPendingAfterPop(): void {
    const fn = pendingAfterPop;
    clearPendingAfterPop();
    fn?.();
  }

  async function ensureTileIdentity(item: GalleryItem): Promise<GalleryItem | null> {
    if (item.href) return item;
    if (item.tileIndex === undefined) return null;
    const dir = item.listDir || decodeApiPath(bridge.currentPath());
    let content: OpenListObj[] | null = null;
    if (cachedDirList && cachedDirList.dir === dir) {
      content = cachedDirList.content;
    } else {
      const listed = await bridge.list(dir, true);
      if (listed && Array.isArray(listed.content)) {
        cachedDirList = { dir, content: listed.content };
        content = listed.content;
      }
    }
    const obj = content?.[item.tileIndex];
    if (!obj || !obj.name || obj.is_dir) return null;
    const base = dir === "/" ? "" : dir.replace(/\/+$/, "");
    return {
      ...item,
      name: obj.name,
      href: `${base}/${obj.name}`,
      size: typeof obj.size === "number" ? obj.size : item.size,
    };
  }

  async function resolveRawUrlViaApi(rawLogicalPath: string): Promise<ApiResolveResult> {
    const logicalPath = rawLogicalPath || "/";
    const pwd = getFolderPassword();
    const extract = async (res: unknown): Promise<ApiResolveResult> => {
      if (!res || typeof res !== "object") return null;
      const obj = res as {
        is_dir?: boolean;
        raw_url?: string;
        sign?: string;
        size?: number;
        data?: { is_dir?: boolean; raw_url?: string; sign?: string; size?: number };
      };
      const data = obj.data && typeof obj.data === "object" ? obj.data : obj;
      if (data.is_dir === true) return { kind: "dir" };
      const size = typeof data.size === "number" ? data.size : undefined;
      if (typeof data.raw_url === "string" && isSafeMediaUrl(data.raw_url)) {
        return { kind: "ok", url: data.raw_url.trim(), size };
      }
      if (typeof data.sign === "string" && data.sign.trim()) {
        const userBase = await getUserBasePath();
        return { kind: "ok", url: buildDirectUrl(logicalPath, data.sign.trim(), userBase), size };
      }
      return null;
    };

    const plugin = bridge.getPlugin();
    if (plugin?.fs?.get) {
      try {
        const hit = await extract(await plugin.fs.get(logicalPath, pwd));
        if (hit) return hit;
      } catch {
        /* fall through to direct API fetch */
      }
    }

    const res = await postFsJson("/api/fs/get", { path: logicalPath, password: pwd });
    return res.status === "ok" ? extract(res.data) : null;
  }

  function preloadAdjacent(currentIdx: number, seq: number): void {
    clearPreloads();
    const targets = [currentIdx + 1, currentIdx - 1].filter(
      (i) => i >= 0 && i < items.length && i !== currentIdx,
    );
    const loadImg = (url: string): void => {
      if (!isSafeMediaUrl(url)) return;
      const im = new Image();
      im.decoding = "async";
      im.src = url;
      preloadImgs.push(im);
    };
    for (const i of targets) {
      const entry = items[i];
      if (entry.resolved) loadImg(entry.rawUrl);
      else {
        void (async () => {
          const identified = await ensureTileIdentity(entry);
          if (!open || seq !== loadSeq || !items[i] || !identified) return;
          const hit = await resolveRawUrlViaApi(identified.href);
          if (!open || seq !== loadSeq || !items[i] || hit?.kind === "dir") return;
          let url = (hit?.kind === "ok" ? hit.url : "") || identified.rawUrl;
          if (!url) {
            const userBase = await getUserBasePath();
            if (!open || seq !== loadSeq || !items[i]) return;
            url = buildDirectUrl(identified.href, undefined, userBase);
          }
          items[i] = { ...identified, rawUrl: url, resolved: true, size: (hit?.kind === "ok" ? hit.size : undefined) ?? identified.size };
          loadImg(url);
        })();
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
      const isSvg = [item.name, item.href, item.rawUrl].some((part) => {
        const clean = (part || "").trim();
        return /\.svgz?(?:$|[?#])/i.test(clean) || /^data:image\/svg\+xml/i.test(clean);
      });
      // Only expose the Download link after API/direct resolution completes so
      // users never click a provisional unsigned fallback URL while `/api/fs/get` is in flight.
      const safeHref = item.resolved && !isSvg && isSafeMediaUrl(item.rawUrl) ? item.rawUrl.trim() : "";
      downloadLink.hidden = !safeHref;
      if (!safeHref) {
        downloadLink.removeAttribute("href");
        downloadLink.removeAttribute("target");
      } else {
        downloadLink.href = safeHref;
        downloadLink.download = item.name;
        if (isCrossOriginUrl(safeHref)) downloadLink.target = "_blank";
        else downloadLink.removeAttribute("target");
      }
    }
  }

  function renderCurrent(): void {
    if (!imgEl || !spinner || !errorBox || !titleEl || !counterEl) return;
    const initialItem = items[index];
    if (!initialItem) return;

    resetTransform(false);
    syncMeta();
    const atFirst = index <= 0;
    const atLast = index >= items.length - 1;
    if (atFirst && prevBtn && document.activeElement === prevBtn) {
      focusQuiet(!atLast && nextBtn ? nextBtn : rootNode);
    } else if (atLast && nextBtn && document.activeElement === nextBtn) {
      focusQuiet(!atFirst && prevBtn ? prevBtn : rootNode);
    }
    if (prevBtn) prevBtn.disabled = atFirst;
    if (nextBtn) nextBtn.disabled = atLast;

    errorBox.hidden = true;
    spinner.hidden = false;
    imgEl.hidden = false;
    imgEl.style.opacity = "0";
    imgEl.alt = initialItem.name;

    const seq = ++loadSeq;
    let triedFsGet = false;
    const showFail = (): void => {
      if (!spinner || !imgEl || !errorBox) return;
      spinner.hidden = true;
      imgEl.hidden = true;
      errorBox.hidden = false;
    };
    const applyHit = (currentItem: GalleryItem, url: string, size?: number): void => {
      if (!imgEl || !isSafeMediaUrl(url)) {
        showFail();
        return;
      }
      items[index] = { ...currentItem, rawUrl: url, resolved: true, size: size ?? currentItem.size };
      syncMeta();
      imgEl.alt = currentItem.name;
      imgEl.src = url;
    };

    imgEl.onload = () => {
      if (seq !== loadSeq || !imgEl || !spinner) return;
      spinner.hidden = true;
      imgEl.hidden = false;
      imgEl.style.opacity = "1";
      if (Math.abs(rotateDeg % 180) === 90) applyTransform(false);
      preloadAdjacent(index, seq);
    };
    imgEl.onerror = () => {
      if (seq !== loadSeq || !imgEl) return;
      const cur = items[index];
      if (!triedFsGet && cur?.href) {
        triedFsGet = true;
        void resolveRawUrlViaApi(cur.href).then((hit) => {
          if (seq !== loadSeq || !imgEl) return;
          if (hit?.kind === "dir") {
            closeAndNavigate(cur.href);
            return;
          }
          if (hit?.kind === "ok" && hit.url !== imgEl.src) applyHit(cur, hit.url, hit.size);
          else showFail();
        });
        return;
      }
      showFail();
    };

    if (!initialItem.resolved) {
      triedFsGet = true;
      void (async () => {
        const identified = await ensureTileIdentity(initialItem);
        if (seq !== loadSeq) return;
        if (!identified) {
          showFail();
          return;
        }
        items[index] = identified;
        syncMeta();
        const hit = await resolveRawUrlViaApi(identified.href);
        if (seq !== loadSeq) return;
        if (hit?.kind === "dir") {
          closeAndNavigate(identified.href);
          return;
        }
        if (hit?.kind === "ok") {
          applyHit(identified, hit.url, hit.size);
          return;
        }
        if (identified.rawUrl) {
          applyHit(identified, identified.rawUrl, identified.size);
          return;
        }
        const userBase = await getUserBasePath();
        if (seq !== loadSeq) return;
        applyHit(identified, buildDirectUrl(identified.href, undefined, userBase), identified.size);
      })();
    } else {
      applyHit(initialItem, initialItem.rawUrl, initialItem.size);
    }
  }

  function step(delta: number): void {
    const next = index + delta;
    if (next < 0 || next >= items.length) return;
    index = next;
    renderCurrent();
  }

  function closeAndNavigate(href: string): void {
    const target = encodeNavPath(href);
    const willPop =
      historyPushed &&
      !closingFromPopstate &&
      Boolean((window.history.state as { olPwaLb?: boolean } | null)?.olPwaLb);
    if (willPop) {
      clearPendingAfterPop();
      pendingAfterPop = () => bridge.navigate(target);
      pendingAfterPopTimer = window.setTimeout(runPendingAfterPop, 300);
    }
    close();
    if (!willPop) bridge.navigate(target);
  }

  function openNativePage(): void {
    const item = items[index];
    if (item?.href) closeAndNavigate(item.href);
  }

  function syncLbDom(next: boolean): void {
    if (!rootNode) return;
    rootNode.dataset.open = boolStr(next);
    delete rootNode.dataset.chromeHidden;
    syncChromeInert(false);
    rootNode.setAttribute("aria-hidden", boolStr(!next));
    rootNode.inert = !next;
    if (next) document.documentElement.dataset.olLightbox = "open";
    else delete document.documentElement.dataset.olLightbox;
  }

  function openGallery(gallery: GalleryItem[], startIndex: number): void {
    if (!rootNode || gallery.length === 0) return;
    clearPendingAfterPop();
    cachedDirList = null;
    items = gallery;
    index = Math.max(0, Math.min(startIndex, gallery.length - 1));
    if (!open) previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    open = true;
    pushOverlay("lightbox", close, { exclusive: false });
    openedAtPath = getCurrentPath();
    syncLbDom(true);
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
    cachedDirList = null;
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
    syncLbDom(false);
    releaseTrap?.();
    releaseTrap = null;
    focusQuiet(previousFocus);
    previousFocus = null;
    if (historyPushed && !closingFromPopstate) {
      historyPushed = false;
      try {
        if ((window.history.state as { olPwaLb?: boolean } | null)?.olPwaLb) {
          pendingIgnorePop += 1;
          window.history.back();
        }
      } catch {
        /* ignore */
      }
    } else {
      historyPushed = false;
    }
  }

  function resolveAnchorPath(rawHref: string): string {
    const clean = stripQueryHash(rawHref);
    if (!clean.startsWith("/") && !/^https?:\/\//i.test(clean)) {
      const dir = bridge.currentPath();
      return decodeApiPath(`${dir === "/" ? "" : dir.replace(/\/+$/, "")}/${clean.replace(/^\/+/, "")}`);
    }
    try {
      return decodeApiPath(stripBasePath(new URL(clean, window.location.origin).pathname));
    } catch {
      return decodeApiPath(stripBasePath(clean));
    }
  }

  function collectImageTileEntries(box: Element): Array<{ tile: HTMLElement; item: GalleryItem }> {
    const imageTiles = queryAll<HTMLElement>(SELECTORS.imageItem, box);
    if (imageTiles.length === 0) return [];
    const currentDir = decodeApiPath(bridge.currentPath());
    const dirPrefix = currentDir === "/" ? "" : currentDir.replace(/\/+$/, "");
    const out: Array<{ tile: HTMLElement; item: GalleryItem }> = [];
    for (const tile of imageTiles) {
      const im = query<HTMLImageElement>("img", tile);
      const src = im?.getAttribute("src") || im?.currentSrc || "";
      const explicitName = (tile.getAttribute("data-ol-name") || im?.getAttribute("alt") || "").trim();
      const rawIdx = tile.getAttribute("data-index");
      const parsedIdx = rawIdx !== null ? Number.parseInt(rawIdx, 10) : Number.NaN;
      const tileIndex = Number.isInteger(parsedIdx) && parsedIdx >= 0 ? parsedIdx : undefined;

      if (src && isSafeMediaUrl(src)) {
        const { href, name, resolved } = resolveImageTileInfo(src, currentDir, explicitName);
        out.push({ tile, item: { name, href, rawUrl: src, resolved, tileIndex, listDir: currentDir } });
      } else if (explicitName) {
        out.push({
          tile,
          item: {
            name: explicitName,
            href: `${dirPrefix}/${explicitName}`,
            rawUrl: "",
            resolved: false,
            tileIndex,
            listDir: currentDir,
          },
        });
      } else if (tileIndex !== undefined) {
        // Upstream ImageWithError unmounts <img> on load failure, leaving `.image-item[data-index]`.
        out.push({
          tile,
          item: {
            name: `#${tileIndex + 1}`,
            href: "",
            rawUrl: "",
            resolved: false,
            tileIndex,
            listDir: currentDir,
          },
        });
      }
    }
    return out;
  }

  function collectDomImages(): GalleryItem[] {
    const box = query(SELECTORS.objBox);
    if (!box) return [];

    // 1. Image View (`.image-item`): tiles embed either a `/d/` raw link or a cloud thumbnail `<img>`.
    const imageTiles = collectImageTileEntries(box);
    if (imageTiles.length > 0) return imageTiles.map((e) => e.item);

    // 2. List View (`a.list-item[href]`) and Grid View (`.grid-item`, which emits relative `href="File.jpg"`)
    const anchors = queryAll<HTMLAnchorElement>(`${SELECTORS.folderListAnchor}, ${SELECTORS.gridItem}`, box);
    const result: GalleryItem[] = [];
    for (const a of anchors) {
      if (isFolderAnchor(a)) continue;
      const hrefAttr = a.getAttribute("href") || "";
      if (!hrefAttr || !isImagePath(hrefAttr)) continue;
      const logicalPath = resolveAnchorPath(hrefAttr);
      const nameNode = query(".name, [title]", a);
      const name = (nameNode?.getAttribute("title") || nameNode?.textContent || logicalPath.split("/").pop() || "").trim();
      const explicitRaw = a.getAttribute("data-ol-raw");
      const safeExplicit = explicitRaw && isSafeMediaUrl(explicitRaw) ? explicitRaw : "";
      result.push({
        name,
        href: logicalPath,
        rawUrl: safeExplicit,
        resolved: Boolean(safeExplicit),
      });
    }
    return result;
  }

  function onDocumentClick(event: MouseEvent): void {
    if (event.defaultPrevented || event.button !== 0) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    // Only intercept folder listing clicks (`home`), never file/archive previews, share, manage, media, or login.
    if (getCurrentRoute() !== "home") return;
    if (!(event.target instanceof Element)) return;

    const box = query(SELECTORS.objBox);
    if (!box) return;
    if (isMultiSelectActive(box) || isDoubleClickOpenMode()) return;

    // 1. Check Image View tiles first (match by DOM node reference so duplicate placeholder URLs never collide)
    const imageTile = event.target.closest<HTMLElement>(`${SELECTORS.objBox} ${SELECTORS.imageItem}`);
    if (imageTile) {
      if (isInteractiveChild(event.target, imageTile)) return;
      const entries = collectImageTileEntries(box);
      const startIdx = entries.findIndex((e) => e.tile === imageTile);
      if (startIdx < 0) return;
      event.preventDefault();
      event.stopPropagation();
      openGallery(entries.map((e) => e.item), startIdx);
      return;
    }

    // 2. List & Grid anchors
    const anchor = event.target.closest<HTMLAnchorElement>(
      `${SELECTORS.objBox} ${SELECTORS.folderListAnchor}, ${SELECTORS.objBox} ${SELECTORS.gridItem}`,
    );
    if (!anchor) return;
    if (isInteractiveChild(event.target, anchor)) return;
    if (isFolderAnchor(anchor)) return;

    const hrefAttr = anchor.getAttribute("href") || "";
    if (!hrefAttr || !isImagePath(hrefAttr)) return;

    const gallery = collectDomImages();
    if (gallery.length === 0) return;

    const clickedPath = resolveAnchorPath(hrefAttr);
    const startIdx = gallery.findIndex((it) => it.href === clickedPath);
    if (startIdx < 0) return;

    event.preventDefault();
    event.stopPropagation();
    openGallery(gallery, startIdx);
  }

  function syncChromeInert(hidden: boolean): void {
    if (topBarEl) topBarEl.inert = hidden;
    if (prevBtn) prevBtn.inert = hidden;
    if (nextBtn) nextBtn.inert = hidden;
  }

  function onKeyDown(event: KeyboardEvent): void {
    if (!open || event.metaKey || event.ctrlKey || event.altKey) return;
    const k = event.key;
    if (k === "ArrowLeft" || k === "ArrowRight") step(k === "ArrowLeft" ? -1 : 1);
    else if (k === "+" || k === "=" || k === "-") setZoom(scale + (k === "-" ? -0.6 : 0.6));
    else if (k === "0") resetTransform(true);
    else if (k === "r" || k === "R") {
      event.stopPropagation();
      rotateBy(event.shiftKey ? -90 : 90);
    } else return;
    event.preventDefault();
  }

  function touchDistance(t1: Touch, t2: Touch): number {
    return Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
  }

  function anchorDrag(x: number, y: number): void {
    startX = x;
    startY = y;
    dragX = 0;
    dragY = 0;
    startPanX = panX;
    startPanY = panY;
  }

  function onTouchStart(event: TouchEvent): void {
    if (!open) return;
    lastTouchAt = Date.now();
    if (event.touches.length === 2) {
      lastTapAt = 0;
      anchorDrag(0, 0);
      touchMode = "pinch";
      pinchStartDist = touchDistance(event.touches[0], event.touches[1]);
      pinchStartScale = scale;
      pinchStartMidX = (event.touches[0].clientX + event.touches[1].clientX) / 2;
      pinchStartMidY = (event.touches[0].clientY + event.touches[1].clientY) / 2;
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
      suppressClickUntil = now + 550;
      window.clearTimeout(tapTimer);
      setZoom(scale > 1.05 ? 1 : 2.2, true, t0.clientX, t0.clientY);
      touchMode = "none";
      return;
    }
    lastTapAt = now;
    lastTapX = t0.clientX;
    lastTapY = t0.clientY;
    anchorDrag(t0.clientX, t0.clientY);
    touchMode = scale > 1.05 ? "pan" : "none";
  }

  function onTouchMove(event: TouchEvent): void {
    if (!open) return;
    if (touchMode === "pinch" && event.touches.length === 2) {
      if (event.cancelable) event.preventDefault();
      const dist = touchDistance(event.touches[0], event.touches[1]);
      if (pinchStartDist > 0) {
        const midX = (event.touches[0].clientX + event.touches[1].clientX) / 2;
        const midY = (event.touches[0].clientY + event.touches[1].clientY) / 2;
        scale = pinchStartScale;
        panX = startPanX + (midX - pinchStartMidX);
        panY = startPanY + (midY - pinchStartMidY);
        setZoom(pinchStartScale * (dist / pinchStartDist), false, midX, midY);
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

    if (touchMode === "dismiss" || touchMode === "swipe") {
      if (event.cancelable) event.preventDefault();
      dragX = touchMode === "dismiss" ? dx * 0.25 : dx;
      dragY = touchMode === "dismiss" ? Math.max(0, dy) : 0;
      applyTransform(false);
    }
  }

  function onTouchEnd(event: TouchEvent): void {
    if (!open) return;
    if (event.touches.length === 1) {
      const rem = event.touches[0];
      anchorDrag(rem.clientX, rem.clientY);
      if (touchMode === "pinch" && scale <= 1.05) {
        setZoom(1, true);
        touchMode = "none";
      } else {
        touchMode = scale > 1.05 ? "pan" : "none";
      }
      return;
    }
    const mode = touchMode;
    const dx = dragX;
    const dy = dragY;
    dragX = 0;
    dragY = 0;
    touchMode = "none";
    if (mode !== "none") {
      suppressClickUntil = Date.now() + 450;
      window.clearTimeout(tapTimer);
    }
    if (mode === "dismiss") {
      if (dy >= DISMISS_DISTANCE) close();
      else applyTransform(true);
      return;
    }
    if (mode === "swipe") {
      if (dx <= -SWIPE_DISTANCE && index < items.length - 1) step(1);
      else if (dx >= SWIPE_DISTANCE && index > 0) step(-1);
      else applyTransform(true);
      return;
    }
    if (mode === "pinch" && scale <= 1.05) setZoom(1, true);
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
    anchorDrag(event.clientX, event.clientY);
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
    topBarEl = topBar;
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
    ): HTMLButtonElement => ghostIconBtn(iconName, label, onClick, { class: "ol-pwa-lb-btn", ...extra });

    zoomBtn = makeBtn("zoomIn", t("lb.zoom"), () => setZoom(scale > 1.05 ? 1 : 2.2, true), { "aria-pressed": "false" });
    const rotateBtn = makeBtn("refresh", t("lb.rotate"), () => rotateBy(90), { "data-ol-lb-rotate": "true" });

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
    bindClick(imgEl, () => {
      if (mouseMoved || Date.now() < suppressClickUntil || !rootNode) return;
      window.clearTimeout(tapTimer);
      tapTimer = window.setTimeout(() => {
        if (!open || !rootNode || Date.now() < suppressClickUntil) return;
        const nextHidden = rootNode.dataset.chromeHidden !== "true";
        if (nextHidden) rootNode.dataset.chromeHidden = "true";
        else delete rootNode.dataset.chromeHidden;
        syncChromeInert(nextHidden);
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
      text: t("lb.openNative"),
    });
    bindClick(fallbackBtn, openNativePage);
    errorBox.appendChild(fallbackBtn);

    stage.append(spinner, imgEl, errorBox);
    bindClick(stage, (e) => {
      if (!mouseMoved && Date.now() >= suppressClickUntil && e.target === stage) close();
    });
    const stageBindings: Array<[string, EventListener, boolean?]> = [
      ["wheel", onWheel as EventListener, false],
      ["mousedown", onMouseDown as EventListener],
      ["touchstart", onTouchStart as EventListener, true],
      ["touchmove", onTouchMove as EventListener, false],
      ["touchend", onTouchEnd as EventListener, true],
      ["touchcancel", onTouchEnd as EventListener, true],
    ];
    for (const [ev, fn, pas] of stageBindings) {
      stage.addEventListener(ev, fn, pas !== undefined ? { passive: pas } : undefined);
    }

    prevBtn = makeBtn("chevronLeft", t("lb.prev"), () => step(-1), { class: "ol-pwa-lb-nav ol-pwa-lb-nav--prev" });
    nextBtn = makeBtn("chevronRight", t("lb.next"), () => step(1), { class: "ol-pwa-lb-nav ol-pwa-lb-nav--next" });

    const hint = el("div", { class: "ol-pwa-lb-hint", text: t("lb.swipeHint") });

    node.append(topBar, stage, prevBtn, nextBtn, hint);
    return node;
  }

  function mount(): void {
    const pwaRoot = getPwaRoot();
    rootNode = buildDom();
    pwaRoot.appendChild(rootNode);

    const onPopState = (): void => {
      if (pendingIgnorePop > 0) {
        pendingIgnorePop -= 1;
        if (pendingAfterPop) runPendingAfterPop();
        return;
      }
      if (!open) return;
      closingFromPopstate = true;
      close();
      closingFromPopstate = false;
    };

    const onResize = (): void => {
      if (open && Math.abs(rotateDeg % 180) === 90) applyTransform(false);
    };

    const winBindings: Array<[string, EventListener]> = [
      ["mousemove", onMouseMove as EventListener],
      ["mouseup", onMouseUp as EventListener],
      ["popstate", onPopState as EventListener],
      ["resize", onResize as EventListener],
    ];
    disposer.add(listen(document, "click", onDocumentClick as EventListener, true));
    disposer.add(listen(document, "keydown", onKeyDown as EventListener, true));
    for (const [ev, fn] of winBindings) disposer.add(listen(window, ev, fn));
    disposer.add(
      onRouteChange((_route, nextPath) => {
        if (open && nextPath !== openedAtPath) {
          historyPushed = false;
          close();
        }
      }),
    );
  }

  function unmount(): void {
    clearPendingAfterPop();
    close();
    historyPushed = false;
    pendingIgnorePop = 0;
    disposer.dispose();
    rootNode?.remove();
    rootNode = topBarEl = stage = imgEl = spinner = errorBox = titleEl = counterEl = prevBtn = nextBtn = zoomBtn = downloadLink = null;
  }

  return { id: "lightbox", mount, unmount };
}
