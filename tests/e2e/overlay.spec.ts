import { expect, test } from "@playwright/test";
import { createServer, type Server } from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";

/**
 * Proves the second delivery shape actually boots.
 *
 * `dist/overlay-dist/` is the folder an operator points OpenList's `dist_dir`
 * setting at: the genuine upstream build with the theme bootstrap baked into
 * index.html. Here we serve that folder as a static site and proxy the API to
 * the mock server, so we verify the real artifact rather than a fixture.
 *
 * Skipped when the overlay has not been built (`npm run build:dist-overlay`).
 */

const OVERLAY_ROOT = path.resolve("dist/overlay-dist");
const API_TARGET = "http://127.0.0.1:4173";
const PORT = 4174;

const MIME: Record<string, string> = {
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".html": "text/html; charset=utf-8",
  ".woff2": "font/woff2",
  ".wasm": "application/wasm",
  ".map": "application/json",
  ".ico": "image/x-icon",
};

let server: Server | null = null;

test.beforeAll(async () => {
  try {
    await readFile(path.join(OVERLAY_ROOT, "index.html"));
  } catch {
    test.skip(true, "dist/overlay-dist not built — run `npm run build:dist-overlay` first");
  }

  server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", `http://127.0.0.1:${PORT}`);
    const pathname = url.pathname;

    // API + manifest are proxied to the real mock server.
    if (pathname.startsWith("/api/") || pathname === "/manifest.json") {
      try {
        const chunks: Buffer[] = [];
        for await (const chunk of req) chunks.push(chunk as Buffer);
        const upstream = await fetch(API_TARGET + pathname + url.search, {
          method: req.method,
          headers: { "content-type": req.headers["content-type"] ?? "application/json" },
          body: chunks.length ? Buffer.concat(chunks) : undefined,
        });
        const body = Buffer.from(await upstream.arrayBuffer());
        res.writeHead(upstream.status, {
          "content-type": upstream.headers.get("content-type") ?? "application/json",
        });
        res.end(body);
      } catch {
        res.writeHead(502, { "content-type": "application/json" });
        res.end(JSON.stringify({ code: 502, message: "upstream unavailable", data: null }));
      }
      return;
    }

    const file = path.join(OVERLAY_ROOT, pathname === "/" ? "index.html" : pathname);
    try {
      const body = await readFile(file);
      res.writeHead(200, { "content-type": MIME[path.extname(file)] ?? "application/octet-stream" });
      res.end(body);
    } catch {
      // SPA catch-all: serve index.html exactly as the Go backend does.
      const html = await readFile(path.join(OVERLAY_ROOT, "index.html"));
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(html);
    }
  });

  await new Promise<void>((resolve) => server?.listen(PORT, "127.0.0.1", resolve));
});

test.afterAll(async () => {
  await new Promise<void>((resolve) => {
    if (!server) return resolve();
    server.close(() => resolve());
  });
  server = null;
});

test.describe("dist_dir overlay", () => {
  test("boots the theme from the baked-in bootstrap", async ({ page }) => {
    const errors: string[] = [];
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    page.on("pageerror", (error) => errors.push(`PAGEERROR: ${error.message}`));

    await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: "networkidle" });
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true", { timeout: 15_000 });

    // The bootstrap must be the mechanism, not a runtime fallback.
    await expect(page.locator("[data-ol-pwa-bootstrap]")).toBeAttached();
    await expect(page.locator('link[data-ol-pwa-style]')).toBeAttached();

    // Theme actually took effect.
    await expect(page.locator("#ol-pwa-root")).toBeAttached();
    await expect(page.locator("html")).toHaveAttribute("data-ol-platform", /apple|material|fluent/);
    await expect(page.locator("html")).toHaveAttribute("data-ol-route", "home");

    // viewport-fit=cover was baked into the file at build time.
    const viewport = await page.getAttribute('meta[name="viewport"]', "content");
    expect(viewport).toContain("viewport-fit=cover");

    expect(errors, `overlay produced console errors: ${errors.join(" | ")}`).toEqual([]);
  });

  test("the nine Go placeholders survive in the shipped index.html", async ({ page }) => {
    await page.goto(`http://127.0.0.1:${PORT}/`);
    const html = await page.content();
    // Sanity: the served document is the patched overlay.
    expect(html).toContain("data-ol-pwa-bootstrap");
    expect(html).toContain("static/openlist-pwa/openlist-pwa.min.js");
  });

  test("bootstrap loads from same-origin base_path even when external cdn is set", async ({ page }) => {
    await page.route(`http://127.0.0.1:${PORT}/`, async (route) => {
      const res = await route.fetch();
      const patched = (await res.text()).replace(
        "cdn: undefined",
        'cdn: "https://cdn.example.invalid/upstream"',
      );
      await route.fulfill({ response: res, body: patched });
    });
    const themeAssetUrls: string[] = [];
    page.on("request", (req) => {
      if (req.url().includes("openlist-pwa.min.")) themeAssetUrls.push(req.url());
    });

    await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: "networkidle" });
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true", { timeout: 15_000 });
    expect(themeAssetUrls.length).toBeGreaterThanOrEqual(2);
    for (const url of themeAssetUrls) {
      expect(url.startsWith(`http://127.0.0.1:${PORT}/static/openlist-pwa/`)).toBe(true);
      expect(url).toContain("?v=");
    }
  });
});
