/**
 * dev/mock-server.mjs
 *
 * Local dev server for the openlist-pwa theme:
 *   - serves the REAL OpenList-Frontend build from `.upstream-cache/dist/`
 *   - mocks the OpenList HTTP API from `dev/mock-data.mjs`
 *   - injects the theme bundle (built into `dist/`) into the upstream HTML
 *   - optionally proxies `/api/*`, `/d/*`, `/p/*`, `/manifest.json` to a real
 *     OpenList instance via `DEV_PROXY_TARGET`
 *
 * Zero dependencies: only node:http / node:fs / node:path / node:url.
 *
 * Usage:
 *   node dev/mock-server.mjs
 *   PORT=4173 DEV_PROXY_TARGET=http://localhost:5244 node dev/mock-server.mjs
 *   MOCK_SW=1 node dev/mock-server.mjs          # serve a real SW at /__ol_pwa__/sw.js
 *   MOCK_DIST_MODE=1 node dev/mock-server.mjs   # simulate the dist_dir overlay everywhere
 *
 * Exports nothing; it starts listening when executed directly.
 */
import http from "node:http";
import https from "node:https";
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import process from "node:process";

import {
  SETTINGS,
  ME,
  GUEST,
  listDir,
  getEntry,
  listDirs,
  searchFiles,
  readmeFor,
  headerFor,
  mediaStatus,
  mediaList,
  normalizePath,
} from "./mock-data.mjs";

/* -------------------------------------------------------------------------- */
/* Paths, env, startup checks                                                 */
/* -------------------------------------------------------------------------- */

const ROOT = path.resolve(process.cwd());
const UPSTREAM = path.join(ROOT, ".upstream-cache", "dist");
const DIST = path.join(ROOT, "dist");
const UPSTREAM_INDEX = path.join(UPSTREAM, "index.html");
const VERSION_JSON = path.join(ROOT, ".upstream-cache", "version.json");
const UPSTREAM_VERSION_FILE = path.join(UPSTREAM, "VERSION");
const DIST_JS = path.join(DIST, "openlist-pwa.min.js");
const DIST_CSS = path.join(DIST, "openlist-pwa.min.css");
const OPTIONAL_SW = path.join(ROOT, "public", "optional-pwa", "sw.js");
const OPTIONAL_OFFLINE = path.join(ROOT, "public", "optional-pwa", "offline.html");

const PORT = Number(process.env.PORT || 4173);
const HOST = "127.0.0.1";
const PROXY_TARGET = (process.env.DEV_PROXY_TARGET || "").trim();
const PROXY_MODE = PROXY_TARGET.length > 0;
const SERVE_SW = process.env.MOCK_SW === "1";
const DIST_MODE = process.env.MOCK_DIST_MODE === "1";

function fail(message) {
  console.error(`[mock] ${message}`);
  process.exit(1);
}

if (!existsSync(UPSTREAM_INDEX)) {
  fail(
    `upstream frontend not found at ${UPSTREAM_INDEX}\n` +
      `        run "npm run fetch:upstream" first (downloads OpenList-Frontend dist into .upstream-cache/).`,
  );
}

// Version shown in the startup banner: .upstream-cache/version.json wins.
function readUpstreamVersion() {
  try {
    const parsed = JSON.parse(readFileSync(VERSION_JSON, "utf8"));
    if (parsed && typeof parsed.tag === "string" && parsed.tag.trim()) {
      const tag = parsed.tag.trim();
      return tag.startsWith("v") ? tag : `v${tag}`;
    }
  } catch {
    /* fall through to the VERSION file */
  }
  try {
    const raw = readFileSync(UPSTREAM_VERSION_FILE, "utf8").trim();
    if (raw) return raw.startsWith("v") ? raw : `v${raw}`;
  } catch {
    /* unknown version */
  }
  return "unknown";
}

const UPSTREAM_VERSION = readUpstreamVersion();

if (!existsSync(DIST_JS)) {
  console.warn(
    `[mock] dist/openlist-pwa.min.js is missing — run "npm run build" to build the theme bundle; ` +
      `serving a stub JS so pages keep working.`,
  );
}
if (!existsSync(DIST_CSS)) {
  console.warn(
    `[mock] dist/openlist-pwa.min.css is missing — run "npm run build"; ` +
      `the stylesheet route returns 404 until then.`,
  );
}

/* -------------------------------------------------------------------------- */
/* HTTP helpers                                                               */
/* -------------------------------------------------------------------------- */

const JSON_TYPE = "application/json; charset=utf-8";
const TEXT_TYPE = "text/plain; charset=utf-8";
const HTML_TYPE = "text/html; charset=utf-8";
const JS_TYPE = "application/javascript; charset=utf-8";
const CSS_TYPE = "text/css; charset=utf-8";

const MIME_TYPES = {
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json",
  ".html": "text/html; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".bmp": "image/bmp",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".wasm": "application/wasm",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mp3": "audio/mpeg",
  ".flac": "audio/flac",
  ".wav": "audio/wav",
  ".pdf": "application/pdf",
  ".epub": "application/epub+zip",
  ".srt": "text/plain; charset=utf-8",
};

function mimeFor(filePath) {
  return MIME_TYPES[path.extname(filePath).toLowerCase()] || "application/octet-stream";
}

/**
 * Write one response. `HEAD` gets identical status/headers but no body.
 */
function send(req, res, status, headers, body) {
  const buf = body == null ? Buffer.alloc(0) : Buffer.isBuffer(body) ? body : Buffer.from(String(body), "utf8");
  const outHeaders = { ...headers };
  if (!Object.keys(outHeaders).some((k) => k.toLowerCase() === "content-length")) {
    outHeaders["Content-Length"] = buf.length;
  }
  res.writeHead(status, outHeaders);
  if (req.method === "HEAD" || status === 204 || status === 304) {
    res.end();
    return;
  }
  res.end(buf);
}

function sendJson(req, res, status, value, extraHeaders = {}) {
  send(req, res, status, { "Content-Type": JSON_TYPE, "Cache-Control": "no-store", ...extraHeaders }, JSON.stringify(value));
}

/** OpenList success envelope: `{ code: 200, message: "success", data }`. */
function apiOk(req, res, data, message = "success", code = 200) {
  sendJson(req, res, 200, { code, message, data });
}

/** OpenList error envelope — always HTTP 200, exactly like the Go backend. */
function apiError(req, res, code, message) {
  sendJson(req, res, 200, { code, message, data: null });
}

function notFound(req, res, message = "not found") {
  send(req, res, 404, { "Content-Type": TEXT_TYPE, "Cache-Control": "no-store" }, message);
}

function readBody(req, limit = 2 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(new Error("request body too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

async function readJson(req) {
  const raw = await readBody(req);
  if (!raw.trim()) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

/**
 * Resolve `.` / `..` segments in a raw path without touching the filesystem.
 * Returns the collapsed absolute path (leading "/", no trailing slash).
 * @param {string} rawPath
 * @returns {string}
 */
function collapseSegments(rawPath) {
  const out = [];
  for (const segment of rawPath.split("/")) {
    if (!segment || segment === ".") continue;
    if (segment === "..") out.pop();
    else out.push(segment);
  }
  return "/" + out.join("/");
}

/** Decode a URL path segment safely; malformed escapes are kept verbatim. */
function decodePath(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/* -------------------------------------------------------------------------- */
/* HTML: mirror server/static/static.go + inject the theme                    */
/* -------------------------------------------------------------------------- */

const THEME_CSS_TAG = '<link rel="stylesheet" href="/__ol_pwa__/openlist-pwa.min.css">';
const THEME_JS_DEFER_TAG = '<script defer src="/__ol_pwa__/openlist-pwa.min.js"></script>';
const THEME_JS_BLOCKING_TAG = '<script src="/__ol_pwa__/openlist-pwa.min.js"></script>';

function escapeHtml(value) {
  return String(value).replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch]);
}

/**
 * Reproduce the Go backend's base substitutions on the upstream index.html:
 *   cdn: undefined        -> cdn: ""
 *   base_path: undefined  -> base_path: "/"
 *   main_color: undefined -> main_color: "#1890ff"
 *   <title>Loading...</title> -> the configured site title
 *
 * We emit `cdn: ""` (rather than keeping `undefined`) so the page behaves like a
 * real OpenList instance with no CDN configured: `window.__dynamic_base__` is ""
 * and every asset resolves against the current origin.
 */
function applyGoSubstitutions(html) {
  return html
    .replace("cdn: undefined", 'cdn: ""')
    .replace("base_path: undefined", 'base_path: "/"')
    .replace("main_color: undefined", 'main_color: "#1890ff"')
    .replace("<title>Loading...</title>", `<title>${escapeHtml(SETTINGS.site_title)}</title>`);
}

/** Insert `snippet` right before `</head>` (mirrors the dist_dir overlay). */
function injectBeforeHead(html, snippet) {
  const idx = html.lastIndexOf("</head>");
  if (idx < 0) return html + snippet;
  return `${html.slice(0, idx)}    ${snippet}\n  ${html.slice(idx)}`;
}

/** `viewport-fit=cover` for the dist_dir variant (idempotent). */
function withViewportFit(html) {
  return html.replace(/<meta\s+name="viewport"[^>]*>/i, (tag) => {
    if (/viewport-fit/i.test(tag)) return tag;
    return tag.replace(/content\s*=\s*"([^"]*)"/i, (_m, content) => `content="${content}, viewport-fit=cover"`);
  });
}

const RAW_HTML = readFileSync(UPSTREAM_INDEX, "utf8");
const GO_HTML = applyGoSubstitutions(RAW_HTML);

// Three pre-built variants, all derived from the in-memory RAW_HTML (the file on
// disk is never touched):
//   front  — normal mode: theme tags land inside `<!-- customize head -->`.
//   manage — /@manage: Go builds ManageHtml from RawIndexHtml *before* the
//            customize_head replacement runs, so the manage page never receives
//            user customize_head. The theme tags are injected before </head>
//            instead, which is how the dist_dir overlay covers both pages.
//   dist   — ?mode=dist / MOCK_DIST_MODE=1: simulate the dist_dir enhanced
//            package, i.e. a blocking <link> + <script> before </head> plus
//            viewport-fit=cover.
const PAGES = {
  front: GO_HTML.replace(
    "<!-- customize head -->",
    `<!-- customize head -->\n    ${THEME_CSS_TAG}\n    ${THEME_JS_DEFER_TAG}`,
  ),
  manage: injectBeforeHead(GO_HTML, `${THEME_CSS_TAG}\n    ${THEME_JS_DEFER_TAG}`),
  dist: withViewportFit(injectBeforeHead(GO_HTML, `${THEME_CSS_TAG}\n    ${THEME_JS_BLOCKING_TAG}`)),
};

/* -------------------------------------------------------------------------- */
/* Theme bundle routes (/__ol_pwa__/*)                                        */
/* -------------------------------------------------------------------------- */

let warnedMissingJs = false;
let warnedMissingCss = false;
const mockSwRevs = new Map();

function swRevKey(req) {
  try {
    return new URL(req.url || "/", "http://127.0.0.1").searchParams.get("id") || "default";
  } catch {
    return "default";
  }
}

function serveBundle(req, res, kind) {
  const isJs = kind === "js";
  const file = isJs ? DIST_JS : DIST_CSS;
  const type = isJs ? JS_TYPE : CSS_TYPE;

  if (existsSync(file)) {
    // No caching: a Vite rebuild must be visible on the next page reload.
    send(req, res, 200, { "Content-Type": type, "Cache-Control": "no-store" }, readFileSync(file));
    return;
  }

  if (isJs) {
    if (!warnedMissingJs) {
      warnedMissingJs = true;
      console.warn('[mock] dist/openlist-pwa.min.js not built yet — serving stub (run "npm run build").');
    }
    send(
      req,
      res,
      200,
      { "Content-Type": JS_TYPE, "Cache-Control": "no-store" },
      'console.log("[ol-pwa] bundle not built yet");\n',
    );
    return;
  }

  if (!warnedMissingCss) {
    warnedMissingCss = true;
    console.warn('[mock] dist/openlist-pwa.min.css not built yet — responding 404 (run "npm run build").');
  }
  send(
    req,
    res,
    404,
    { "Content-Type": CSS_TYPE, "Cache-Control": "no-store" },
    "/* openlist-pwa.min.css not built yet — run `npm run build` */\n",
  );
}

const MINIMAL_SW = `/* Minimal mock service worker (MOCK_SW=1) — network-first, no precache. */
const CACHE = "ol-pwa-mock-v1";
self.addEventListener("install", (event) => {
  event.waitUntil(self.skipWaiting());
});
self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});
self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  event.respondWith(
    fetch(event.request).catch(() =>
      caches.match(event.request).then((hit) => hit || new Response("offline", { status: 503 })),
    ),
  );
});
`;

function handleThemeAsset(req, res, pathname) {
  switch (pathname) {
    case "/__ol_pwa__/openlist-pwa.min.js":
      serveBundle(req, res, "js");
      return true;
    case "/__ol_pwa__/openlist-pwa.min.css":
      serveBundle(req, res, "css");
      return true;
    case "/__ol_pwa__/sw.js":
      // The theme probes this with HEAD + Content-Type. Default branch is the
      // negative one (404 text/plain); MOCK_SW=1 exercises the positive branch.
      if (SERVE_SW) {
        send(req, res, 200, { "Content-Type": JS_TYPE, "Cache-Control": "no-store" }, MINIMAL_SW);
      } else {
        send(req, res, 404, { "Content-Type": TEXT_TYPE, "Cache-Control": "no-store" }, "no service worker in mock mode\n");
      }
      return true;
    case "/__ol_pwa__/real-sw.js":
    case "/real-sw.js":
      // Exposes the genuine public/optional-pwa/sw.js for opt-in SW E2E tests
      // without changing the default negative /sw.js probe behavior.
      if (existsSync(OPTIONAL_SW)) {
        send(
          req,
          res,
          200,
          { "Content-Type": JS_TYPE, "Cache-Control": "no-store", "Service-Worker-Allowed": "/" },
          readFileSync(OPTIONAL_SW),
        );
      } else {
        notFound(req, res, "sw.js missing");
      }
      return true;
    case "/__ol_pwa__/test-update-sw.js":
      if (existsSync(OPTIONAL_SW)) {
        const key = swRevKey(req);
        const rev = mockSwRevs.get(key) ?? 1;
        send(
          req,
          res,
          200,
          { "Content-Type": JS_TYPE, "Cache-Control": "no-store", "Service-Worker-Allowed": "/" },
          `${readFileSync(OPTIONAL_SW, "utf8")}\n// mock-sw-rev=${key}:${rev}\n`,
        );
      } else {
        notFound(req, res, "sw.js missing");
      }
      return true;
    case "/__ol_pwa__/bump-sw-rev": {
      const key = swRevKey(req);
      const nextRev = (mockSwRevs.get(key) ?? 1) + 1;
      mockSwRevs.set(key, nextRev);
      sendJson(req, res, 200, { rev: nextRev });
      return true;
    }
    case "/__ol_pwa__/offline.html":
    case "/offline.html":
      if (existsSync(OPTIONAL_OFFLINE)) {
        send(req, res, 200, { "Content-Type": HTML_TYPE, "Cache-Control": "no-store" }, readFileSync(OPTIONAL_OFFLINE));
      } else {
        notFound(req, res, "offline.html missing");
      }
      return true;
    default:
      return false;
  }
}

/* -------------------------------------------------------------------------- */
/* Mock API                                                                   */
/* -------------------------------------------------------------------------- */

const MANIFEST = {
  name: "OpenList PWA Demo",
  short_name: "OpenList",
  description: "OpenList PWA Demo",
  start_url: "/",
  display: "standalone",
  background_color: "#ffffff",
  theme_color: "#1890ff",
  icons: [
    {
      src: "https://res.oplist.org/logo/logo.svg",
      sizes: "any",
      type: "image/svg+xml",
      purpose: "any",
    },
    {
      src: "https://res.oplist.org/logo/logo.png",
      sizes: "512x512",
      type: "image/png",
      purpose: "any",
    },
  ],
};

/** `x-mock-guest: 1` switches every endpoint that cares to the guest identity. */
function isGuestRequest(req, url) {
  const header = String(req.headers["x-mock-guest"] || "").toLowerCase();
  if (header === "1" || header === "true" || header === "yes") return true;
  return url.searchParams.get("guest") === "1";
}

function toInt(value, fallback) {
  const n = Number.parseInt(String(value ?? ""), 10);
  return Number.isFinite(n) ? n : fallback;
}

function pageOpts(url, body = {}) {
  return {
    page: toInt(body.page ?? url.searchParams.get("page"), 1),
    per_page: toInt(body.per_page ?? url.searchParams.get("per_page"), 0),
  };
}

/** Handle everything under `/api/*` in mock mode. */
async function handleApi(req, res, url) {
  const pathname = url.pathname;
  const isRead = req.method === "GET" || req.method === "HEAD";
  const isWrite = req.method === "POST";

  /* ----- public endpoints ----- */
  if (isRead && pathname === "/api/public/settings") return apiOk(req, res, SETTINGS);
  if (isRead && (pathname === "/api/public/init_status" || pathname === "/api/public/init")) {
    return apiOk(req, res, { initialized: true });
  }
  if (isRead && pathname === "/api/public/plugins") return apiOk(req, res, []);
  if (isRead && pathname === "/api/public/offline_download_tools") return apiOk(req, res, []);
  if (isRead && pathname === "/api/public/archive_extensions") {
    return apiOk(req, res, [".zip", ".tar", ".gz", ".7z", ".rar"]);
  }
  if (isRead && pathname === "/api/public/env_check") return apiOk(req, res, { is_admin: true, is_guest: false });
  // Real path is /api/public/media_status (NOT /api/media/status).
  if (isRead && pathname === "/api/public/media_status") return apiOk(req, res, mediaStatus());

  /* ----- identity ----- */
  if (isRead && pathname === "/api/me") {
    return apiOk(req, res, isGuestRequest(req, url) ? GUEST : ME);
  }

  /* ----- filesystem ----- */
  if (isWrite && pathname === "/api/fs/list") {
    const body = await readJson(req);
    const dirPath = normalizePath(body.path ?? "/");
    const listing = listDir(dirPath, pageOpts(url, body));
    if (!listing) return apiError(req, res, 500, "object not found");
    return apiOk(req, res, {
      content: listing.content,
      total: listing.total,
      readme: readmeFor(dirPath),
      header: headerFor(dirPath),
      write: true,
      write_content_bypass: false,
      provider: "Local",
      direct_upload_tools: [],
    });
  }

  if (isWrite && pathname === "/api/fs/get") {
    const body = await readJson(req);
    const entry = getEntry(body.path ?? "/");
    if (!entry) return apiError(req, res, 500, "object not found");
    const entryPath = normalizePath(body.path ?? "/");
    return apiOk(req, res, {
      ...entry,
      raw_url: "/p" + (entryPath === "/" ? "/" : entryPath),
      readme: readmeFor(entryPath),
      header: headerFor(entryPath),
      provider: "Local",
      related: [],
    });
  }

  if (isWrite && pathname === "/api/fs/dirs") {
    const body = await readJson(req);
    const dirs = listDirs(body.path || "/");
    // Mirror Go `server/handles/fsread.go` (`var dirs []DirResp`), which serializes empty slices as `"data": null`.
    return apiOk(req, res, dirs.length > 0 ? dirs : null);
  }

  if (isWrite && pathname === "/api/fs/search") {
    const body = await readJson(req);
    const result = searchFiles(body.keywords ?? "", {
      parent: body.parent || "/",
      ...pageOpts(url, body),
    });
    return apiOk(req, res, result);
  }

  /* ----- media library ----- */
  if (isRead && pathname === "/api/fs/media/list") {
    const type = url.searchParams.get("media_type") || url.searchParams.get("type") || "video";
    return apiOk(req, res, mediaList(type, pageOpts(url)));
  }
  if (isRead && pathname === "/api/fs/media/folders") return apiOk(req, res, []);
  if (isRead && pathname === "/api/fs/media/albums") return apiOk(req, res, { content: [], total: 0 });
  if (isRead && pathname === "/api/fs/media/artists") return apiOk(req, res, { content: [], total: 0 });
  if (isRead && pathname === "/api/fs/media/scan_paths") return apiOk(req, res, []);

  /* ----- auth ----- */
  if (isWrite && pathname === "/api/auth/login") return apiOk(req, res, { token: "mock-token" });
  if (isWrite && pathname === "/api/auth/logout") return apiOk(req, res, null);

  // Unsupported /api/* path: the real backend answers HTTP 200 with code 404.
  return apiError(req, res, 404, "not found");
}

/* -------------------------------------------------------------------------- */
/* Static assets from .upstream-cache/dist                                    */
/* -------------------------------------------------------------------------- */

const STATIC_PREFIXES = ["/assets/", "/images/", "/static/", "/streamer/"];

/**
 * Map a URL path onto a file inside `.upstream-cache/dist`, or `null` when the
 * path is malformed / tries to escape the cache directory.
 */
function resolveStaticFile(pathname) {
  const prefix = STATIC_PREFIXES.find((p) => pathname.startsWith(p));
  if (!prefix) return null;
  const baseDir = path.join(UPSTREAM, prefix.slice(1, -1));
  const rel = decodePath(pathname.slice(prefix.length));
  if (!rel || rel.split("/").some((segment) => segment === "..")) return null;
  const abs = path.resolve(baseDir, rel);
  if (abs !== baseDir && !abs.startsWith(baseDir + path.sep)) return null;
  return abs;
}

function serveStatic(req, res, pathname) {
  // Anything under a static prefix is asset traffic: never fall through to the
  // SPA page, so `..` / malformed escapes are answered with a flat 404.
  const hasStaticPrefix = STATIC_PREFIXES.some((p) => pathname.startsWith(p));
  const file = resolveStaticFile(pathname);
  if (!file) {
    if (!hasStaticPrefix) return false;
    notFound(req, res, "asset not found");
    return true;
  }

  let stats;
  try {
    stats = statSync(file);
  } catch {
    stats = null;
  }
  if (!stats || !stats.isFile()) {
    notFound(req, res, "asset not found");
    return true;
  }

  send(
    req,
    res,
    200,
    {
      "Content-Type": mimeFor(file),
      "Content-Length": stats.size,
      "Last-Modified": stats.mtime.toUTCString(),
    },
    readFileSync(file),
  );
  return true;
}

/* -------------------------------------------------------------------------- */
/* Proxy mode                                                                 */
/* -------------------------------------------------------------------------- */

function isProxyPath(pathname) {
  if (pathname === "/manifest.json") return true;
  return ["/api", "/d", "/p"].some((base) => pathname === base || pathname.startsWith(base + "/"));
}

function proxyRequest(req, res) {
  const target = new URL(req.url, PROXY_TARGET);
  const transport = target.protocol === "https:" ? https : http;

  const headers = { ...req.headers, host: target.host };
  const proxyReq = transport.request(
    {
      protocol: target.protocol,
      hostname: target.hostname,
      port: target.port,
      path: target.pathname + target.search,
      method: req.method,
      headers,
    },
    (proxyRes) => {
      // Stream status + headers + body straight back; nothing is rewritten.
      res.writeHead(proxyRes.statusCode || 502, proxyRes.headers);
      proxyRes.pipe(res);
      proxyRes.on("error", () => res.destroy());
    },
  );

  proxyReq.on("error", (err) => {
    console.error(`[mock] proxy error for ${req.url}: ${err.message}`);
    if (res.headersSent) {
      res.destroy();
      return;
    }
    sendJson(req, res, 502, {
      code: 502,
      message: `proxy error: ${err.message}`,
      data: null,
    });
  });

  req.pipe(proxyReq);
}

/* -------------------------------------------------------------------------- */
/* Router                                                                     */
/* -------------------------------------------------------------------------- */

// Only used as a base for parsing relative request URLs.
const BASE_URL = `http://${HOST}:${PORT}`;

async function handleRequest(req, res) {
  const rawUrl = req.url || "/";
  const url = new URL(rawUrl, BASE_URL);
  const pathname = url.pathname;
  const isRead = req.method === "GET" || req.method === "HEAD";

  // Path-traversal guard. `new URL()` already collapses "/assets/../x", so the
  // raw request target is checked first: a path containing ".." is only allowed
  // when it still resolves inside one of the static prefixes (real browsers
  // normalize ".." anyway, this only stops hand-written probes).
  const decodedRaw = decodePath(rawUrl.split("?")[0]);
  if (decodedRaw.split(/[/\\]/).some((segment) => segment === "..")) {
    const collapsed = collapseSegments(decodedRaw);
    if (!STATIC_PREFIXES.some((p) => collapsed.startsWith(p))) {
      notFound(req, res, "forbidden path");
      return;
    }
  }

  // 1. Proxy mode: forward only API / download / raw / manifest traffic.
  if (PROXY_MODE && isProxyPath(pathname)) {
    proxyRequest(req, res);
    return;
  }

  // 2. Theme bundle + SW probe routes (always local).
  if (handleThemeAsset(req, res, pathname)) return;

  // 2.5 Mock direct downloads (/d/* and /p/*) for Lightbox, text & README preview tests.
  if (pathname.startsWith("/d/") || pathname.startsWith("/p/")) {
    const rawRel = decodeURIComponent(pathname.slice(2)) || "/";
    if (/\.(md|txt|json|ts|js|css|srt)$/i.test(rawRel)) {
      const dir = rawRel.slice(0, rawRel.lastIndexOf("/")) || "/";
      const md = readmeFor(dir) || `# ${rawRel.split("/").pop()}\n\nMock preview content for ${rawRel}.`;
      send(req, res, 200, { "Content-Type": TEXT_TYPE, "Cache-Control": "no-store" }, md);
      return;
    }
    const label = decodeURIComponent(pathname.split("/").pop() || "image");
    const hue = Array.from(label).reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 360, 195);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 800" width="1200" height="800">` +
      `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">` +
      `<stop offset="0%" stop-color="hsl(${hue},72%,46%)"/><stop offset="100%" stop-color="hsl(${(hue + 55) % 360},68%,24%)"/></linearGradient></defs>` +
      `<rect width="1200" height="800" fill="url(#g)"/>` +
      `<circle cx="920" cy="210" r="120" fill="rgba(255,255,255,0.22)"/>` +
      `<path d="M0 640 L340 360 L620 560 L880 310 L1200 580 L1200 800 L0 800 Z" fill="rgba(0,0,0,0.26)"/>` +
      `<text x="600" y="720" text-anchor="middle" fill="#fff" font-family="system-ui,sans-serif" font-size="38" font-weight="600">${label.replace(/[<>&"]/g, "")}</text>` +
      `</svg>`;
    send(req, res, 200, { "Content-Type": "image/svg+xml; charset=utf-8", "Cache-Control": "public, max-age=60" }, svg);
    return;
  }

  // 3. Mock API.
  if (pathname.startsWith("/api/") || pathname === "/api") {
    await handleApi(req, res, url);
    return;
  }

  // 4. Manifest (mock mode only; proxy mode handled above).
  if (pathname === "/manifest.json") {
    if (!isRead) {
      notFound(req, res, "method not allowed");
      return;
    }
    send(
      req,
      res,
      200,
      { "Content-Type": "application/manifest+json", "Cache-Control": "no-store" },
      JSON.stringify(MANIFEST, null, 2),
    );
    return;
  }

  // 5. Real upstream static assets.
  if (serveStatic(req, res, pathname)) return;

  // 6. SPA catch-all — the Go backend answers unknown routes with index.html.
  if (!isRead) {
    notFound(req, res, "method not allowed");
    return;
  }

  // /@manage is built from RawIndexHtml (no customize_head injection);
  // ?mode=dist / MOCK_DIST_MODE=1 simulates the dist_dir enhanced package.
  let html;
  if (DIST_MODE || url.searchParams.get("mode") === "dist") {
    html = PAGES.dist;
  } else if (pathname === "/@manage" || pathname.startsWith("/@manage/")) {
    html = PAGES.manage;
  } else {
    html = PAGES.front;
  }

  // Root /sw.js mirrors the Go backend: with no reverse-proxy rule the path is
  // unknown, so `noRoute` answers 200 text/html with index.html. The theme must
  // therefore HEAD-probe + check Content-Type before registering.
  // MOCK_SW=1 flips this to the positive branch at /sw.js.
  if (SERVE_SW && pathname === "/sw.js") {
    send(req, res, 200, { "Content-Type": JS_TYPE, "Cache-Control": "no-store" }, MINIMAL_SW);
    return;
  }

  send(req, res, 200, { "Content-Type": HTML_TYPE, "Cache-Control": "no-store" }, html);
}

/* -------------------------------------------------------------------------- */
/* Server + shutdown                                                          */
/* -------------------------------------------------------------------------- */

const server = http.createServer((req, res) => {
  handleRequest(req, res).catch((err) => {
    console.error(`[mock] unhandled error for ${req.method} ${req.url}:`, err);
    if (res.headersSent) {
      res.destroy();
      return;
    }
    sendJson(req, res, 500, { code: 500, message: "internal error", data: null });
  });
});

server.on("error", (err) => {
  console.error(`[mock] server error: ${err.message}`);
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  const address = server.address();
  const actualPort = typeof address === "object" && address ? address.port : PORT;
  const mode = PROXY_MODE ? "proxy" : "mock";
  console.log(
    `Mock OpenList dev server on http://${HOST}:${actualPort} ` +
      `(upstream ${UPSTREAM_VERSION}, mode=${mode})`,
  );
  if (PROXY_MODE) console.log(`[mock] proxying /api/*, /d/*, /p/*, /manifest.json -> ${PROXY_TARGET}`);
  if (DIST_MODE) console.log("[mock] MOCK_DIST_MODE=1 — serving the dist_dir overlay variant everywhere");
  if (SERVE_SW) console.log("[mock] MOCK_SW=1 — serving a mock service worker at /sw.js and /__ol_pwa__/sw.js");
});

let shuttingDown = false;

function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[mock] shutting down (${signal})`);
  server.close(() => process.exit(0));
  if (typeof server.closeAllConnections === "function") server.closeAllConnections();
  // Hard stop if a keep-alive socket refuses to close.
  setTimeout(() => process.exit(0), 1000).unref();
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
