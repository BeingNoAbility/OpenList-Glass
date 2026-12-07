/* eslint-disable no-restricted-globals */
/**
 * Optional "full PWA" Service Worker for OpenList-Glass.
 *
 * This file is opt-in. Set `swUrl: "/sw.js"` (or `"/subpath/sw.js"`) in
 * `window.OPENLIST_PWA_CONFIG` after serving this file via Nginx/Caddy
 * (see deploy/nginx-pwa.conf or deploy/caddy-pwa.conf).
 *
 * Hard rules:
 *   - Never cache API, download, auth, share or streaming endpoints.
 *   - Never touch requests carrying a Range header.
 *   - Never cache non-GET or cross-origin requests.
 *   - Never hoard duplicate SPA index.html copies per directory URL.
 *   - Cap static asset cache entries so Cache Storage stays bounded.
 */

const CACHE_VERSION = "ol-pwa-shell-v3";
const MAX_STATIC_ENTRIES = 120;

const NEVER_CACHE_PREFIXES = [
  "/api/",
  "/d/",
  "/p/",
  "/ad/",
  "/ap/",
  "/ae/",
  "/sd/",
  "/sad/",
  "/tc/",
  "/dav/",
  "/s3/",
  "/cdn-cgi/",
];

const NEVER_CACHE_NAV_PREFIXES = ["/@manage", "/@login", "/@init", "/@s/", "/%40s/", "/cdn-cgi/"];
const STATIC_PREFIXES = ["/assets/", "/static/", "/images/", "/ol-pwa-icons/", "/ol-pwa-assets/"];
const NEVER_CACHE_STATIC_PREFIXES = [
  "/static/monaco-editor/",
  "/static/libass",
  "/static/libheif",
  "/static/pdf",
];

function scopeBasePath() {
  try {
    const scopePath = new URL(self.registration.scope).pathname;
    return scopePath.endsWith("/") ? scopePath.slice(0, -1) : scopePath;
  } catch {
    return "";
  }
}

function offlineUrl() {
  const base = scopeBasePath();
  return `${base}/offline.html`;
}

function shellUrl() {
  const base = scopeBasePath();
  return `${base}/`;
}

function stripScope(pathname) {
  const base = scopeBasePath();
  if (!base) return pathname;
  if (pathname === base) return "/";
  return pathname.startsWith(`${base}/`) ? pathname.slice(base.length) : pathname;
}

async function trimCache(cache, maxEntries) {
  const keys = await cache.keys();
  if (keys.length <= maxEntries) return;
  const excess = keys.length - maxEntries;
  for (let i = 0; i < excess; i++) {
    const req = keys[i];
    const rel = stripScope(new URL(req.url).pathname);
    if (rel === "/offline.html" || rel === "/") continue;
    await cache.delete(req).catch(() => undefined);
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_VERSION);
      // Best effort: an unavailable offline page must not block installation.
      await cache.add(new Request(offlineUrl(), { cache: "reload" })).catch(() => undefined);
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((key) => key !== CACHE_VERSION).map((key) => caches.delete(key)));
      await self.clients.claim();
    })(),
  );
});

function isNeverCache(url) {
  const rel = stripScope(url.pathname);
  return NEVER_CACHE_PREFIXES.some((prefix) => rel.startsWith(prefix));
}

function isSensitiveNav(url) {
  const rel = stripScope(url.pathname);
  return NEVER_CACHE_NAV_PREFIXES.some((prefix) => rel.startsWith(prefix));
}

function isStaticAsset(url) {
  const rel = stripScope(url.pathname);
  if (NEVER_CACHE_STATIC_PREFIXES.some((prefix) => rel.startsWith(prefix))) return false;
  return STATIC_PREFIXES.some((prefix) => rel.startsWith(prefix));
}

self.addEventListener("fetch", (event) => {
  const request = event.request;

  if (request.method !== "GET") return;
  if (request.headers.has("range")) return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (isNeverCache(url)) return;

  // Navigations: network-first, keep only a single canonical SPA shell entry
  // instead of caching duplicate index.html copies for every visited directory.
  if (request.mode === "navigate") {
    event.respondWith(
      (async () => {
        try {
          const response = await fetch(request);
          if (response && response.status === 200 && response.type === "basic" && !isSensitiveNav(url)) {
            const cache = await caches.open(CACHE_VERSION);
            cache.put(new Request(shellUrl()), response.clone()).catch(() => undefined);
          }
          return response;
        } catch (err) {
          const offline = await caches.match(offlineUrl());
          if (offline) return offline;
          throw err;
        }
      })(),
    );
    return;
  }

  // Static assets: stale-while-revalidate with bounded cache size.
  if (isStaticAsset(url)) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE_VERSION);
        const cached = await cache.match(request);
        const network = fetch(request)
          .then((response) => {
            if (response && response.status === 200 && response.type === "basic") {
              cache
                .put(request, response.clone())
                .then(() => trimCache(cache, MAX_STATIC_ENTRIES))
                .catch(() => undefined);
            }
            return response;
          })
          .catch(() => cached);
        return cached || network;
      })(),
    );
  }
});
