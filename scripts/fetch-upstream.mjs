#!/usr/bin/env node
/**
 * fetch-upstream.mjs
 *
 * Downloads a real OpenList-Frontend release `dist` build into `.upstream-cache/dist/`
 * so that local development, the mock server, the dist_dir overlay builder and the
 * Playwright suites all run against the genuine upstream markup instead of a fake page.
 *
 * Usage:
 *   node scripts/fetch-upstream.mjs                 # latest stable release
 *   UPSTREAM_VERSION=v4.2.10 node scripts/fetch-upstream.mjs
 *   node scripts/fetch-upstream.mjs --force         # re-download even if cached
 *   node scripts/fetch-upstream.mjs --version v4.2.10
 *
 * Env:
 *   UPSTREAM_REPO   default OpenListTeam/OpenList-Frontend
 *   GITHUB_TOKEN    optional, lifts the anonymous GitHub API rate limit
 */
import { createWriteStream } from "node:fs";
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { spawnSync } from "node:child_process";
import path from "node:path";
import process from "node:process";

const REPO = process.env.UPSTREAM_REPO || "OpenListTeam/OpenList-Frontend";
const CACHE_DIR = path.resolve(".upstream-cache");
const DIST_DIR = path.join(CACHE_DIR, "dist");
const VERSION_FILE = path.join(CACHE_DIR, "version.json");
const TARBALL = path.join(CACHE_DIR, "upstream-dist.tar.gz");

const argv = process.argv.slice(2);
const FORCE = argv.includes("--force") || process.env.UPSTREAM_FORCE === "1";
const versionArgIndex = argv.indexOf("--version");
const REQUESTED_VERSION =
  (versionArgIndex >= 0 ? argv[versionArgIndex + 1] : undefined) ||
  process.env.UPSTREAM_VERSION ||
  "";

function log(...args) {
  console.log("[fetch-upstream]", ...args);
}

function authHeaders(extra = {}) {
  const headers = { "user-agent": "openlist-pwa-theme-build", ...extra };
  if (process.env.GITHUB_TOKEN) {
    headers.authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  }
  return headers;
}

async function ghJson(url) {
  const res = await fetch(url, { headers: authHeaders({ accept: "application/vnd.github+json" }) });
  if (!res.ok) {
    throw new Error(`GitHub API ${res.status} ${res.statusText} for ${url}`);
  }
  return res.json();
}

async function resolveRelease() {
  if (REQUESTED_VERSION) {
    const tag = REQUESTED_VERSION.startsWith("v") ? REQUESTED_VERSION : `v${REQUESTED_VERSION}`;
    log(`resolving requested release ${tag}`);
    return ghJson(`https://api.github.com/repos/${REPO}/releases/tags/${tag}`);
  }
  log(`resolving latest stable release of ${REPO}`);
  const releases = await ghJson(`https://api.github.com/repos/${REPO}/releases?per_page=20`);
  const stable = releases.find((r) => !r.prerelease && !r.draft);
  if (!stable) throw new Error("no stable release found upstream");
  return stable;
}

function pickDistAsset(release) {
  const assets = release.assets || [];
  const match =
    assets.find((a) => /^openlist-frontend-dist-.*\.tar\.gz$/.test(a.name)) ||
    assets.find((a) => /dist.*\.tar\.gz$/.test(a.name));
  if (!match) {
    throw new Error(
      `release ${release.tag_name} has no dist tarball; assets: ${assets.map((a) => a.name).join(", ")}`,
    );
  }
  return match;
}

async function exists(p) {
  try {
    await stat(p);
    return true;
  } catch {
    return false;
  }
}

async function readVersionFile() {
  try {
    return JSON.parse(await readFile(VERSION_FILE, "utf8"));
  } catch {
    return null;
  }
}

async function download(url, dest) {
  log(`downloading ${url}`);
  const res = await fetch(url, { headers: authHeaders(), redirect: "follow" });
  if (!res.ok || !res.body) {
    throw new Error(`download failed: ${res.status} ${res.statusText}`);
  }
  await pipeline(Readable.fromWeb(res.body), createWriteStream(dest));
  const info = await stat(dest);
  log(`downloaded ${(info.size / 1024 / 1024).toFixed(2)} MB -> ${path.relative(process.cwd(), dest)}`);
}

function extract(tarball, targetDir) {
  log(`extracting into ${path.relative(process.cwd(), targetDir)}`);
  const result = spawnSync("tar", ["-xzf", tarball, "-C", targetDir], { stdio: "inherit" });
  if (result.status !== 0) {
    throw new Error(`tar extraction failed with exit code ${result.status}`);
  }
}

/** The upstream tarball may or may not contain a top-level `dist/` folder. */
async function normalizeDistLayout() {
  if (await exists(path.join(DIST_DIR, "index.html"))) return DIST_DIR;
  const nested = path.join(DIST_DIR, "dist");
  if (await exists(path.join(nested, "index.html"))) {
    const tmpNested = path.join(CACHE_DIR, "__nested_dist__");
    await rm(tmpNested, { recursive: true, force: true });
    await rename(nested, tmpNested);
    for (const entry of await readdir(tmpNested)) {
      await rm(path.join(DIST_DIR, entry), { recursive: true, force: true });
      await rename(path.join(tmpNested, entry), path.join(DIST_DIR, entry));
    }
    await rm(tmpNested, { recursive: true, force: true });
    return DIST_DIR;
  }
  throw new Error(
    "extracted upstream archive does not contain index.html at dist/index.html — layout changed upstream",
  );
}

async function main() {
  await mkdir(CACHE_DIR, { recursive: true });

  const release = await resolveRelease();
  const asset = pickDistAsset(release);
  const tag = release.tag_name;
  const cached = await readVersionFile();

  if (
    !FORCE &&
    cached &&
    cached.tag === tag &&
    cached.assetName === asset.name &&
    (await exists(path.join(DIST_DIR, "index.html")))
  ) {
    log(`upstream ${tag} already cached (${asset.name}) — skipping download`);
    console.log(JSON.stringify({ cached: true, ...cached }, null, 2));
    return;
  }

  await rm(DIST_DIR, { recursive: true, force: true });
  await mkdir(DIST_DIR, { recursive: true });
  await download(asset.browser_download_url, TARBALL);
  extract(TARBALL, DIST_DIR);
  await normalizeDistLayout();

  const record = {
    tag,
    assetName: asset.name,
    fetchedAt: new Date().toISOString(),
    releaseUrl: release.html_url,
  };
  await writeFile(VERSION_FILE, `${JSON.stringify(record, null, 2)}\n`, "utf8");
  await rm(TARBALL, { force: true });
  log(`upstream ${tag} ready at .upstream-cache/dist/`);
  console.log(JSON.stringify(record, null, 2));
}

main().catch((err) => {
  console.error("[fetch-upstream] FAILED:", err.message);
  process.exit(1);
});
