import { expect, test } from "@playwright/test";

const isMobile = (): boolean => test.info().project.name.includes("mobile");

test.describe("chief architect hardening regressions", () => {
  test("allowUserCustomization: false hides customization controls but keeps install card", async ({ page }) => {
    await page.addInitScript(() => {
      window.OPENLIST_PWA_CONFIG = { allowUserCustomization: false };
    });
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");

    if (isMobile()) {
      await page.locator('.ol-pwa-tabbar-item[data-ol-pwa-tab="appearance"]').click();
    } else {
      await page.keyboard.press("Control+,");
    }

    const drawer = page.locator(".ol-pwa-drawer");
    await expect(drawer).toHaveAttribute("data-open", "true");
    await expect(drawer.locator(".ol-pwa-segmented")).toHaveCount(0);
    await expect(drawer.locator(".ol-pwa-install-card")).toBeVisible();
    await expect(drawer.locator(".ol-pwa-drawer-body .ol-pwa-btn")).toHaveCount(0);
  });

  test("wallpaperUrl rejects javascript: scheme and escapes quotes safely", async ({ page }) => {
    await page.addInitScript(() => {
      window.OPENLIST_PWA_CONFIG = { wallpaperUrl: "javascript:alert(1)" };
    });
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    await expect(page.locator("html")).not.toHaveAttribute("data-ol-wallpaper", "true");
  });

  test("shortcuts dialog renders Ctrl on non-Mac (never inverted to Cmd)", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");

    await page.keyboard.press("Shift+?");
    const dialog = page.locator(".ol-pwa-dialog");
    await expect(dialog).toHaveAttribute("data-open", "true");

    const kbdTexts = await dialog.locator(".ol-pwa-kbd").allTextContents();
    // On Linux Chromium test runner, modifier key must be Ctrl, not Cmd.
    expect(kbdTexts).toContain("Ctrl");
    expect(kbdTexts).not.toContain("Cmd");
  });

  test("overflow-x uses clip so sticky header stays functional", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");

    const overflow = await page.evaluate(() => ({
      html: getComputedStyle(document.documentElement).overflowX,
      body: getComputedStyle(document.body).overflowX,
    }));
    expect(overflow.html).toBe("clip");
    expect(overflow.body).toBe("clip");
  });

  test("desktop drawer panel anchors cleanly to the right edge (0px top-right radius) and unified bottom-right dock merges More toolbar", async ({
    page,
  }) => {
    test.skip(isMobile(), "desktop-only drawer & unified dock check");
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");

    // Unified bottom-right dock hosts Appearance + merged More trigger.
    const launcher = page.locator(".ol-pwa-launcher");
    await expect(launcher).toHaveAttribute("data-visible", "true");
    const moreBtn = launcher.locator('[data-ol-action="more"]');
    await expect(moreBtn).toBeVisible();
    await moreBtn.click();
    const toolbar = page.locator(".left-toolbar");
    await expect(toolbar).toBeVisible();
    const stacked = await page.evaluate(() => {
      const dock = document.querySelector(".ol-pwa-launcher")?.getBoundingClientRect();
      const tb = document.querySelector(".left-toolbar")?.getBoundingClientRect();
      if (!dock || !tb) return null;
      return { aboveDock: tb.bottom <= dock.top + 4, rightAligned: Math.abs(tb.right - dock.right) <= 12 };
    });
    expect(stacked?.aboveDock, "expanded native toolbar should pop cleanly above bottom-right dock").toBe(true);
    await moreBtn.click();
    await expect(toolbar).toHaveCount(0);

    await launcher.locator('[data-ol-action="appearance"]').click();
    const drawer = page.locator(".ol-pwa-drawer");
    await expect(drawer).toHaveAttribute("data-form", "panel");
    await expect(drawer).toHaveAttribute("data-open", "true");

    for (const skin of ["apple", "material", "fluent"] as const) {
      await drawer.locator(`.ol-pwa-segmented button[data-value="${skin}"]`).click();
      await expect(page.locator("html")).toHaveAttribute("data-ol-platform", skin);
      const geom = await drawer.evaluate((el) => ({
        rightGap: Math.abs(Math.round(el.getBoundingClientRect().right - window.innerWidth)),
        topRightRadius: getComputedStyle(el).borderTopRightRadius,
      }));
      expect(geom.rightGap, `skin=${skin} should slide from right edge`).toBeLessThanOrEqual(1);
      expect(geom.topRightRadius, `skin=${skin} should keep top-right corner flush`).toBe("0px");
    }
  });

  test("desktop sidebar has no nested interactive buttons inside buttons", async ({ page }) => {
    test.skip(isMobile(), "desktop-only sidebar check");
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");

    const nestedCount = await page.evaluate(() => {
      return document.querySelectorAll(".ol-pwa-sidebar button button, .ol-pwa-sidebar button [role='button']").length;
    });
    expect(nestedCount).toBe(0);
  });

  test("mobile list items meet 48px minimum touch target height", async ({ page }) => {
    test.skip(!isMobile(), "mobile-only touch target check");
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");

    const firstRow = page.locator(".list-item").first();
    await expect(firstRow).toBeVisible();
    const minHeight = await firstRow.evaluate((el) => Number.parseFloat(getComputedStyle(el).minHeight));
    expect(minHeight).toBeGreaterThanOrEqual(48);
  });

  test("i18n supports explicit zh and en locales", async ({ page }) => {
    await page.addInitScript(() => {
      window.OPENLIST_PWA_CONFIG = { lang: "en" };
    });
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    await expect(page.locator(".ol-pwa-drawer-title")).toHaveText("Appearance");
  });

  test("site config applies glassStrength and backdropMotion attributes", async ({ page }) => {
    await page.addInitScript(() => {
      window.OPENLIST_PWA_CONFIG = { glassStrength: "strong", backdropMotion: true, backdrop: "mesh" };
    });
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    await expect(page.locator("html")).toHaveAttribute("data-ol-glass", "strong");
    await expect(page.locator("html")).toHaveAttribute("data-ol-backdrop-motion", "true");
    await expect(page.locator("html")).toHaveAttribute("data-ol-backdrop", "mesh");
  });

  test("sub-path base_path strips prefix accurately without false root detection", async ({ page }) => {
    await page.route("**/pan/**", async (route) => {
      const req = route.request();
      if (req.resourceType() === "document") {
        const res = await route.fetch({ url: "http://127.0.0.1:4173/" });
        const html = (await res.text()).replace('base_path: "/"', 'base_path: "/pan"');
        await route.fulfill({ response: res, body: html });
        return;
      }
      await route.continue();
    });
    await page.goto("/pan/Documents");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    await expect(page.locator("html")).toHaveAttribute("data-ol-path", "/Documents");
  });

  test("system colorMode automatically applies dark theme on initial load when OS prefers dark", async ({ browser }) => {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      colorScheme: "dark",
      ignoreHTTPSErrors: true,
    });
    const page = await context.newPage();
    await page.goto("http://127.0.0.1:4173/");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    await expect(page.locator("html")).toHaveAttribute("data-ol-theme", "dark");
    await expect(page.locator("html")).toHaveClass(/hope-ui-dark/);
    const hopeKey = await page.evaluate(() => localStorage.getItem("hope-ui-color-mode"));
    expect(hopeKey).toBe("dark");
    await context.close();
  });

  test("mobile Favorites dock tab opens sheet, stars current folder and persists", async ({ page }) => {
    test.skip(!isMobile(), "mobile-only Favorites dock check");
    await page.goto("/Documents");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");

    await page.locator('.ol-pwa-tabbar-item[data-ol-pwa-tab="favorites"]').click();
    const sheet = page.locator(".ol-pwa-fav-sheet");
    await expect(sheet).toHaveAttribute("data-open", "true");

    await sheet.locator('[data-ol-fav-toggle="true"]').click();
    await expect(sheet.locator('[data-fav-path="/Documents"]')).toBeVisible();

    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    await page.locator('.ol-pwa-tabbar-item[data-ol-pwa-tab="favorites"]').click();
    await expect(page.locator('.ol-pwa-fav-sheet [data-fav-path="/Documents"]')).toBeVisible();
  });

  test("clicking an image opens native-style Lightbox without route jump and supports navigation & Esc close", async ({ page }) => {
    await page.goto("/Photos");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    await expect(page.locator(".obj-box .list-item").first()).toBeVisible();

    const beforeUrl = page.url();
    await page.locator('.obj-box a.list-item[href*="Sunset.jpg"]').click();

    const lb = page.locator(".ol-pwa-lightbox");
    await expect(lb).toHaveAttribute("data-open", "true");
    expect(page.url()).toBe(beforeUrl);

    await expect(lb.locator(".ol-pwa-lb-title")).toContainText("Sunset.jpg");
    await expect(lb.locator(".ol-pwa-lb-img")).toHaveCSS("opacity", "1");

    // Previous image via keyboard ArrowLeft (Sunset.jpg is 2 / 2 in /Photos)
    await page.keyboard.press("ArrowLeft");
    await expect(lb.locator(".ol-pwa-lb-title")).toContainText("Mountains.png");

    // Mouse wheel zoom + drag-to-pan
    await lb.locator(".ol-pwa-lb-stage").dispatchEvent("wheel", { deltaY: -120 });
    await expect(lb.locator(".ol-pwa-lb-stage")).toHaveAttribute("data-zoomed", "true");
    await page.keyboard.press("0");
    await expect(lb.locator(".ol-pwa-lb-stage")).toHaveAttribute("data-zoomed", "false");

    // Close via Escape
    await page.keyboard.press("Escape");
    await expect(lb).toHaveAttribute("data-open", "false");
    expect(page.url()).toBe(beforeUrl);
  });

  test("list rows enable content-visibility: auto and non-standalone browser does not lock overscroll-behavior-y", async ({ page }) => {
    await page.goto("/Photos");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    await expect(page.locator(".obj-box .list-item").first()).toBeVisible();

    const perf = await page.evaluate(() => {
      const row = document.querySelector(".obj-box .list-item");
      return {
        contentVisibility: row ? getComputedStyle(row).contentVisibility : "",
        overscrollY: getComputedStyle(document.body).overscrollBehaviorY,
      };
    });
    expect(perf.contentVisibility).toBe("auto");
    expect(perf.overscrollY).not.toBe("none");
  });

  test("Lightbox strips sub-path base_path for direct URLs and centers error card on load failure", async ({ page }) => {
    await page.route("**/openlist/d/**", (route) => route.fulfill({ status: 404, body: "not found" }));
    await page.route("**/p/**", (route) => route.fulfill({ status: 404, body: "not found" }));
    await page.goto("/Photos");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    await expect(page.locator(".obj-box .list-item").first()).toBeVisible();
    await page.route("**/api/fs/get", (route) => route.fulfill({ status: 500, body: "{}" }));

    const capturedSrcs: string[] = [];
    page.on("request", (req) => {
      if (req.url().includes("/d/")) capturedSrcs.push(req.url());
    });

    // Simulate a sub-path OpenList instance (base_path="/openlist") with prefixed anchor href
    await page.evaluate(() => {
      (window as unknown as { OPENLIST_CONFIG: Record<string, string> }).OPENLIST_CONFIG = {
        ...(window as unknown as { OPENLIST_CONFIG?: Record<string, string> }).OPENLIST_CONFIG,
        base_path: "/openlist",
      };
      const a = document.querySelector<HTMLAnchorElement>('.obj-box a.list-item[href*="Sunset.jpg"]');
      if (a) a.setAttribute("href", "/openlist/Photos/Sunset.jpg");
    });

    await page.locator('.obj-box a.list-item[href*="Sunset.jpg"]').click();
    const lb = page.locator(".ol-pwa-lightbox");
    await expect(lb).toHaveAttribute("data-open", "true");

    // Must request /openlist/d/Photos/Sunset.jpg (never /openlist/d/openlist/...)
    await expect.poll(() => capturedSrcs.length).toBeGreaterThan(0);
    expect(capturedSrcs[0]).toContain("/openlist/d/Photos/Sunset.jpg");
    expect(capturedSrcs[0]).not.toContain("/d/openlist/");

    // Error card must appear and be horizontally centered
    const errBox = lb.locator(".ol-pwa-lb-error");
    await expect(errBox).toBeVisible();
    const geom = await errBox.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { cx: r.left + r.width / 2, vw: window.innerWidth };
    });
    expect(Math.abs(geom.cx - geom.vw / 2)).toBeLessThanOrEqual(4);
  });

  test("Lightbox falls back to direct /api/fs/get with Authorization token on 401 (v4.2.9 / sign_all NAS)", async ({ page }) => {
    await page.route("**/d/**", (route) => {
      if (!route.request().url().includes("sign=")) {
        return route.fulfill({ status: 401, body: "unauthorized" });
      }
      return route.continue();
    });
    await page.goto("/Photos");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    await expect(page.locator(".obj-box .list-item").first()).toBeVisible();

    // Simulate OpenList v4.2.9 without window.OpenListPlugin
    await page.evaluate(() => {
      delete (window as unknown as { OpenListPlugin?: unknown }).OpenListPlugin;
    });

    await page.locator('.obj-box a.list-item[href*="Sunset.jpg"]').click();
    const lb = page.locator(".ol-pwa-lightbox");
    await expect(lb).toHaveAttribute("data-open", "true");
    // Should recover via POST /api/fs/get -> raw_url (/p/Photos/Sunset.jpg) and display image
    await expect(lb.locator(".ol-pwa-lb-img")).toHaveCSS("opacity", "1");
    await expect(lb.locator(".ol-pwa-lb-error")).toBeHidden();
  });

  test("Lightbox decodes percent-encoded Chinese sub-paths before calling /api/fs/get", async ({ page }) => {
    await page.goto("/Photos");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    await expect(page.locator(".obj-box .list-item").first()).toBeVisible();

    const requestedPaths: string[] = [];
    await page.route("**/api/fs/get", async (route) => {
      const body = route.request().postDataJSON() as { path?: string };
      if (body?.path) requestedPaths.push(body.path);
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ code: 200, data: { raw_url: "/p/Photos/Sunset.jpg?sign=ok123" } }),
      });
    });

    await page.evaluate(() => {
      (window as unknown as { OPENLIST_CONFIG: Record<string, string> }).OPENLIST_CONFIG = {
        ...(window as unknown as { OPENLIST_CONFIG?: Record<string, string> }).OPENLIST_CONFIG,
        base_path: "/openlist",
      };
      const a = document.querySelector<HTMLAnchorElement>('.obj-box a.list-item[href*="Sunset.jpg"]');
      if (a) a.setAttribute("href", "/openlist/%E7%9B%B8%E5%86%8C/%E6%B5%8B%E8%AF%95%E7%9B%AE%E5%BD%95/sample.jpg");
    });

    await page.locator('.obj-box a.list-item[href*="sample.jpg"]').click();
    const lb = page.locator(".ol-pwa-lightbox");
    await expect(lb).toHaveAttribute("data-open", "true");
    await expect(lb.locator(".ol-pwa-lb-img")).toHaveCSS("opacity", "1");
    expect(requestedPaths).toContain("/相册/测试目录/sample.jpg");
  });

  test("default opt-in SW skips /sw.js probe completely (zero 404/405 console noise)", async ({ page }) => {
    const swRequests: string[] = [];
    page.on("request", (req) => {
      if (new URL(req.url()).pathname.endsWith("/sw.js")) swRequests.push(req.url());
    });
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    await expect(page.locator("html")).toHaveAttribute("data-ol-sw", "disabled");
    expect(swRequests).toEqual([]);
  });

  test("manifest audit flags PNG with sizes:'any' instead of falsely reporting SVG ok", async ({ page }) => {
    await page.route("**/manifest.json", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/manifest+json",
        body: JSON.stringify({
          display: "standalone",
          icons: [{ src: "https://example.com/logo.png", sizes: "any", type: "image/png" }],
        }),
      }),
    );
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    await expect
      .poll(async () => page.getAttribute("html", "data-ol-manifest-ok"), { timeout: 10_000 })
      .toBe("false");
  });

  test("Lightbox yields when multi-select checkboxes or dblclick mode are active", async ({ page }) => {
    await page.goto("/Photos");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    await expect(page.locator(".obj-box .list-item").first()).toBeVisible();

    // Simulate OpenList multi-select mode (.hope-checkbox mounted inside .obj-box)
    await page.evaluate(() => {
      const box = document.querySelector(".obj-box");
      if (box) {
        const cb = document.createElement("span");
        cb.className = "hope-checkbox";
        box.appendChild(cb);
      }
      // Prevent default anchor navigation so we stay on /Photos during the assertion
      document.querySelectorAll<HTMLAnchorElement>('.obj-box a.list-item[href*="Sunset.jpg"]').forEach((a) => {
        a.addEventListener("click", (e) => e.preventDefault());
      });
    });

    await page.locator('.obj-box a.list-item[href*="Sunset.jpg"]').click();
    await expect(page.locator(".ol-pwa-lightbox")).toHaveAttribute("data-open", "false");
  });

  test("Chinese browser locale wins over OpenList hardcoded html[lang=en]", async ({ browser }) => {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      locale: "zh-CN",
      hasTouch: false,
      ignoreHTTPSErrors: true,
    });
    const page = await context.newPage();
    await page.goto("http://127.0.0.1:4173/");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    await expect(page.locator(".ol-pwa-drawer-title")).toHaveText("外观与体验");
    await context.close();
  });

  test("Apple skin renders inset hairline dividers on Motion-wrapped list rows", async ({ page }) => {
    await page.addInitScript(() => {
      window.OPENLIST_PWA_CONFIG = { platform: "apple" };
    });
    await page.goto("/Photos");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    await expect(page.locator(".list-item").nth(1)).toBeVisible();

    const divider = await page.evaluate(() => {
      const second = document.querySelectorAll(".list-item")[1];
      if (!second) return null;
      const cs = getComputedStyle(second, "::before");
      return { content: cs.content, height: cs.height };
    });
    expect(divider?.content).toBe('""');
    expect(Number.parseFloat(divider?.height ?? "0")).toBeGreaterThan(0);
  });

  test("tablet/mid-viewport (900px) exposes unified bottom-right dock for Favorites, Appearance and More", async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: { width: 900, height: 800 },
      ignoreHTTPSErrors: true,
    });
    const page = await context.newPage();
    await page.goto("http://127.0.0.1:4173/");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");

    const launcher = page.locator(".ol-pwa-launcher");
    await expect(launcher).toHaveAttribute("data-visible", "true");
    await launcher.locator('[data-ol-action="appearance"]').click();
    await expect(page.locator(".ol-pwa-drawer")).toHaveAttribute("data-open", "true");
    await page.keyboard.press("Escape");
    await expect(page.locator(".ol-pwa-drawer")).toHaveAttribute("data-open", "false");

    await launcher.locator('[data-ol-action="favorites"]').click();
    const favSheet = page.locator(".ol-pwa-fav-sheet");
    await expect(favSheet).toHaveAttribute("data-open", "true");
    await expect(favSheet).toHaveAttribute("data-form", "panel");
    await context.close();
  });

  test("visitor install card never leaks raw English manifestAudit developer errors", async ({ browser }) => {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      locale: "zh-CN",
      hasTouch: false,
      ignoreHTTPSErrors: true,
    });
    const page = await context.newPage();
    await page.route("**/manifest.json", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/manifest+json",
        body: JSON.stringify({
          display: "standalone",
          icons: [{ src: "https://example.com/logo.png", sizes: "any", type: "image/png" }],
        }),
      }),
    );
    await page.goto("http://127.0.0.1:4173/");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    await expect
      .poll(async () => page.getAttribute("html", "data-ol-manifest-ok"), { timeout: 10_000 })
      .toBe("false");

    await page.keyboard.press("Control+,");
    const cardText = await page.locator(".ol-pwa-install-card").textContent();
    expect(cardText).not.toMatch(/missing|no 192px|no <link/i);
    // Desktop non-touch device must also hide the mobile touch gestures toggle.
    await expect(page.locator(".ol-pwa-drawer .ol-pwa-switch")).toHaveCount(0);
    await context.close();
  });

  test("Lightbox forwards browser-password cookie, exposes original download, and closes on browser back", async ({
    page,
  }) => {
    await page.goto("/Photos");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    await expect(page.locator(".obj-box .list-item").first()).toBeVisible();

    const capturedPasswords: string[] = [];
    await page.route("**/api/fs/get", async (route) => {
      const body = route.request().postDataJSON() as { password?: string };
      capturedPasswords.push(body?.password ?? "");
      await route.continue();
    });

    await page.evaluate(() => {
      document.cookie = "browser-password=secret42; path=/";
    });

    const beforeUrl = page.url();
    await page.locator('.obj-box a.list-item[href*="Sunset.jpg"]').click();
    const lb = page.locator(".ol-pwa-lightbox");
    await expect(lb).toHaveAttribute("data-open", "true");
    await expect(lb.locator("a.ol-pwa-lb-btn[download]")).toBeVisible();
    await expect.poll(() => capturedPasswords.length).toBeGreaterThan(0);
    expect(capturedPasswords[0]).toBe("secret42");

    // Simulate Android hardware / edge back button (popstate): closes Lightbox without leaving /Photos.
    await page.goBack();
    await expect(lb).toHaveAttribute("data-open", "false");
    expect(page.url()).toBe(beforeUrl);
  });

  test("mobile bottom tab bar resets collapsed state on route change and clears active tab on drawer close", async ({
    page,
  }) => {
    test.skip(!isMobile(), "mobile-only bottom tab bar regression");
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");

    const bar = page.locator(".ol-pwa-tabbar");
    const appTab = page.locator('.ol-pwa-tabbar-item[data-ol-pwa-tab="appearance"]');
    await appTab.click();
    await expect(page.locator(".ol-pwa-drawer")).toHaveAttribute("data-open", "true");
    await expect(appTab).toHaveAttribute("aria-current", "page");

    await page.keyboard.press("Escape");
    await expect(page.locator(".ol-pwa-drawer")).toHaveAttribute("data-open", "false");
    await expect(appTab).not.toHaveAttribute("aria-current", "page");

    // Simulate scrolled-down collapsed state, then navigate to a short folder: bar must reappear.
    await page.evaluate(() => {
      const node = document.querySelector<HTMLElement>(".ol-pwa-tabbar");
      if (node) node.dataset.collapsed = "true";
    });
    await page.locator(".list-item", { hasText: "Documents" }).first().click();
    await expect(bar).toHaveAttribute("data-collapsed", "false");
  });

  test("recent folders support single-item removal and one-click clear on desktop and mobile", async ({ page }) => {
    await page.goto("/Documents");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    await page.goto("/Movies");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");

    if (isMobile()) {
      await page.locator('.ol-pwa-tabbar-item[data-ol-pwa-tab="favorites"]').click();
      const sheet = page.locator(".ol-pwa-fav-sheet");
      await expect(sheet).toHaveAttribute("data-open", "true");
      await sheet.locator('[data-fav-tab="recent"]').click();
      await expect(sheet.locator('[data-fav-path="/Documents"]')).toBeVisible();
      await expect(sheet.locator('[data-fav-path="/Movies"]')).toBeVisible();

      await sheet.locator('[data-recent-remove="/Movies"]').click();
      await expect(sheet.locator('[data-fav-path="/Movies"]')).toHaveCount(0);
      await expect(sheet.locator('[data-fav-path="/Documents"]')).toBeVisible();

      await sheet.locator('[data-ol-recent-clear="true"]').click();
      await expect(sheet.locator('[data-fav-path="/Documents"]')).toHaveCount(0);
      await expect(sheet.locator('[data-ol-recent-clear="true"]')).toHaveCount(0);
    } else {
      const sidebar = page.locator(".ol-pwa-sidebar");
      await expect(sidebar.locator('[data-recent-remove="/Movies"]')).toBeAttached();
      await expect(sidebar.locator('[data-recent-remove="/Documents"]')).toBeAttached();

      await sidebar.locator('[data-recent-remove="/Movies"]').click({ force: true });
      await expect(sidebar.locator('[data-recent-remove="/Movies"]')).toHaveCount(0);
      await expect(sidebar.locator('[data-recent-remove="/Documents"]')).toBeAttached();

      await sidebar.locator('[data-ol-recent-clear="true"]').click();
      await expect(sidebar.locator('[data-recent-remove="/Documents"]')).toHaveCount(0);
      await expect(sidebar.locator('[data-ol-recent-clear="true"]')).toHaveCount(0);
    }
  });

  test("collapsed expand-sidebar button stays vertically centered inside .header without overlapping .header-left or popping native MediaSidebar", async ({
    page,
  }) => {
    test.skip(isMobile(), "desktop-only header & sidebar geometry regression");
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");

    // Collapse sidebar via Ctrl+B
    await page.keyboard.press("Control+b");
    await expect(page.locator("html")).toHaveAttribute("data-ol-sidebar", "closed");
    const toggle = page.locator(".ol-pwa-sidebar-toggle");
    await expect(toggle).toHaveAttribute("data-visible", "true");

    // Native MediaSidebar (<aside>) and native media sidebar toggle button MUST stay suppressed on file/folder routes even when collapsed!
    const nativeHidden = await page.evaluate(() => {
      const aside = document.querySelector<HTMLElement>("#root > div > aside");
      const mediaBtn = document.querySelector<HTMLElement>('.header-left button[aria-label="media sidebar"]');
      return {
        asideHidden: !aside || getComputedStyle(aside).display === "none",
        mediaBtnHidden: !mediaBtn || getComputedStyle(mediaBtn).display === "none",
      };
    });
    expect(nativeHidden.asideHidden, "native MediaSidebar must not pop open when theme sidebar collapses").toBe(true);
    expect(nativeHidden.mediaBtnHidden, "native media sidebar header button must stay hidden on home/file routes").toBe(
      true,
    );

    // Check vertical centering inside .header across all 3 platform skins.
    await page.locator('.ol-pwa-launcher [data-ol-action="appearance"]').click();
    const drawer = page.locator(".ol-pwa-drawer");
    await expect(drawer).toHaveAttribute("data-open", "true");

    for (const skin of ["apple", "material", "fluent"] as const) {
      await drawer.locator(`.ol-pwa-segmented button[data-value="${skin}"]`).click();
      await expect(page.locator("html")).toHaveAttribute("data-ol-platform", skin);

      const geom = await page.evaluate(() => {
        const h = document.querySelector<HTMLElement>(".header")?.getBoundingClientRect();
        const t = document.querySelector<HTMLElement>(".ol-pwa-sidebar-toggle")?.getBoundingClientRect();
        const l = document.querySelector<HTMLElement>(".header-left")?.getBoundingClientRect();
        const firstChild = Array.from(document.querySelectorAll<HTMLElement>(".header-left > *")).find((n) => getComputedStyle(n).display !== "none" && n.getBoundingClientRect().width > 0)?.getBoundingClientRect();
        if (!h || !t || !l) return null;
        return {
          insideTop: t.top >= h.top,
          insideBottom: t.bottom <= h.bottom,
          centerDelta: Math.abs((t.top + t.height / 2) - (h.top + h.height / 2)),
          logoClearOfToggle: firstChild ? firstChild.left >= t.right + 8 : l.left >= t.right + 8,
        };
      });
      expect(geom).not.toBeNull();
      expect(geom?.insideTop, `skin=${skin} toggle top inside .header`).toBe(true);
      expect(geom?.insideBottom, `skin=${skin} toggle bottom inside .header`).toBe(true);
      expect(geom?.centerDelta ?? 99, `skin=${skin} toggle vertically centered in .header`).toBeLessThanOrEqual(2);
      expect(geom?.logoClearOfToggle, `skin=${skin} toggle must not overlap header logo`).toBe(true);
    }

    await page.keyboard.press("Escape");
    await expect(drawer).toHaveAttribute("data-open", "false");

    // Simulate a full-width header where .header-left starts at x=16px (< 64px): must apply data-ol-header-pad so logo clears toggle.
    await page.evaluate(() => {
      const container = document.querySelector<HTMLElement>(".header > div");
      if (container) { container.style.width = "100%"; container.style.maxWidth = "100%"; }
      window.dispatchEvent(new Event("resize"));
    });
    await expect(page.locator("html")).toHaveAttribute("data-ol-header-pad", "true");
    await expect
      .poll(() =>
        page.evaluate(() => {
          const t = document.querySelector<HTMLElement>(".ol-pwa-sidebar-toggle")?.getBoundingClientRect();
          const firstChild = Array.from(document.querySelectorAll<HTMLElement>(".header-left > *"))
            .find((n) => getComputedStyle(n).display !== "none" && n.getBoundingClientRect().width > 0)
            ?.getBoundingClientRect();
          return Boolean(t && firstChild && firstChild.left >= t.right + 8);
        }),
      )
      .toBe(true);
  });

  test("sidebar directory tree survives repeated collapse/expand/navigate/reload cycles and handles Go nil-slice empty folders without /api/fs/list fallback", async ({
    page,
  }) => {
    test.skip(isMobile(), "desktop-only sidebar tree persistence regression");
    const fsListPaths: string[] = [];
    page.on("request", (req) => {
      if (req.url().includes("/api/fs/list") && req.method() === "POST") {
        try {
          const body = req.postDataJSON() as { path?: string; per_page?: number };
          if (body?.per_page === 0 && body?.path) fsListPaths.push(body.path);
        } catch {
          /* ignore */
        }
      }
    });

    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");

    const docItem = page.locator('.ol-pwa-sidebar-tree .ol-pwa-sidebar-item[data-path="/Documents"]');
    const photosItem = page.locator('.ol-pwa-sidebar-tree .ol-pwa-sidebar-item[data-path="/Photos"]');
    await expect(docItem).toBeVisible();
    await expect(photosItem).toBeVisible();

    // Expand leaf folder /Documents (0 subdirectories -> mock-server returns Go's `data: null`)
    await page.locator('.ol-pwa-sidebar-twisty[data-twisty-path="/Documents"]').click();
    await expect(page.locator(".ol-pwa-sidebar-tree .ol-pwa-sidebar-empty")).toBeVisible();
    // Bridge must NOT fall back to per_page:0 `/api/fs/list` when `/api/fs/dirs` returns `{ code: 200, data: null }`.
    expect(fsListPaths).not.toContain("/Documents");

    // Cycle 1: collapse -> reload (persisted closed state) -> re-expand via in-header button -> tree MUST load!
    await page.locator('.ol-pwa-sidebar-head button').click();
    await expect(page.locator("html")).toHaveAttribute("data-ol-sidebar", "closed");

    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    await expect(page.locator("html")).toHaveAttribute("data-ol-sidebar", "closed");
    await expect(page.locator(".ol-pwa-sidebar-toggle")).toHaveAttribute("data-visible", "true");

    await page.locator(".ol-pwa-sidebar-toggle").click();
    await expect(page.locator("html")).toHaveAttribute("data-ol-sidebar", "open");
    await expect(docItem).toBeVisible();
    await expect(photosItem).toBeVisible();

    // Cycle 2: navigate via tree -> collapse -> navigate in main list -> expand -> tree stays intact
    await photosItem.click();
    await expect(page.locator("html")).toHaveAttribute("data-ol-path", "/Photos");
    await page.keyboard.press("Control+b");
    await expect(page.locator("html")).toHaveAttribute("data-ol-sidebar", "closed");
    await page.goto("/Movies");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    await page.locator(".ol-pwa-sidebar-toggle").click();
    await expect(page.locator('.ol-pwa-sidebar-tree .ol-pwa-sidebar-item[data-path="/Movies"]')).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  test("sidebar directory tree exposes retry UI on /api/fs/dirs 403 and auto-recovers when browser-password cookie unlocks", async ({
    page,
  }) => {
    test.skip(isMobile(), "desktop-only sidebar auth recovery regression");

    await page.route("**/api/fs/dirs", async (route) => {
      const body = route.request().postDataJSON() as { path?: string; password?: string };
      if (body?.path === "/Documents" && body?.password !== "unlock77") {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ code: 403, message: "password is incorrect", data: null }),
        });
        return;
      }
      if (body?.path === "/Documents" && body?.password === "unlock77") {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            code: 200,
            message: "success",
            data: [{ name: "SecretVault", modified: "2026-02-01T00:00:00Z" }],
          }),
        });
        return;
      }
      await route.continue();
    });

    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    await expect(page.locator('.ol-pwa-sidebar-twisty[data-twisty-path="/Documents"]')).toBeVisible();

    // Expanding locked /Documents shows explicit retry button rather than false "No subfolders"
    await page.locator('.ol-pwa-sidebar-twisty[data-twisty-path="/Documents"]').click();
    const retryBtn = page.locator('.ol-pwa-sidebar-retry[data-retry-path="/Documents"]');
    await expect(retryBtn).toBeVisible();

    // Simulate OpenList storing folder password in same-tab `browser-password` cookie (which fires no StorageEvent)
    await page.evaluate(() => {
      document.cookie = "browser-password=unlock77; path=/";
      window.dispatchEvent(new Event("focus"));
    });

    await expect(
      page.locator('.ol-pwa-sidebar-tree .ol-pwa-sidebar-item[data-path="/Documents/SecretVault"]'),
    ).toBeVisible();
  });

  test("file preview purges file path from Recent Folders, stars parent directory, and sidebar Refresh updates in place without page reload", async ({
    page,
  }) => {
    test.skip(isMobile(), "desktop-only file preview bookmarking & sidebar refresh check");
    await page.goto("/Documents");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    await expect(page.locator(".obj-box .list-item").first()).toBeVisible();

    // Click Notes.md to enter file preview
    await page.locator(".obj-box .list-item", { hasText: "Notes.md" }).first().click();
    await expect(page.locator("html")).toHaveAttribute("data-ol-route", "file");

    // Recent Folders must contain /Documents, NOT /Documents/Notes.md
    await expect(page.locator('.ol-pwa-sidebar [data-recent-remove="/Documents"]')).toBeAttached();
    await expect(page.locator('.ol-pwa-sidebar [data-recent-remove="/Documents/Notes.md"]')).toHaveCount(0);

    // Parent folder /Documents stays highlighted in directory tree
    await expect(page.locator('.ol-pwa-sidebar-tree .ol-pwa-sidebar-item[data-path="/Documents"]')).toHaveAttribute(
      "aria-current",
      "page",
    );

    // Clicking sidebar Star button bookmarks /Documents (parent folder), not the file
    await page.locator(".ol-pwa-sidebar-foot button").first().click();
    const favPaths = await page.evaluate(() => {
      const raw = localStorage.getItem("ol_pwa_favorites_v1");
      return raw ? (JSON.parse(raw) as Array<{ path: string }>).map((x) => x.path) : [];
    });
    expect(favPaths).toContain("/Documents");
    expect(favPaths).not.toContain("/Documents/Notes.md");

    // Clicking sidebar Refresh button refreshes tree in place without window.location.reload()
    const beforeOrigin = await page.evaluate(() => performance.timeOrigin);
    await page.locator(".ol-pwa-sidebar-foot button").nth(1).click();
    const afterOrigin = await page.evaluate(() => performance.timeOrigin);
    expect(afterOrigin).toBe(beforeOrigin);
    await expect(page.locator('.ol-pwa-sidebar-tree .ol-pwa-sidebar-item[data-path="/Documents"]')).toBeVisible();
  });

});
