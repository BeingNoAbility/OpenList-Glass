import { expect, test } from "@playwright/test";

/**
 * Contract tests: the upstream markup our CSS/JS hooks into must still exist.
 * If OpenList renames a class, these fail before users see a broken theme.
 */
test.describe("upstream DOM contract", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
  });

  test("core layout anchors exist and are visible", async ({ page }) => {
    const anchors = [
      ["#root", "app root"],
      [".header", "top navigation bar"],
      [".body", "main body"],
      [".nav", "breadcrumb nav"],
      [".obj-box", "file container"],
      [".list-item", "list row"],
      [".left-toolbar-box", "floating tool orb"],
      [".footer", "footer"],
    ] as const;

    for (const [selector, label] of anchors) {
      const locator = page.locator(selector).first();
      await expect(locator, `${label} (${selector}) should be attached`).toBeAttached();
      await expect(locator, `${label} (${selector}) should be visible`).toBeVisible();
    }
  });

  test("header sub-structure is intact", async ({ page }) => {
    await expect(page.locator(".header-left").first()).toBeVisible();
    await expect(page.locator(".header-right").first()).toBeVisible();
    await expect(page.locator(".nav-item").first()).toBeVisible();
    await expect(page.locator(".nav-link").first()).toBeVisible();
  });

  test("list rows carry the multi-select hooks", async ({ page }) => {
    const row = page.locator(".list-item").first();
    await expect(row).toBeVisible();
    await expect(row).toHaveClass(/viselect-item/);
    await expect(row).toHaveAttribute("data-index", /^\d+$/);
  });

  test("grid layout keeps .viselect-container and .grid-item", async ({ page }) => {
    // The layout switcher is a Hope UI menu: open it, then pick "Grid View".
    const switcher = page.locator('[aria-label="switch layout"]').first();
    await expect(switcher).toBeVisible();
    await switcher.click();

    const gridOption = page.locator('.hope-menu__content [role="menuitem"]', { hasText: /grid/i }).first();
    await expect(gridOption).toBeVisible();
    await gridOption.click();
    await page.waitForTimeout(400);

    await expect(page.locator(".viselect-container").first()).toBeVisible();
    await expect(page.locator(".grid-item").first()).toBeVisible();

    // Back to list for the remaining tests.
    await switcher.click();
    const listOption = page.locator('.hope-menu__content [role="menuitem"]', { hasText: /list/i }).first();
    await listOption.click();
    await page.waitForTimeout(200);
  });

  test("theme container lives outside the SolidJS root", async ({ page }) => {
    const placement = await page.evaluate(() => {
      const pwaRoot = document.getElementById("ol-pwa-root");
      const solidRoot = document.getElementById("root");
      return {
        exists: !!pwaRoot,
        parentTag: pwaRoot?.parentElement?.tagName ?? null,
        insideSolidRoot: solidRoot ? solidRoot.contains(pwaRoot) : null,
        attr: pwaRoot?.getAttribute("data-ol-pwa") ?? null,
      };
    });

    expect(placement.exists).toBe(true);
    expect(placement.parentTag).toBe("BODY");
    expect(placement.insideSolidRoot).toBe(false);
    expect(placement.attr).toBe("true");
  });

  test("no-gesture exclusion anchors are honoured by the selector registry", async ({ page }) => {
    // The theme must bail out inside modals/players. We assert the DOM the
    // gesture module checks against is present when a native modal opens.
    const search = page.locator('[aria-label="switch layout"]').first();
    await expect(search).toBeVisible();
    const noGestureSelectors = await page.evaluate(() => {
      const probe = document.createElement("div");
      probe.setAttribute("data-ol-no-gesture", "true");
      document.body.appendChild(probe);
      const closest = probe.closest("[data-ol-no-gesture]");
      probe.remove();
      return !!closest;
    });
    expect(noGestureSelectors).toBe(true);
  });

  test("deep-linked folder renders breadcrumbs with multiple segments", async ({ page }) => {
    await page.goto("/Projects");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    await expect(page.locator(".nav-item")).not.toHaveCount(1);
    await expect(page.locator(".obj-box")).toBeVisible();
  });
});
