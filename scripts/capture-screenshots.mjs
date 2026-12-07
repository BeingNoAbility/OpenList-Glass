#!/usr/bin/env node
/**
 * capture-screenshots.mjs
 *
 * Boots dev/mock-server.mjs against the real upstream OpenList-Frontend build
 * and captures clean showcase screenshots (Desktop + Mobile, Apple / Material / Fluent,
 * Light + Dark) into docs/screenshots/ for README embedding.
 */
import { chromium } from "@playwright/test";
import { spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import process from "node:process";

const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, "docs", "screenshots");
const PORT = 4179;
const BASE_URL = `http://127.0.0.1:${PORT}`;

async function waitForServer(url, timeoutMs = 15_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${url}/api/public/settings`);
      if (res.ok) return;
    } catch {
      /* waiting */
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`mock server at ${url} did not become ready in ${timeoutMs}ms`);
}

async function main() {
  await mkdir(OUT_DIR, { recursive: true });

  const server = spawn(process.execPath, [path.join(ROOT, "dev", "mock-server.mjs")], {
    env: { ...process.env, PORT: String(PORT) },
    stdio: "pipe",
  });

  try {
    await waitForServer(BASE_URL);
    const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined;
    const browser = await chromium.launch(executablePath ? { executablePath } : {});

    const shots = [
      {
        file: "desktop-apple-light.png",
        viewport: { width: 1440, height: 900 },
        colorScheme: "light",
        locale: "zh-CN",
        platform: "apple",
        isMobile: false,
        hasTouch: false,
        path: "/",
        openDrawer: false,
      },
      {
        file: "desktop-fluent-dark.png",
        viewport: { width: 1440, height: 900 },
        colorScheme: "dark",
        locale: "zh-CN",
        platform: "fluent",
        isMobile: false,
        hasTouch: false,
        path: "/Documents",
        openDrawer: true,
      },
      {
        file: "mobile-apple-dark.png",
        viewport: { width: 390, height: 844 },
        colorScheme: "dark",
        locale: "zh-CN",
        platform: "apple",
        isMobile: true,
        hasTouch: true,
        deviceScaleFactor: 2,
        path: "/Photos",
        openDrawer: false,
      },
      {
        file: "mobile-material-light.png",
        viewport: { width: 390, height: 844 },
        colorScheme: "light",
        locale: "zh-CN",
        platform: "material",
        isMobile: true,
        hasTouch: true,
        deviceScaleFactor: 2,
        path: "/",
        openDrawer: false,
      },
    ];

    for (const s of shots) {
      const ctx = await browser.newContext({
        viewport: s.viewport,
        colorScheme: s.colorScheme,
        locale: s.locale,
        isMobile: s.isMobile,
        hasTouch: s.hasTouch,
        deviceScaleFactor: s.deviceScaleFactor ?? 1,
        ignoreHTTPSErrors: true,
      });
      const page = await ctx.newPage();
      await page.addInitScript((platform) => {
        window.OPENLIST_PWA_CONFIG = { platform, lang: "zh" };
      }, s.platform);
      await page.goto(`${BASE_URL}${s.path}`, { waitUntil: "networkidle" });
      await page.waitForSelector('html[data-ol-ready="true"]');
      await page.waitForSelector(".list-item");
      if (s.openDrawer) {
        await page.keyboard.press("Control+,");
        await page.waitForSelector('.ol-pwa-drawer[data-open="true"]');
      }
      await page.waitForTimeout(450);
      await page.screenshot({ path: path.join(OUT_DIR, s.file) });
      console.log(`[capture-screenshots] saved docs/screenshots/${s.file}`);
      await ctx.close();
    }

    await browser.close();
  } finally {
    server.kill("SIGTERM");
  }
}

main().catch((err) => {
  console.error("[capture-screenshots] FAILED:", err);
  process.exit(1);
});
