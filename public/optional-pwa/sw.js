/* eslint-disable no-restricted-globals */
/**
 * Optional "full PWA" Service Worker for openlist-pwa.
 *
 * This file is NOT registered automatically. The theme probes it with a HEAD
 * request and only registers when the server answers with a JavaScript
 * Content-Type — which only happens when you actually deploy this file
 * (see deploy/nginx-pwa.conf or deploy/caddy-pwa.conf).
 *
 * Hard rules (PLAN.md §3.8):
 *   - Never cache API, download, auth, share or streaming endpoints.
 *   - Never touch requests carrying a Range header.
 *   - Never cache non-GET or cross-origin requests.
 */

const CACHE_VERSION = "ol-pwa-shell-v1";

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
];

const NEVER_CACHE_NAV_PREFIXES = ["/@manage", "/@login", "/@s/"];
const STATIC_PREFIXES = ["/assets/", "/static/", "/images/"];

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
  return `${base}/ol-pwa-offline.html`;
}

function stripScope(pathname) {
  const base = scopeBasePath();
  if (!base) return pathname;
  if (pathname === base) return "/";
  return pathname.startsWith(`${base}/`) ? pathname.slice(base.length) : pathname;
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
  return STATIC_PREFIXES.some((prefix) => rel.startsWith(prefix));
}

self.addEventListener("fetch", (event) => {
  const request = event.request;

  if (request.method !== "GET") return;
  if (request.headers.has("range")) return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (isNeverCache(url)) return;

  // Navigations: network-first, fall back to the offline shell.
  if (request.mode === "navigate") {
    event.respondWith(
      (async () => {
        try {
          const response = await fetch(request);
          if (response && response.status === 200 && response.type === "basic" && !isSensitiveNav(url)) {
            const cache = await caches.open(CACHE_VERSION);
            cache.put(request, response.clone()).catch(() => undefined);
          }
          return response;
        } catch (err) {
          if (!isSensitiveNav(url)) {
            const cached = await caches.match(request);
            if (cached) return cached;
          }
          const offline = await caches.match(offlineUrl());
          if (offline) return offline;
          throw err;
        }
      })(),
    );
    return;
  }

  // Static assets: stale-while-revalidate.
  if (isStaticAsset(url)) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE_VERSION);
        const cached = await cache.match(request);
        const network = fetch(request)
          .then((response) => {
            if (response && response.status === 200 && response.type === "basic") {
              cache.put(request, response.clone()).catch(() => undefined);
            }
            return response;
          })
          .catch(() => cached);
        return cached || network;
      })(),
    );
  }
});
