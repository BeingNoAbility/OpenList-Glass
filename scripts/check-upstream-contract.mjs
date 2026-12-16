#!/usr/bin/env node
/**
 * check-upstream-contract.mjs
 *
 * Post-build guard rails:
 *   1. bundle size budget (gzip-6 HTTP/CDN standard; also reports gzip-9) — warn > 48 KB, fail > 52 KB
 *   2. version synchronization across package.json, package-lock.json, src/main.ts, dist/, docs/, READMEs, deploy/
 *   3. the nine Go placeholders are intact in dist/overlay-dist/index.html
 *   4. the dist_dir tarball exists and contains index.html + the theme bundle
 *   5. the theme bootstrap is present, syntactically valid JS, and viewport-fit=cover was applied
 *   6. SW safety contracts, CI/release workflow invariants, and docs/demo/assets byte equality with dist/
 *
 * Exit code 0 = all good, 1 = blocking failure.
 */
import { readFile, readdir, stat } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { gzipSync } from "node:zlib";
import path from "node:path";
import process from "node:process";
import vm from "node:vm";

const ROOT = process.cwd();
const DIST = path.join(ROOT, "dist");
const OVERLAY = path.join(DIST, "overlay-dist");

const WARN_GZIP6_BYTES = 48 * 1024;
const FAIL_GZIP6_BYTES = 52 * 1024;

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

function gzipSize(buffer, level = 6) {
  return gzipSync(buffer, { level }).length;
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
  const jsGzip6 = gzipSize(js, 6);
  const cssGzip6 = gzipSize(css, 6);
  const total6 = jsGzip6 + cssGzip6;
  const total9 = gzipSize(js, 9) + gzipSize(css, 9);

  notes.push(
    `bundle: js ${(js.length / 1024).toFixed(1)} KB raw / ${(jsGzip6 / 1024).toFixed(1)} KB gzip-6, ` +
      `css ${(css.length / 1024).toFixed(1)} KB raw / ${(cssGzip6 / 1024).toFixed(1)} KB gzip-6, ` +
      `total ${(total6 / 1024).toFixed(1)} KB gzip-6 (${(total9 / 1024).toFixed(1)} KB gzip-9)`,
  );

  if (total6 > FAIL_GZIP6_BYTES) {
    failures.push(
      `bundle budget exceeded: ${(total6 / 1024).toFixed(1)} KB (${total6} B) gzip-6 > ${FAIL_GZIP6_BYTES / 1024} KB (${FAIL_GZIP6_BYTES} B) limit`,
    );
  } else if (total6 > WARN_GZIP6_BYTES) {
    warnings.push(
      `bundle budget warning: ${(total6 / 1024).toFixed(1)} KB (${total6} B) gzip-6 > ${WARN_GZIP6_BYTES / 1024} KB (${WARN_GZIP6_BYTES} B) target`,
    );
  }

  // Guard the hard rules mechanically.
  const jsText = js.toString("utf8");
  try {
    new vm.Script(jsText, { filename: "openlist-pwa.min.js" });
  } catch (err) {
    failures.push(`theme JS bundle has a syntax error: ${err.message}`);
  }
  if (/\.innerHTML\s*=/.test(jsText)) {
    failures.push("theme bundle assigns innerHTML — violates the no-DOM-overwrite rule");
  }
  if (/navigator\.serviceWorker\.register/.test(jsText) && !/HEAD/.test(jsText)) {
    failures.push("service worker is registered without a HEAD probe");
  }

  const cssText = css.toString("utf8");
  if (/:(?:is|where)\(\s*[>+~]/.test(cssText)) {
    failures.push("CSS bundle contains invalid relative selector leading combinator inside :is() or :where()");
  }
  for (let idx = cssText.indexOf("calc("); idx !== -1; idx = cssText.indexOf("calc(", idx + 5)) {
    let depth = 0;
    let end = idx;
    for (; end < cssText.length; end++) {
      if (cssText[end] === "(") depth++;
      else if (cssText[end] === ")") {
        depth--;
        if (depth === 0) break;
      }
    }
    const expr = cssText.slice(idx, end + 1);
    if (/[0-9a-zA-Z%)][+]|[+][0-9a-zA-Z.(]/.test(expr)) {
      failures.push(`CSS bundle contains invalid W3C calc() '+' without whitespace: ${expr}`);
      break;
    }
  }
}

async function checkVersionSync() {
  const pkg = JSON.parse(await readFile(path.join(ROOT, "package.json"), "utf8"));
  const version = pkg.version;

  const mainTs = await readFile(path.join(ROOT, "src/main.ts"), "utf8");
  const mainMatch = /export const version = "([^"]+)";/.exec(mainTs);
  if (!mainMatch || mainMatch[1] !== version) {
    failures.push(`src/main.ts version (${mainMatch?.[1] ?? "missing"}) does not match package.json (${version})`);
  }

  const lock = JSON.parse(await readFile(path.join(ROOT, "package-lock.json"), "utf8"));
  if (lock.version !== version || lock.packages?.[""]?.version !== version) {
    failures.push(`package-lock.json version (${lock.version}) does not match package.json (${version})`);
  }

  const docsIndex = await readFile(path.join(ROOT, "docs/index.html"), "utf8");
  const pinMatch = /var VERSION_PIN = "([^"]+)";/.exec(docsIndex);
  if (!pinMatch || pinMatch[1] !== version) {
    failures.push(`docs/index.html VERSION_PIN (${pinMatch?.[1] ?? "missing"}) does not match package.json (${version})`);
  }

  for (const rel of ["README.md", "README_en.md", "docs/demo/index.html"]) {
    const content = await readFile(path.join(ROOT, rel), "utf8");
    if (!content.includes(`openlist-glass@${version}`)) {
      failures.push(`${rel} does not reference openlist-glass@${version} (run \`npm run sync:docs\`)`);
    }
  }

  const nginx = await readFile(path.join(ROOT, "deploy/nginx-pwa.conf"), "utf8");
  if (!nginx.includes(`?v=${version}`)) {
    failures.push(`deploy/nginx-pwa.conf does not reference ?v=${version} (run \`npm run sync:docs\`)`);
  }

  const jsPath = path.join(DIST, "openlist-pwa.min.js");
  if (await exists(jsPath)) {
    const jsText = await readFile(jsPath, "utf8");
    if (!jsText.includes(`"${version}"`)) {
      failures.push(`dist/openlist-pwa.min.js does not embed version "${version}" (run \`npm run build\`)`);
    }
  }

  notes.push(`version: v${version} synchronized across source, lockfile, bundle, docs, and deploy templates`);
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

  const bootstrapMatch = /<script\s+data-ol-pwa-bootstrap="true">([\s\S]*?)<\/script>/.exec(html);
  if (!bootstrapMatch) {
    failures.push("overlay index.html is missing the theme bootstrap block");
  } else {
    try {
      new vm.Script(bootstrapMatch[1], { filename: "overlay-bootstrap.js" });
      notes.push("overlay: theme bootstrap present & syntactically valid");
    } catch (err) {
      failures.push(`overlay index.html bootstrap script has a JS syntax error: ${err.message}`);
    }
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

  const withMtime = await Promise.all(
    entries.map(async (name) => ({ name, mtimeMs: (await stat(path.join(DIST, name))).mtimeMs })),
  );
  withMtime.sort((a, b) => a.mtimeMs - b.mtimeMs || a.name.localeCompare(b.name, undefined, { numeric: true }));
  const latestName = withMtime.at(-1).name;
  const tarball = path.join(DIST, latestName);
  const listing = spawnSync("tar", ["-tzf", tarball], { encoding: "utf8" });
  if (listing.status !== 0) {
    failures.push(`tarball could not be read: ${latestName}`);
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
    notes.push(`tarball: ${latestName} (${files.length} entries, index.html + theme bundle present)`);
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
    if (!/headers\.has\("authorization"\)/i.test(sw)) failures.push("sw.js does not bypass Authorization requests");
    if (!/no-store\|private/.test(sw)) failures.push("sw.js does not exclude Cache-Control: no-store/private responses");
    if (!/method\s*!==\s*"GET"/i.test(sw)) failures.push("sw.js does not bypass non-GET requests");
    if (/\.catch\(\(\)\s*=>\s*cached\s*\)/.test(sw)) {
      failures.push("sw.js static fallback may resolve to undefined when offline and uncached");
    }
    if (!/!res\.redirected|!response\.redirected/.test(sw)) {
      failures.push("sw.js does not guard against caching redirected responses");
    }
    if (!/event\.waitUntil\(networkPromise/.test(sw)) {
      failures.push("sw.js stale-while-revalidate lacks event.waitUntil(networkPromise)");
    }
  }

  // Verify release workflow invariants.
  const releaseWf = path.join(ROOT, ".github/workflows/release.yml");
  if (await exists(releaseWf)) {
    const wf = await readFile(releaseWf, "utf8");
    if (/openlist-glass@[0-9]+\.[0-9]+\.[0-9]+/.test(wf)) {
      failures.push(".github/workflows/release.yml hardcodes a static openlist-glass@x.y.z version");
    }
    if (
      /github\.event_name\s*!=\s*'workflow_call'/.test(wf) ||
      /if:\s*needs\.build\.outputs\.release_tag\s*!=\s*''\s*\|\|\s*inputs\.publish_npm\b/.test(wf)
    ) {
      failures.push(".github/workflows/release.yml short-circuits publish_npm: false on workflow_call");
    }
  }

  // Verify docs/demo/assets stays in sync with dist/.
  for (const file of ["openlist-pwa.min.js", "openlist-pwa.min.css"]) {
    const distFile = path.join(DIST, file);
    const demoFile = path.join(ROOT, "docs/demo/assets", file);
    if (!(await exists(demoFile))) {
      failures.push(`missing demo asset: docs/demo/assets/${file} (run \`npm run sync:docs\`)`);
    } else if (await exists(distFile)) {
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
  await checkVersionSync();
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
