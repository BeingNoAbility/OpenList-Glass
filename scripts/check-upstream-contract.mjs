#!/usr/bin/env node
/**
 * check-upstream-contract.mjs
 *
 * Post-build guard rails:
 *   1. bundle size budget (gzip) — warn at 35 KB, fail at 50 KB
 *   2. the nine Go placeholders are intact in dist/overlay-dist/index.html
 *   3. the dist_dir tarball exists and contains index.html + the theme bundle
 *   4. the theme bootstrap is present and viewport-fit=cover was applied
 *
 * Exit code 0 = all good, 1 = blocking failure.
 */
import { readFile, readdir, stat } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { gzipSync } from "node:zlib";
import path from "node:path";
import process from "node:process";

const ROOT = process.cwd();
const DIST = path.join(ROOT, "dist");
const OVERLAY = path.join(DIST, "overlay-dist");

const WARN_GZIP_BYTES = 40 * 1024;
const FAIL_GZIP_BYTES = 50 * 1024;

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

const failures = [];
const warnings = [];
const notes = [];

async function exists(p) {
  try {
    await stat(p);
    return true;
  } catch {
    return false;
  }
}

function gzipSize(buffer) {
  return gzipSync(buffer, { level: 9 }).length;
}

async function checkBundleSizes() {
  const jsPath = path.join(DIST, "openlist-pwa.min.js");
  const cssPath = path.join(DIST, "openlist-pwa.min.css");

  for (const p of [jsPath, cssPath]) {
    if (!(await exists(p))) {
      failures.push(`missing build artifact: ${path.relative(ROOT, p)} (run \`npm run build\`)`);
      return;
    }
  }

  const js = await readFile(jsPath);
  const css = await readFile(cssPath);
  const jsGzip = gzipSize(js);
  const cssGzip = gzipSize(css);
  const total = jsGzip + cssGzip;

  notes.push(
    `bundle: js ${(js.length / 1024).toFixed(1)} KB raw / ${(jsGzip / 1024).toFixed(1)} KB gzip, ` +
      `css ${(css.length / 1024).toFixed(1)} KB raw / ${(cssGzip / 1024).toFixed(1)} KB gzip, ` +
      `total ${(total / 1024).toFixed(1)} KB gzip`,
  );

  if (total > FAIL_GZIP_BYTES) {
    failures.push(
      `bundle budget exceeded: ${(total / 1024).toFixed(1)} KB gzip > ${FAIL_GZIP_BYTES / 1024} KB limit`,
    );
  } else if (total > WARN_GZIP_BYTES) {
    warnings.push(
      `bundle budget warning: ${(total / 1024).toFixed(1)} KB gzip > ${WARN_GZIP_BYTES / 1024} KB target`,
    );
  }

  // Guard the hard rules mechanically.
  const jsText = js.toString("utf8");
  if (/\.innerHTML\s*=/.test(jsText)) {
    failures.push("theme bundle assigns innerHTML — violates the no-DOM-overwrite rule");
  }
  if (/navigator\.serviceWorker\.register/.test(jsText) && !/HEAD/.test(jsText)) {
    failures.push("service worker is registered without a HEAD probe");
  }
}

async function checkOverlay() {
  const indexPath = path.join(OVERLAY, "index.html");
  if (!(await exists(indexPath))) {
    failures.push("dist/overlay-dist/index.html missing (run `npm run build:dist-overlay`)");
    return;
  }

  const html = await readFile(indexPath, "utf8");
  const missing = REQUIRED_PLACEHOLDERS.filter((token) => !html.includes(token));
  if (missing.length > 0) {
    failures.push(
      `overlay index.html lost ${missing.length} Go placeholder(s): ${missing.map((m) => JSON.stringify(m)).join(", ")}`,
    );
  } else {
    notes.push(`overlay: 9/9 Go placeholders intact`);
  }

  if (!html.includes("data-ol-pwa-bootstrap")) {
    failures.push("overlay index.html is missing the theme bootstrap block");
  } else {
    notes.push("overlay: theme bootstrap present");
  }

  if (!/viewport-fit\s*=\s*cover/i.test(html)) {
    failures.push("overlay index.html viewport meta lacks viewport-fit=cover");
  } else {
    notes.push("overlay: viewport-fit=cover applied");
  }

  for (const asset of ["static/openlist-pwa/openlist-pwa.min.js", "static/openlist-pwa/openlist-pwa.min.css"]) {
    if (!(await exists(path.join(OVERLAY, asset)))) {
      failures.push(`overlay is missing ${asset}`);
    }
  }
}

async function checkTarball() {
  const entries = (await readdir(DIST).catch(() => [])).filter(
    (name) => name.startsWith("openlist-pwa-dist-") && name.endsWith(".tar.gz"),
  );
  if (entries.length === 0) {
    failures.push("no dist/openlist-pwa-dist-*.tar.gz package found");
    return;
  }

  const tarball = path.join(DIST, entries.sort().at(-1));
  const listing = spawnSync("tar", ["-tzf", tarball], { encoding: "utf8" });
  if (listing.status !== 0) {
    failures.push(`tarball could not be read: ${entries.at(-1)}`);
    return;
  }

  const files = listing.stdout.split("\n").map((line) => line.replace(/^\.\//, ""));
  const hasIndex = files.some((f) => f === "index.html");
  const hasJs = files.some((f) => f === "static/openlist-pwa/openlist-pwa.min.js");
  const hasCss = files.some((f) => f === "static/openlist-pwa/openlist-pwa.min.css");

  if (!hasIndex) failures.push("tarball does not contain index.html");
  if (!hasJs) failures.push("tarball does not contain the theme JS bundle");
  if (!hasCss) failures.push("tarball does not contain the theme CSS bundle");

  if (hasIndex && hasJs && hasCss) {
    notes.push(`tarball: ${entries.at(-1)} (${files.length} entries, index.html + theme bundle present)`);
  }
}

async function checkOptionalAssets() {
  const checks = [
    ["public/optional-pwa/sw.js", "service worker"],
    ["public/optional-pwa/offline.html", "offline page"],
    ["public/optional-pwa/manifest.webmanifest", "manifest template"],
    ["public/optional-pwa/icons/icon.svg", "SVG PWA icon"],
    ["public/optional-pwa/icons/icon-192.png", "192px PWA icon"],
    ["public/optional-pwa/icons/icon-512.png", "512px PWA icon"],
    ["public/optional-pwa/icons/icon-maskable-192.png", "192px maskable PWA icon"],
    ["public/optional-pwa/icons/icon-maskable-512.png", "512px maskable PWA icon"],
    ["deploy/nginx-pwa.conf", "nginx snippet"],
    ["deploy/caddy-pwa.conf", "caddy snippet"],
  ];
  for (const [rel, label] of checks) {
    if (!(await exists(path.join(ROOT, rel)))) failures.push(`missing ${label}: ${rel}`);
  }

  const swPath = path.join(ROOT, "public/optional-pwa/sw.js");
  if (await exists(swPath)) {
    const sw = await readFile(swPath, "utf8");
    const mustBlock = ["/api/", "/d/", "/p/", "/dav/", "/s3/"];
    for (const prefix of mustBlock) {
      if (!sw.includes(`"${prefix}"`)) failures.push(`sw.js does not block ${prefix} from caching`);
    }
    if (!/headers\.has\("range"\)/i.test(sw)) failures.push("sw.js does not bypass Range requests");
    if (!/method\s*!==\s*"GET"/i.test(sw)) failures.push("sw.js does not bypass non-GET requests");
    if (/\.catch\(\(\)\s*=>\s*cached\s*\)/.test(sw)) {
      failures.push("sw.js static fallback may resolve to undefined when offline and uncached");
    }
  }

  // Verify release workflow never hardcodes a stale pinned npm version in release notes.
  const releaseWf = path.join(ROOT, ".github/workflows/release.yml");
  if (await exists(releaseWf)) {
    const wf = await readFile(releaseWf, "utf8");
    if (/openlist-glass@[0-9]+\.[0-9]+\.[0-9]+/.test(wf)) {
      failures.push(".github/workflows/release.yml hardcodes a static openlist-glass@x.y.z version");
    }
  }

  // Verify docs/demo/assets stays in sync with dist/.
  for (const file of ["openlist-pwa.min.js", "openlist-pwa.min.css"]) {
    const distFile = path.join(DIST, file);
    const demoFile = path.join(ROOT, "docs/demo/assets", file);
    if ((await exists(distFile)) && (await exists(demoFile))) {
      const a = await readFile(distFile);
      const b = await readFile(demoFile);
      if (!a.equals(b)) {
        failures.push(`docs/demo/assets/${file} is out of sync with dist/${file} (run \`npm run sync:docs\`)`);
      }
    }
  }
}

async function main() {
  await checkBundleSizes();
  await checkOverlay();
  await checkTarball();
  await checkOptionalAssets();

  for (const note of notes) console.log(`  ✓ ${note}`);
  for (const warning of warnings) console.warn(`  ! ${warning}`);
  for (const failure of failures) console.error(`  ✗ ${failure}`);

  if (failures.length > 0) {
    console.error(`\ncheck:contract FAILED (${failures.length} problem(s))`);
    process.exit(1);
  }
  console.log(`\ncheck:contract OK${warnings.length ? ` (${warnings.length} warning(s))` : ""}`);
}

main().catch((err) => {
  console.error("check:contract crashed:", err);
  process.exit(1);
});
