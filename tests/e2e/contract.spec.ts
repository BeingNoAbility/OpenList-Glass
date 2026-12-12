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

  test("grid and image layouts keep .viselect-container, .grid-item and .image-item img hooks", async ({ page }) => {
    await page.goto("/Photos");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");

    const switcher = page.locator('[aria-label="switch layout"]').first();
    await expect(switcher).toBeVisible();
    const pickLayout = async (pattern: RegExp) => {
      await expect(switcher).toHaveAttribute("aria-expanded", "false");
      await switcher.click();
      await expect(switcher).toHaveAttribute("aria-expanded", "true");
      const opt = page.locator('.hope-menu__content [role="menuitem"]', { hasText: pattern }).first();
      await expect(opt).toBeVisible();
      await opt.click();
      await expect(switcher).toHaveAttribute("aria-expanded", "false");
      await expect(page.locator(".hope-menu__content")).toBeHidden();
    };

    await pickLayout(/grid/i);
    await expect(page.locator(".viselect-container").first()).toBeVisible();
    await expect(page.locator(".grid-item").first()).toBeVisible();

    await pickLayout(/image/i);
    await expect(page.locator(".image-item img").first()).toBeVisible();

    await pickLayout(/list/i);
    await expect(page.locator(".list-item").first()).toBeVisible();
  });

  test("empty folder still renders .viselect-container and stays classified as route=home", async ({ page }) => {
    await page.route("**/api/fs/list", async (route) => {
      const body = route.request().postDataJSON() as { path?: string };
      if (body?.path === "/Projects") {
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

    await page.goto("/Projects");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    await expect(page.locator(".obj-box .viselect-container").first()).toBeAttached();
    await expect(page.locator("html")).toHaveAttribute("data-ol-route", "home");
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

  test("real upstream .hope-modal__content opens on Search and cancels touch gestures inside it", async ({ page }) => {
    // Trigger OpenList's genuine Search dialog and verify `.hope-modal__content` is mounted and suppresses PTR.
    await page.locator(".header-right > div, .header-right > button").first().click();
    const modal = page.locator(".hope-modal__content").first();
    await expect(modal).toBeVisible({ timeout: 10_000 });

    const blockedInModal = await page.evaluate(() => {
      const m = document.querySelector<HTMLElement>(".hope-modal__content");
      if (!m) return false;
      const fireTouch = (type: string, y: number) => {
        const ev = new Event(type, { bubbles: true, cancelable: true });
        Object.defineProperty(ev, "touches", { value: type === "touchend" ? [] : [{ clientX: 120, clientY: y }] });
        m.dispatchEvent(ev);
      };
      fireTouch("touchstart", 100);
      fireTouch("touchmove", 280);
      const ptrActive = document.querySelector<HTMLElement>(".ol-pwa-ptr")?.dataset.active ?? "false";
      fireTouch("touchend", 280);
      return ptrActive === "false";
    });

    expect(blockedInModal).toBe(true);
    await page.keyboard.press("Escape");
  });

  test("README .markdown-body container respects platform skin surface overrides via zero-specificity :where()", async ({
    page,
  }) => {
    await expect(page.locator(".markdown-body").first()).toBeVisible({ timeout: 10_000 });
    const readmeCard = page.locator(".body > div:not(.obj-box):has(.markdown-body)").first();
    await expect(readmeCard).toBeVisible();
    await page.evaluate(() => {
      document.documentElement.style.setProperty("--ol-duration", "0ms");
      document.documentElement.dataset.olPlatform = "material";
      document.documentElement.style.setProperty("--ol-accent", "#d946ef");
    });
    const sameSurface = await page.evaluate(() => {
      const objBg = getComputedStyle(document.querySelector(".obj-box")!).backgroundColor;
      const mdCard = document.querySelector(".body > div:not(.obj-box):has(.markdown-body)")!;
      const mdBg = getComputedStyle(mdCard).backgroundColor;
      return objBg === mdBg && objBg !== "rgb(255, 255, 255)";
    });
    expect(sameSurface).toBe(true);
  });

  test("deep-linked folder renders breadcrumbs with multiple segments", async ({ page }) => {
    await page.goto("/Projects");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    await expect(page.locator(".nav-item")).not.toHaveCount(1);
    await expect(page.locator(".obj-box")).toBeVisible();
  });

  test("file preview route disables .obj-box backdrop-filter so position:fixed fullscreen children are never trapped", async ({
    page,
  }) => {
    await page.goto("/Documents/Notes.md");
    await expect(page.locator("html")).toHaveAttribute("data-ol-ready", "true");
    await expect(page.locator("html")).toHaveAttribute("data-ol-route", "file", { timeout: 10_000 });

    const containmentFree = await page.evaluate(() => {
      const box = document.querySelector<HTMLElement>(".obj-box");
      if (!box) return false;
      const cs = getComputedStyle(box);
      const probe = document.createElement("div");
      probe.style.cssText = "position:fixed;inset:0;z-index:9999;pointer-events:none;";
      box.appendChild(probe);
      const rect = probe.getBoundingClientRect();
      probe.remove();
      return (
        cs.backdropFilter === "none" &&
        Math.round(rect.width) === window.innerWidth &&
        Math.round(rect.height) === window.innerHeight
      );
    });
    expect(containmentFree).toBe(true);
  });
});
