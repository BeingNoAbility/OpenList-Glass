# OpenList-Glass

> A native-feel adaptive PWA theme for [OpenList](https://github.com/OpenListTeam/OpenList).
> One stylesheet + one script: automatically adapts to **Apple HIG / Material 3 / Fluent 2** by OS,
> ships **4 built-in ambient backdrops**, **auto English / Chinese i18n**, a mobile floating glass dock / bottom sheet / touch gestures,
> a resizable desktop folder sidebar, and tiered PWA installation — with **zero runtime dependencies**.

<p align="center">
  <b>~25 KB gzip</b> · MIT · Zero Framework Deps · No Backend Changes · 67+ Playwright E2E Tests
</p>

<p align="center">
  <a href="https://beingnoability.github.io/OpenList-Glass/demo/">Live Demo</a> · <a href="https://beingnoability.github.io/OpenList-Glass/">Config Generator</a> · English · <a href="./README.zh-CN.md">简体中文</a>
</p>

---

## Quick Start (2 Lines)

Open OpenList Admin → **Settings → Site → Custom head** (`customize_head`) and paste:

```html
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/openlist-glass@latest/dist/openlist-pwa.min.css">
<script defer src="https://cdn.jsdelivr.net/npm/openlist-glass@latest/dist/openlist-pwa.min.js"></script>
```

Refresh the page. The theme automatically detects the visitor's OS, inherits your site's `main_color`, title, logo, and light/dark mode (bi-directionally synced with Hope UI), and mounts its own UI inside `<div id="ol-pwa-root">` as a sibling of SolidJS's `#root` — never mutating SolidJS-managed DOM nodes.

Remove those two lines at any time for a 100% clean rollback.

---

## Two Delivery Shapes

| | **A. Custom-head injection (Recommended)** | **B. `dist_dir` overlay package** |
| :--- | :--- | :--- |
| Install | Paste 2 lines in Admin → Custom head | Extract archive & point OpenList `dist_dir` to it |
| First-paint FOUC | Possible brief flash on slow networks | None — stylesheet loads synchronously |
| `/@manage` admin | Untouched by design | Lightweight color, radius & font harmonization |
| `index.html` meta | Patched at runtime | Baked in at build time (`viewport-fit=cover`) |
| Upgrade | Bump CDN tag or use `@latest` | Extract newer release archive |

Download `openlist-pwa-dist-<upstream>.tar.gz` from [Releases](https://github.com/BeingNoAbility/OpenList-Glass/releases). The build script hard-asserts all **9 Go backend placeholders** in `index.html` so a broken overlay can never ship.

---

## What You Get

### 1. Three Distinct OS Skins

| Skin | Auto-matched OS | Signature Look & Feel |
| :--- | :--- | :--- |
| **Apple HIG** | iOS / iPadOS / macOS | 76% frosted glass cards with specular top rim, Large Title breadcrumbs, 0.5px inset grouped row dividers, and an **iOS 18 floating glass dock** on mobile |
| **Material 3** | Android / ChromeOS | Expressive tonal surface containers, 24px card radii, pill search bar, **solid accent Squircle FAB**, and 56px M3 Navigation Bar active pill |
| **Fluent 2** | Windows / Linux / Desktop | Win11 Explorer table header strip, Mica translucent chrome, crisp 1px hover borders, and **3px left accent bars** |

### 2. Built-in Ambient Backdrops, Custom Wallpapers & Glass Control

- **4 zero-config ambient backdrops**: `aurora` (default), `mesh`, `paper`, and `clean` — pure CSS with zero external requests, adapting to light and dark modes.
- **Site-owner controls**: custom `wallpaperUrl` (protocol-validated & CSS-escaped), `wallpaperOpacity`, `glassStrength` (`off` / `subtle` / `normal` / `strong`), and opt-in GPU-composited `backdropMotion` (respects `prefers-reduced-motion`).

### 3. Native Interactions & Auto i18n

- **Auto i18n (`en` / `zh`)**: automatically matches OpenList / browser language, or pin via `lang: "en" | "zh"`.
- **Mobile-first ergonomics**: bottom tab bar (auto-hides on scroll down), native modals restyled as Bottom Sheets with `dvh` keyboard safety, 48px touch targets, desktop `Ctrl K` hints hidden on touch phones, damped pull-to-refresh, and non-conflicting edge swipe-back.
- **Desktop productivity**: resizable persistent folder tree sidebar (`200–360px`, lazy-loaded, recent folders, `Ctrl/Cmd+B`), plus keyboard shortcuts (`Ctrl/Cmd+K`, `Alt+←`, `Ctrl/Cmd+,`, `Shift+?`, `R`, `Esc`).

### 4. Tiered PWA Unlock

- **Works out of the box (no SW, no proxy changes)**: injects `viewport-fit=cover`, Apple PWA meta tags, live `<meta name="theme-color">` sync, Manifest health audit, and install guidance (one-click Chromium prompt / iOS Safari steps). Service Worker registration always runs a `HEAD` + `Content-Type` probe first so OpenList's `200 text/html` `noRoute` fallback never logs console errors.
- **Full PWA (optional 3-line reverse proxy)**: serve `public/optional-pwa/{sw.js,offline.html,manifest.webmanifest}` using `deploy/nginx-pwa.conf` or `deploy/caddy-pwa.conf` for an offline shell and maskable icons / Window Controls Overlay. `sw.js` strictly bypasses `/api/*`, `/d/*`, `/p/*`, `/dav/*`, `/s3/*`, all `Range` streaming requests, and sensitive routes (`/@manage`, `/@login`, `/@s/`), and is sub-path (`base_path`) aware.

---

## Configuration (`window.OPENLIST_PWA_CONFIG`)

Define before the theme `<script>` tag (all fields are optional):

```html
<script>
  window.OPENLIST_PWA_CONFIG = {
    platform: "auto",              // "auto" | "apple" | "material" | "fluent"
    backdrop: "aurora",            // "aurora" | "mesh" | "paper" | "clean"
    backdropMotion: false,         // true = subtle GPU-composited ambient drift
    glassStrength: "normal",       // "off" | "subtle" | "normal" | "strong"
    density: "comfortable",        // "comfortable" | "compact"
    lang: "auto",                  // "auto" | "zh" | "en"
    accentColor: "",               // empty = inherit OpenList main_color
    wallpaperUrl: "",              // optional wallpaper URL (http/https/relative/data:image)
    wallpaperOpacity: 0.55,        // scrim opacity (0.05 ~ 0.9; lower = clearer wallpaper)
    hideFooter: false,
    enableSwipeBack: true,
    enablePullToRefresh: true,
    desktopSidebarDefaultOpen: true,
    allowUserCustomization: true,  // false = lock visitor controls, keep install card only
    swUrl: "/sw.js",               // sub-path aware (e.g. "/pan/sw.js")
    modules: {
      bottomNav: true,
      appearanceDrawer: true,
      desktopSidebar: true,
      gestures: true,
      shortcuts: true,
      pwa: true,
      mediaCompat: true,
    },
  };
</script>
```

You can also open `docs/index.html` for an interactive snippet generator.

---

## FAQ

- **Does it work under a sub-path (`base_path`, e.g. `/pan`)?**
  Yes. All route, sidebar, bottom-nav, and gesture checks strip `window.OPENLIST_CONFIG.base_path` on exact path boundaries. For optional SW under `/pan`, set `swUrl: "/pan/sw.js"`.
- **How do visitors reset preferences?**
  Click **Reset to defaults** in the Appearance drawer, or clear `localStorage["ol_pwa_prefs_v1"]`.
- **How to optimize for low-end devices?**
  Set `glassStrength: "subtle"` or `"off"` and keep `backdropMotion: false`.

---

## Development

Requires Node.js ≥ 20:

```bash
npm ci
npm run fetch:upstream     # Download genuine OpenList-Frontend Release dist
npm run build              # Output dist/openlist-pwa.min.{js,css}
npm run dev:mock           # http://127.0.0.1:4173 (real upstream UI + Mock API)
npm run typecheck
npm run build:dist-overlay # Build dist_dir overlay & assert 9 Go placeholders
npm run check:contract     # Size budget + placeholders + no-innerHTML + SW rules
npm run test:e2e           # Playwright desktop + mobile E2E suite
```

Proxy against a live OpenList instance: `DEV_PROXY_TARGET=http://localhost:5244 npm run dev:mock`.

---

## License

MIT — see [LICENSE](./LICENSE).
