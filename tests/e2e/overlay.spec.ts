import { expect, test } from "@playwright/test";
import { createServer, type Server } from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";

/**
 * Proves the second delivery shape (`dist/overlay-dist/`) and static GitHub Pages
 * deliverables (`docs/index.html` & `docs/demo/index.html`) genuinely boot end-to-end.
 */

const OVERLAY_ROOT = path.resolve("dist/overlay-dist");
const DOCS_ROOT = path.resolve("docs");
const API_TARGET = "http://127.0.0.1:4173";
const PORT = 4174;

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

    // Serve static docs/ and docs/demo/ under /__docs__/* for real Pages smoke verification.
    if (pathname.startsWith("/__docs__/")) {
      const rel = pathname.slice("/__docs__/".length);
      const docPath = path.join(DOCS_ROOT, !rel || rel.endsWith("/") ? `${rel}index.html` : rel);
      try {
        const body = await readFile(docPath);
        res.writeHead(200, { "content-type": MIME[path.extname(docPath)] ?? "application/octet-stream" });
        res.end(body);
      } catch {
        res.writeHead(404, { "content-type": "text/plain" });
        res.end("not found");
      }
      return;
    }

    // API + manifest are proxied to the real mock server (also supporting /pan/api/* subpath tests).
    const strippedApi = pathname.startsWith("/pan/api/")
      ? pathname.slice("/pan".length)
      : pathname === "/pan/manifest.json"
        ? "/manifest.json"
        : pathname;
    if (strippedApi.startsWith("/api/") || strippedApi === "/manifest.json") {
      try {
        const chunks: Buffer[] = [];
        for await (const chunk of req) chunks.push(chunk as Buffer);
        const upstream = await fetch(API_TARGET + strippedApi + url.search, {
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

    const localPathname = pathname.startsWith("/pan/") ? pathname.slice("/pan".length) : pathname === "/pan" ? "/" : pathname;
    const file = path.join(OVERLAY_ROOT, localPathname === "/" ? "index.html" : localPathname);
    try {
      const body = await readFile(file);
      res.writeHead(200, { "content-type": MIME[path.extname(file)] ?? "application/octet-stream" });
      res.end(body);
    } catch {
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

test.describe("dist_dir overlay & static docs deliverables", () => {
  test("boots the theme from the baked-in bootstrap", async ({ page }) => {
    const errors: string[] = [];
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    page.on("pageerror", (error) => errors.push(`PAGEERROR: ${error.message}`));

    await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: "networkidle" });
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true", { timeout: 15_000 });

    await expect(page.locator("[data-ol-pwa-bootstrap]")).toBeAttached();
    await expect(page.locator("link[data-ol-pwa-style]")).toBeAttached();
    await expect(page.locator("#ol-pwa-root")).toBeAttached();
    await expect(page.locator("html")).toHaveAttribute("data-ol-platform", /apple|material|fluent/);
    await expect(page.locator("html")).toHaveAttribute("data-ol-route", "home");

    const viewport = await page.getAttribute('meta[name="viewport"]', "content");
    expect(viewport).toContain("viewport-fit=cover");
    expect(errors, `overlay produced console errors: ${errors.join(" | ")}`).toEqual([]);
  });

  test("all nine raw Go placeholders survive verbatim in dist/overlay-dist/index.html on disk", async () => {
    const rawDiskHtml = await readFile(path.join(OVERLAY_ROOT, "index.html"), "utf8");
    expect(rawDiskHtml).toContain("data-ol-pwa-bootstrap");
    expect(rawDiskHtml).toContain("static/openlist-pwa/");
    expect(rawDiskHtml).toContain("openlist-pwa.min.js");
    for (const placeholder of REQUIRED_PLACEHOLDERS) {
      expect(rawDiskHtml, `missing Go placeholder: ${placeholder}`).toContain(placeholder);
    }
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

  test("overlay themes /@manage in dark mode before paint while keeping chrome and shortcuts isolated", async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      colorScheme: "dark",
      ignoreHTTPSErrors: true,
    });
    const page = await context.newPage();
    await page.goto(`http://127.0.0.1:${PORT}/@manage`, { waitUntil: "networkidle" });
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true", { timeout: 15_000 });
    await expect(page.locator("html")).toHaveAttribute("data-ol-route", "manage");
    await expect(page.locator("html")).toHaveAttribute("data-ol-theme", "dark");
    await expect(page.locator(".ol-pwa-launcher")).toHaveAttribute("data-visible", "false");
    await expect(page.locator("html")).toHaveAttribute("data-ol-sidebar", "closed");
    await page.keyboard.press("Control+,");
    await expect(page.locator(".ol-pwa-drawer")).toHaveAttribute("data-open", "false");
    await context.close();
  });

  test("overlay pre-paint bootstrap keeps tracking OS dark-to-light switches across reloads in system mode", async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      colorScheme: "dark",
      ignoreHTTPSErrors: true,
    });
    const page = await context.newPage();
    await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: "networkidle" });
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    await expect(page.locator("html")).toHaveAttribute("data-ol-theme", "dark");

    await page.emulateMedia({ colorScheme: "light" });
    await page.reload({ waitUntil: "networkidle" });
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    await expect(page.locator("html")).toHaveAttribute("data-ol-theme", "light");
    await context.close();
  });

  test("overlay bootstrap resolves theme CSS & JS under a non-root base_path (/pan)", async ({ page }) => {
    await page.route(`http://127.0.0.1:${PORT}/pan/`, async (route) => {
      const res = await route.fetch();
      const html = (await res.text())
        .replace("base_path: undefined", 'base_path: "/pan"')
        .replace(/href="\/static\//g, 'href="/pan/static/')
        .replace(/src="\/static\//g, 'src="/pan/static/');
      await route.fulfill({ response: res, body: html });
    });

    const themeUrls: string[] = [];
    page.on("request", (req) => {
      if (req.url().includes("openlist-pwa.min.")) themeUrls.push(req.url());
    });

    await page.goto(`http://127.0.0.1:${PORT}/pan/`, { waitUntil: "networkidle" });
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true", { timeout: 15_000 });
    expect(themeUrls.some((u) => u.includes("/pan/static/openlist-pwa/openlist-pwa.min.css?v="))).toBe(true);
    expect(themeUrls.some((u) => u.includes("/pan/static/openlist-pwa/openlist-pwa.min.js?v="))).toBe(true);
  });

  test("overlay bootstrap skips duplicate injection when customize_head still contains legacy theme tags", async ({
    page,
  }) => {
    await page.route(`http://127.0.0.1:${PORT}/`, async (route) => {
      const res = await route.fetch();
      const html = (await res.text()).replace(
        "<!-- customize head -->",
        `<!-- customize head -->
        <link rel="stylesheet" href="/static/openlist-pwa/openlist-pwa.min.css">
        <script defer src="/static/openlist-pwa/openlist-pwa.min.js"></script>`,
      );
      await route.fulfill({ response: res, body: html });
    });

    await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: "networkidle" });
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true", { timeout: 15_000 });

    const counts = await page.evaluate(() => ({
      cssCount: document.querySelectorAll('link[href*="openlist-pwa.min.css"]').length,
      jsCount: document.querySelectorAll('script[src*="openlist-pwa.min.js"]').length,
      rootCount: document.querySelectorAll("#ol-pwa-root").length,
    }));
    expect(counts).toEqual({ cssCount: 1, jsCount: 1, rootCount: 1 });
  });

  test("docs/index.html config generator renders valid snippet, sanitizes custom base prefix, and provides 1-click SW unregister preset", async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));

    await page.goto(`http://127.0.0.1:${PORT}/__docs__/index.html`);
    await expect(page.locator("#output")).toContainText("openlist-pwa.min.css");

    // <code> markup inside #install-sub & #install-s3d survives applyLang() across zh <-> en switches:
    await expect(page.locator("#install-sub code")).toHaveCount(1);
    await expect(page.locator("#install-s3d code")).toHaveCount(3);
    await page.locator("#lang-en").click();
    await expect(page.locator("#install-sub code")).toHaveCount(1);
    await expect(page.locator("#install-s3d code")).toHaveCount(3);
    await page.locator("#lang-zh").click();
    await expect(page.locator("#install-sub code")).toHaveCount(1);

    // 1-click SW rollback preset is directly visible WITHOUT checking #b-sw first, and emits swUrl: "unregister":
    await expect(page.locator("#sw-preset-unregister")).toBeVisible();
    await page.locator("#sw-preset-unregister").click();
    await expect(page.locator("#b-sw")).toBeChecked();
    await expect(page.locator("#output")).toContainText('swUrl: "unregister"');

    // Self-hosted mode hides irrelevant #version-field, strips malicious custom-base chars, and cache-busts with ?v=:
    await page.locator("#cdn-source").selectOption("custom");
    await expect(page.locator("#version-field")).toBeHidden();
    await page.locator("#custom-base").fill('//evil.example/"onload="alert(1)');
    const rawSnippet = await page.locator("#output").getAttribute("data-raw");
    expect(rawSnippet).toContain('/ol-pwa-assets/openlist-pwa.min.js?v=');
    expect(rawSnippet).not.toContain("evil.example");
    await page.locator("#cdn-source").selectOption("jsdelivr");
    await expect(page.locator("#version-field")).toBeVisible();

    // Escape HTML5 '<!--<script>' double-escaped state sequences and omit empty wallpaperOpacity:
    await page.locator("#wallpaper").fill("https://cdn.example.com/<!--<script>.jpg");
    await page.locator("#wallpaper-opacity").fill("");
    const wpSnippet = (await page.locator("#output").getAttribute("data-raw")) ?? "";
    expect(wpSnippet).not.toContain("<!--<script>");
    expect(wpSnippet).toContain("\\u003c!--\\u003cscript>");
    expect(wpSnippet).not.toContain("wallpaperOpacity");
    expect(errors).toEqual([]);
  });

  test("docs/demo/index.html interactive showcase boots OpenList-Glass cleanly with zero console errors", async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => {
      if (m.type() === "error") errors.push(m.text());
    });

    await page.goto(`http://127.0.0.1:${PORT}/__docs__/demo/index.html`, { waitUntil: "networkidle" });
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true", { timeout: 10_000 });
    await expect(page.locator("#ol-pwa-root")).toBeAttached();

    // Demo README card uses div.readme > .markdown-body so theme surface styling applies:
    const readmeTag = await page.locator("#demo-readme").evaluate((el) => ({
      tag: el.tagName,
      hasMarkdownChild: Boolean(el.querySelector(".markdown-body")),
      bg: getComputedStyle(el).backgroundColor,
    }));
    expect(readmeTag.tag).toBe("DIV");
    expect(readmeTag.hasMarkdownChild).toBe(true);
    expect(readmeTag.bg).not.toBe("rgba(0, 0, 0, 0)");

    // Demo Photos Lightbox exposes Download button with raster JPEG artwork (not hidden SVG data URL):
    await page.locator('.obj-box a.list-item[href="/Photos"]').click();
    await expect(page.locator('.obj-box a.list-item[href="/Photos/Aurora-Iceland.jpg"]')).toBeVisible();
    await page.locator('.obj-box a.list-item[href="/Photos/Aurora-Iceland.jpg"]').click();
    const lb = page.locator(".ol-pwa-lightbox");
    await expect(lb).toHaveAttribute("data-open", "true");
    const dl = lb.locator("a.ol-pwa-lb-btn[download]");
    await expect(dl).toBeVisible();
    await expect(dl).toHaveAttribute("href", /^data:image\/jpeg;/);
    expect(await dl.getAttribute("target")).toBeNull();
    await page.keyboard.press("Escape");
    await expect(lb).toHaveAttribute("data-open", "false");

    // Verify hidden #demo-search-modal never blocks keyboard shortcuts or Escape dismissal:
    await page.keyboard.press("Control+,");
    await expect(page.locator(".ol-pwa-drawer")).toHaveAttribute("data-open", "true");
    await page.keyboard.press("Escape");
    await expect(page.locator(".ol-pwa-drawer")).toHaveAttribute("data-open", "false");

    const trigger = page.locator("#demo-search-trigger");
    await trigger.focus();
    await page.keyboard.press("Enter");
    await expect(page.locator("#demo-search-modal")).toHaveAttribute("data-open", "true");
    await page.keyboard.press("Escape");
    await expect(page.locator("#demo-search-modal")).toHaveAttribute("data-open", "false");
    await expect(trigger).toBeFocused();
    expect(errors).toEqual([]);
  });
});
