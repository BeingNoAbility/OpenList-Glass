# OpenList-Glass

> A native-feel adaptive PWA theme for [OpenList](https://github.com/OpenListTeam/OpenList).
> One stylesheet + one script: automatically adapts to **Apple HIG / Material 3 / Fluent 2** by OS,
> ships **4 built-in ambient backdrops**, **auto English / Chinese i18n**, a mobile floating glass dock / bottom sheet / touch gestures,
> a resizable desktop folder sidebar, and tiered PWA installation — with **zero runtime dependencies**.

<p align="center">
  <b>~40 KB gzip</b> · OpenList ≥ 4.2.9 · MIT · Zero Framework Deps · No Backend Changes · 100+ Playwright E2E &amp; Unit Tests
</p>

<p align="center">
  <a href="https://beingnoability.github.io/OpenList-Glass/demo/">Live Demo</a> · <a href="https://beingnoability.github.io/OpenList-Glass/">Config Generator</a> · English · <a href="./README.md">简体中文</a>
</p>

| Desktop · Apple HIG (Light) | Desktop · Fluent 2 (Dark + Drawer) |
| :---: | :---: |
| ![Desktop Apple HIG Light](./docs/screenshots/desktop-apple-light.png) | ![Desktop Fluent 2 Dark](./docs/screenshots/desktop-fluent-dark.png) |

| Mobile · Apple HIG (Dark · Glass Dock) | Mobile · Material 3 (Light · Tonal + FAB) |
| :---: | :---: |
| <img src="./docs/screenshots/mobile-apple-dark.png" width="280" alt="Mobile Apple HIG Dark" /> | <img src="./docs/screenshots/mobile-material-light.png" width="280" alt="Mobile Material 3 Light" /> |

---

## Quick Start (2 Lines)

Requires **OpenList ≥ 4.2.9** (best on ≥ 4.2.10). Open OpenList Admin → **Settings → Global → Custom head** (`customize_head`) and paste (pinning an explicit version like `@1.1.1` is recommended for production):

```html
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/openlist-glass@1.1.1/dist/openlist-pwa.min.css">
<script defer src="https://cdn.jsdelivr.net/npm/openlist-glass@1.1.1/dist/openlist-pwa.min.js"></script>
```

Refresh the page. The theme automatically detects the visitor's OS, inherits your site's `main_color`, title, logo, and light/dark mode (bi-directionally synced with Hope UI), and mounts its own UI inside `<div id="ol-pwa-root">` as a sibling of SolidJS's `#root` — never mutating SolidJS-managed DOM nodes.

> **Self-hosting (recommended for LAN / China / air-gapped NAS)**: download `openlist-pwa.min.{css,js}` from [Releases](https://github.com/BeingNoAbility/OpenList-Glass/releases), serve them from your reverse proxy (see the commented `/ol-pwa-assets/` block in [deploy/nginx-pwa.conf](./deploy/nginx-pwa.conf)), and pick **Self-hosted** in the [Config Generator](https://beingnoability.github.io/OpenList-Glass/#generator). If using **Cloudflare Rocket Loader**, add `data-cfasync="false"` to the `<script>` tag.

Remove those two lines at any time for a 100% clean rollback.

---

## Two Delivery Shapes

| | **A. Custom-head injection (Recommended)** | **B. `dist_dir` overlay package** |
| :--- | :--- | :--- |
| Install | Paste 2 lines in Admin → Custom head | Extract archive & point OpenList `dist_dir` to it |
| First-paint FOUC | Optional 1-line dark pre-paint via generator | Built-in dark pre-paint + versioned same-origin `?v=` assets |
| `/@manage` admin | Untouched by design | Light color/radius polish (shortcuts, gestures & sheet styles isolated) |
| `index.html` meta | Patched at runtime | Baked in at build time (`viewport-fit=cover`) |
| Upgrade | Bump version tag or update 2 local files | **Must update archive whenever upgrading OpenList** |

Download `openlist-pwa-dist-<upstream>.tar.gz` from [Releases](https://github.com/BeingNoAbility/OpenList-Glass/releases), extract it, set `dist_dir` in OpenList `config.json` to that folder (with `cdn: ""`; Docker users can bind-mount it read-only as `/opt/openlist/dist:ro`). The build script hard-asserts all **9 Go backend placeholders** in `index.html` so a broken overlay can never ship.

> **Option B maintenance note**: setting `dist_dir` pins OpenList's frontend files to that archive's upstream version — remember to update the overlay archive when upgrading OpenList itself, or prefer **Option A (self-hosted 2 files)** for zero upgrade coupling.
> **Versioning**: npm / jsDelivr uses the theme's SemVer (e.g. `openlist-glass@1.1.1`), while GitHub Release tags (e.g. `v4.2.10-pwa.12`) track validated builds against upstream `OpenList-Frontend` releases and ship the corresponding `dist_dir` archive.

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

### 3. Native Interactions, Zero-Lag Lightbox & Large-Folder Guard

- **Native Image Lightbox**: tap any photo in List, Grid, or Image view to open an immersive viewer without route jumps — loads 1 active image (+1 adjacent lazy preload after settle), supports swipe-down dismiss, pinch-midpoint/wheel/double-tap focal zoom, quick 90° rotation (`R`), cross-origin-safe original download, tap-to-hide chrome, Android hardware back button handling, and password-protected folders (`browser-password` cookie + `?pwd=`), while cleanly yielding to multi-select, active checkbox dblclick mode, and `/@s/` share routes.
- **Auto i18n (`en` / `zh`)**: matches OpenList / browser language (defaults to English for other locales), or pin via `lang: "en" | "zh"`.
- **Mobile-first ergonomics**: bottom tab bar (auto-hides on scroll down, resets on route change, detects Media library & clears the persistent music player bar), native modals as scrollable Bottom Sheets, **real swipe-down dismiss** on theme sheets, 48px touch targets, desktop `Ctrl K` hidden on phones, damped pull-to-refresh on touch devices, and **standalone PWA-only** edge swipe-back (never fights mobile Safari/Edge gestures).
- **Desktop & tablet productivity**: resizable persistent folder tree sidebar (`200–360px`, lightweight `/api/fs/dirs` with direct HTTP fallback for v4.2.9, auto-expands current path, removable favorites/recent entries with one-click clear, yields on `/@media`), a **unified bottom-right glass dock** on ≥769px viewports (merging Favorites, Appearance, and OpenList's native More toolbar), large-folder `content-visibility: auto` throttling (≥120 items), and keyboard shortcuts (`Ctrl/Cmd+K`, `Alt+←`, `Ctrl/Cmd+B`, `Ctrl/Cmd+,`, `Shift+?`, `R` on folders, layered `Esc`) isolated away from `/@manage`.

### 4. Tiered PWA Unlock

- **Works out of the box (no SW, no proxy changes)**: injects `viewport-fit=cover`, Apple PWA meta tags, live `<meta name="theme-color">` sync, and friendly localized install guidance (one-click Chromium prompt / iOS Safari steps / Safari prompt on iOS Chrome & Edge). Service Worker probing is opt-in (`swUrl: ""` by default) so standard deployments produce zero extra requests and a 100% clean console.
- **Full PWA (optional reverse-proxy kit)**: extract `public/optional-pwa/` (or `optional-pwa-kit.tar.gz` from Releases) into a dedicated read-only folder (e.g. `/opt/openlist/pwa-assets` — **never** `/opt/openlist/data` where `config.json` and `data.db` live), apply [deploy/nginx-pwa.conf](./deploy/nginx-pwa.conf) or [deploy/caddy-pwa.conf](./deploy/caddy-pwa.conf), and set `swUrl: "/sw.js"` (set `swUrl: "unregister"` later to cleanly remove registered SWs).
  - The templates keep OpenList's dynamic `/manifest.json` active by default so your custom site name, logo, accent color, and sub-path stay intact; uncomment the static `/manifest.json` override only after customizing `manifest.webmanifest`.
  - `sw.js` strictly bypasses `/api/*`, `/d/*`, `/p/*`, `/dav/*`, `/s3/*`, `/cdn-cgi/*`, all `Range` streaming requests, large editor/WASM bundles, and sensitive routes (`/@manage`, `/@login`, `/@init`, `/@s/`, `/%40s/`), keeping a single bounded cache and full sub-path (`base_path`) compatibility.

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
    swUrl: "",                     // opt-in: "/sw.js" (or "/pan/sw.js"), or "unregister" to roll back
    modules: {
      lightbox: true,              // native image lightbox (yields to multi-select, dblclick & shares)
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

Requires Node.js ≥ 22 (CI runs Node 24):

```bash
npm ci
npm run fetch:upstream       # Download genuine OpenList-Frontend Release dist
npm run test:unit            # Fast Node unit tests for core logic
npm run typecheck            # Strict TypeScript check
npm run build                # Output dist/openlist-pwa.min.{js,css}
npm run sync:docs            # Sync docs/demo/assets and config generator version/size
npm run dev:mock             # http://127.0.0.1:4173 (real upstream UI + Mock API)
npm run build:dist-overlay   # Build dist_dir overlay & assert 9 Go placeholders
npm run check:contract       # Size budget + placeholders + no-innerHTML + SW/icon rules
npm run test:e2e             # Playwright desktop + mobile E2E suite
npm run capture:screenshots  # Regenerate docs/screenshots/ showcase images
```

Proxy against a live OpenList instance: `DEV_PROXY_TARGET=http://localhost:5244 npm run dev:mock`.

---

## License

MIT — see [LICENSE](./LICENSE).
