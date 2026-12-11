#!/usr/bin/env node
/**
 * sync-docs.mjs
 *
 * Keeps docs/index.html, docs/demo/assets/, docs/demo/index.html, README.md,
 * README_en.md, and deploy/nginx-pwa.conf synchronized with package.json and dist/.
 */
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { gzipSync } from "node:zlib";
import path from "node:path";
import process from "node:process";

const ROOT = process.cwd();
const DIST = path.join(ROOT, "dist");
const DEMO_ASSETS = path.join(ROOT, "docs", "demo", "assets");
const DOCS_INDEX = path.join(ROOT, "docs", "index.html");
const DEMO_INDEX = path.join(ROOT, "docs", "demo", "index.html");
const README_ZH = path.join(ROOT, "README.md");
const README_EN = path.join(ROOT, "README_en.md");
const NGINX_CONF = path.join(ROOT, "deploy", "nginx-pwa.conf");

async function patchFile(filePath, transform) {
  const before = await readFile(filePath, "utf8");
  const after = transform(before);
  if (after !== before) await writeFile(filePath, after, "utf8");
}

async function main() {
  const pkg = JSON.parse(await readFile(path.join(ROOT, "package.json"), "utf8"));
  const version = pkg.version;

  const jsBuf = await readFile(path.join(DIST, "openlist-pwa.min.js"));
  const cssBuf = await readFile(path.join(DIST, "openlist-pwa.min.css"));
  const totalGzipKb = Math.round((gzipSync(jsBuf, { level: 9 }).length + gzipSync(cssBuf, { level: 9 }).length) / 1024);

  // 1. Copy latest theme bundles into docs/demo/assets/
  await mkdir(DEMO_ASSETS, { recursive: true });
  await copyFile(path.join(DIST, "openlist-pwa.min.css"), path.join(DEMO_ASSETS, "openlist-pwa.min.css"));
  await copyFile(path.join(DIST, "openlist-pwa.min.js"), path.join(DEMO_ASSETS, "openlist-pwa.min.js"));

  // 2. Patch VERSION_PIN and gzip size stat inside docs/index.html
  await patchFile(DOCS_INDEX, (html) =>
    html
      .replace(/var VERSION_PIN = "[^"]+";/, `var VERSION_PIN = "${version}";`)
      .replace(/固定版本 v[0-9]+\.[0-9]+\.[0-9]+（推荐，更稳妥）/g, `固定版本 v${version}（推荐，更稳妥）`)
      .replace(/~[0-9]+ KB gzip/g, `~${totalGzipKb} KB gzip`)
      .replace(/(<div class="stat"><b>)~[0-9]+ KB(<\/b>)/, `$1~${totalGzipKb} KB$2`),
  );

  // 3. Patch pinned version inside docs/demo/index.html
  await patchFile(DEMO_INDEX, (html) =>
    html.replace(/openlist-glass@[0-9]+\.[0-9]+\.[0-9]+/g, `openlist-glass@${version}`),
  );

  // 4. Patch pinned version & gzip size inside README.md and README_en.md
  for (const readmePath of [README_ZH, README_EN]) {
    await patchFile(readmePath, (md) =>
      md
        .replace(/openlist-glass@[0-9]+\.[0-9]+\.[0-9]+/g, `openlist-glass@${version}`)
        .replace(/`@[0-9]+\.[0-9]+\.[0-9]+`/g, "`@" + version + "`")
        .replace(/~[0-9]+ KB gzip/g, `~${totalGzipKb} KB gzip`),
    );
  }

  // 5. Patch example cache-buster version inside deploy/nginx-pwa.conf
  await patchFile(NGINX_CONF, (conf) =>
    conf.replace(/openlist-pwa\.min\.\{css,js\}\?v=[0-9]+\.[0-9]+\.[0-9]+/g, `openlist-pwa.min.{css,js}?v=${version}`),
  );

  console.log(`[sync-docs] synced docs, READMEs, and deploy snippet (v${version}, ~${totalGzipKb} KB gzip)`);
}

main().catch((err) => {
  console.error("[sync-docs] FAILED:", err);
  process.exit(1);
});
