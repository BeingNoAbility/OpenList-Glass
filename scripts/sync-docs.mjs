#!/usr/bin/env node
/**
 * sync-docs.mjs
 *
 * Keeps docs/index.html (pinned version + gzip size) and docs/demo/assets/
 * automatically synchronized with package.json and dist/.
 */
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { gzipSync } from "node:zlib";
import path from "node:path";
import process from "node:process";

const ROOT = process.cwd();
const DIST = path.join(ROOT, "dist");
const DEMO_ASSETS = path.join(ROOT, "docs", "demo", "assets");
const DOCS_INDEX = path.join(ROOT, "docs", "index.html");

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
  let html = await readFile(DOCS_INDEX, "utf8");
  html = html
    .replace(/var VERSION_PIN = "[^"]+";/, `var VERSION_PIN = "${version}";`)
    .replace(/固定版本 v[0-9]+\.[0-9]+\.[0-9]+（推荐，更稳妥）/g, `固定版本 v${version}（推荐，更稳妥）`)
    .replace(/~[0-9]+ KB gzip/g, `~${totalGzipKb} KB gzip`)
    .replace(/(<div class="stat"><b>)~[0-9]+ KB(<\/b>)/, `$1~${totalGzipKb} KB$2`);

  await writeFile(DOCS_INDEX, html, "utf8");
  console.log(`[sync-docs] synced docs/demo/assets and docs/index.html (v${version}, ~${totalGzipKb} KB gzip)`);
}

main().catch((err) => {
  console.error("[sync-docs] FAILED:", err);
  process.exit(1);
});
