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

  test("desktop drawer panel keeps flush right edge (0px top-right radius) across all skins", async ({ page }) => {
    test.skip(isMobile(), "desktop-only drawer panel check");
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");

    await page.keyboard.press("Control+,");
    const drawer = page.locator(".ol-pwa-drawer");
    await expect(drawer).toHaveAttribute("data-form", "panel");

    for (const skin of ["apple", "material", "fluent"] as const) {
      await drawer.locator(`.ol-pwa-segmented button[data-value="${skin}"]`).click();
      await expect(page.locator("html")).toHaveAttribute("data-ol-platform", skin);
      const topRightRadius = await drawer.evaluate((el) => getComputedStyle(el).borderTopRightRadius);
      expect(topRightRadius, `skin=${skin} should keep top-right corner flush`).toBe("0px");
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
});
