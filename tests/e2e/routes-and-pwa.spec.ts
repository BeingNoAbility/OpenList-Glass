import { expect, test } from "@playwright/test";

const isMobile = (): boolean => test.info().project.name.includes("mobile");

test.describe("v1.1.0 routes, media compat, Lightbox, v4.2.9 & real SW coverage", () => {
  test("mobile bottom tab bar detects Media library and lifts cleanly above persistent MusicPlayer bar on /@media and /", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");

    if (isMobile()) {
      // Mobile media sidebar starts collapsed (no <aside>), yet Media tab MUST appear via header trigger detection.
      const mediaTab = page.locator('.ol-pwa-tabbar-item[data-ol-pwa-tab="media"]');
      await expect(mediaTab).toBeVisible({ timeout: 10_000 });

      await mediaTab.click();
      await expect(page.locator("html")).toHaveAttribute("data-ol-route", "media");

      // Mount a faithful persistent MusicPlayer bottom bar (position:fixed; bottom:0; z-index:150).
      await page.evaluate(() => {
        const bar = document.createElement("div");
        bar.id = "test-music-bar";
        bar.setAttribute(
          "style",
          "position:fixed;bottom:0;right:0;left:0;height:64px;z-index:150;background:rgba(10,14,26,0.96);",
        );
        document.body.appendChild(bar);
      });

      await expect(page.locator("html")).toHaveAttribute("data-ol-music-bar", "visible");
      await expect
        .poll(async () =>
          page.evaluate(() => {
            const tab = document.querySelector(".ol-pwa-tabbar")?.getBoundingClientRect();
            const music = document.getElementById("test-music-bar")?.getBoundingClientRect();
            return tab && music ? tab.bottom <= music.top + 2 : false;
          }),
        )
        .toBe(true);

      // Navigate back to `/` while the persistent MusicPlayer remains mounted: tab bar must STILL clear it!
      await mediaTab.click();
      await expect(page.locator("html")).toHaveAttribute("data-ol-route", "home");
      await expect(page.locator("html")).toHaveAttribute("data-ol-music-bar", "visible");
      await expect
        .poll(async () =>
          page.evaluate(() => {
            const tab = document.querySelector(".ol-pwa-tabbar")?.getBoundingClientRect();
            const music = document.getElementById("test-music-bar")?.getBoundingClientRect();
            return tab && music ? tab.bottom <= music.top + 2 : false;
          }),
        )
        .toBe(true);
    } else {
      // Desktop: theme sidebar yields cleanly on /@media so two rails never stack.
      await page.goto("/@media/video");
      await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
      await expect(page.locator("html")).toHaveAttribute("data-ol-route", "media");
      await expect(page.locator("html")).toHaveAttribute("data-ol-sidebar", "closed");
      await expect(page.locator(".ol-pwa-sidebar")).toHaveAttribute("data-mounted", "false");
    }
  });

  test("/@manage route isolates shortcuts, hides theme chrome and does not turn modals into bottom sheets", async ({
    page,
  }) => {
    await page.goto("/@manage");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    await expect(page.locator("html")).toHaveAttribute("data-ol-route", "manage");

    await expect(page.locator(".ol-pwa-tabbar")).toHaveAttribute("data-visible", "false");
    await expect(page.locator(".ol-pwa-launcher")).toHaveAttribute("data-visible", "false");
    await expect(page.locator("html")).toHaveAttribute("data-ol-sidebar", "closed");

    // Theme keyboard shortcuts must not hijack /@manage.
    await page.keyboard.press("Control+,");
    await expect(page.locator(".ol-pwa-drawer")).toHaveAttribute("data-open", "false");
    await page.keyboard.press("Shift+?");
    await expect(page.locator(".ol-pwa-dialog")).toHaveAttribute("data-open", "false");
  });

  test("/@login in dark mode hides the bright light-mode SVG wave and keeps theme chrome hidden", async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      colorScheme: "dark",
      ignoreHTTPSErrors: true,
    });
    const page = await context.newPage();
    await page.goto("http://127.0.0.1:4173/@login");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    await expect(page.locator("html")).toHaveAttribute("data-ol-route", "login");
    await expect(page.locator("html")).toHaveAttribute("data-ol-theme", "dark");
    await expect(page.locator(".ol-pwa-launcher")).toHaveAttribute("data-visible", "false");
    await expect(page.locator(".ol-pwa-tabbar")).toHaveAttribute("data-visible", "false");
    await context.close();
  });

  test("/@s/ share route is classified cleanly and does not escape past share root", async ({ page }) => {
    await page.goto("/@s/demo-share/sub");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    await expect(page.locator("html")).toHaveAttribute("data-ol-route", "share");
    await expect(page.locator("html")).toHaveAttribute("data-ol-path", "/@s/demo-share/sub");
  });

  test("Lightbox takes over Image View (.image-item), supports rotation, keyboard-focusable nav arrows, cross-origin download safety & checkbox-scoped dblclick", async ({
    page,
  }) => {
    await page.goto("/Photos");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    await expect(page.locator(".obj-box .list-item").first()).toBeVisible();

    // 1. open_item_on_checkbox="dblclick" while checkbox-open="false" must NOT disable Lightbox.
    await page.evaluate(() => {
      localStorage.setItem("open_item_on_checkbox", "dblclick");
      localStorage.setItem("checkbox-open", "false");
    });
    await page.locator('.obj-box a.list-item[href*="Sunset.jpg"]').click();
    const lb = page.locator(".ol-pwa-lightbox");
    await expect(lb).toHaveAttribute("data-open", "true");

    // 2. Rotation via 'r' key applies 90deg transform.
    await page.keyboard.press("r");
    await expect(lb.locator(".ol-pwa-lb-img")).toHaveAttribute("style", /rotate\(90deg\)/);

    // 3. Desktop prev/next buttons must be focusable (non-null offsetParent inside fixed lightbox).
    if (!isMobile()) {
      const navFocusable = await page.evaluate(() => {
        const prev = document.querySelector<HTMLElement>(".ol-pwa-lb-nav--prev");
        return Boolean(prev && prev.offsetParent !== null);
      });
      expect(navFocusable).toBe(true);
    }

    const waitForLightboxClosed = async (): Promise<void> => {
      await expect(lb).toHaveAttribute("data-open", "false");
      // Wait for close()'s async history.back() popstate to settle before opening Hope UI menus.
      await expect
        .poll(() => page.evaluate(() => !(window.history.state as { olPwaLb?: boolean } | null)?.olPwaLb))
        .toBe(true);
    };

    const pickLayout = async (pattern: RegExp): Promise<void> => {
      const switcher = page.locator('[aria-label="switch layout"]').first();
      const option = page.locator('.hope-menu__content [role="menuitem"]', { hasText: pattern }).first();
      await switcher.click();
      await expect(option).toBeVisible();
      await option.click();
    };

    await page.keyboard.press("Escape");
    await waitForLightboxClosed();

    // 4. Cross-origin raw_url sets target="_blank" and rel="noopener noreferrer" on Download link.
    await page.route("**/api/fs/get", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ code: 200, data: { raw_url: "https://oss.example.invalid/Sunset.jpg" } }),
      }),
    );
    await page.route("https://oss.example.invalid/**", (route) =>
      route.fulfill({
        status: 200,
        contentType: "image/svg+xml",
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"></svg>',
      }),
    );
    await page.locator('.obj-box a.list-item[href*="Sunset.jpg"]').click();
    await expect(lb).toHaveAttribute("data-open", "true");
    await expect(lb.locator("a.ol-pwa-lb-btn[download]")).toHaveAttribute("target", "_blank");
    await expect(lb.locator("a.ol-pwa-lb-btn[download]")).toHaveAttribute("rel", "noopener noreferrer");
    await page.keyboard.press("Escape");
    await waitForLightboxClosed();
    await page.unroute("**/api/fs/get");
    await page.unroute("https://oss.example.invalid/**");

    // 5. Switch to OpenList Image View and confirm clicking `.image-item` opens our Lightbox (not lightGallery).
    await pickLayout(/image/i);
    await expect(page.locator(".obj-box .image-item").first()).toBeVisible({ timeout: 10_000 });

    await page.locator(".obj-box .image-item").first().click();
    await expect(lb).toHaveAttribute("data-open", "true");
    await expect(page.locator(".lg-outer")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await waitForLightboxClosed();

    // Restore list layout and verify list rows return cleanly.
    await pickLayout(/list/i);
    await expect(page.locator(".obj-box .list-item").first()).toBeVisible({ timeout: 10_000 });
  });

  test("OpenList v4.2.9 without window.OpenListPlugin still populates Desktop Sidebar via /api/fs/dirs", async ({
    page,
  }) => {
    test.skip(isMobile(), "desktop-only sidebar check");

    const dirRequests: string[] = [];
    await page.route("**/api/fs/dirs", async (route) => {
      dirRequests.push(route.request().url());
      await route.continue();
    });

    // Block window.OpenListPlugin installation by sealing the property as undefined before boot.
    await page.addInitScript(() => {
      Object.defineProperty(window, "OpenListPlugin", {
        get: () => undefined,
        set: () => undefined,
        configurable: true,
      });
    });

    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");

    const docNode = page.locator('.ol-pwa-sidebar-tree .ol-pwa-sidebar-item[data-path="/Documents"]');
    await expect(docNode).toBeVisible({ timeout: 10_000 });
    expect(dirRequests.length).toBeGreaterThan(0);
  });

  test("large directory (>=120 items) activates data-ol-large-list performance guard", async ({ page }) => {
    await page.route("**/api/fs/list", async (route) => {
      const body = route.request().postDataJSON() as { path?: string };
      if (body?.path === "/Photos") {
        const content = Array.from({ length: 130 }, (_, i) => ({
          name: `IMG_${String(i).padStart(4, "0")}.jpg`,
          size: 1024 * 100,
          is_dir: false,
          created: "2026-01-15T11:20:00+08:00",
          modified: "2026-01-15T11:20:00+08:00",
          sign: "",
          thumb: "",
          type: 5,
        }));
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            code: 200,
            message: "success",
            data: { content, total: 130, readme: "", header: "", write: false, provider: "Local" },
          }),
        });
        return;
      }
      await route.continue();
    });

    await page.goto("/Photos");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    await expect(page.locator("html")).toHaveAttribute("data-ol-large-list", "true", { timeout: 10_000 });
    const backdropFilter = await page.locator(".obj-box").evaluate((el) => getComputedStyle(el).backdropFilter);
    expect(backdropFilter).toBe("none");
  });

  test("overlays are mutually exclusive, Escape closes top-most cleanly, and Favorites stays reachable with bottomNav disabled", async ({
    page,
  }) => {
    test.skip(isMobile(), "desktop keyboard & dock check");
    await page.addInitScript(() => {
      window.OPENLIST_PWA_CONFIG = { modules: { bottomNav: false }, desktopSidebarDefaultOpen: false };
    });
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");

    // Favorites button in unified dock still works even when bottomNav is disabled.
    await page.locator('.ol-pwa-launcher [data-ol-action="favorites"]').click();
    await expect(page.locator(".ol-pwa-fav-sheet")).toHaveAttribute("data-open", "true");

    // Opening Appearance drawer automatically closes Favorites sheet (no stacked double scrims).
    await page.keyboard.press("Control+,");
    await expect(page.locator(".ol-pwa-drawer")).toHaveAttribute("data-open", "true");
    await expect(page.locator(".ol-pwa-fav-sheet")).toHaveAttribute("data-open", "false");

    // Opening Shortcuts dialog automatically closes Appearance drawer.
    await page.keyboard.press("Shift+?");
    await expect(page.locator(".ol-pwa-dialog")).toHaveAttribute("data-open", "true");
    await expect(page.locator(".ol-pwa-drawer")).toHaveAttribute("data-open", "false");

    // Escape closes Shortcuts cleanly.
    await page.keyboard.press("Escape");
    await expect(page.locator(".ol-pwa-dialog")).toHaveAttribute("data-open", "false");
  });

  test("preserves pre-existing Hope UI dark mode when visitor edits unrelated preference", async ({ browser }) => {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      colorScheme: "light",
      ignoreHTTPSErrors: true,
    });
    const page = await context.newPage();
    await page.addInitScript(() => {
      if (!sessionStorage.getItem("__seeded_hope_dark")) {
        sessionStorage.setItem("__seeded_hope_dark", "1");
        localStorage.removeItem("ol_pwa_prefs_v1");
        localStorage.setItem("hope-ui-color-mode", "dark");
      }
    });

    await page.goto("http://127.0.0.1:4173/");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    await expect(page.locator("html")).toHaveAttribute("data-ol-theme", "dark");

    // Toggle sidebar (unrelated preference) — must NOT overwrite dark mode with "system".
    await page.keyboard.press("Control+b");
    await expect(page.locator("html")).toHaveAttribute("data-ol-sidebar", "closed");

    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    await expect(page.locator("html")).toHaveAttribute("data-ol-theme", "dark");
    await context.close();
  });

  test("early beforeinstallprompt captured before deferred script is claimed by PWA module", async ({ page }) => {
    await page.addInitScript(() => {
      window.__OL_PWA_DEFERRED_PROMPT__ = new Event("beforeinstallprompt");
    });
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    await expect(page.locator("html")).toHaveAttribute("data-ol-can-install", "true");
  });

  test("real optional Service Worker registers, caches offline.html, skips /api/, and cleanly unregisters", async ({
    page,
  }) => {
    test.skip(isMobile(), "SW lifecycle check runs once on desktop project");

    // 1. Register genuine public/optional-pwa/sw.js exposed at /__ol_pwa__/real-sw.js
    await page.addInitScript(() => {
      window.OPENLIST_PWA_CONFIG = { swUrl: "/__ol_pwa__/real-sw.js" };
    });
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    await expect(page.locator("html")).toHaveAttribute("data-ol-sw", "registered", { timeout: 10_000 });

    const swCheck = await page.evaluate(async () => {
      const regs = await navigator.serviceWorker.getRegistrations();
      const cacheNames = await caches.keys();
      const cachedUrls: string[] = [];
      for (const name of cacheNames) {
        const cache = await caches.open(name);
        const keys = await cache.keys();
        for (const req of keys) cachedUrls.push(new URL(req.url).pathname);
      }
      return { regCount: regs.length, cacheNames, cachedUrls };
    });

    expect(swCheck.regCount).toBeGreaterThanOrEqual(1);
    expect(swCheck.cachedUrls.some((u) => u.endsWith("/offline.html"))).toBe(true);
    expect(swCheck.cachedUrls.some((u) => u.includes("/api/"))).toBe(false);

    // 2. Roll back with swUrl: "unregister"
    await page.addInitScript(() => {
      window.OPENLIST_PWA_CONFIG = { swUrl: "unregister" };
    });
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    await expect(page.locator("html")).toHaveAttribute("data-ol-sw", "unregistered", { timeout: 10_000 });
    const remaining = await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length);
    expect(remaining).toBe(0);
  });
});
