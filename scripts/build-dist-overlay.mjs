#!/usr/bin/env node
/**
 * build-dist-overlay.mjs
 *
 * Produces the second delivery shape: a drop-in replacement for OpenList's
 * `dist_dir`. It copies the genuine upstream dist, adds the theme bundle under
 * `static/openlist-pwa/`, and injects a thin bootstrap into index.html that:
 *
 *   - resolves `window.OPENLIST_CONFIG.base_path || ""` at runtime (never
 *     upstream `cdn`, which does not host `static/openlist-pwa/*`), so
 *     sub-path deployments and external upstream CDNs both keep working;
 *   - skips duplicate injection if the operator still has an old customize_head
 *     theme tag in place;
 *   - is placed BEFORE `</head>` but OUTSIDE the `<!-- customize head -->`
 *     comment, which means Go's `ManageHtml` generation (which replaces the
 *     placeholders in RawIndexHtml before injecting customize_head) picks it up
 *     for /@manage too — without ever fighting the operator's own custom head;
 *   - adds `viewport-fit=cover` for safe-area handling.
 *
 * It then hard-asserts the nine literals that OpenList's `UpdateIndex()` needs
 * and packages the result as dist/openlist-pwa-dist-<tag>.tar.gz.
 */
import { copyFile, mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import path from "node:path";
import process from "node:process";

const ROOT = process.cwd();
const UPSTREAM = path.join(ROOT, ".upstream-cache", "dist");
const DIST = path.join(ROOT, "dist");
const OVERLAY = path.join(DIST, "overlay-dist");
const THEME_SUBDIR = "static/openlist-pwa";

const JS_NAME = "openlist-pwa.min.js";
const CSS_NAME = "openlist-pwa.min.css";

/** The nine literals OpenList's Go backend substitutes in index.html. */
const REQUIRED_PLACEHOLDERS = [
  "cdn: undefined",
  "base_path: undefined",
  'href="/manifest.json"',
  "https://res.oplist.org/logo/logo.svg",
  "https://res.oplist.org/logo/logo.png",
  "Loading...",
  "main_color: undefined",
  "<!-- customize head -->",
  "<!-- customize body -->",
];

const THEME_MARKER = "data-ol-pwa-bootstrap";

function log(...args) {
  console.log("[build-dist-overlay]", ...args);
}

async function exists(p) {
  try {
    await stat(p);
    return true;
  } catch {
    return false;
  }
}

async function readUpstreamTag() {
  try {
    const raw = await readFile(path.join(ROOT, ".upstream-cache", "version.json"), "utf8");
    return JSON.parse(raw).tag || "unknown";
  } catch {
    try {
      return (await readFile(path.join(UPSTREAM, "VERSION"), "utf8")).trim() || "unknown";
    } catch {
      return "unknown";
    }
  }
}

/**
 * Parse-time bootstrap: sets dark theme attributes & color-scheme before first paint
 * (zero dark-mode flash), respects `ol_pwa_hope_synced` so `system` mode keeps tracking
 * OS changes across reloads, inserts the same-origin stylesheet and script with a version
 * cache-buster, and skips duplicates if customize_head already loaded the bundle.
 */
function buildBootstrap(upstreamTag, themeVersion) {
  const qs = themeVersion ? `?v=${encodeURIComponent(themeVersion)}` : "";
  return `<!-- openlist-pwa bootstrap (${THEME_MARKER}) upstream=${upstreamTag} theme=${themeVersion} -->
    <script ${THEME_MARKER}="true">
      (function () {
        var onBp = function (ev) {
          if (!window.__OPENLIST_PWA_LOADED__) {
            ev.preventDefault();
            window.__OL_PWA_DEFERRED_PROMPT__ = ev;
          }
        };
        window.addEventListener("beforeinstallprompt", onBp, { once: true });
        window.__OL_PWA_CLEAR_BP__ = function () { window.removeEventListener("beforeinstallprompt", onBp); };
        try {
          var p = JSON.parse(localStorage.getItem("ol_pwa_prefs_v1") || "{}");
          var hasStored = p.colorMode === "light" || p.colorMode === "dark" || p.colorMode === "system";
          var leg = localStorage.getItem("hope-ui-color-mode");
          if (leg && leg === localStorage.getItem("ol_pwa_hope_synced")) leg = "";
          var m = hasStored ? p.colorMode : (leg || "system");
          var d = m === "dark" || (m === "system" && window.matchMedia && window.matchMedia("(prefers-color-scheme:dark)").matches);
          var v = d ? "dark" : "light";
          var r = document.documentElement;
          r.dataset.olTheme = v;
          r.style.colorScheme = v;
          r.classList.toggle("hope-ui-dark", d);
          r.classList.toggle("hope-ui-light", !d);
          localStorage.setItem("hope-ui-color-mode", v);
          if (m === "system") localStorage.setItem("ol_pwa_hope_synced", v);
          else localStorage.removeItem("ol_pwa_hope_synced");
        } catch (e) {}
        var cfg = window.OPENLIST_CONFIG || {};
        var base = String(cfg.base_path || "").trim().replace(/\\/+/g, "/");
        if (base === "/") base = "";
        if (base && base.charAt(0) !== "/") base = "/" + base;
        if (base && base.slice(-1) !== "/") base += "/";
        var assetBase = (base || "/") + "${THEME_SUBDIR}/";
        if (!document.querySelector('link[href*="${CSS_NAME}"]')) {
          var link = document.createElement("link");
          link.rel = "stylesheet";
          link.href = assetBase + "${CSS_NAME}${qs}";
          link.setAttribute("data-ol-pwa-style", "true");
          document.head.appendChild(link);
        }
        if (!window.__OPENLIST_PWA_LOADED__ && !document.querySelector('script[src*="${JS_NAME}"]')) {
          var script = document.createElement("script");
          script.src = assetBase + "${JS_NAME}${qs}";
          script.async = false;
          script.setAttribute("data-ol-pwa-script", "true");
          document.head.appendChild(script);
        }
      })();
    </script>
    <!-- /openlist-pwa bootstrap -->`;
}

function assertPlaceholders(html, source) {
  const missing = REQUIRED_PLACEHOLDERS.filter((token) => !html.includes(token));
  if (missing.length > 0) {
    console.error(`[build-dist-overlay] FATAL: ${source} is missing ${missing.length} required placeholder(s):`);
    for (const token of missing) console.error(`  - ${JSON.stringify(token)}`);
    console.error(
      "\nThe OpenList Go backend substitutes these literals in server/static/static.go.\n" +
        "If upstream renamed one, update REQUIRED_PLACEHOLDERS and the injection strategy\n" +
        "before shipping — otherwise the backend will silently stop serving a working page.",
    );
    process.exit(1);
  }
}

function injectIntoHead(html, themeVersion) {
  if (html.includes(THEME_MARKER)) {
    log("index.html already carries the bootstrap — skipping injection");
    return html;
  }
  const closeHead = html.lastIndexOf("</head>");
  if (closeHead === -1) {
    console.error("[build-dist-overlay] FATAL: index.html has no </head>");
    process.exit(1);
  }
  const bootstrap = buildBootstrap(CURRENT_TAG, themeVersion);
  return `${html.slice(0, closeHead)}    ${bootstrap}\n  ${html.slice(closeHead)}`;
}

function addViewportFit(html) {
  return html.replace(/<meta\s+name="viewport"\s+content="([^"]*)"/i, (match, content) => {
    if (/viewport-fit\s*=\s*cover/i.test(content)) return match;
    const next = `${content.replace(/\s*,\s*$/, "")}, viewport-fit=cover`;
    return `<meta name="viewport" content="${next}"`;
  });
}

async function copyDir(from, to) {
  await mkdir(to, { recursive: true });
  const entries = await readdir(from, { withFileTypes: true });
  for (const entry of entries) {
    const src = path.join(from, entry.name);
    const dest = path.join(to, entry.name);
    if (entry.isDirectory()) await copyDir(src, dest);
    else if (entry.isFile()) await copyFile(src, dest);
  }
}

async function dirSize(dir) {
  let total = 0;
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) total += await dirSize(full);
    else total += (await stat(full)).size;
  }
  return total;
}

let CURRENT_TAG = "unknown";

async function main() {
  if (!(await exists(path.join(UPSTREAM, "index.html")))) {
    console.error("[build-dist-overlay] upstream dist missing. Run `npm run fetch:upstream` first.");
    process.exit(1);
  }
  if (!(await exists(path.join(DIST, JS_NAME))) || !(await exists(path.join(DIST, CSS_NAME)))) {
    console.error("[build-dist-overlay] theme bundle missing. Run `npm run build` first.");
    process.exit(1);
  }

  CURRENT_TAG = await readUpstreamTag();
  const pkg = JSON.parse(await readFile(path.join(ROOT, "package.json"), "utf8"));
  const themeVersion = pkg.version || "0.0.0";
  log(`upstream tag: ${CURRENT_TAG}, theme version: ${themeVersion}`);

  await rm(OVERLAY, { recursive: true, force: true });
  await copyDir(UPSTREAM, OVERLAY);
  log("copied upstream dist → dist/overlay-dist");

  const themeDir = path.join(OVERLAY, THEME_SUBDIR);
  await mkdir(themeDir, { recursive: true });
  await copyFile(path.join(DIST, JS_NAME), path.join(themeDir, JS_NAME));
  await copyFile(path.join(DIST, CSS_NAME), path.join(themeDir, CSS_NAME));
  log(`copied theme bundle → ${THEME_SUBDIR}/`);

  const indexPath = path.join(OVERLAY, "index.html");
  const original = await readFile(indexPath, "utf8");

  // 1. Validate the untouched upstream file first (clearer failure signal).
  assertPlaceholders(original, "upstream index.html");

  // 2. Inject.
  let html = addViewportFit(original);
  html = injectIntoHead(html, themeVersion);

  // 3. Validate the result still carries all nine literals.
  assertPlaceholders(html, "dist/overlay-dist/index.html");

  if (!html.includes(`viewport-fit=cover`)) {
    console.error("[build-dist-overlay] FATAL: viewport-fit=cover was not applied");
    process.exit(1);
  }

  await writeFile(indexPath, html, "utf8");
  log("index.html patched (bootstrap + viewport-fit=cover), 9/9 placeholders intact");

  const tarball = path.join(DIST, `openlist-pwa-dist-${CURRENT_TAG}.tar.gz`);
  await rm(tarball, { force: true });
  const tar = spawnSync("tar", ["-czf", tarball, "-C", OVERLAY, "."], { stdio: "inherit" });
  if (tar.status !== 0) {
    console.error("[build-dist-overlay] FATAL: tar failed");
    process.exit(1);
  }

  const size = await dirSize(OVERLAY);
  log(`overlay size: ${(size / 1024 / 1024).toFixed(2)} MB`);
  log(`package: ${path.relative(ROOT, tarball)}`);
  console.log(
    JSON.stringify(
      {
        tag: CURRENT_TAG,
        overlay: path.relative(ROOT, OVERLAY),
        tarball: path.relative(ROOT, tarball),
        placeholders: REQUIRED_PLACEHOLDERS.length,
        bytes: size,
      },
      null,
      2,
    ),
  );
}

main().catch((err) => {
  console.error("[build-dist-overlay] FAILED:", err);
  process.exit(1);
});
