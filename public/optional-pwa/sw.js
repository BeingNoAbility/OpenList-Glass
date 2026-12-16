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
 *   - Never touch requests carrying a Range or Authorization header.
 *   - Never cache non-GET, cross-origin, redirected, or SPA fallback `text/html` responses on static paths.
 *   - Scope cache names per deployment `scopeBasePath()` so multi-subpath instances never collide.
 *   - Keep navigations strictly network-first with clean offline.html fallback.
 *   - Cap static asset cache entries so Cache Storage stays bounded.
 */

const CACHE_SCHEMA_VER = "v6";
const MAX_STATIC_ENTRIES = 120;
let unregistered = false;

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

const NEVER_CACHE_EXACT = ["/dav", "/s3"];
const STATIC_PREFIXES = ["/assets/", "/static/", "/images/", "/ol-pwa-icons/", "/ol-pwa-assets/"];
const NEVER_CACHE_STATIC_PREFIXES = [
  "/static/monaco-editor/",
  "/static/libass",
  "/static/libheif",
  "/static/pdf",
];

function fnv1aHex(input) {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

function scopeBasePath() {
  try {
    const scopePath = new URL(self.registration.scope).pathname;
    return scopePath.endsWith("/") ? scopePath.slice(0, -1) : scopePath;
  } catch {
    return "";
  }
}

function scopeCachePrefix() {
  const base = scopeBasePath();
  return base ? `ol-pwa-shell-s-${fnv1aHex(base)}-` : "ol-pwa-shell-root-";
}

function currentCacheName() {
  return `${scopeCachePrefix()}${CACHE_SCHEMA_VER}`;
}

function belongsToThisScopeCache(key) {
  const prefix = scopeCachePrefix();
  if (key.startsWith(prefix)) return true;
  // Root deployment also cleans up legacy unscoped `ol-pwa-shell-v1..v5` caches.
  if (!scopeBasePath() && /^ol-pwa-shell-v\d+$/.test(key)) return true;
  return false;
}

function offlineUrl() {
  const base = scopeBasePath();
  return `${base}/offline.html`;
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
  const evictable = keys.filter((req) => stripScope(new URL(req.url).pathname) !== "/offline.html");
  const excess = keys.length - maxEntries;
  for (let i = 0; i < excess && i < evictable.length; i++) {
    await cache.delete(evictable[i]).catch(() => undefined);
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      try {
        const cache = await caches.open(currentCacheName());
        const req = new Request(offlineUrl(), { cache: "reload" });
        const res = await fetch(req);
        if (res && res.status === 200 && !res.redirected) {
          const body = await res.clone().text();
          // Guard against Go noRoute returning SPA index.html when /offline.html proxy rule is missing.
          if (body.includes("data-ol-offline")) {
            await cache.put(req, res);
          }
        }
      } catch {
        /* best effort: missing offline.html never blocks SW install */
      }
    })(),
  );
});

self.addEventListener("message", (event) => {
  const type = event.data && event.data.type;
  if (type === "SKIP_WAITING") {
    event.waitUntil(self.skipWaiting());
  } else if (type === "OL_PWA_UNREGISTER") {
    unregistered = true;
    event.waitUntil(
      caches
        .keys()
        .then((keys) => Promise.all(keys.filter(belongsToThisScopeCache).map((k) => caches.delete(k))))
        .catch(() => undefined),
    );
  }
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const activeName = currentCacheName();
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => belongsToThisScopeCache(key) && key !== activeName)
          .map((key) => caches.delete(key)),
      );
      await self.clients.claim();
    })(),
  );
});

function isNeverCache(url) {
  const rel = stripScope(url.pathname);
  return NEVER_CACHE_EXACT.includes(rel) || NEVER_CACHE_PREFIXES.some((prefix) => rel.startsWith(prefix));
}

function isSensitiveNav(url) {
  const rel = stripScope(url.pathname);
  if (rel.startsWith("/cdn-cgi/")) return true;
  const slashIdx = rel.indexOf("/", 1);
  const firstSeg = slashIdx < 0 ? rel.slice(1) : rel.slice(1, slashIdx);
  if (/%25/i.test(firstSeg)) return false;
  let decoded = firstSeg;
  try {
    decoded = decodeURIComponent(firstSeg);
  } catch {
    /* keep raw */
  }
  return /^@(manage|login|init|test|s)$/i.test(decoded);
}

function isStaticAsset(url) {
  const rel = stripScope(url.pathname);
  if (NEVER_CACHE_STATIC_PREFIXES.some((prefix) => rel.startsWith(prefix))) return false;
  return STATIC_PREFIXES.some((prefix) => rel.startsWith(prefix));
}

self.addEventListener("fetch", (event) => {
  if (unregistered) return;
  const request = event.request;

  if (request.method !== "GET") return;
  if (request.headers.has("range") || request.headers.has("authorization")) return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (isNeverCache(url)) return;

  // Navigations: strictly network-first; fall back to offline.html when unreachable
  // (never intercept or cache sensitive admin/login/share responses).
  if (request.mode === "navigate") {
    if (isSensitiveNav(url)) return;
    event.respondWith(
      (async () => {
        try {
          return await fetch(request);
        } catch (err) {
          const cache = await caches.open(currentCacheName());
          const offline = await cache.match(offlineUrl());
          if (offline) return offline;
          throw err;
        }
      })(),
    );
    return;
  }

  // Static assets: stale-while-revalidate with bounded cache size & waitUntil keepalive.
  // Reject Go's `noRoute` 200 text/html SPA fallback & redirected responses so cache never poisons.
  if (isStaticAsset(url)) {
    const cacheKey = currentCacheName();
    const networkPromise = fetch(request).then(async (response) => {
      const ct = (response && response.headers ? response.headers.get("content-type") || "" : "").toLowerCase();
      const cc = response && response.headers ? response.headers.get("cache-control") || "" : "";
      if (
        !unregistered &&
        response &&
        response.status === 200 &&
        !response.redirected &&
        response.type === "basic" &&
        !ct.includes("text/html") &&
        !/\b(?:no-store|private)\b/i.test(cc)
      ) {
        const cache = await caches.open(cacheKey);
        await cache.put(request, response.clone()).catch(() => undefined);
        await trimCache(cache, MAX_STATIC_ENTRIES).catch(() => undefined);
      }
      return response;
    });
    event.waitUntil(networkPromise.catch(() => undefined));
    event.respondWith(
      (async () => {
        const cache = await caches.open(cacheKey);
        const cached = await cache.match(request);
        if (cached) return cached;
        return networkPromise.catch(() => Response.error());
      })(),
    );
  }
});
