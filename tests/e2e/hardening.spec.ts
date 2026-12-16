import { expect, test, type Page } from "@playwright/test";

const isMobile = (): boolean => test.info().project.name.includes("mobile");

async function openAppearance(page: Page): Promise<void> {
  const tab = page.locator('.ol-pwa-tabbar-item[data-ol-pwa-tab="appearance"]');
  if (await tab.isVisible()) {
    await tab.click();
  } else {
    const dock = page.locator('.ol-pwa-launcher [data-ol-action="appearance"]');
    if (await dock.isVisible()) await dock.click();
    else await page.keyboard.press("Control+,");
  }
  await expect(page.locator(".ol-pwa-drawer")).toHaveAttribute("data-open", "true");
}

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
    // On non-Mac Linux Chromium runner, modifier key must be Ctrl (never inverted to Cmd);
    // on iOS/WebKit (iPhone 14 emulation), modifier key matches Apple symbol ⌘.
    const expectMod = test.info().project.name.includes("webkit") ? "⌘" : "Ctrl";
    expect(kbdTexts).toContain(expectMod);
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
    if (isMobile()) {
      await expect(lb.locator(".ol-pwa-lb-nav").first()).toHaveCSS("display", "none");
    }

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
    await expect(page.locator(".obj-box .list-item").first()).toBeVisible();
    await page.goto("/Movies");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    await expect(page.locator(".obj-box .list-item").first()).toBeVisible();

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


  test("context menu submenus ('Open with' & 'Play with') stay viewport-anchored across skins, corner transit, edge-flips, sibling dismissal & mobile tap", async ({
    page,
  }) => {
    await page.goto("/Documents");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    const notesRow = page.locator(".obj-box .list-item", { hasText: "Notes.md" }).first();
    await expect(notesRow).toBeVisible();

    const rootMenu = page.locator("body > .solid-contextmenu, .solid-contextmenu:not(.solid-contextmenu__submenu)").first();
    const openWithItem = rootMenu.locator(":scope > .solid-contextmenu__item:has(.solid-contextmenu__submenu-arrow)").first();
    const submenu = openWithItem.locator(":scope > .solid-contextmenu__submenu");

    if (isMobile()) {
      const box = await notesRow.boundingBox();
      expect(box).not.toBeNull();
      await notesRow.evaluate(
        (el, pt) => {
          el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, view: window, clientX: pt.x, clientY: pt.y }));
        },
        { x: Math.round(box!.x + 40), y: Math.round(box!.y + box!.height / 2) },
      );
      await expect(rootMenu).toBeVisible();
      // Real touch tap activation must open submenu (without synthetic mouseenter+click self-cancelling!)
      await openWithItem.tap();
      await expect(submenu).toBeVisible();
      const mobileMetrics = await submenu.evaluate((sub) => {
        const itemContent = sub.parentElement?.querySelector(".solid-contextmenu__item__content");
        const sr = sub.getBoundingClientRect();
        const ir = itemContent!.getBoundingClientRect();
        const cs = getComputedStyle(sub);
        const menuCs = getComputedStyle(sub.closest(".solid-contextmenu:not(.solid-contextmenu__submenu)")!);
        return {
          pointerEvents: cs.pointerEvents,
          menuBackdrop: menuCs.backdropFilter,
          menuTransform: menuCs.transform,
          inViewportX: sr.left >= -1 && sr.right <= window.innerWidth + 1,
          topDelta: Math.abs(sr.top - ir.top),
        };
      });
      expect(mobileMetrics.pointerEvents).toBe("auto");
      expect(mobileMetrics.menuBackdrop).toBe("none");
      expect(mobileMetrics.menuTransform).toBe("none");
      expect(mobileMetrics.inViewportX).toBe(true);
      expect(mobileMetrics.topDelta).toBeLessThanOrEqual(1);

      // Second tap on open parent trigger collapses submenu cleanly; re-tapping opens it again
      const triggerBox = await openWithItem.boundingBox();
      await page.touchscreen.tap(triggerBox!.x + 24, triggerBox!.y + triggerBox!.height / 2);
      await expect(submenu).toHaveCount(0);

      // Simulate iOS WebKit hover-first tap (touchstart -> mouseenter opens submenu without synthetic click on Tap 1),
      // then immediately (<100ms) tap a submenu option: Tap 2 must NOT be swallowed!
      await openWithItem.evaluate((el) => {
        el.dispatchEvent(new Event("touchstart", { bubbles: true, cancelable: true }));
        el.dispatchEvent(new Event("touchend", { bubbles: true, cancelable: true }));
        el.dispatchEvent(new MouseEvent("mouseenter", { bubbles: false, cancelable: false }));
      });
      await expect(submenu).toBeVisible();
      await submenu.locator(".solid-contextmenu__item").first().tap();
      await expect(page).toHaveURL(/\/Documents\/Notes\.md\?preview=/);
      await expect(page.locator(".solid-contextmenu")).toHaveCount(0);
      return;
    }

    // 1. Desktop: test immediate hover (0ms after right-click, during 120ms enter fade) across all 3 OS skins
    for (const skin of ["apple", "material", "fluent"] as const) {
      await page.evaluate((s) => {
        document.documentElement.dataset.olPlatform = s;
      }, skin);

      await notesRow.click({ button: "right" });
      await expect(rootMenu).toBeVisible();

      const itemBox = await openWithItem.boundingBox();
      expect(itemBox).not.toBeNull();
      await page.mouse.move(itemBox!.x + itemBox!.width * 0.5, itemBox!.y + itemBox!.height * 0.5);
      await expect(submenu).toBeVisible();

      const metrics = await submenu.evaluate((sub) => {
        const root = sub.closest(".solid-contextmenu:not(.solid-contextmenu__submenu)")!;
        const itemContent = sub.parentElement!.querySelector(".solid-contextmenu__item__content")!;
        const sr = sub.getBoundingClientRect();
        const ir = itemContent.getBoundingClientRect();
        const rootCs = getComputedStyle(root);
        const beforeCs = getComputedStyle(root, "::before");
        return {
          rootBg: rootCs.backgroundColor,
          rootBackdrop: rootCs.backdropFilter,
          rootTransform: rootCs.transform,
          beforeBackdrop: beforeCs.backdropFilter || beforeCs.getPropertyValue("-webkit-backdrop-filter"),
          leftDelta: Math.abs(sr.left - ir.right),
          topDelta: Math.abs(sr.top - ir.top),
        };
      });

      expect(metrics.rootBg, `skin=${skin} root menu background must stay transparent`).toBe("rgba(0, 0, 0, 0)");
      expect(metrics.rootBackdrop, `skin=${skin} root menu must have no backdrop-filter`).toBe("none");
      expect(metrics.rootTransform, `skin=${skin} root menu must have no transform`).toBe("none");
      expect(metrics.beforeBackdrop, `skin=${skin} ::before must carry frosted blur`).not.toBe("none");
      expect(metrics.leftDelta, `skin=${skin} submenu left must anchor to parent item right`).toBeLessThanOrEqual(1);
      expect(metrics.topDelta, `skin=${skin} submenu top must anchor to parent item top`).toBeLessThanOrEqual(1);

      // Dismiss by clicking outside before testing next skin
      await page.mouse.click(12, 12);
      await expect(page.locator(".solid-contextmenu")).toHaveCount(0);
    }

    // 2. Right-edge viewport flip: contextmenu near right border flips submenu cleanly to the left
    const rowBox = await notesRow.boundingBox();
    const vp = page.viewportSize()!;
    await notesRow.evaluate(
      (el, pt) => {
        el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, view: window, clientX: pt.x, clientY: pt.y }));
      },
      { x: vp.width - 28, y: Math.round(rowBox!.y + rowBox!.height / 2) },
    );
    await expect(rootMenu).toBeVisible();
    const flipItemBox = await openWithItem.boundingBox();
    await page.mouse.move(flipItemBox!.x + flipItemBox!.width * 0.5, flipItemBox!.y + flipItemBox!.height * 0.5);
    await expect(submenu).toBeVisible();

    const flipMetrics = await submenu.evaluate((sub) => {
      const itemContent = sub.parentElement!.querySelector(".solid-contextmenu__item__content")!;
      const sr = sub.getBoundingClientRect();
      const ir = itemContent.getBoundingClientRect();
      return {
        rightToLeftDelta: Math.abs(sr.right - ir.left),
        inViewport: sr.left >= 0 && sr.right <= window.innerWidth + 1,
        seamX: sr.right - 2,
        cornerY: sr.top + 3,
      };
    });
    expect(flipMetrics.rightToLeftDelta).toBeLessThanOrEqual(1);
    expect(flipMetrics.inViewport).toBe(true);

    // Move diagonally across the top-right rounded corner of the left-flipped submenu: must NOT prematurely close
    await page.mouse.move(flipMetrics.seamX, flipMetrics.cornerY, { steps: 8 });
    await expect(submenu).toBeVisible();

    // 3. Sibling hover dismissal: moving down to a sibling item in the parent menu must close the submenu
    const siblingItem = rootMenu.locator(":scope > .solid-contextmenu__item:not(:has(.solid-contextmenu__submenu-arrow))").first();
    const sibBox = await siblingItem.boundingBox();
    expect(sibBox).not.toBeNull();
    await page.mouse.move(sibBox!.x + sibBox!.width * 0.5, sibBox!.y + sibBox!.height * 0.5, { steps: 6 });
    await expect(submenu).toHaveCount(0);
    await expect(rootMenu).toBeVisible();
    await page.mouse.click(12, 12);
    await expect(page.locator(".solid-contextmenu")).toHaveCount(0);

    // 4. Diagonal rounded-corner mouse transit (Material 16px radius) + click option -> navigates & unmounts cleanly
    await page.evaluate(() => {
      document.documentElement.dataset.olPlatform = "material";
    });
    await notesRow.click({ button: "right" });
    await expect(rootMenu).toBeVisible();
    const matItemBox = await openWithItem.boundingBox();
    await page.mouse.move(matItemBox!.x + matItemBox!.width - 4, matItemBox!.y + 3);
    await expect(submenu).toBeVisible();

    const subBox = await submenu.boundingBox();
    expect(subBox).not.toBeNull();
    // Cross directly through top-left rounded corner (subBox.x + 2, subBox.y + 3) into second submenu item
    await page.mouse.move(subBox!.x + 2, subBox!.y + 3, { steps: 5 });
    await expect(submenu).toBeVisible();
    const secondOpt = submenu.locator(".solid-contextmenu__item").nth(1);
    const optBox = await secondOpt.boundingBox();
    await page.mouse.move(optBox!.x + optBox!.width * 0.5, optBox!.y + optBox!.height * 0.5, { steps: 6 });
    await page.mouse.click(optBox!.x + optBox!.width * 0.5, optBox!.y + optBox!.height * 0.5);
    await expect(page).toHaveURL(/\/Documents\/Notes\.md\?preview=/);
    await expect(page.locator(".solid-contextmenu")).toHaveCount(0);

    // 5. Video 'Play with' (外部播放器) second Submenu in /Movies stays pixel-anchored too
    await page.goto("/Movies");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    const videoRow = page.locator(".obj-box .list-item", { hasText: "Big Buck Bunny.mp4" }).first();
    await expect(videoRow).toBeVisible();
    await videoRow.click({ button: "right" });
    await expect(rootMenu).toBeVisible();

    const playWithItem = rootMenu.locator(":scope > .solid-contextmenu__item:has(.solid-contextmenu__submenu-arrow)").last();
    const pwBox = await playWithItem.boundingBox();
    await page.mouse.move(pwBox!.x + pwBox!.width * 0.5, pwBox!.y + pwBox!.height * 0.5);
    const pwSub = playWithItem.locator(":scope > .solid-contextmenu__submenu");
    await expect(pwSub).toBeVisible();

    const pwDelta = await pwSub.evaluate((sub) => {
      const itemContent = sub.parentElement!.querySelector(".solid-contextmenu__item__content")!;
      const sr = sub.getBoundingClientRect();
      const ir = itemContent.getBoundingClientRect();
      const leftMatch = Math.abs(sr.left - ir.right) <= 1 || Math.abs(sr.right - ir.left) <= 1;
      const topMatch = Math.abs(sr.top - ir.top) <= 1 || Math.abs(sr.bottom - ir.bottom) <= 1 || sr.bottom >= window.innerHeight - 2;
      return { leftMatch, topMatch, count: sub.querySelectorAll(".solid-contextmenu__item").length };
    });
    expect(pwDelta.leftMatch).toBe(true);
    expect(pwDelta.topMatch).toBe(true);
    expect(pwDelta.count).toBeGreaterThan(2);

    // 6. Hybrid touch+mouse guard: prior touch on screen must never trap mouse-opened submenu on mouseleave or swallow fast mouse clicks
    await page.mouse.click(12, 12);
    await expect(page.locator(".solid-contextmenu")).toHaveCount(0);
    await page.evaluate(() => {
      document.body.dispatchEvent(new TouchEvent("touchstart", { bubbles: true, cancelable: true }));
      document.body.dispatchEvent(new TouchEvent("touchend", { bubbles: true, cancelable: true }));
    });
    await videoRow.click({ button: "right" });
    await expect(rootMenu).toBeVisible();
    const hybridOpenWith = rootMenu.locator(":scope > .solid-contextmenu__item:has(.solid-contextmenu__submenu-arrow)").first();
    const hwBox = await hybridOpenWith.boundingBox();
    await page.mouse.move(hwBox!.x + hwBox!.width * 0.5, hwBox!.y + hwBox!.height * 0.5);
    const hwSub = hybridOpenWith.locator(":scope > .solid-contextmenu__submenu");
    await expect(hwSub).toBeVisible();
    // Moving mouse directly outside menu within <380ms of touch must still close the mouse-opened submenu
    await page.mouse.move(10, 10);
    await expect(hwSub).toHaveCount(0);
  });

  test("glassStrength: 'off' removes backdrop-filter on .solid-contextmenu::before while keeping submenus anchored", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      window.OPENLIST_PWA_CONFIG = { glassStrength: "off" };
    });
    await page.goto("/Documents");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    const notesRow = page.locator(".obj-box .list-item", { hasText: "Notes.md" }).first();
    await expect(notesRow).toBeVisible();

    const box = await notesRow.boundingBox();
    await notesRow.evaluate(
      (el, pt) => {
        el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, view: window, clientX: pt.x, clientY: pt.y }));
      },
      { x: Math.round(box!.x + 40), y: Math.round(box!.y + box!.height / 2) },
    );

    const rootMenu = page.locator(".solid-contextmenu:not(.solid-contextmenu__submenu)").first();
    await expect(rootMenu).toBeVisible();
    const openWithItem = rootMenu.locator(":scope > .solid-contextmenu__item:has(.solid-contextmenu__submenu-arrow)").first();
    if (isMobile()) await openWithItem.tap();
    else await openWithItem.hover();

    const submenu = openWithItem.locator(":scope > .solid-contextmenu__submenu");
    await expect(submenu).toBeVisible();

    const check = await submenu.evaluate((sub) => {
      const root = sub.closest(".solid-contextmenu:not(.solid-contextmenu__submenu)")!;
      const beforeCs = getComputedStyle(root, "::before");
      const subBeforeCs = getComputedStyle(sub, "::before");
      const ir = sub.parentElement!.querySelector(".solid-contextmenu__item__content")!.getBoundingClientRect();
      const sr = sub.getBoundingClientRect();
      return {
        rootBeforeBlur: beforeCs.backdropFilter,
        subBeforeBlur: subBeforeCs.backdropFilter,
        opaqueBg: !beforeCs.backgroundColor.includes("0)") && beforeCs.backgroundColor !== "transparent",
        topDelta: Math.abs(sr.top - ir.top),
      };
    });
    expect(check.rootBeforeBlur).toBe("none");
    expect(check.subBeforeBlur).toBe("none");
    expect(check.opaqueBg).toBe(true);
    expect(check.topDelta).toBeLessThanOrEqual(1);
  });

  test("disabled submenus stay closed, cross-file contextmenu clears stale submenus, and virtual-cursor resets never overlap or stick", async ({
    page,
  }) => {
    await page.goto("/Documents");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    const rows = page.locator(".obj-box .list-item");
    const notesRow = rows.filter({ hasText: "Notes.md" }).first();
    const otherRow = rows.filter({ hasNotText: "Notes.md" }).first();
    await expect(notesRow).toBeVisible();
    await expect(otherRow).toBeVisible();

    const nBox = await notesRow.boundingBox();
    await notesRow.evaluate(
      (el, pt) => {
        el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, view: window, clientX: pt.x, clientY: pt.y }));
      },
      { x: Math.round(nBox!.x + 48), y: Math.round(nBox!.y + nBox!.height / 2) },
    );

    const rootMenu = page.locator(".solid-contextmenu:not(.solid-contextmenu__submenu)").first();
    await expect(rootMenu).toBeVisible();
    const openWith = rootMenu.locator(":scope > .solid-contextmenu__item:has(.solid-contextmenu__submenu-arrow)").first();
    const sub1 = openWith.locator(":scope > .solid-contextmenu__submenu");

    // 1. Disabled Submenu trigger must never mount or display a submenu on hover, click, or mobile tap
    await openWith.evaluate((el) => el.classList.add("solid-contextmenu__item--disabled"));
    if (isMobile()) {
      await openWith.tap();
    } else {
      await openWith.hover();
      await openWith.click({ force: true });
    }
    await expect(sub1).toBeHidden();
    await expect(rootMenu).toBeVisible();
    await openWith.evaluate((el) => el.classList.remove("solid-contextmenu__item--disabled"));

    // 2. Open submenu on File A, then directly trigger contextmenu on File B without dismissing first:
    //    stale submenu must close immediately and re-opening on File B must anchor to File B's menu row
    if (isMobile()) {
      await openWith.tap();
    } else {
      await page.mouse.move(4, 4);
      await openWith.hover();
    }
    await expect(sub1).toBeVisible();

    const oBox = await otherRow.boundingBox();
    await otherRow.evaluate(
      (el, pt) => {
        el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, view: window, clientX: pt.x, clientY: pt.y }));
      },
      { x: Math.round(oBox!.x + 60), y: Math.round(oBox!.y + oBox!.height / 2) },
    );
    await expect(page.locator(".solid-contextmenu__submenu")).toHaveCount(0);

    if (isMobile()) await openWith.tap();
    else await openWith.hover();
    await expect(sub1).toBeVisible();
    const anchoredTopDelta = await sub1.evaluate((sub) => {
      const ir = sub.parentElement!.querySelector(".solid-contextmenu__item__content")!.getBoundingClientRect();
      const sr = sub.getBoundingClientRect();
      return Math.abs(sr.top - ir.top);
    });
    expect(anchoredTopDelta).toBeLessThanOrEqual(1);

    // 3. Post-tap virtual-cursor mouseleave suppression followed by sibling submenu tap & hybrid mouse exit
    await page.goto("/Movies");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    const videoRow = page.locator(".obj-box .list-item", { hasText: "Big Buck Bunny.mp4" }).first();
    await expect(videoRow).toBeVisible();
    const vBox = await videoRow.boundingBox();
    await videoRow.evaluate(
      (el, pt) => {
        el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, view: window, clientX: pt.x, clientY: pt.y }));
      },
      { x: Math.round(vBox!.x + 48), y: Math.round(vBox!.y + vBox!.height / 2) },
    );
    await expect(rootMenu).toBeVisible();

    const subTriggers = rootMenu.locator(":scope > .solid-contextmenu__item:has(.solid-contextmenu__submenu-arrow)");
    const firstTrigger = subTriggers.first();
    const secondTrigger = subTriggers.last();
    const firstSub = firstTrigger.locator(":scope > .solid-contextmenu__submenu");
    const secondSub = secondTrigger.locator(":scope > .solid-contextmenu__submenu");

    if (isMobile()) {
      const useCdp = test.info().project.name.includes("chromium");
      const cdp = useCdp ? await page.context().newCDPSession(page) : null;
      await firstTrigger.tap();
      await expect(firstSub).toBeVisible();
      await firstTrigger.evaluate((el) => {
        el.dispatchEvent(new MouseEvent("mouseleave", { bubbles: false, cancelable: false, relatedTarget: document.body }));
      });
      await expect(firstSub).toBeVisible();

      // Tapping sibling 'Play with' after virtual-cursor reset must close firstSub and open only secondSub
      await secondTrigger.tap();
      await expect(firstSub).toHaveCount(0);
      await expect(secondSub).toBeVisible();
      await expect(page.locator(".solid-contextmenu__submenu")).toHaveCount(1);

      // Hybrid real-mouse takeover outside menu must close touch-opened secondSub immediately
      if (cdp) {
        await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 2, y: 2, pointerType: "mouse" });
      } else {
        await page.evaluate(() => {
          document.body.dispatchEvent(
            new PointerEvent("pointermove", { bubbles: true, cancelable: true, pointerType: "mouse", clientX: 2, clientY: 2 }),
          );
        });
      }
      await expect(secondSub).toHaveCount(0);
    } else {
      // Hybrid touch+mouse laptop: touch opens firstTrigger + virtual-cursor mouseleave is absorbed, then real mouse moves to (2, 2)
      await firstTrigger.evaluate((el) => {
        el.dispatchEvent(new TouchEvent("touchstart", { bubbles: true, cancelable: true }));
        el.dispatchEvent(new TouchEvent("touchend", { bubbles: true, cancelable: true }));
        el.dispatchEvent(new MouseEvent("mouseenter", { bubbles: false, cancelable: false }));
        el.dispatchEvent(new MouseEvent("mouseleave", { bubbles: false, cancelable: false, relatedTarget: document.body }));
      });
      await expect(firstSub).toBeVisible();
      await page.mouse.move(2, 2);
      await expect(firstSub).toHaveCount(0);
    }

    // 4. Multi-level nested <Submenu> (L2 inside L1): fast click protection, single-level collapse without
    //    cascading L1 dismissal, ancestor virtual-cursor survival, and full ancestor cleanup on sibling/mouse exit
    await videoRow.evaluate(
      (el, pt) => {
        el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, view: window, clientX: pt.x, clientY: pt.y }));
      },
      { x: Math.round(vBox!.x + 48), y: Math.round(vBox!.y + vBox!.height / 2) },
    );
    await expect(rootMenu).toBeVisible();
    if (isMobile()) await firstTrigger.tap();
    else await firstTrigger.hover();
    await expect(firstSub).toBeVisible();

    // Mount an authentic SolidJS-style 2nd-level <Submenu> (with delegated $$click + mouseenter/mouseleave) inside firstSub
    await firstSub.evaluate((sub1El) => {
      const l2 = document.createElement("div");
      l2.className = "solid-contextmenu__item";
      l2.setAttribute("data-test-l2", "true");
      const content = document.createElement("div");
      content.className = "solid-contextmenu__item__content";
      content.textContent = "More players";
      const arrow = document.createElement("span");
      arrow.className = "solid-contextmenu__submenu-arrow";
      arrow.textContent = "▶️";
      content.appendChild(arrow);
      l2.appendChild(content);

      let open = false;
      let sub2: HTMLDivElement | null = null;
      const openFn = () => {
        if (open) return;
        open = true;
        sub2 = document.createElement("div");
        sub2.className = "solid-contextmenu solid-contextmenu__submenu";
        sub2.setAttribute("data-test-sub2", "true");
        const ir = content.getBoundingClientRect();
        sub2.style.left = `${Math.max(4, Math.min(window.innerWidth - 150, ir.right))}px`;
        sub2.style.top = `${ir.top}px`;
        const leaf = document.createElement("div");
        leaf.className = "solid-contextmenu__item";
        const leafC = document.createElement("div");
        leafC.className = "solid-contextmenu__item__content";
        leafC.textContent = "Nested Player";
        leaf.appendChild(leafC);
        sub2.appendChild(leaf);
        l2.appendChild(sub2);
      };
      const closeFn = () => {
        open = false;
        sub2?.remove();
        sub2 = null;
      };
      (l2 as unknown as { $$click: () => void }).$$click = () => (open ? closeFn() : openFn());
      l2.addEventListener("mouseenter", openFn);
      l2.addEventListener("mouseleave", closeFn);
      sub1El.appendChild(l2);
    });

    const l2Trigger = firstSub.locator('[data-test-l2="true"]');
    const l2Sub = l2Trigger.locator('[data-test-sub2="true"]');

    if (isMobile()) {
      await l2Trigger.tap();
      await expect(firstSub).toBeVisible();
      await expect(l2Sub).toBeVisible();

      // Virtual-cursor mouseleave on both L2 and ancestor L1 must be absorbed so both stay open
      await l2Trigger.evaluate((l2El) => {
        const l1El = l2El.parentElement!.closest(".solid-contextmenu__item")!;
        l2El.dispatchEvent(new MouseEvent("mouseleave", { bubbles: false, relatedTarget: document.body }));
        l1El.dispatchEvent(new MouseEvent("mouseleave", { bubbles: false, relatedTarget: document.body }));
      });
      await expect(firstSub).toBeVisible();
      await expect(l2Sub).toBeVisible();

      // Second tap on L2 trigger row collapses ONLY L2 while keeping L1 open
      const l2Box = await l2Trigger.locator(":scope > .solid-contextmenu__item__content").boundingBox();
      await page.touchscreen.tap(l2Box!.x + 16, l2Box!.y + l2Box!.height / 2);
      await expect(l2Sub).toHaveCount(0);
      await expect(firstSub).toBeVisible();

      // Re-open L2, simulate virtual-cursor reset, then tap root sibling secondTrigger ('Play with'):
      // both L2 and ancestor L1 must close so only secondSub is open
      await page.touchscreen.tap(l2Box!.x + 16, l2Box!.y + l2Box!.height / 2);
      await expect(l2Sub).toBeVisible();
      await l2Trigger.evaluate((l2El) => {
        const l1El = l2El.parentElement!.closest(".solid-contextmenu__item")!;
        l2El.dispatchEvent(new MouseEvent("mouseleave", { bubbles: false, relatedTarget: document.body }));
        l1El.dispatchEvent(new MouseEvent("mouseleave", { bubbles: false, relatedTarget: document.body }));
      });
      await secondTrigger.tap();
      await expect(firstSub).toHaveCount(0);
      await expect(secondSub).toBeVisible();
      await expect(page.locator(".solid-contextmenu__submenu")).toHaveCount(1);
    } else {
      // Desktop: hover L2 + immediate (<60ms) click on L2 trigger row keeps BOTH L1 and L2 open;
      // second click on L2 trigger row collapses ONLY L2 without collapsing L1
      const l2ContentBox = await l2Trigger.locator(":scope > .solid-contextmenu__item__content").boundingBox();
      const cx = l2ContentBox!.x + 20;
      const cy = l2ContentBox!.y + l2ContentBox!.height / 2;
      await page.mouse.move(cx, cy);
      await expect(l2Sub).toBeVisible();
      await page.mouse.click(cx, cy);
      await expect(firstSub).toBeVisible();
      await expect(l2Sub).toBeVisible();

      // Second click on L2 trigger row collapses L2 only (L1 remains visible!)
      await page.mouse.click(cx, cy);
      await expect(l2Sub).toHaveCount(0);
      await expect(firstSub).toBeVisible();
    }
  });

  test("live light/dark switching syncs Hope UI runtime colorMode() signal so native toggle works on first click (media on & off)", async ({
    page,
  }) => {
    // 1. Default mock (media library enabled -> MediaSidebar color-mode toggle fast path):
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    await expect(page.locator("html")).toHaveAttribute("data-ol-theme", "light");

    await openAppearance(page);
    await page.locator('.ol-pwa-drawer .ol-pwa-segmented button[data-value="dark"]').click();
    await expect(page.locator("html")).toHaveAttribute("data-ol-theme", "dark");
    await expect(page.locator("body")).toHaveClass(/hope-ui-dark/);
    await page.keyboard.press("Escape");

    // Clicking Hope UI's native toggle ONCE must immediately flip dark -> light (no double-click desync!):
    // On mobile, MediaSidebar starts collapsed, so expand it first to reach its native color-mode toggle.
    if (isMobile()) {
      await page.locator('button[aria-label="media sidebar"]').click();
      await expect(page.locator('button[aria-label="toggle color mode"]')).toBeVisible();
    }
    await page.evaluate(() => {
      const nativeBtn = document.querySelector('button[aria-label="toggle color mode"]');
      nativeBtn?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    });
    await expect(page.locator("html")).toHaveAttribute("data-ol-theme", "light");
    await expect(page.locator("body")).toHaveClass(/hope-ui-light/);

    // 2. Media library disabled -> fallback invisible LocalSettings drawer sync:
    await page.route("**/api/public/media_status", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ code: 200, message: "success", data: { enabled: false, types: [] } }),
      }),
    );
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    await expect(page.locator('button[aria-label="toggle color mode"]')).toHaveCount(0);

    await openAppearance(page);
    await page.locator('.ol-pwa-drawer .ol-pwa-segmented button[data-value="dark"]').click();
    await expect(page.locator("html")).toHaveAttribute("data-ol-theme", "dark");
    await expect(page.locator("body")).toHaveClass(/hope-ui-dark/);
    // Transient LocalSettings drawer must clean up with no visible Hope drawer left behind:
    await expect(page.locator(".hope-drawer__content")).toHaveCount(0);
    await page.keyboard.press("Escape");

    // Open native LocalSettings and click SwitchColorMode ONCE -> flips dark -> light on first click:
    await page.evaluate(() => {
      const toggle = document.querySelector(".left-toolbar-box .toolbar-toggle");
      toggle?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
      const tip = document.querySelector('[tips="local_settings"]');
      tip?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    });
    const hopeDrawer = page.locator(".hope-drawer__content");
    await expect(hopeDrawer).toBeVisible();
    await hopeDrawer.evaluate((d) => {
      const svgs = d.querySelectorAll("svg");
      svgs[svgs.length - 1]?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    });
    await expect(page.locator("html")).toHaveAttribute("data-ol-theme", "light");
    await expect(page.locator("body")).toHaveClass(/hope-ui-light/);

    // 3. Deferred reconciliation: OS dark flip while on /@login (media off, colorMode=system) -> SPA navigate to / -> first native toggle click flips dark -> light:
    await page.evaluate(() => {
      localStorage.removeItem("ol_pwa_prefs_v1");
      localStorage.removeItem("hope-ui-color-mode");
      localStorage.removeItem("ol_pwa_hope_synced");
    });
    await page.emulateMedia({ colorScheme: "light" });
    await page.goto("/@login");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    await expect(page.locator("html")).toHaveAttribute("data-ol-theme", "light");
    await page.emulateMedia({ colorScheme: "dark" });
    await expect(page.locator("html")).toHaveAttribute("data-ol-theme", "dark");
    await page.evaluate(() => window.OpenListPlugin?.bus?.emit("to", "/"));
    await expect(page.locator(".obj-box .list-item").first()).toBeVisible();
    await expect(page.locator(".hope-drawer__content")).toHaveCount(0);
    await page.evaluate(() => window.OpenListPlugin?.bus?.emit("tool", "local_settings"));
    await expect(hopeDrawer).toBeVisible();
    await hopeDrawer.evaluate((d) => {
      const svgs = d.querySelectorAll("svg");
      svgs[svgs.length - 1]?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    });
    await expect(page.locator("html")).toHaveAttribute("data-ol-theme", "light");
    await expect(page.locator("body")).toHaveClass(/hope-ui-light/);
  });

  test("read-only guest refresh shows playback guard toast without toolbar flicker and reloads when idle", async ({
    page,
  }) => {
    await page.route("**/api/me", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          code: 200,
          message: "success",
          data: { id: 2, username: "guest", base_path: "/", role: [1], disabled: false, permission: 0 },
        }),
      }),
    );
    await page.route("**/api/fs/list", async (route) => {
      const res = await route.fetch();
      const json = (await res.json()) as { code: number; message: string; data: Record<string, unknown> };
      if (json.data) {
        json.data.write = false;
        json.data.write_content_bypass = false;
      }
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(json) });
    });

    await page.goto("/Documents");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    await expect(page.locator(".obj-box .list-item").first()).toBeVisible();

    // Simulate active audio playback -> refresh must skip hard reload, leave toolbar closed, and inform user via toast:
    await page.evaluate(() => {
      const a = document.createElement("audio");
      Object.defineProperty(a, "paused", { value: false });
      Object.defineProperty(a, "ended", { value: false });
      a.id = "test-playing-audio";
      document.body.appendChild(a);
    });
    const beforeOrigin = await page.evaluate(() => performance.timeOrigin);
    await page.keyboard.press("r");
    await expect(page.locator(".ol-pwa-toast")).toHaveAttribute("data-open", "true");
    await expect(page.locator(".left-toolbar")).toHaveCount(0);
    expect(await page.evaluate(() => performance.timeOrigin)).toBe(beforeOrigin);

    // Stop playback -> pressing R as read-only guest actually reloads the directory instead of silent no-op:
    await page.evaluate(() => document.getElementById("test-playing-audio")?.remove());
    const navWait = page.waitForEvent("load");
    await page.keyboard.press("r");
    await navWait;
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
  });

  test("Lightbox excludes folders named with image extensions, preserves chrome on mobile double-tap zoom, navigates natively without popstate bounce, and handles ImageWithError + deferred download", async ({
    page,
  }) => {
    // 1. Folder named `Album.jpg` inside /Photos must navigate as a folder (never intercepted by Lightbox):
    await page.route("**/api/fs/list", async (route) => {
      const body = route.request().postDataJSON() as { path?: string };
      const res = await route.fetch();
      const json = (await res.json()) as { code: number; message: string; data?: { content?: unknown[] } };
      if (body?.path === "/Photos" && json.data && Array.isArray(json.data.content)) {
        json.data.content = [
          { name: "Album.jpg", size: 0, is_dir: true, modified: "2026-12-01T00:00:00Z", sign: "", thumb: "", type: 1 },
          ...json.data.content,
        ];
      }
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(json) });
    });

    await page.goto("/Photos");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    const albumFolder = page.locator('.obj-box a.list-item[href*="Album.jpg"]');
    await expect(albumFolder).toBeVisible();
    await albumFolder.click();
    await expect(page.locator(".ol-pwa-lightbox")).toHaveAttribute("data-open", "false");
    await expect(page).toHaveURL(/\/Photos\/Album\.jpg$/);

    // 2. Deferred download link (stays hidden while /api/fs/get is in flight) + non-root user base_path + openNativePage():
    await page.unroute("**/api/fs/list");
    let releaseFsGet: (() => void) | null = null;
    await page.route("**/api/me", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ code: 200, message: "success", data: { id: 1, username: "alice", base_path: "/alice", role: [2] } }),
      }),
    );
    await page.route("**/api/fs/get", async (route) => {
      const body = route.request().postDataJSON() as { path?: string };
      if (body?.path?.endsWith("Sunset.jpg")) {
        await new Promise<void>((r) => {
          releaseFsGet = r;
        });
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ code: 200, message: "success", data: { name: "Sunset.jpg", is_dir: false, size: 12345, sign: "tok123" } }),
        });
        return;
      }
      await route.continue();
    });

    await page.goto("/Photos");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    await expect(page.locator('.obj-box a.list-item[href*="Sunset.jpg"]')).toBeVisible();
    await page.locator('.obj-box a.list-item[href*="Sunset.jpg"]').click();

    const lb = page.locator(".ol-pwa-lightbox");
    await expect(lb).toHaveAttribute("data-open", "true");
    const dl = lb.locator("a.ol-pwa-lb-btn");
    // While /api/fs/get is still pending, download link MUST be hidden:
    await expect(dl).toBeHidden();
    await expect.poll(() => releaseFsGet !== null).toBe(true);
    releaseFsGet!();
    // After /api/fs/get resolves with sign-only + user base_path `/alice`, download uses `/d/alice/Photos/Sunset.jpg?sign=tok123`:
    await expect(dl).toBeVisible();
    await expect(dl).toHaveAttribute("href", /\/d\/alice\/Photos\/Sunset\.jpg\?sign=tok123$/);

    // 3. Mobile touch double-tap zoom (using real touchscreen taps for WebKit + Chromium compatibility) must NOT hide Lightbox chrome after 320ms:
    if (isMobile()) {
      const imgBox = await lb.locator(".ol-pwa-lb-img").boundingBox();
      expect(imgBox).not.toBeNull();
      const tx = Math.round(imgBox!.x + imgBox!.width / 2);
      const ty = Math.round(imgBox!.y + imgBox!.height / 2);
      await page.touchscreen.tap(tx, ty);
      await page.waitForTimeout(80);
      await page.touchscreen.tap(tx, ty);
      await page.waitForTimeout(500);
      await expect(lb.locator(".ol-pwa-lb-stage")).toHaveAttribute("data-zoomed", "true");
      expect(await lb.getAttribute("data-chrome-hidden")).toBeNull();
    }

    // 3b. Non-root user base_path `/alice` still applies when /api/fs/get returns neither raw_url nor sign:
    await page.keyboard.press("Escape");
    await expect(lb).toHaveAttribute("data-open", "false");
    await page.unroute("**/api/fs/get");
    const unsignedDirectReqs: string[] = [];
    const onReq = (req: import("@playwright/test").Request) => {
      if (req.url().includes("/d/")) unsignedDirectReqs.push(req.url());
    };
    page.on("request", onReq);
    await page.route("**/api/fs/get", async (route) => {
      const body = route.request().postDataJSON() as { path?: string };
      if (body?.path?.endsWith("Sunset.jpg")) {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ code: 200, message: "success", data: { name: "Sunset.jpg", is_dir: false, size: 12345 } }),
        });
        return;
      }
      await route.continue();
    });
    await page.locator('.obj-box a.list-item[href*="Sunset.jpg"]').click();
    await expect(lb).toHaveAttribute("data-open", "true");
    await expect.poll(() => unsignedDirectReqs.some((u) => u.includes("/d/alice/Photos/Sunset.jpg"))).toBe(true);
    page.off("request", onReq);

    // 4. Open file details button (openNativePage) navigates cleanly after history.back() without bouncing back:
    await page.unroute("**/api/fs/get");
    await lb.locator(".ol-pwa-lb-actions button").nth(2).click();
    await expect(lb).toHaveAttribute("data-open", "false");
    await expect(page).toHaveURL(/\/Photos\/Sunset\.jpg$/);
    await page.waitForTimeout(300);
    await expect(page).toHaveURL(/\/Photos\/Sunset\.jpg$/);
    await expect(page.locator("html")).toHaveAttribute("data-ol-route", "file");

    // 5. ImageWithError unmounted <img> fallback in Image View (tile has only data-index + fallback <svg>):
    // In mock /Photos, index 0 is folder `Wallpapers`, index 1 is `Mountains.png`.
    await page.goto("/Photos");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    await expect(page.locator(".obj-box .list-item").first()).toBeVisible();
    await page.evaluate(() => {
      const box = document.querySelector(".obj-box")!;
      box.replaceChildren();
      const tile = document.createElement("div");
      tile.className = "image-item viselect-item";
      tile.setAttribute("data-index", "1");
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      tile.appendChild(svg);
      box.appendChild(tile);
    });
    await page.locator(".obj-box .image-item").first().click();
    await expect(lb).toHaveAttribute("data-open", "true");
    await expect(lb.locator(".ol-pwa-lb-title")).toHaveText("Mountains.png");
    await expect(lb.locator(".ol-pwa-lb-img")).toHaveAttribute("src", /\/p\/Photos\/Mountains\.png/);
    await page.keyboard.press("Escape");
  });

  test("dynamic media entry respects non-video media_status types, desktop MusicPlayer aligns left:0, sticky .nav stays below chrome, and sort/view switch avoids /api/fs/dirs refetch", async ({
    page,
  }) => {
    await page.route("**/api/public/media_status", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ code: 200, message: "success", data: { enabled: true, types: ["book"] } }),
      }),
    );
    let dirsCount = 0;
    await page.route("**/api/fs/dirs", async (route) => {
      dirsCount += 1;
      await route.continue();
    });

    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    await expect(page.locator(".obj-box .list-item").first()).toBeVisible();

    // Sticky .nav z-index <= 35 and ::after hidden:
    const navStyles = await page.evaluate(() => {
      const nav = document.querySelector(".nav")!;
      return { zIndex: getComputedStyle(nav).zIndex, afterDisplay: getComputedStyle(nav, "::after").display };
    });
    expect(navStyles.zIndex).toBe("35");
    expect(navStyles.afterDisplay).toBe("none");

    if (!isMobile()) {
      // Desktop MusicPlayer inline left:216px must be normalized to left:0 when native sidebar is hidden:
      await page.evaluate(() => {
        const bar = document.createElement("div");
        bar.id = "mock-music-player";
        bar.setAttribute("style", "position:fixed;bottom:0;right:0;z-index:150;left:216px;height:64px;");
        document.body.appendChild(bar);
      });
      await expect(page.locator("#mock-music-player")).toHaveAttribute("data-ol-music-bar", "true");
      const leftPx = await page.locator("#mock-music-player").evaluate((el) => getComputedStyle(el).left);
      expect(leftPx).toBe("0px");

      // Sorting & switching List <-> Grid view must NOT trigger extra /api/fs/dirs fetches:
      await expect(page.locator('.ol-pwa-sidebar-tree .ol-pwa-sidebar-item[data-path="/Documents"]')).toBeVisible();
      const beforeSwitchDirs = dirsCount;
      // Sort by Name column descending:
      await page.locator(".list > .title p, .list > .title span").first().click();
      await page.waitForTimeout(150);
      expect(dirsCount).toBe(beforeSwitchDirs);
      // Switch List -> Grid via native Hope UI layout menu:
      const layoutSwitcher = page.locator('[aria-label="switch layout"]').first();
      await layoutSwitcher.click();
      await page.locator('.hope-menu__content [role="menuitem"]', { hasText: /grid/i }).first().click();
      await expect(page.locator(".obj-box .grid-item").first()).toBeVisible();
      await page.waitForTimeout(200);
      expect(dirsCount).toBe(beforeSwitchDirs);

      // Clicking Media entry in sidebar navigates to /@media/books (NOT hardcoded /@media/video):
      await page.locator(".ol-pwa-sidebar-item", { hasText: /Media|媒体库/ }).first().click();
      await expect(page).toHaveURL(/\/@media\/books$/);
    } else {
      await page.locator('.ol-pwa-tabbar-item[data-ol-pwa-tab="media"]').click();
      await expect(page).toHaveURL(/\/@media\/books$/);
    }
  });

  test("tablet 900px viewport mounts overlay drawer sidebar toggled by Ctrl+B & Escape, appearanceDrawer:false decouples bottom-nav & desktop dock, Reset keeps focus, and destroy() disables theme stylesheet", async ({
    browser,
    page,
  }) => {
    // 1. Tablet 900x800 overlay drawer sidebar:
    if (!isMobile()) {
      const tabCtx = await browser.newContext({ viewport: { width: 900, height: 800 }, ignoreHTTPSErrors: true });
      const tabPage = await tabCtx.newPage();
      await tabPage.goto("http://127.0.0.1:4173/");
      await expect(tabPage.locator("html")).toHaveAttribute("data-ol-ready", "true");
      const sb = tabPage.locator(".ol-pwa-sidebar");
      await expect(sb).toHaveAttribute("data-mode", "drawer");
      await expect(sb).toHaveAttribute("data-open", "false");
      await expect(tabPage.locator(".ol-pwa-sidebar-toggle")).toHaveAttribute("data-visible", "true");

      // On tablet 900px browsing routes, native 216px MediaSidebar must stay hidden & MusicPlayer aligns left:0:
      const tabletMedia = await tabPage.evaluate(() => {
        const aside = document.querySelector("#root > div > aside");
        const mediaBtn = document.querySelector('.header-left button[aria-label="media sidebar"]');
        const bar = document.createElement("div");
        bar.id = "tablet-music-bar";
        bar.setAttribute("style", "position:fixed;bottom:0;right:0;z-index:150;left:216px;height:64px;");
        document.body.appendChild(bar);
        return {
          asideDisplay: aside ? getComputedStyle(aside).display : "none",
          mediaBtnDisplay: mediaBtn ? getComputedStyle(mediaBtn).display : "none",
        };
      });
      expect(tabletMedia.asideDisplay).toBe("none");
      expect(tabletMedia.mediaBtnDisplay).toBe("none");
      await expect(tabPage.locator("#tablet-music-bar")).toHaveAttribute("data-ol-music-bar", "true");
      expect(await tabPage.locator("#tablet-music-bar").evaluate((el) => getComputedStyle(el).left)).toBe("0px");

      await tabPage.keyboard.press("Control+b");
      await expect(sb).toHaveAttribute("data-open", "true");
      await expect(sb).toHaveAttribute("role", "dialog");
      await tabPage.keyboard.press("Escape");
      await expect(sb).toHaveAttribute("data-open", "false");
      await tabCtx.close();
    }

    // 2. modules.appearanceDrawer: false removes dead Style tab on mobile & preserves Favorites/More dock on desktop:
    await page.addInitScript(() => {
      window.OPENLIST_PWA_CONFIG = { modules: { appearanceDrawer: false } };
    });
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    if (isMobile()) {
      await expect(page.locator('.ol-pwa-tabbar-item[data-ol-pwa-tab="appearance"]')).toHaveCount(0);
      await expect(page.locator('.ol-pwa-tabbar-item[data-ol-pwa-tab="favorites"]')).toBeVisible();
    } else {
      await expect(page.locator(".ol-pwa-launcher")).toHaveAttribute("data-visible", "true");
      await expect(page.locator('.ol-pwa-launcher [data-ol-action="appearance"]')).toBeHidden();
      await expect(page.locator('.ol-pwa-launcher [data-ol-action="more"]')).toBeVisible();
    }

    // 3. Appearance Drawer Reset retains focus on Reset button, Material 3 default blue uses accessible white fg, and destroy() disables theme <link>:
    const ctx = await browser.newContext({
      viewport: isMobile() ? { width: 390, height: 844 } : { width: 1280, height: 800 },
      hasTouch: isMobile(),
      isMobile: isMobile(),
      ignoreHTTPSErrors: true,
    });
    const p2 = await ctx.newPage();
    await p2.addInitScript(() => {
      window.OPENLIST_PWA_CONFIG = { platform: "material" };
    });
    await p2.goto("http://127.0.0.1:4173/");
    await expect(p2.locator("html")).toHaveAttribute("data-ol-ready", "true");
    await openAppearance(p2);

    // Default #1890ff blue on Material 3 active segmented control uses crisp white text (#ffffff):
    const activeSeg = p2.locator('.ol-pwa-drawer .ol-pwa-segmented button[data-value="material"]');
    await expect(activeSeg).toHaveCSS("color", "rgb(255, 255, 255)");

    const resetBtn = p2.locator('.ol-pwa-drawer button[data-ol-reset="true"]');
    await resetBtn.focus();
    await resetBtn.click();
    await expect(resetBtn).toBeFocused();

    // destroy() must disable theme <link> stylesheet so stock OpenList styling returns cleanly:
    await p2.evaluate(() => window.OpenListPWA?.destroy());
    const disabledState = await p2.evaluate(() => {
      const link = document.querySelector<HTMLLinkElement>('link[rel="stylesheet"][href*="openlist-pwa"]');
      return Boolean(link?.disabled);
    });
    expect(disabledState).toBe(true);
    await ctx.close();
  });
});
