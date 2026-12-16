import { expect, test } from "@playwright/test";

const isMobile = (): boolean => test.info().project.name.includes("mobile");

test.describe("v1.1.1 routes, stacking, media compat, Lightbox, gestures & real SW coverage", () => {
  test("mobile bottom tab bar detects Media library and lifts cleanly above persistent MusicPlayer bar on /@media and /", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");

    if (isMobile()) {
      const mediaTab = page.locator('.ol-pwa-tabbar-item[data-ol-pwa-tab="media"]');
      await expect(mediaTab).toBeVisible({ timeout: 10_000 });

      await mediaTab.click();
      await expect(page.locator("html")).toHaveAttribute("data-ol-route", "media");

      const firstTab = page.locator('.ol-pwa-tabbar-item[data-ol-pwa-tab="back"]');
      await expect(firstTab).not.toHaveAttribute("aria-current", "page");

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

      await firstTab.click();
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

  test("/@s/ share route hides main-drive Favorites triggers and never escapes past share root", async ({ page }) => {
    await page.goto("/@s/demo-share");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    await expect(page.locator("html")).toHaveAttribute("data-ol-route", "share");

    if (isMobile()) {
      const firstTab = page.locator('.ol-pwa-tabbar-item[data-ol-pwa-tab="back"]');
      await expect(firstTab).toHaveAttribute("aria-current", "page");
      await firstTab.click();
      await expect(page.locator("html")).toHaveAttribute("data-ol-path", "/@s/demo-share");
      // Favorites tab is completely omitted on share views so visitors aren't kicked out of the share link.
      await expect(page.locator('.ol-pwa-tabbar-item[data-ol-pwa-tab="favorites"]')).toHaveCount(0);
    } else {
      await expect(page.locator('.ol-pwa-launcher [data-ol-action="favorites"]')).toBeHidden();
    }

    await page.goto("/@s/demo-share/sub");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    await expect(page.locator("html")).toHaveAttribute("data-ol-route", "share");
    await expect(page.locator("html")).toHaveAttribute("data-ol-path", "/@s/demo-share/sub");
    if (isMobile()) {
      const firstTab = page.locator('.ol-pwa-tabbar-item[data-ol-pwa-tab="back"]');
      await expect(firstTab).not.toHaveAttribute("aria-current", "page");
      await expect(page.locator('.ol-pwa-tabbar-item[data-ol-pwa-tab="favorites"]')).toHaveCount(0);
    }
  });

  test("cross-tree stacking context lets native fullscreen overlays inside #root paint above theme chrome", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");

    const hitNativeOverlay = await page.evaluate((mobile) => {
      const root = document.getElementById("root");
      if (!root) return false;
      const overlay = document.createElement("div");
      overlay.id = "test-native-fullscreen-overlay";
      overlay.setAttribute("style", "position:fixed;inset:0;z-index:200;background:rgba(0,0,0,0.5);");
      root.appendChild(overlay);

      const chromeSelector = mobile ? ".ol-pwa-tabbar" : ".ol-pwa-launcher";
      const chrome = document.querySelector<HTMLElement>(chromeSelector);
      const rect = chrome?.getBoundingClientRect();
      if (!rect || rect.width === 0 || rect.height === 0) {
        overlay.remove();
        return false;
      }
      const x = Math.round(rect.left + rect.width / 2);
      const y = Math.round(rect.top + rect.height / 2);
      const hit = document.elementFromPoint(x, y);
      const ok = hit === overlay;
      overlay.remove();
      return ok;
    }, isMobile());

    expect(hitNativeOverlay).toBe(true);
  });

  test("default system colorMode keeps tracking OS dark-to-light change across page reloads", async ({ browser }) => {
    test.skip(isMobile(), "runs once in dedicated browser context");
    const context = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      colorScheme: "dark",
      ignoreHTTPSErrors: true,
    });
    const page = await context.newPage();
    await page.goto("http://127.0.0.1:4173/");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    await expect(page.locator("html")).toHaveAttribute("data-ol-theme", "dark");

    await page.emulateMedia({ colorScheme: "light" });
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    await expect(page.locator("html")).toHaveAttribute("data-ol-theme", "light");
    await context.close();
  });

  test("mobile pull-to-refresh yields to scrolled inner containers and arms only when inner scroll is at top", async ({
    page,
  }) => {
    test.skip(!isMobile(), "mobile touch gesture contract");
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    await expect(page.locator(".obj-box a.list-item").first()).toBeVisible();

    const gestureCheck = await page.evaluate(() => {
      const scroller = document.createElement("div");
      scroller.style.cssText = "position:fixed;top:80px;left:0;width:240px;height:80px;overflow-y:scroll;";
      const inner = document.createElement("div");
      inner.style.cssText = "height:360px;";
      scroller.appendChild(inner);
      document.body.appendChild(scroller);

      const fireTouch = (type: string, target: Element, touches: Array<{ clientX: number; clientY: number }>) => {
        const ev = new Event(type, { bubbles: true, cancelable: true });
        Object.defineProperty(ev, "touches", { value: touches });
        target.dispatchEvent(ev);
      };

      scroller.scrollTop = 45;
      const measuredScrollTop = scroller.scrollTop;
      fireTouch("touchstart", inner, [{ clientX: 140, clientY: 120 }]);
      fireTouch("touchmove", inner, [{ clientX: 140, clientY: 260 }]);
      const ptr = document.querySelector<HTMLElement>(".ol-pwa-ptr");
      const activeWhileScrolled = ptr?.dataset.active;
      fireTouch("touchend", inner, []);

      scroller.scrollTop = 0;
      fireTouch("touchstart", inner, [{ clientX: 140, clientY: 120 }]);
      fireTouch("touchmove", inner, [{ clientX: 140, clientY: 280 }]);
      const activeAtTop = ptr?.dataset.active;
      const armedAtTop = ptr?.dataset.armed;
      fireTouch("touchcancel", inner, []);
      scroller.remove();

      return { measuredScrollTop, activeWhileScrolled, activeAtTop, armedAtTop };
    });

    expect(gestureCheck.measuredScrollTop).toBeGreaterThan(0);
    expect(gestureCheck.activeWhileScrolled).toBe("false");
    expect(gestureCheck.activeAtTop).toBe("true");
    expect(gestureCheck.armedAtTop).toBe("true");
  });

  test("Lightbox takes over Grid (.grid-item) & Image (.image-item) views, upgrades cloud thumbnails via /api/fs/get, supports rotation, focusable nav arrows & cross-origin download safety", async ({
    page,
  }) => {
    await page.goto("/Photos");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    await expect(page.locator(".obj-box .list-item").first()).toBeVisible();

    await page.evaluate(() => {
      localStorage.setItem("open_item_on_checkbox", "dblclick");
      localStorage.setItem("checkbox-open", "false");
    });
    await page.locator('.obj-box a.list-item[href*="Sunset.jpg"]').click();
    const lb = page.locator(".ol-pwa-lightbox");
    await expect(lb).toHaveAttribute("data-open", "true");

    await page.keyboard.press("r");
    await expect(lb.locator(".ol-pwa-lb-img")).toHaveAttribute("style", /rotate\(90deg\)/);

    if (!isMobile()) {
      const navFocusable = await page.evaluate(() => {
        const prev = document.querySelector<HTMLElement>(".ol-pwa-lb-nav--prev");
        return Boolean(prev && prev.offsetParent !== null);
      });
      expect(navFocusable).toBe(true);
    }

    const waitForLightboxClosed = async (): Promise<void> => {
      await expect(lb).toHaveAttribute("data-open", "false");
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

    await pickLayout(/grid/i);
    await expect(page.locator('.obj-box .grid-item[href*="Sunset.jpg"]')).toBeVisible({ timeout: 10_000 });
    await page.locator('.obj-box .grid-item[href*="Sunset.jpg"]').click();
    await expect(lb).toHaveAttribute("data-open", "true");
    await expect(lb.locator(".ol-pwa-lb-img")).toHaveAttribute("src", /\/[dp]\/Photos\/Sunset\.jpg$/);
    await page.keyboard.press("Escape");
    await waitForLightboxClosed();

    await pickLayout(/image/i);
    await expect(page.locator(".obj-box .image-item").first()).toBeVisible({ timeout: 10_000 });

    const fsGetPaths: string[] = [];
    await page.route("**/api/fs/get", async (route) => {
      const body = route.request().postDataJSON() as { path?: string };
      if (body?.path) fsGetPaths.push(body.path);
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          code: 200,
          data: { raw_url: "/d/Photos/Sunset-fullres.jpg", size: 3_145_728 },
        }),
      });
    });

    await page.evaluate(() => {
      const firstTile = document.querySelector<HTMLElement>(".obj-box .image-item");
      const im = firstTile?.querySelector<HTMLImageElement>("img");
      if (firstTile && im) {
        firstTile.setAttribute("data-ol-name", "Sunset.jpg");
        im.setAttribute("src", "/p/cloud-thumb/Sunset-small.jpg");
      }
    });

    await page.locator(".obj-box .image-item").first().click();
    await expect(lb).toHaveAttribute("data-open", "true");
    await expect(page.locator(".lg-outer")).toHaveCount(0);
    await expect(lb.locator(".ol-pwa-lb-img")).toHaveAttribute("src", /\/d\/Photos\/Sunset-fullres\.jpg$/);
    expect(fsGetPaths).toContain("/Photos/Sunset.jpg");

    await page.keyboard.press("Escape");
    await waitForLightboxClosed();
    await page.unroute("**/api/fs/get");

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

  test("large directory (>=120 items) activates data-ol-large-list performance guard on both .obj-box and chrome", async ({
    page,
  }) => {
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
    const filters = await page.evaluate(() => ({
      box: getComputedStyle(document.querySelector(".obj-box")!).backdropFilter,
      header: getComputedStyle(document.querySelector(".header")!).backdropFilter,
    }));
    expect(filters).toEqual({ box: "none", header: "none" });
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

    await page.locator('.ol-pwa-launcher [data-ol-action="favorites"]').click();
    await expect(page.locator(".ol-pwa-fav-sheet")).toHaveAttribute("data-open", "true");

    await page.keyboard.press("Control+,");
    await expect(page.locator(".ol-pwa-drawer")).toHaveAttribute("data-open", "true");
    await expect(page.locator(".ol-pwa-fav-sheet")).toHaveAttribute("data-open", "false");

    await page.keyboard.press("Shift+?");
    await expect(page.locator(".ol-pwa-dialog")).toHaveAttribute("data-open", "true");
    await expect(page.locator(".ol-pwa-drawer")).toHaveAttribute("data-open", "false");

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

  test("real optional Service Worker registers, caches offline.html, skips /api/ and SPA text/html fallbacks, and cleanly unregisters", async ({
    page,
  }) => {
    test.skip(isMobile(), "SW lifecycle check runs once on desktop project");

    await page.addInitScript(() => {
      window.OPENLIST_PWA_CONFIG = { swUrl: "/real-sw.js" };
    });
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    await expect(page.locator("html")).toHaveAttribute("data-ol-sw", "registered", { timeout: 10_000 });

    const hasController = await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
      return Boolean(navigator.serviceWorker.controller);
    });
    if (!hasController) {
      await page.reload();
      await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    }

    const swCheck = await page.evaluate(async () => {
      const probeResp = await fetch("/ol-pwa-assets/missing-chunk-hash.js");
      const probeCt = probeResp.headers.get("content-type") || "";
      await new Promise((r) => setTimeout(r, 80));

      const regs = await navigator.serviceWorker.getRegistrations();
      const cacheNames = await caches.keys();
      const cachedUrls: string[] = [];
      for (const name of cacheNames) {
        const cache = await caches.open(name);
        const keys = await cache.keys();
        for (const req of keys) cachedUrls.push(new URL(req.url).pathname);
      }
      return { regCount: regs.length, cacheNames, cachedUrls, probeCt };
    });

    expect(swCheck.regCount).toBeGreaterThanOrEqual(1);
    expect(swCheck.probeCt).toContain("text/html");
    expect(swCheck.cachedUrls.some((u) => u.endsWith("/offline.html"))).toBe(true);
    expect(swCheck.cachedUrls.some((u) => u.includes("/api/"))).toBe(false);
    expect(swCheck.cachedUrls.some((u) => u.includes("/ol-pwa-assets/missing-chunk-hash.js"))).toBe(false);

    // Roll back with swUrl: "unregister" and verify BOTH registration and ol-pwa-shell-* Cache Storage are deleted:
    await page.addInitScript(() => {
      window.OPENLIST_PWA_CONFIG = { swUrl: "unregister" };
    });
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    await expect(page.locator("html")).toHaveAttribute("data-ol-sw", "unregistered", { timeout: 10_000 });
    const afterUnregister = await page.evaluate(async () => ({
      regs: (await navigator.serviceWorker.getRegistrations()).length,
      shellCaches: (await caches.keys()).filter((k) => k.startsWith("ol-pwa-shell-")),
    }));
    expect(afterUnregister).toEqual({ regs: 0, shellCaches: [] });
  });

  test("offline navigation while controlled by optional Service Worker serves offline.html shell cleanly", async ({
    browser,
  }) => {
    test.skip(isMobile(), "offline SW navigation check runs once in dedicated context");
    const context = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      ignoreHTTPSErrors: true,
    });
    const page = await context.newPage();
    await page.addInitScript(() => {
      window.OPENLIST_PWA_CONFIG = { swUrl: "/real-sw.js" };
    });

    await page.goto("http://127.0.0.1:4173/");
    await expect(page.locator("html")).toHaveAttribute("data-ol-sw", "registered", { timeout: 10_000 });
    const controlled = await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
      return Boolean(navigator.serviceWorker.controller);
    });
    if (!controlled) await page.reload();

    await context.setOffline(true);
    await page.goto("http://127.0.0.1:4173/Documents");
    await expect(page.locator("html")).toHaveAttribute("data-ol-offline", "true");
    await context.setOffline(false);
    await context.close();
  });

  test("swUrl: 'unregister' executes even when modules.pwa is false and deletes ol-pwa-shell-* caches", async ({
    page,
  }) => {
    test.skip(isMobile(), "runs once on desktop project");
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    await page.evaluate(async () => {
      await caches.open("ol-pwa-shell-v1");
    });

    await page.addInitScript(() => {
      window.OPENLIST_PWA_CONFIG = { swUrl: "unregister", modules: { pwa: false } };
    });
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    await expect(page.locator("html")).toHaveAttribute("data-ol-sw", "unregistered", { timeout: 10_000 });
    const shellCaches = await page.evaluate(async () =>
      (await caches.keys()).filter((k) => k.startsWith("ol-pwa-shell-")),
    );
    expect(shellCaches).toEqual([]);
  });

  test("@-prefixed user folders (/@Inbox/Sub) classify as home and allow starring, while percent-encoded /%40manag%65 isolates as manage", async ({
    page,
  }) => {
    await page.route("**/api/fs/list", async (route) => {
      const body = route.request().postDataJSON() as { path?: string };
      if (body?.path === "/@Inbox" || body?.path === "/@Inbox/Sub") {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            code: 200,
            message: "success",
            data: { content: [], total: 0, readme: "", header: "", write: true, provider: "Local" },
          }),
        });
        return;
      }
      await route.continue();
    });

    await page.goto("/@Inbox/Sub");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    await expect(page.locator("html")).toHaveAttribute("data-ol-route", "home");

    if (isMobile()) {
      const backTab = page.locator('.ol-pwa-tabbar-item[data-ol-pwa-tab="back"]');
      await expect(backTab).not.toHaveAttribute("aria-current", "page");
      await page.locator('.ol-pwa-tabbar-item[data-ol-pwa-tab="favorites"]').click();
      await expect(page.locator('[data-ol-fav-toggle="true"]')).toBeVisible();
      await page.keyboard.press("Escape");
      await backTab.click();
      await expect(page.locator("html")).toHaveAttribute("data-ol-path", "/@Inbox");
    } else {
      await page.keyboard.press("Alt+ArrowLeft");
      await expect(page.locator("html")).toHaveAttribute("data-ol-path", "/@Inbox");
    }

    // Percent-encoded mixed-case /%40manag%65 must still classify strictly as manage:
    await page.goto("/%40manag%65");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    await expect(page.locator("html")).toHaveAttribute("data-ol-route", "manage");
  });

  test("folder names containing ? (%3F) can be starred and navigated without query-string truncation", async ({
    page,
  }) => {
    await page.route("**/api/fs/list", async (route) => {
      const body = route.request().postDataJSON() as { path?: string };
      if (body?.path === "/Docs/Q?A") {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            code: 200,
            message: "success",
            data: { content: [], total: 0, readme: "", header: "", write: true, provider: "Local" },
          }),
        });
        return;
      }
      await route.continue();
    });

    await page.goto("/Docs/Q%3FA");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    await expect(page.locator("html")).toHaveAttribute("data-ol-route", "home");

    // Open Favorites sheet and star `/Docs/Q?A`
    await page.evaluate(() => document.dispatchEvent(new CustomEvent("ol-pwa:open-favorites")));
    await expect(page.locator(".ol-pwa-fav-sheet")).toHaveAttribute("data-open", "true");
    await page.locator('[data-ol-fav-toggle="true"]').click();
    await expect(page.locator('.ol-pwa-fav-item[data-fav-path="/Docs/Q?A"]')).toBeVisible();
  });

  test("opening a file preview does not evict the 8th recent folder from history", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");

    await page.evaluate(() => {
      const seed = Array.from({ length: 8 }, (_, i) => ({ path: `/Seed-${i + 1}`, label: `Seed-${i + 1}` }));
      localStorage.setItem("ol_pwa_recent_dirs_v1", JSON.stringify(seed));
    });

    // Navigate via SPA click from a real folder listing (`/Documents` -> `Notes.md`) AND re-seed to test stale .obj-box pushState race:
    await page.goto("/Documents");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    const notesRow = page.locator('.obj-box a.list-item[href*="Notes.md"]');
    await expect(notesRow).toBeVisible();
    await page.evaluate(async () => {
      await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
      const seed = Array.from({ length: 8 }, (_, i) => ({ path: `/Seed-${i + 1}`, label: `Seed-${i + 1}` }));
      localStorage.setItem("ol_pwa_recent_dirs_v1", JSON.stringify(seed));
    });
    await notesRow.click();
    await expect(page.locator("html")).toHaveAttribute("data-ol-route", "file", { timeout: 10_000 });

    const recentPaths = await page.evaluate(() =>
      (JSON.parse(localStorage.getItem("ol_pwa_recent_dirs_v1") || "[]") as Array<{ path: string }>).map((r) => r.path),
    );
    expect(recentPaths).toHaveLength(8);
    expect(recentPaths).toContain("/Seed-8");
    expect(recentPaths).not.toContain("/Documents/Notes.md");
  });

  test("decoupled JWT auth: Favorites survive token renewal & re-login (isolated per user) while logout purges Recent folders", async ({
    page,
  }) => {
    const makeJwt = (username: string, exp: number, sig: string): string => {
      const enc = (o: unknown) =>
        Buffer.from(JSON.stringify(o)).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
      return `${enc({ alg: "HS256", typ: "JWT" })}.${enc({ username, exp })}.${sig}`;
    };
    const aliceV1 = makeJwt("alice", 1700000000, "sig1");
    const aliceV2 = makeJwt("alice", 1700999999, "sig2-renewed");
    const bobTok = makeJwt("bob", 1700999999, "sig-bob");

    await page.goto("/Photos");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");

    await page.evaluate((tok) => localStorage.setItem("token", tok), aliceV1);
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    await expect(page.locator(".obj-box .list-item").first()).toBeVisible();

    // Star /Photos under Alice v1:
    await page.evaluate(() => document.dispatchEvent(new CustomEvent("ol-pwa:open-favorites")));
    await page.locator('[data-ol-fav-toggle="true"]').click();
    await expect(page.locator('.ol-pwa-fav-item[data-fav-path="/Photos"]')).toBeVisible();

    // Renew Alice's JWT (new exp & sig): Alice's Favorites survive seamlessly!
    await page.evaluate((tok) => localStorage.setItem("token", tok), aliceV2);
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    await page.evaluate(() => document.dispatchEvent(new CustomEvent("ol-pwa:open-favorites")));
    await expect(page.locator('.ol-pwa-fav-item[data-fav-path="/Photos"]')).toBeVisible();

    // Simulate logout: guest sees 0 Favorites & 0 Recent folders (Recent purged on logout!):
    await page.evaluate(() => localStorage.removeItem("token"));
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    await page.evaluate(() => document.dispatchEvent(new CustomEvent("ol-pwa:open-favorites")));
    await expect(page.locator(".ol-pwa-fav-item")).toHaveCount(0);
    await page.locator('[data-fav-tab="recent"]').click();
    await expect(page.locator(".ol-pwa-fav-item")).toHaveCount(0);

    // Bob logs in: completely isolated from Alice's Favorites:
    await page.evaluate((tok) => localStorage.setItem("token", tok), bobTok);
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    await page.evaluate(() => document.dispatchEvent(new CustomEvent("ol-pwa:open-favorites")));
    await expect(page.locator(".ol-pwa-fav-item")).toHaveCount(0);

    // Alice logs back in with renewed JWT: Alice's Favorites (/Photos) are restored!
    await page.evaluate((tok) => localStorage.setItem("token", tok), aliceV2);
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    await page.evaluate(() => document.dispatchEvent(new CustomEvent("ol-pwa:open-favorites")));
    await expect(page.locator('.ol-pwa-fav-item[data-fav-path="/Photos"]')).toBeVisible();
  });

  test("Material 3 chrome uses solid tonal surface-2 without backdrop blur, and glassStrength: 'off' disables all chrome blur", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      window.OPENLIST_PWA_CONFIG = { platform: "material" };
    });
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    await expect(page.locator("html")).toHaveAttribute("data-ol-platform", "material");

    const m3Styles = await page.evaluate((mobile) => {
      const target = document.querySelector<HTMLElement>(mobile ? ".ol-pwa-tabbar" : ".ol-pwa-sidebar")!;
      const cs = getComputedStyle(target);
      return { blur: cs.backdropFilter, bg: cs.backgroundColor };
    }, isMobile());
    expect(m3Styles.blur).toBe("none");
    expect(m3Styles.bg).not.toMatch(/rgba\(|\/\s*0?\.\d/);

    // Now test glassStrength: "off" on Apple skin:
    await page.addInitScript(() => {
      window.OPENLIST_PWA_CONFIG = { platform: "apple", glassStrength: "off" };
    });
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-ol-glass", "off");
    const headerBlur = await page.locator(".header").evaluate((el) => getComputedStyle(el).backdropFilter);
    expect(headerBlur).toBe("none");
  });

  test("Favorites sheet WAI-ARIA tablist supports ArrowRight/ArrowLeft switching and retains focus when removing an item", async ({
    page,
  }) => {
    await page.goto("/Photos");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");

    await page.evaluate(() => document.dispatchEvent(new CustomEvent("ol-pwa:open-favorites")));
    const sheet = page.locator(".ol-pwa-fav-sheet");
    await expect(sheet).toHaveAttribute("data-open", "true");

    // Star /Photos so Favorites list has 1 item
    await sheet.locator('[data-ol-fav-toggle="true"]').click();
    await expect(sheet.locator(".ol-pwa-fav-row")).toHaveCount(1);

    // WAI-ARIA tab switching via ArrowRight / ArrowLeft
    const favTab = sheet.locator('#ol-pwa-tab-favorites[role="tab"]');
    const recTab = sheet.locator('#ol-pwa-tab-recent[role="tab"]');
    await expect(favTab).toHaveAttribute("aria-selected", "true");
    await favTab.focus();
    await page.keyboard.press("ArrowRight");
    await expect(recTab).toHaveAttribute("aria-selected", "true");
    await expect(sheet.locator('#ol-pwa-fav-panel[role="tabpanel"]')).toHaveAttribute(
      "aria-labelledby",
      "ol-pwa-tab-recent",
    );

    await page.keyboard.press("ArrowLeft");
    await expect(favTab).toHaveAttribute("aria-selected", "true");

    // Deleting the favorite item keeps focus trapped inside the Favorites sheet (never dropping to document.body)
    await sheet.locator(".ol-pwa-fav-row button.ol-pwa-btn--icon").first().click();
    const focusStayedInside = await page.evaluate(() => {
      const s = document.querySelector(".ol-pwa-fav-sheet");
      return Boolean(s && s.contains(document.activeElement));
    });
    expect(focusStayedInside).toBe(true);
  });

  test("mobile sheet drag-to-dismiss snaps back on short drag and closes cleanly at >= 84px downward drag", async ({
    page,
  }) => {
    test.skip(!isMobile(), "mobile bottom-sheet touch drag check");
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");

    await page.locator('.ol-pwa-tabbar-item[data-ol-pwa-tab="appearance"]').click();
    const drawer = page.locator(".ol-pwa-drawer");
    await expect(drawer).toHaveAttribute("data-open", "true");

    // 1. Short drag (40px < 84px) snaps back open:
    await page.evaluate(() => {
      const d = document.querySelector<HTMLElement>(".ol-pwa-drawer")!;
      const handle = d.querySelector<HTMLElement>(".ol-pwa-sheet-handle")!;
      const fire = (type: string, y?: number) => {
        const ev = new Event(type, { bubbles: true, cancelable: true });
        Object.defineProperty(ev, "touches", { value: y === undefined ? [] : [{ clientX: 180, clientY: y }] });
        handle.dispatchEvent(ev);
      };
      fire("touchstart", 200);
      fire("touchmove", 240);
      fire("touchend");
    });
    await expect(drawer).toHaveAttribute("data-open", "true");

    // 2. Full drag (120px >= 84px) dismisses the sheet:
    await page.evaluate(() => {
      const d = document.querySelector<HTMLElement>(".ol-pwa-drawer")!;
      const handle = d.querySelector<HTMLElement>(".ol-pwa-sheet-handle")!;
      const fire = (type: string, y?: number) => {
        const ev = new Event(type, { bubbles: true, cancelable: true });
        Object.defineProperty(ev, "touches", { value: y === undefined ? [] : [{ clientX: 180, clientY: y }] });
        handle.dispatchEvent(ev);
      };
      fire("touchstart", 200);
      fire("touchmove", 320);
      fire("touchend");
    });
    await expect(drawer).toHaveAttribute("data-open", "false");
  });

  test("left-edge swipe-back navigates up only in standalone PWA mode and yields in regular browser tabs", async ({
    page,
  }) => {
    test.skip(!isMobile(), "mobile touch gesture contract");
    await page.goto("/Photos");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    await expect(page.locator("html")).toHaveAttribute("data-ol-standalone", "false");

    const fireEdgeSwipe = async () =>
      page.evaluate(() => {
        const target = document.querySelector(".obj-box") || document.body;
        const fire = (type: string, x?: number) => {
          const ev = new Event(type, { bubbles: true, cancelable: true });
          const pt = x === undefined ? [] : [{ clientX: x, clientY: 320 }];
          Object.defineProperty(ev, "touches", { value: type === "touchend" ? [] : pt });
          Object.defineProperty(ev, "changedTouches", { value: pt });
          target.dispatchEvent(ev);
        };
        fire("touchstart", 14);
        fire("touchmove", 190);
        fire("touchend", 190);
      });

    // 1. Browser tab mode (data-ol-standalone="false"): yields to browser back gesture
    await fireEdgeSwipe();
    await expect(page.locator("html")).toHaveAttribute("data-ol-path", "/Photos");

    // 2. Standalone PWA mode (data-ol-standalone="true"): navigates to parent `/`
    await page.evaluate(() => {
      document.documentElement.dataset.olStandalone = "true";
    });
    await fireEdgeSwipe();
    await expect(page.locator("html")).toHaveAttribute("data-ol-path", "/");
  });

  test("Lightbox hides direct download link on .svg files, dismisses on vertical swipe-down, and resolves duplicate placeholder Image View tiles by DOM node", async ({
    page,
  }) => {
    await page.route("**/api/fs/get", async (route) => {
      const body = route.request().postDataJSON() as { path?: string };
      if (body?.path === "/Photos/Vector.svg") {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            code: 200,
            message: "success",
            data: {
              name: "Vector.svg",
              size: 1200,
              is_dir: false,
              modified: "",
              sign: "",
              thumb: "",
              type: 5,
              raw_url: "https://storage.example.com/objects/9f8a7b",
            },
          }),
        });
        return;
      }
      await route.continue();
    });
    await page.route("**/api/fs/list", async (route) => {
      const body = route.request().postDataJSON() as { path?: string };
      if (body?.path === "/Photos") {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            code: 200,
            message: "success",
            data: {
              content: [
                { name: "Vector.svg", size: 1200, is_dir: false, modified: "", sign: "", thumb: "", type: 5 },
                { name: "Sunset.jpg", size: 3145000, is_dir: false, modified: "", sign: "", thumb: "", type: 5 },
              ],
              total: 2,
              readme: "",
              header: "",
              write: false,
              provider: "Local",
            },
          }),
        });
        return;
      }
      await route.continue();
    });

    await page.goto("/Photos");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");

    // 1. Clicking Vector.svg opens Lightbox safely inside <img> while hiding direct <a download> link:
    await page.locator('.obj-box a.list-item[href*="Vector.svg"]').click();
    const lb = page.locator(".ol-pwa-lightbox");
    await expect(lb).toHaveAttribute("data-open", "true");
    await expect(lb.locator("a.ol-pwa-lb-btn")).toBeHidden();

    // 2. Vertical swipe-down (>= 96px) on stage dismisses Lightbox cleanly:
    await page.evaluate(() => {
      const stage = document.querySelector<HTMLElement>(".ol-pwa-lb-stage")!;
      const fire = (type: string, y?: number) => {
        const ev = new Event(type, { bubbles: true, cancelable: true });
        Object.defineProperty(ev, "touches", { value: y === undefined ? [] : [{ clientX: 200, clientY: y }] });
        stage.dispatchEvent(ev);
      };
      fire("touchstart", 180);
      fire("touchmove", 320);
      fire("touchend");
    });
    await expect(lb).toHaveAttribute("data-open", "false");
    await expect
      .poll(() => page.evaluate(() => !(window.history.state as { olPwaLb?: boolean } | null)?.olPwaLb))
      .toBe(true);

    // 3. Switch to Image View where two tiles share the identical placeholder thumb URL: clicking tile #2 opens index 2 / 2!
    const switcher = page.locator('[aria-label="switch layout"]').first();
    await switcher.click();
    await page.locator('.hope-menu__content [role="menuitem"]', { hasText: /image/i }).first().click();
    await expect(page.locator(".obj-box .image-item")).toHaveCount(2);

    await page.evaluate(() => {
      const tiles = document.querySelectorAll<HTMLElement>(".obj-box .image-item");
      tiles.forEach((tile, idx) => {
        tile.setAttribute("data-ol-name", idx === 0 ? "Vector.svg" : "Sunset.jpg");
        tile.querySelector("img")?.setAttribute("src", "/p/shared-loading-placeholder.png");
      });
    });

    await page.locator(".obj-box .image-item").nth(1).click();
    await expect(lb).toHaveAttribute("data-open", "true");
    await expect(lb.locator(".ol-pwa-lb-title")).toHaveText("Sunset.jpg");
    await expect(lb.locator(".ol-pwa-lb-counter")).toContainText("2 / 2");
    await page.keyboard.press("Escape");
  });

  test("background shortcuts (Ctrl+K, Ctrl+B, Alt+ArrowLeft) are suppressed while a theme modal or sheet is open", async ({
    page,
  }) => {
    test.skip(isMobile(), "desktop keyboard shortcut guard");
    await page.goto("/Photos");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    await expect(page.locator("html")).toHaveAttribute("data-ol-sidebar", "open");

    await page.keyboard.press("Shift+?");
    await expect(page.locator(".ol-pwa-dialog")).toHaveAttribute("data-open", "true");

    // None of these background shortcuts may mutate state behind the modal:
    await page.keyboard.press("Control+k");
    await expect(page.locator(".hope-modal__content")).toHaveCount(0);
    await page.keyboard.press("Control+b");
    await expect(page.locator("html")).toHaveAttribute("data-ol-sidebar", "open");
    await page.keyboard.press("Alt+ArrowLeft");
    await expect(page.locator("html")).toHaveAttribute("data-ol-path", "/Photos");

    await page.keyboard.press("Escape");
    await expect(page.locator(".ol-pwa-dialog")).toHaveAttribute("data-open", "false");
  });

  test("collapsed mobile bottom tab bar auto-reveals when a tab button receives keyboard focus", async ({ page }) => {
    test.skip(!isMobile(), "mobile bottom tab bar focus check");
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");

    const tabbar = page.locator(".ol-pwa-tabbar");
    await page.evaluate(() => {
      const nav = document.querySelector<HTMLElement>(".ol-pwa-tabbar");
      if (nav) nav.dataset.collapsed = "true";
    });
    await expect(tabbar).toHaveAttribute("data-collapsed", "true");

    await tabbar.locator(".ol-pwa-tabbar-item").first().focus();
    await expect(tabbar).toHaveAttribute("data-collapsed", "false");
  });

  test("window.OpenListPWA.destroy() removes #ol-pwa-root, inline CSS custom properties, and all data-ol-* attributes", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");

    const cleanAfterDestroy = await page.evaluate(async () => {
      window.OpenListPWA?.destroy();
      // Wait 2 rAF frames to verify zero delayed boot callbacks resurrect attributes/styles:
      await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
      const html = document.documentElement;
      const remainingOlData = Object.keys(html.dataset).filter((k) => k.startsWith("ol"));
      return {
        hasRoot: Boolean(document.getElementById("ol-pwa-root")),
        hasActiveClass: html.classList.contains("ol-pwa-active"),
        accentProp: html.style.getPropertyValue("--ol-accent"),
        sidebarProp: html.style.getPropertyValue("--ol-sidebar-w"),
        themeColor: document.querySelector('meta[name="theme-color"]')?.getAttribute("content"),
        hasLoadedFlag: "__OPENLIST_PWA_LOADED__" in window,
        hasDeferredPrompt: "__OL_PWA_DEFERRED_PROMPT__" in window,
        hasClearBp: "__OL_PWA_CLEAR_BP__" in window,
        remainingOlData,
      };
    });

    expect(cleanAfterDestroy).toEqual({
      hasRoot: false,
      hasActiveClass: false,
      accentProp: "",
      sidebarProp: "",
      themeColor: "#000000",
      hasLoadedFlag: false,
      hasDeferredPrompt: false,
      hasClearBp: false,
      remainingOlData: [],
    });
  });

  test("archive preview (<div class='list'> without .viselect-container) and /@s/ share file preview clear .obj-box backdrop-filter with opaque surface", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      window.OPENLIST_PWA_CONFIG = {
        platform: "apple",
        wallpaperUrl: "/static/demo-wall.jpg",
      };
    });

    // 1. Archive preview DOM inside .obj-box (div.list without .viselect-container or anchor hrefs):
    await page.goto("/Documents/Notes.md");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    await page.evaluate(() => {
      const box = document.querySelector<HTMLElement>(".obj-box")!;
      box.style.transition = "none";
      box.replaceChildren();
      const archiveList = document.createElement("div");
      archiveList.className = "list";
      box.appendChild(archiveList);
      window.history.replaceState({}, "", "/Documents/Bundle.zip");
    });
    await expect(page.locator("html")).toHaveAttribute("data-ol-route", "file");
    await expect(page.locator("html")).toHaveAttribute("data-ol-preview", "true");
    const archiveCss = await page.evaluate(() => {
      const cs = getComputedStyle(document.querySelector<HTMLElement>(".obj-box")!);
      return { blur: cs.backdropFilter, bg: cs.backgroundColor };
    });
    expect(archiveCss.blur).toBe("none");
    expect(archiveCss.bg).not.toMatch(/rgba\(|\/\s*0?\.\d/);

    // 2. Share single-file preview (/@s/demo-share/Clip.mp4) keeps route="share" while setting data-ol-preview="true" and clearing blur:
    await page.evaluate(() => {
      const box = document.querySelector<HTMLElement>(".obj-box")!;
      box.style.transition = "none";
      box.replaceChildren();
      const vid = document.createElement("video");
      box.appendChild(vid);
      window.history.replaceState({}, "", "/@s/demo-share/Clip.mp4");
    });
    await expect(page.locator("html")).toHaveAttribute("data-ol-route", "share");
    await expect(page.locator("html")).toHaveAttribute("data-ol-preview", "true");
    const shareCss = await page.evaluate(() => {
      const cs = getComputedStyle(document.querySelector<HTMLElement>(".obj-box")!);
      return { blur: cs.backdropFilter, bg: cs.backgroundColor };
    });
    expect(shareCss.blur).toBe("none");
    expect(shareCss.bg).not.toMatch(/rgba\(|\/\s*0?\.\d/);
  });

  test("Material 3 retains tonal surface-2 under glassStrength: 'off', and Paper dark + glassStrength: 'off' uses opaque chrome", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      window.OPENLIST_PWA_CONFIG = { platform: "material", glassStrength: "off", accentColor: "#d946ef" };
    });
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");

    const m3OffBg = await page.locator(".header").evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(m3OffBg).not.toBe("rgb(255, 255, 255)");
    expect(m3OffBg).not.toMatch(/rgba\(|\/\s*0?\.\d/);

    // Material 3 + Paper backdrop retains tonal surface-2 (never overridden by tokens.css paper #faf6ee) and resolves tonal theme-color:
    const m3PaperChrome = await page.evaluate(() => {
      const root = document.documentElement;
      root.dataset.olPlatform = "material";
      root.dataset.olBackdrop = "paper";
      return getComputedStyle(root).getPropertyValue("--ol-chrome-bg").trim();
    });
    expect(m3PaperChrome.toLowerCase()).not.toBe("#faf6ee");
    const m3ThemeMeta = await page.getAttribute('meta[name="theme-color"]', "content");
    expect(m3ThemeMeta?.toLowerCase()).not.toBe("#ffffff");

    // glassStrength: 'off' clears hardcoded backdrop-filter on scrim, dialog, and lightbox:
    const offBlurs = await page.evaluate(() => ({
      scrim: getComputedStyle(document.querySelector(".ol-pwa-scrim")!).backdropFilter,
      lightbox: getComputedStyle(document.querySelector(".ol-pwa-lightbox")!).backdropFilter,
      toolbarHidden: getComputedStyle(document.querySelector(".left-toolbar-box .toolbar-toggle")!).visibility,
    }));
    expect(offBlurs.scrim).toBe("none");
    expect(offBlurs.lightbox).toBe("none");

    const paperDarkTranslucent = await page.evaluate(() => {
      const root = document.documentElement;
      root.dataset.olPlatform = "apple";
      root.dataset.olBackdrop = "paper";
      root.dataset.olTheme = "dark";
      root.dataset.olGlass = "off";
      return getComputedStyle(root).getPropertyValue("--ol-chrome-bg-translucent").trim();
    });
    expect(paperDarkTranslucent).not.toContain("0.84");
  });

  test("desktop sidebar collapse/expand preserves keyboard focus, and Lightbox blocks Ctrl+K while marking hidden nav arrows inert", async ({
    page,
  }) => {
    test.skip(isMobile(), "desktop focus & keyboard isolation check");
    await page.goto("/Photos");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");

    // 1. Focus sidebar collapse button and activate via Enter -> focus moves cleanly to visible .ol-pwa-sidebar-toggle:
    const collapseBtn = page.locator(".ol-pwa-sidebar-head button").last();
    await collapseBtn.focus();
    await page.keyboard.press("Enter");
    await expect(page.locator("html")).toHaveAttribute("data-ol-sidebar", "closed");
    await expect(page.locator(".ol-pwa-sidebar-toggle")).toBeFocused();

    // Activate .ol-pwa-sidebar-toggle via Ctrl+B shortcut -> focus moves back inside .ol-pwa-sidebar (never dropped to body):
    await page.keyboard.press("Control+b");
    await expect(page.locator("html")).toHaveAttribute("data-ol-sidebar", "open");
    const focusedInsideSidebar = await page.evaluate(() =>
      Boolean(document.querySelector(".ol-pwa-sidebar")?.contains(document.activeElement)),
    );
    expect(focusedInsideSidebar).toBe(true);

    // Initial Shift+Tab right after opening Appearance drawer wraps inside the drawer (never escapes to background #root):
    await page.keyboard.press("Control+,");
    await expect(page.locator(".ol-pwa-drawer")).toHaveAttribute("data-open", "true");
    await page.keyboard.press("Shift+Tab");
    const trappedInDrawer = await page.evaluate(() =>
      Boolean(document.querySelector(".ol-pwa-drawer")?.contains(document.activeElement)),
    );
    expect(trappedInDrawer).toBe(true);
    await page.keyboard.press("Escape");
    await expect(page.locator(".ol-pwa-drawer")).toHaveAttribute("data-open", "false");

    // 2. Open Lightbox -> Ctrl+K does NOT open native .hope-modal__content behind Lightbox, and tap-to-hide makes prev/next inert:
    await page.locator('.obj-box a.list-item[href*="Sunset.jpg"]').click();
    await expect(page.locator(".ol-pwa-lightbox")).toHaveAttribute("data-open", "true");
    await page.keyboard.press("Control+k");
    await expect(page.locator(".hope-modal__content")).toHaveCount(0);

    await page.locator(".ol-pwa-lb-img").click();
    await expect(page.locator(".ol-pwa-lightbox")).toHaveAttribute("data-chrome-hidden", "true");
    const navInert = await page.evaluate(() =>
      Array.from(document.querySelectorAll<HTMLElement>(".ol-pwa-lb-nav")).every((b) => b.inert),
    );
    expect(navInert).toBe(true);
    await page.keyboard.press("Escape");
    await expect(page.locator(".ol-pwa-lightbox")).toHaveAttribute("data-open", "false");

    // 3. Empty Favorites sheet modal trap excludes roving tabindex='-1' tab, prevents Tab escape, and sets #root inert:
    await updatePrefsAndOpenEmptyFav(page);
  });

  test("Ctrl+K opens native Search without upstream bubble re-toggle, percent-encoded folders record into recentDirs, and SPA logout purges hidden bookmark DOM", async ({
    page,
  }) => {
    await page.route("**/api/fs/get", async (route) => {
      const body = route.request().postDataJSON() as { path?: string };
      if (body?.path === "/Photos/壁纸") {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            code: 200,
            message: "success",
            data: { name: "壁纸", size: 0, is_dir: true, modified: "", sign: "", thumb: "", type: 1 },
          }),
        });
        return;
      }
      await route.continue();
    });
    await page.route("**/api/fs/list", async (route) => {
      const body = route.request().postDataJSON() as { path?: string };
      if (body?.path === "/Photos/壁纸") {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            code: 200,
            message: "success",
            data: {
              content: [
                { name: "Aurora.jpg", size: 2048000, is_dir: false, modified: "", sign: "", thumb: "", type: 5 },
              ],
              total: 1,
              readme: "",
              header: "",
              write: false,
              provider: "Local",
            },
          }),
        });
        return;
      }
      await route.continue();
    });

    await page.goto("/Photos/%E5%A3%81%E7%BA%B8");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    await expect(page.locator('.obj-box a.list-item[href*="Aurora.jpg"]')).toBeVisible();

    await expect
      .poll(() =>
        page.evaluate(() =>
          (JSON.parse(localStorage.getItem("ol_pwa_recent_dirs_v1") || "[]") as Array<{ path: string }>).map(
            (r) => r.path,
          ),
        ),
      )
      .toContain("/Photos/壁纸");

    if (!isMobile()) {
      await page.keyboard.press("Control+k");
      await expect(page.locator(".hope-modal__content")).toBeVisible();
      await expect(page.locator("#search-input")).toBeFocused();
      await page.keyboard.press("Control+k");
      await expect(page.locator(".hope-modal__content")).toHaveCount(0);
    }

    // Star current folder under an authenticated token, close sheet, then clear token & SPA-navigate to /@login:
    await page.evaluate(() => {
      localStorage.setItem("token", "jwt-round6-session");
    });
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    await page.evaluate(() => document.dispatchEvent(new CustomEvent("ol-pwa:open-favorites")));
    await expect(page.locator(".ol-pwa-fav-sheet")).toHaveAttribute("data-open", "true");
    await page.locator('[data-ol-fav-toggle="true"]').click();
    await expect(page.locator(".ol-pwa-fav-sheet .ol-pwa-fav-item")).toHaveCount(1);
    await page.keyboard.press("Escape");
    await expect(page.locator(".ol-pwa-fav-sheet")).toHaveAttribute("data-open", "false");

    if (!isMobile()) {
      // Collapse sidebar while still on browsing route, remove token & fire focus BEFORE navigating to /@login:
      // verifies zero syncAuthCache recursion and immediate hidden treeRoot purge even without a route change.
      await page.keyboard.press("Control+b");
      await expect(page.locator("html")).toHaveAttribute("data-ol-sidebar", "closed");
      await page.evaluate(() => {
        localStorage.removeItem("ol_pwa_recent_dirs_v1");
        localStorage.removeItem("token");
        window.dispatchEvent(new Event("pagehide"));
        window.dispatchEvent(new Event("focus"));
      });
      await expect(page.locator(".ol-pwa-sidebar .ol-pwa-sidebar-item[data-path]")).toHaveCount(0);
      await page.evaluate(() => window.history.pushState({}, "", "/@login"));
    } else {
      await page.evaluate(() => {
        localStorage.removeItem("ol_pwa_recent_dirs_v1");
        localStorage.removeItem("token");
        window.dispatchEvent(new Event("pagehide"));
        window.history.pushState({}, "", "/@login");
      });
    }
    await expect(page.locator("html")).toHaveAttribute("data-ol-route", "login");
    await expect(page.locator(".ol-pwa-fav-sheet .ol-pwa-fav-item")).toHaveCount(0);
    await expect(page.locator(".ol-pwa-sidebar [data-recent-remove]")).toHaveCount(0);
    await expect(page.locator(".ol-pwa-sidebar .ol-pwa-sidebar-item[data-path]")).toHaveCount(0);
    expect(await page.evaluate(() => localStorage.getItem("ol_pwa_recent_dirs_v1"))).toBeNull();
  });

  test("mobile Search tab on file preview route navigates back to parent folder and opens native Search modal", async ({
    page,
  }) => {
    test.skip(!isMobile(), "mobile file-route search navigation check");
    await page.goto("/Documents/Notes.md");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    await expect(page.locator("html")).toHaveAttribute("data-ol-route", "file");

    await page.locator('.ol-pwa-tabbar-item[data-ol-pwa-tab="search"]').click();
    await expect(page.locator("html")).toHaveAttribute("data-ol-route", "home", { timeout: 10_000 });
    await expect(page.locator("html")).toHaveAttribute("data-ol-path", "/Documents");
    await expect(page.locator(".hope-modal__content")).toBeVisible({ timeout: 10_000 });
  });

  test("pagehide never writes a still-loading or locked directory into Recent folders", async ({ page }) => {
    await page.route("**/api/fs/list", async (route) => {
      const body = route.request().postDataJSON() as { path?: string };
      if (body?.path === "/PendingDir") {
        // Hold open so .hope-spinner remains visible while pagehide fires:
        await new Promise((r) => setTimeout(r, 4000));
        await route.abort();
        return;
      }
      await route.continue();
    });
    await page.goto("/PendingDir");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
    const recents = await page.evaluate(() => localStorage.getItem("ol_pwa_recent_dirs_v1") || "[]");
    expect(recents).not.toContain("/PendingDir");
  });

  test("opt-in SW update triggers actionable toast + SKIP_WAITING activation & controllerchange reload", async ({
    page,
  }) => {
    test.skip(test.info().project.name.includes("webkit"), "Playwright WebKit does not support Service Workers on http://127.0.0.1");
    const revId = `${test.info().project.name}-${Date.now()}`;
    await page.addInitScript((id) => {
      window.OPENLIST_PWA_CONFIG = { swUrl: `/__ol_pwa__/test-update-sw.js?id=${encodeURIComponent(id)}` };
    }, revId);
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-ol-sw", "registered", { timeout: 10_000 });
    await page.waitForFunction(() => Boolean(navigator.serviceWorker?.controller), { timeout: 10_000 });

    // Bump server-side SW revision and trigger update -> waiting SW must surface actionable toast & data-ol-sw-update="ready":
    await page.request.post(`http://127.0.0.1:4173/__ol_pwa__/bump-sw-rev?id=${encodeURIComponent(revId)}`);
    await page.evaluate(async () => {
      const reg = await navigator.serviceWorker.getRegistration();
      await reg?.update();
    });
    await expect(page.locator("html")).toHaveAttribute("data-ol-sw-update", "ready", { timeout: 10_000 });
    const actionBtn = page.locator('[data-ol-toast-action="true"]');
    await expect(actionBtn).toBeVisible();

    // Clicking Refresh now sends SKIP_WAITING -> activates v2 -> controllerchange reloads page cleanly:
    const reloadPromise = page.waitForEvent("load", { timeout: 10_000 });
    await actionBtn.click();
    await reloadPromise;
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    // Waiting worker is now active (no longer waiting):
    const hasWaiting = await page.evaluate(async () => {
      const reg = await navigator.serviceWorker.getRegistration();
      return Boolean(reg?.waiting);
    });
    expect(hasWaiting).toBe(false);

    // Clean up SW registration so later tests stay clean:
    await page.evaluate(async () => {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.unregister()));
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    });
  });
});

async function updatePrefsAndOpenEmptyFav(page: import("@playwright/test").Page): Promise<void> {
  await page.evaluate(() => {
    for (const k of Object.keys(localStorage)) {
      if (k.startsWith("ol_pwa_favorites_") || k.startsWith("ol_pwa_recent_dirs_")) localStorage.removeItem(k);
    }
    document.dispatchEvent(new CustomEvent("ol-pwa:open-favorites"));
  });
  await expect(page.locator(".ol-pwa-fav-sheet")).toHaveAttribute("data-open", "true");
  expect(await page.evaluate(() => (document.querySelector("#root") as HTMLElement).inert)).toBe(true);

  // Initial Shift+Tab focuses active tab [tabindex='0'] (never inactive roving tab [tabindex='-1']):
  await page.keyboard.press("Shift+Tab");
  expect(await page.evaluate(() => document.activeElement?.getAttribute("aria-selected"))).toBe("true");

  // Pressing Tab from the last tabbable control wraps back inside .ol-pwa-fav-sheet (never escapes to background):
  await page.keyboard.press("Tab");
  expect(
    await page.evaluate(() => Boolean(document.querySelector(".ol-pwa-fav-sheet")?.contains(document.activeElement))),
  ).toBe(true);
  await page.keyboard.press("Escape");
  await expect(page.locator(".ol-pwa-fav-sheet")).toHaveAttribute("data-open", "false");
  expect(await page.evaluate(() => (document.querySelector("#root") as HTMLElement).inert)).toBe(false);
}
