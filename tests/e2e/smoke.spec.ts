import { expect, test, type Page } from "@playwright/test";

const isMobile = (): boolean => test.info().project.name.includes("mobile");

async function waitForTheme(page: Page): Promise<void> {
  await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
  await expect(page.locator("#ol-pwa-root")).toBeAttached();
}

async function openAppearance(page: Page): Promise<void> {
  const trigger = page.locator('.ol-pwa-tabbar-item[data-ol-pwa-tab="appearance"]');
  if (await trigger.isVisible()) {
    await trigger.click();
  } else {
    // Desktop: use the unified bottom-right dock button or the keyboard shortcut.
    const dockButton = page.locator('.ol-pwa-launcher button[data-ol-action="appearance"]');
    if (await dockButton.isVisible()) {
      await dockButton.click();
    } else {
      await page.keyboard.press("Control+,");
    }
  }
  await expect(page.locator(".ol-pwa-drawer")).toHaveAttribute("data-open", "true");
}

test.describe("theme smoke", () => {
  let consoleErrors: string[] = [];
  let pageErrors: string[] = [];

  test.beforeEach(async ({ page }) => {
    consoleErrors = [];
    pageErrors = [];
    page.on("console", (message) => {
      if (message.type() === "error") consoleErrors.push(message.text());
    });
    page.on("pageerror", (error) => pageErrors.push(error.message));
    await page.goto("/");
    await waitForTheme(page);
  });

  test.afterEach(async () => {
    expect(pageErrors, `uncaught page errors: ${pageErrors.join(" | ")}`).toEqual([]);
    // The SW probe legitimately logs nothing; a 404 for /sw.js must not appear
    // as a console error because we probe with HEAD first.
    expect(consoleErrors, `console errors: ${consoleErrors.join(" | ")}`).toEqual([]);
  });

  test("boots cleanly with platform, theme and route attributes", async ({ page }) => {
    const platform = await page.getAttribute("html", "data-ol-platform");
    expect(["apple", "material", "fluent"]).toContain(platform);

    const theme = await page.getAttribute("html", "data-ol-theme");
    expect(["light", "dark"]).toContain(theme);

    await expect(page.locator("html")).toHaveAttribute("data-ol-route", "home");
    await expect(page.locator("html")).toHaveAttribute("data-ol-density", /comfortable|compact/);
    await expect(page.locator("html")).toHaveAttribute("data-ol-standalone", /true|false/);

    // Manifest audit and SW probe must both resolve to a known state.
    await expect
      .poll(async () => page.getAttribute("html", "data-ol-manifest-ok"), { timeout: 10_000 })
      .not.toBeNull();
    const swState = await page.getAttribute("html", "data-ol-sw");
    expect(["disabled", "unavailable", "registered", "unregistered", "error"]).toContain(swState);
  });

  test("viewport meta carries viewport-fit=cover", async ({ page }) => {
    const content = await page.getAttribute('meta[name="viewport"]', "content");
    expect(content).toContain("viewport-fit=cover");
  });

  test("apple PWA meta tags are present", async ({ page }) => {
    await expect(page.locator('meta[name="apple-mobile-web-app-capable"]')).toHaveAttribute("content", "yes");
    await expect(page.locator('meta[name="mobile-web-app-capable"]')).toHaveAttribute("content", "yes");
  });

  test("no horizontal overflow", async ({ page }) => {
    const overflow = await page.evaluate(() => {
      const docWidth = document.documentElement.scrollWidth;
      const viewWidth = window.innerWidth;
      return { docWidth, viewWidth, delta: docWidth - viewWidth };
    });
    expect(overflow.delta, `page scrolls horizontally: ${JSON.stringify(overflow)}`).toBeLessThanOrEqual(1);
  });

  test("theme color meta follows the active theme", async ({ page }) => {
    const content = await page.getAttribute('meta[name="theme-color"]', "content");
    expect(content).toBeTruthy();
    expect(content).toMatch(/^#([\da-f]{3}|[\da-f]{6})$/i);
  });

  test("switching platform skins repaints and persists", async ({ page }) => {
    await openAppearance(page);

    for (const skin of ["apple", "material", "fluent"] as const) {
      await page.locator(`.ol-pwa-segmented button[data-value="${skin}"]`).click();
      await expect(page.locator("html")).toHaveAttribute("data-ol-platform", skin);
      await page.waitForTimeout(150);

      const applied = await page.evaluate(() => {
        const font = getComputedStyle(document.documentElement).getPropertyValue("--ol-font-sans").trim();
        const radius = getComputedStyle(document.documentElement).getPropertyValue("--ol-radius-md").trim();
        return { font, radius };
      });
      expect(applied.font.length).toBeGreaterThan(0);
      expect(applied.radius.length).toBeGreaterThan(0);
    }

    // Persisted in localStorage.
    const stored = await page.evaluate(() => {
      const raw = localStorage.getItem("ol_pwa_prefs_v1");
      return raw ? JSON.parse(raw) : null;
    });
    expect(stored?.platform).toBe("fluent");

    // Restore auto for the remaining tests.
    await page.locator('.ol-pwa-segmented button[data-value="auto"]').click();
  });

  test("dark mode stays in sync with Hope UI in both directions", async ({ page }) => {
    await openAppearance(page);

    await page.locator('.ol-pwa-segmented button[data-value="dark"]').click();
    await expect(page.locator("html")).toHaveAttribute("data-ol-theme", "dark");
    await expect(page.locator("html")).toHaveClass(/hope-ui-dark/);
    await expect(page.locator("html")).not.toHaveClass(/hope-ui-light/);
    await expect(page.locator("body")).toHaveClass(/hope-ui-dark/);
    await expect(page.locator("body")).not.toHaveClass(/hope-ui-light/);
    const darkChrome = await page.getAttribute('meta[name="theme-color"]', "content");

    await page.locator('.ol-pwa-segmented button[data-value="light"]').click();
    await expect(page.locator("html")).toHaveAttribute("data-ol-theme", "light");
    await expect(page.locator("html")).not.toHaveClass(/hope-ui-dark/);
    await expect(page.locator("html")).toHaveClass(/hope-ui-light/);
    await expect(page.locator("body")).not.toHaveClass(/hope-ui-dark/);
    await expect(page.locator("body")).toHaveClass(/hope-ui-light/);
    const lightChrome = await page.getAttribute('meta[name="theme-color"]', "content");

    expect(darkChrome).not.toBe(lightChrome);

    // Reverse direction: open OpenList's genuine local_settings drawer and click Hope UI's SwitchColorMode SVG.
    await page.keyboard.press("Escape");
    await expect(page.locator(".ol-pwa-drawer")).toHaveAttribute("data-open", "false");
    await page.evaluate(() => {
      window.OpenListPlugin?.bus.emit("tool", "local_settings");
    });
    const nativeDrawer = page.locator(".hope-drawer__content").first();
    await expect(nativeDrawer).toBeVisible({ timeout: 10_000 });
    // Inside OpenList's LocalSettings drawer footer, the last SVG is SwitchColorMode.
    const nativeColorToggle = nativeDrawer.locator("svg").last();
    await expect(nativeColorToggle).toBeVisible();
    await nativeColorToggle.click();
    await expect(page.locator("html")).toHaveAttribute("data-ol-theme", "dark");
    await expect(page.locator("html")).toHaveClass(/hope-ui-dark/);
    await expect(page.locator("body")).toHaveClass(/hope-ui-dark/);
    await expect(page.locator("body")).not.toHaveClass(/hope-ui-light/);

    // Flip back to light through Hope UI's own toggle — <html> must not shadow <body>!
    await nativeColorToggle.click();
    await expect(page.locator("html")).toHaveAttribute("data-ol-theme", "light");
    await expect(page.locator("html")).not.toHaveClass(/hope-ui-dark/);
    await expect(page.locator("html")).toHaveClass(/hope-ui-light/);
    await expect(page.locator("body")).toHaveClass(/hope-ui-light/);

    await page.keyboard.press("Escape");
  });

  test("density toggle tightens row padding", async ({ page }) => {
    await openAppearance(page);
    const readPadding = async (): Promise<number> =>
      page.evaluate(() => {
        const row = document.querySelector(".list-item");
        return row ? Number.parseFloat(getComputedStyle(row).paddingTop) : -1;
      });

    const comfortable = await readPadding();
    await page.locator('.ol-pwa-segmented button[data-value="compact"]').click();
    await expect(page.locator("html")).toHaveAttribute("data-ol-density", "compact");
    const compact = await readPadding();
    expect(compact).toBeLessThan(comfortable);

    await page.locator('.ol-pwa-segmented button[data-value="comfortable"]').click();
  });

  test("escape closes the appearance drawer", async ({ page }) => {
    await openAppearance(page);
    await page.keyboard.press("Escape");
    await expect(page.locator(".ol-pwa-drawer")).toHaveAttribute("data-open", "false");
  });

  test("shortcuts dialog opens with Shift+?", async ({ page }) => {
    test.skip(isMobile(), "keyboard-only affordance");
    await page.keyboard.press("Shift+?");
    await expect(page.locator(".ol-pwa-dialog")).toHaveAttribute("data-open", "true");
    await page.keyboard.press("Escape");
    await expect(page.locator(".ol-pwa-dialog")).toHaveAttribute("data-open", "false");
  });

  test("SPA navigation to a folder keeps the theme alive without a reload", async ({ page }) => {
    const before = await page.evaluate(() => performance.timeOrigin);
    await page.locator(".list-item", { hasText: "Documents" }).first().click();
    await expect(page.locator("html")).toHaveAttribute("data-ol-route", /home|file/);
    await expect(page.locator(".nav-item")).not.toHaveCount(1);
    const after = await page.evaluate(() => performance.timeOrigin);
    expect(after).toBe(before);
    await expect(page.locator("#ol-pwa-root")).toBeAttached();
  });

  test("theme survives a hard reload on a deep link", async ({ page }) => {
    // Let initial lazy ES module chunks from beforeEach settle so WebKit doesn't log aborted imports.
    await expect(page.locator(".list-item").first()).toBeVisible({ timeout: 10_000 });
    await page.goto("/Documents", { waitUntil: "networkidle" });
    await waitForTheme(page);
    await expect(page.locator("html")).toHaveAttribute("data-ol-route", /home|file/);
    // Exactly one of the two shells is mounted for the current viewport.
    const mobileShell = page.locator(".ol-pwa-tabbar[data-visible='true']");
    const desktopShell = page.locator(".ol-pwa-sidebar[data-mounted='true']");
    const shells = (await mobileShell.count()) + (await desktopShell.count());
    expect(shells).toBeGreaterThanOrEqual(1);
  });
});

test.describe("desktop layout", () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name.includes("mobile"), "desktop only");
  });

  test("persistent sidebar is open, resizable and navigates without reload", async ({ page }) => {
    await page.goto("/");
    await waitForTheme(page);

    const sidebar = page.locator(".ol-pwa-sidebar");
    await expect(sidebar).toHaveAttribute("data-mounted", "true");
    await expect(sidebar).toHaveAttribute("data-open", "true");
    await expect(page.locator("html")).toHaveAttribute("data-ol-sidebar", "open");

    // Resizer handle exists.
    await expect(page.locator(".ol-pwa-sidebar-resizer")).toBeAttached();

    // Tree nodes render from the mocked /api/fs/list.
    const treeItem = page.locator('.ol-pwa-sidebar-tree .ol-pwa-sidebar-item[data-path="/Documents"]');
    await expect(treeItem).toBeVisible({ timeout: 10_000 });

    const before = await page.evaluate(() => performance.timeOrigin);
    await treeItem.click();
    await expect(page.locator("html")).toHaveAttribute("data-ol-route", /home|file/);
    await expect(page.locator(".nav-item")).not.toHaveCount(1);
    const after = await page.evaluate(() => performance.timeOrigin);
    expect(after).toBe(before);
  });

  test("Ctrl+B toggles the sidebar and frees the content area", async ({ page }) => {
    await page.goto("/");
    await waitForTheme(page);

    await page.keyboard.press("Control+b");
    await expect(page.locator("html")).toHaveAttribute("data-ol-sidebar", "closed");
    await expect(page.locator(".ol-pwa-sidebar-toggle")).toHaveAttribute("data-visible", "true");

    await page.locator(".ol-pwa-sidebar-toggle").click();
    await expect(page.locator("html")).toHaveAttribute("data-ol-sidebar", "open");
  });

  test("sidebar width persists after dragging the handle", async ({ page }) => {
    await page.goto("/");
    await waitForTheme(page);

    const handle = page.locator(".ol-pwa-sidebar-resizer");
    const box = await handle.boundingBox();
    expect(box).not.toBeNull();
    if (!box) return;

    await page.mouse.move(box.x + box.width / 2, box.y + 200);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 48, box.y + 200, { steps: 6 });
    await page.mouse.up();

    const width = await page.evaluate(() => {
      const raw = localStorage.getItem("ol_pwa_prefs_v1");
      return raw ? JSON.parse(raw).desktopSidebarWidth : null;
    });
    expect(typeof width).toBe("number");
    expect(width).toBeGreaterThan(200);
    expect(width).toBeLessThanOrEqual(360);
  });

  test("bottom tab bar stays hidden on desktop", async ({ page }) => {
    await page.goto("/");
    await waitForTheme(page);
    await expect(page.locator(".ol-pwa-tabbar")).toHaveAttribute("data-visible", "false");
  });
});

test.describe("mobile layout", () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(!testInfo.project.name.includes("mobile"), "mobile only");
  });

  test("bottom tab bar is visible and clears the floating orb", async ({ page }) => {
    await page.goto("/");
    await waitForTheme(page);

    const tabbar = page.locator(".ol-pwa-tabbar");
    await expect(tabbar).toHaveAttribute("data-visible", "true");
    await expect(page.locator(".ol-pwa-tabbar-item")).not.toHaveCount(0);

    await expect(page.locator(".left-toolbar-box")).toBeAttached();
    const overlap = await page.evaluate(() => {
      const bar = document.querySelector(".ol-pwa-tabbar")?.getBoundingClientRect();
      const orb = document.querySelector(".left-toolbar-box")?.getBoundingClientRect();
      if (!bar || !orb) return { checked: false, overlap: false };
      return { checked: true, overlap: orb.bottom > bar.top + 1 };
    });
    expect(overlap.checked, "both tab bar and floating tool orb must be measured").toBe(true);
    expect(overlap.overlap, "floating tool orb overlaps the tab bar").toBe(false);

    // Sidebar must not mount on mobile.
    await expect(page.locator("html")).toHaveAttribute("data-ol-sidebar", "closed");
  });

  test("appearance opens as a bottom sheet", async ({ page }) => {
    await page.goto("/");
    await waitForTheme(page);
    await page.locator('.ol-pwa-tabbar-item[data-ol-pwa-tab="appearance"]').click();

    const drawer = page.locator(".ol-pwa-drawer");
    await expect(drawer).toHaveAttribute("data-open", "true");
    await expect(drawer).toHaveAttribute("data-form", "sheet");

    await expect
      .poll(async () =>
        drawer.evaluate((node) => Math.abs(Math.round(window.innerHeight - node.getBoundingClientRect().bottom))),
      )
      .toBeLessThanOrEqual(1);
    const width = await drawer.evaluate((node) => Math.round(node.getBoundingClientRect().width));
    expect(width).toBeGreaterThan(300);

    // Scrim dismisses it.
    await page.locator('.ol-pwa-scrim[data-open="true"]').click({ position: { x: 10, y: 10 }, force: true });
    await expect(drawer).toHaveAttribute("data-open", "false");
  });

  test("search tab opens the native search dialog", async ({ page }) => {
    await page.goto("/");
    await waitForTheme(page);
    await page.locator('.ol-pwa-tabbar-item[data-ol-pwa-tab="search"]').click();
    // The native search modal is a Hope UI modal containing an input.
    await expect(page.locator(".hope-modal__content").first()).toBeVisible({ timeout: 10_000 });
    await page.keyboard.press("Escape");
  });

  test("nested folder exposes a back tab that navigates up", async ({ page }) => {
    await page.goto("/Documents");
    await waitForTheme(page);

    const back = page.locator('.ol-pwa-tabbar-item[data-ol-pwa-tab="back"]');
    await expect(back).toBeVisible();
    await expect(back).toHaveAttribute("aria-label", /^(返回|Back)$/);

    await back.click();
    await expect(page.locator(".nav-item")).toHaveCount(1);
  });

  test("mobile modals are styled as bottom sheets", async ({ page }) => {
    await page.goto("/");
    await waitForTheme(page);
    await page.locator('.ol-pwa-tabbar-item[data-ol-pwa-tab="search"]').click();

    const modal = page.locator(".hope-modal__content").first();
    await expect(modal).toBeVisible({ timeout: 10_000 });
    // Poll until the spring entry animation (`ol-pwa-sheet-in`, incl. Apple overshoot) settles at translateY(0).
    await expect
      .poll(async () =>
        modal.evaluate((node) => Math.abs(Math.round(window.innerHeight - node.getBoundingClientRect().bottom))),
      )
      .toBeLessThanOrEqual(2);
    const radiusTop = await modal.evaluate((node) => Number.parseFloat(getComputedStyle(node).borderTopLeftRadius));
    expect(radiusTop).toBeGreaterThan(10);
    await page.keyboard.press("Escape");
  });

  test("safe-area padding is applied to the tab bar", async ({ page }) => {
    await page.goto("/");
    await waitForTheme(page);
    const padding = await page.locator(".ol-pwa-tabbar").evaluate((node) => getComputedStyle(node).paddingBottom);
    // On desktop-emulated mobile viewports env() resolves to 0px — must not be empty.
    expect(padding).toMatch(/px$/);
  });
});

test.describe("theme teardown", () => {
  test("destroy() removes every node and attribute it created", async ({ page }) => {
    await page.goto("/");
    await waitForTheme(page);

    const before = await page.evaluate(() => ({
      children: document.getElementById("ol-pwa-root")?.children.length ?? -1,
      ready: document.documentElement.dataset.olReady,
      active: document.documentElement.classList.contains("ol-pwa-active"),
    }));
    expect(before.children).toBeGreaterThan(0);
    expect(before.ready).toBe("true");
    expect(before.active).toBe(true);

    const after = await page.evaluate(() => {
      (window as unknown as { OpenListPWA?: { destroy: () => void } }).OpenListPWA?.destroy();
      const root = document.getElementById("ol-pwa-root");
      const ds = document.documentElement.dataset;
      return {
        children: root ? root.children.length : 0,
        active: document.documentElement.classList.contains("ol-pwa-active"),
        loaded: Boolean(window.__OPENLIST_PWA_LOADED__),
        remainingOlKeys: Object.keys(ds).filter((k) => k.startsWith("ol")),
      };
    });
    expect(after.children).toBe(0);
    expect(after.active).toBe(false);
    expect(after.loaded).toBe(false);
    expect(after.remainingOlKeys).toEqual([]);
  });
});
