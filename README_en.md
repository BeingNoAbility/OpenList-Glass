# OpenList-Glass

> Make your [OpenList](https://github.com/OpenListTeam/OpenList) feel right at home on every phone, tablet, and desktop.
> Paste **2 lines of HTML** in OpenList Admin — no backend changes required. Automatically matches **Apple, Android, or Windows** native styling to each visitor's device, with a fast photo Lightbox, thumb-friendly mobile navigation, a resizable desktop folder tree, and home-screen / desktop app install support.

<p align="center">
  <b>~48 KB gzip</b> · OpenList ≥ 4.2.9 · No Backend Changes · 2-Line Setup · Instant Clean Uninstall · MIT
</p>

<p align="center">
  <a href="https://beingnoability.github.io/OpenList-Glass/demo/">Live Demo</a> · <a href="https://beingnoability.github.io/OpenList-Glass/">Visual Config Generator</a> · <a href="#support--sponsor">Sponsor</a> · English · <a href="./README.md">简体中文</a>
</p>

| Desktop · Apple Style (Light) | Desktop · Windows Style (Dark + Appearance Panel) |
| :---: | :---: |
| ![Desktop Apple HIG Light](./docs/screenshots/desktop-apple-light.png) | ![Desktop Fluent 2 Dark](./docs/screenshots/desktop-fluent-dark.png) |

| Mobile · Apple Style (Dark · Floating Glass Dock) | Mobile · Android Style (Light · Soft Rounded Cards) |
| :---: | :---: |
| <img src="./docs/screenshots/mobile-apple-dark.png" width="280" alt="Mobile Apple HIG Dark" /> | <img src="./docs/screenshots/mobile-material-light.png" width="280" alt="Mobile Material 3 Light" /> |

---

## Quick Start in 2 Lines

Works with **OpenList ≥ 4.2.9** (4.2.10 or newer recommended).

Open OpenList Admin → **Settings → Global → Custom head**, paste these two lines, and save (keeping a pinned version like `@1.2.0` is recommended for everyday stability):

```html
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/openlist-glass@1.2.0/dist/openlist-pwa.min.css">
<script defer src="https://cdn.jsdelivr.net/npm/openlist-glass@1.2.0/dist/openlist-pwa.min.js"></script>
```

<details>
<summary>(Recommended optional) Prevent night-mode white flash on load & catch install prompts early (paste above the 2 lines)</summary>

```html
<script>(function(){var b=function(e){if(!window.__OPENLIST_PWA_LOADED__){e.preventDefault();window.__OL_PWA_DEFERRED_PROMPT__=e}};addEventListener("beforeinstallprompt",b,{once:true});window.__OL_PWA_CLEAR_BP__=function(){removeEventListener("beforeinstallprompt",b)};try{var p=JSON.parse(localStorage.getItem("ol_pwa_prefs_v1")||"{}"),h=p.colorMode==="light"||p.colorMode==="dark"||p.colorMode==="system",l=localStorage.getItem("hope-ui-color-mode");if(l&&l===localStorage.getItem("ol_pwa_hope_synced"))l="";var m=h?p.colorMode:(l||"system"),d=m==="dark"||(m==="system"&&matchMedia("(prefers-color-scheme:dark)").matches),v=d?"dark":"light",r=document.documentElement;r.dataset.olTheme=v;r.style.colorScheme=v;r.classList.toggle("hope-ui-dark",d);r.classList.toggle("hope-ui-light",!d);localStorage.setItem("hope-ui-color-mode",v);if(m==="system")localStorage.setItem("ol_pwa_hope_synced",v);else localStorage.removeItem("ol_pwa_hope_synced")}catch(e){}})()</script>
```
</details>

Refresh your OpenList page and you're all set:
- **Zero reconfiguration**: automatically picks up your existing site title, logo, theme color, and light/dark mode;
- **Visitor-friendly controls**: tap **Style** on the mobile bottom bar (or the palette button in the bottom-right dock on desktop/tablet) anytime to switch skins, backdrops, or list spacing;
- **100% reversible**: leaves your OpenList server and database completely untouched — delete the snippet and refresh anytime to go right back to stock.

> **Tip for home NAS / LAN / offline networks**: download `openlist-pwa.min.css` and `openlist-pwa.min.js` from [Releases](https://github.com/BeingNoAbility/OpenList-Glass/releases), host them locally on your reverse proxy (see [deploy/nginx-pwa.conf](./deploy/nginx-pwa.conf)), and select **Self-hosted** in the [Visual Config Generator](https://beingnoability.github.io/OpenList-Glass/#generator) so your site never depends on public CDNs.
> Using **Cloudflare Rocket Loader**? Add `data-cfasync="false"` to the `<script>` tag.

---

## What Changes for You & Your Visitors?

### 1. Three Native Device Styles, Chosen Automatically

Visitors automatically see a design language that matches the device in their hands — and can switch anytime:

| Style | Matched Devices | Look & Feel |
| :--- | :--- | :--- |
| **Apple HIG** | iPhone / iPad / Mac | Translucent frosted glass cards, clean large-title breadcrumbs, and a floating capsule dock on mobile |
| **Material 3** | Android / ChromeOS | Soft color-tinted surfaces derived from your accent color, rounded cards, pill search bar, and floating action button |
| **Fluent 2** | Windows / Linux PCs | Crisp Windows 11 Explorer-style list headers, subtle translucent top bar, and clean left accent highlights |

Includes **4 built-in ambient backgrounds** (*Aurora*, *Soft Mesh*, *Warm Paper*, and *Minimal Clean*), plus support for your own custom wallpaper image, adjustable dimness, and blur strength.

### 2. Smooth, Instant Photo Lightbox

- Tap any image in List, Grid, or Image view to open a full-screen gallery right where you are — no extra page loads;
- Loads photos on demand so folders with hundreds of high-res pictures stay snappy;
- **On phones**: pinch to zoom, double-tap to zoom, swipe down to close, or press the Android back button;
- **On desktops**: mouse-wheel zoom, drag to pan, press `R` to rotate, or download the original photo in one click;
- Works seamlessly inside password-protected folders, and steps out of the way automatically during batch file selection or on public share links.

### 3. Thumb-Friendly on Phones, Productive on Big Screens

- **On phones**: keeps *Back*, *Search*, *Favorites & Recent*, and *Style* right under your thumb in a floating bottom bar that tucks away as you scroll and clears the bottom audio player; dialogs open as smooth bottom drawers you can swipe down to close, paired with pull-to-refresh and edge swipe-back when installed to your home screen.
- **On desktops & tablets**: adds a **resizable docked left folder tree (≥ 1120 px)** and a **slide-over drawer sidebar on tablets (769–1119 px, toggled via button or `Ctrl/Cmd + B`)** with Favorites and Recent folders, merges floating tools into a single tidy bottom-right dock, keeps huge folders scrolling smoothly, and adds handy keyboard shortcuts (press `Shift + ?` anytime to see the shortcut cheat sheet).
- **Automatic English & Chinese UI**: follows OpenList or browser language out of the box, or locks to your preferred language.

### 4. Install as an App on Phone or Desktop

- **Out of the box**: gives visitors clear, step-by-step guidance to install your OpenList onto their desktop or phone home screen, with seamless status-bar color matching in light and dark modes.
- **Optional offline shell (for Nginx / Caddy users)**: extract `optional-pwa-kit.tar.gz` from Releases into a separate read-only folder (such as `/opt/openlist/pwa-assets` — **never** inside OpenList's `data` folder where `config.json` and `data.db` live), apply [deploy/nginx-pwa.conf](./deploy/nginx-pwa.conf) or [deploy/caddy-pwa.conf](./deploy/caddy-pwa.conf), and set `swUrl: "/sw.js"` for faster repeat launches, one-click update activation, and a friendly offline screen. Want to retire it later? Click **1-Click Rollback (`unregister`)** in the [Config Generator](https://beingnoability.github.io/OpenList-Glass/#generator) and return HTTP `410` for `/sw.js` on your proxy so old Service Workers unregister cleanly.

---

## Choosing Between the Two Install Options

| | **Option A: Paste 2 Lines in Custom Head (Recommended)** | **Option B: Local `dist_dir` Package** |
| :--- | :--- | :--- |
| Setup | Paste 2 lines in Admin → Custom head | Extract release archive & point OpenList `dist_dir` to it |
| When upgrading OpenList | **Zero maintenance** — keeps working automatically | Update the archive whenever you upgrade OpenList |
| `/@manage` admin pages | Kept stock | Light color & rounded-corner polish |
| How to uninstall | Delete the snippet in Admin and refresh | Set `"dist_dir": ""` in `config.json` and restart OpenList |

- **Option A** (paired with self-hosting the 2 files on your own proxy if on a home NAS) is the easiest, zero-maintenance choice for almost everyone.
- If you prefer **Option B**, download `openlist-pwa-dist-<version>.tar.gz` matching your OpenList version from [Releases](https://github.com/BeingNoAbility/OpenList-Glass/releases), extract it, and set `dist_dir` in OpenList's `config.json` to that directory (for Docker, mount it read-only such as `/opt/openlist/dist:ro`, and keep `"cdn": ""` for standard local hosting).

---

## Customizing Defaults (Optional)

**Prefer clicking over editing code?** Open the **[Visual Config Generator](https://beingnoability.github.io/OpenList-Glass/#generator)**, pick your default style, wallpaper, glass blur, and feature toggles, and copy the ready-to-paste snippet in one click.

If you'd rather configure by hand, add this block **above** the theme `<script>` tag (every setting is optional — include only what you want to change):

```html
<script>
  window.OPENLIST_PWA_CONFIG = {
    platform: "auto",              // Default style: "auto" (match device) | "apple" | "material" | "fluent"
    backdrop: "aurora",            // Default backdrop: "aurora" | "mesh" | "paper" | "clean"
    backdropMotion: false,         // true = gentle ambient background glow drift
    glassStrength: "normal",       // Frosted glass blur: "normal" | "subtle" (battery saver) | "strong" | "off"
    density: "comfortable",        // File row spacing: "comfortable" | "compact" (fit more rows)
    lang: "auto",                  // Theme UI language: "auto" | "zh" | "en"
    accentColor: "",               // Custom accent hex (e.g. "#0a84ff"); leave empty to match OpenList's color
    wallpaperUrl: "",              // Optional custom background wallpaper image URL
    wallpaperOpacity: 0.55,        // Wallpaper dimness (0.05 ~ 0.9; lower = clearer wallpaper)
    hideFooter: false,             // true = hide the bottom page footer
    enableSwipeBack: true,         // Edge swipe-back when installed as a home-screen app
    enablePullToRefresh: true,     // Pull down to refresh folder contents on touch screens
    desktopSidebarDefaultOpen: true, // Start with the desktop folder sidebar expanded
    allowUserCustomization: true,  // false = lock your chosen look & hide visitor style controls
    swUrl: "",                     // Optional offline helper (needs proxy): "/sw.js", "/pan/sw.js", or "unregister"
    modules: {
      lightbox: true,              // Full-screen photo Lightbox
      bottomNav: true,             // Mobile floating bottom bar
      appearanceDrawer: true,      // Style & appearance drawer
      desktopSidebar: true,        // Desktop folder tree sidebar
      gestures: true,              // Mobile touch gestures
      shortcuts: true,             // Desktop keyboard shortcuts
      pwa: true,                   // App install helper & status-bar color sync
      mediaCompat: true,           // Media view & bottom audio player spacing
    },
  };
</script>
```

---

## Frequently Asked Questions

- **My OpenList runs under a sub-folder like `https://example.com/pan`. Do I need extra settings?**
  No — the same 2 lines detect your sub-folder automatically. Only if you enable the optional offline Service Worker (`swUrl`), set it to `"/pan/sw.js"` so it stays neatly scoped to `/pan/` without touching other apps on your domain.

- **If multiple people log into different accounts on a shared computer, will their Favorites mix together?**
  No. Favorites are isolated per stable account identity and sub-path — they persist cleanly across session token renewals and re-logins for the same user without ever leaking to guests or other accounts, while Recent folders are automatically cleared on logout or account switch to protect privacy. Visitors can also reset visual settings anytime via **Reset to defaults** at the bottom of the Appearance panel.

- **Does everything work over home LAN `http://192.168.x.x:5244`?**
  Yes — all three styles, the photo Lightbox, desktop folder tree, and mobile bottom bar work normally over local HTTP. Only the browser's "Install App" prompt requires a trusted HTTPS domain (a standard browser requirement). For offline/LAN setups, self-hosting the two `.css` / `.js` files locally makes loading instant even without internet access.

- **How can I make it lighter on older phones or low-power laptops?**
  Visitors can switch **Ambient backdrop** to **Clean** in the Appearance panel (or enable OS Reduced Motion), and site admins can set `glassStrength: "subtle"` or `"off"` (ambient motion `backdropMotion` is already `false` by default) for maximum battery life and smoothness.

- **What browsers are supported?**
  Full visual polish targets **Chrome / Edge ≥ 111, Safari / iOS ≥ 16.4, and Firefox ≥ 113**, with progressive fallbacks for older browsers (solid surface fallbacks without `color-mix()`, `vh` fallback before `dvh`, and hidden collapsed sidebars when `inert` is unavailable).

---

<details>
<summary><b>Contributing &amp; Local Build (For Developers)</b></summary>

Requires Node.js ≥ 22 (CI uses Node 24).

```bash
npm ci
npm run fetch:upstream       # Download upstream OpenList-Frontend Release assets for local testing
npm run dev:mock             # Start local preview at http://127.0.0.1:4173 with mock drive data
npm run build                # Build dist/openlist-pwa.min.{js,css}
npm run sync:docs            # Sync docs, live demo assets, and config generator version
npm run build:dist-overlay   # Build the dist_dir local overlay archive
npm run test:unit            # Run unit tests
npm run typecheck            # TypeScript check
npm run check:contract       # Bundle budget & upstream compatibility checks
npm run test:e2e             # Run desktop + mobile Chromium automated tests
npm run test:e2e:webkit      # Run iOS Safari (WebKit) compatibility tests
```

To test against a live local OpenList server: `DEV_PROXY_TARGET=http://localhost:5244 npm run dev:mock`.

</details>

## Support & Sponsor

If **OpenList-Glass** makes your OpenList feel better every day, consider starring the repo or buying the author a coffee to support ongoing maintenance and upstream updates:

- **Ko-fi**: [https://ko-fi.com/beingnoability](https://ko-fi.com/beingnoability)
- **Afdian (爱发电)**: [https://afdian.com/a/BeingNoAbility](https://afdian.com/a/BeingNoAbility)

## License

MIT — see [LICENSE](./LICENSE).
