import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const WEB_ORIGIN = "http://localhost:3007";
const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];

async function setArabic(page) {
  await page.context().addCookies([
    { name: "fp_locale", value: "ar", url: WEB_ORIGIN },
    { name: "fp_dir", value: "rtl", url: WEB_ORIGIN },
  ]);
}

async function useDarkTheme(page) {
  await page.addInitScript(() => localStorage.setItem("fourth-piramida-theme", "dark"));
}

async function openLanding(page) {
  await page.goto("/explore", { waitUntil: "domcontentloaded" });
  const main = page.locator("main").last();
  await main.locator("#trips h3").first().waitFor({ state: "attached" });
  await page.waitForFunction(() => document.fonts.status === "loaded");
  return main;
}

async function expectNoHorizontalOverflow(page) {
  const geometry = await page.evaluate(() => ({
    innerWidth: window.innerWidth,
    scrollWidth: document.documentElement.scrollWidth,
  }));
  expect(geometry.scrollWidth).toBeLessThanOrEqual(geometry.innerWidth + 1);
}

async function expectAxeClean(page, include) {
  let audit = new AxeBuilder({ page });
  if (include) audit = audit.include(include);
  const result = await audit.withTags(AXE_TAGS).analyze();
  expect(result.violations).toEqual([]);
}

test.describe("public landing page", () => {
  test("hero and primary navigation are visible and keyboard-safe", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const main = await openLanding(page);

    await expect(main.getByRole("heading", { level: 1 })).toContainText("Egypt's best tours.");
    await expect(main.getByRole("link", { name: "Become a partner", exact: true }).first()).toHaveAttribute("href", "/register");
    await expect(main.locator('a[href="#trips"]').first()).toBeVisible();
    await expect(main.locator('a[href="#trips"]').first()).toContainText(/Browse\s+[\u2066-\u2069]*\d+[\u2066-\u2069]*\s+trips/i);
    await expect(main.getByText("Wholesale rates", { exact: true }).first()).toBeVisible();

    const nav = page.locator("header nav").first();
    await nav.getByRole("link", { name: "Why partner with us", exact: true }).click();
    await expect(page).toHaveURL(/#why-us$/);
    await expect(nav.getByRole("link", { name: "Why partner with us", exact: true })).toHaveAttribute("aria-current", "location");
    await expect(page.locator("header")).toHaveAttribute("data-scrolled", "true");

    await nav.getByRole("link", { name: "Destinations", exact: true }).click();
    await expect(page).toHaveURL(/#destinations$/);
    await expect(nav.getByRole("link", { name: "Destinations", exact: true })).toHaveAttribute("aria-current", "location");
    await expectNoHorizontalOverflow(page);
    await expectAxeClean(page);
  });

  test("category filtering, exact destination filtering, and the trip dialog work", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const main = await openLanding(page);

    const allTrips = await main.locator("#trips h3").count();
    expect(allTrips).toBeGreaterThan(0);

    const category = main.getByRole("button", { name: "Nile and temples", exact: true });
    await category.click();
    await expect(category).toHaveAttribute("aria-pressed", "true");
    await expect.poll(() => main.locator("#trips h3").count()).toBeLessThan(allTrips);
    const filteredTrips = await main.locator("#trips h3").count();
    await expect(main.locator('p[role="status"]')).toContainText(`${filteredTrips} trips available`);

    await main.getByRole("button", { name: "All categories", exact: true }).click();
    await expect.poll(() => main.locator("#trips h3").count()).toBe(allTrips);

    const destination = main.locator("#destinations [role='listitem'] button").first();
    const destinationText = (await destination.innerText()).replace(/\s+/g, " ").trim();
    const destinationCount = Number(destinationText.match(/(\d+)\s+trips available/i)?.[1]);
    expect(destinationCount).toBeGreaterThan(0);
    await destination.click();
    await expect.poll(() => main.locator("#trips h3").count()).toBe(destinationCount);
    const clear = main.getByRole("button", { name: /Clear search:/ });
    await expect(clear).toBeVisible();
    await clear.click();
    await expect.poll(() => main.locator("#trips h3").count()).toBe(allTrips);

    const trigger = main.getByRole("link", { name: "View trip", exact: true }).first();
    await trigger.click();
    const dialog = page.getByRole("dialog").last();
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAttribute("aria-modal", "true");
    await expectAxeClean(page, '[role="dialog"]');
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();
    await expectNoHorizontalOverflow(page);
  });

  test("mobile menu opens, closes with Escape, and returns focus", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const main = await openLanding(page);
    const menuButton = page.locator('header button[aria-controls="mobile-navigation"]');
    await expect(menuButton).toHaveAttribute("aria-expanded", "false");

    await menuButton.click();
    const mobileNav = page.getByRole("navigation", { name: "Mobile navigation" });
    await expect(mobileNav).toBeVisible();
    await expect(menuButton).toHaveAttribute("aria-expanded", "true");
    await expect(mobileNav.getByRole("link", { name: "Destinations", exact: true })).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await expectAxeClean(page, "header");

    await page.keyboard.press("Escape");
    await expect(mobileNav).toHaveCount(0);
    await expect(menuButton).toHaveAttribute("aria-expanded", "false");
    await expect(menuButton).toBeFocused();

    await menuButton.click();
    await mobileNav.getByRole("link", { name: "Trips", exact: true }).click();
    await expect(mobileNav).toHaveCount(0);
    await expect(page).toHaveURL(/#trips$/);
    await expect(main.locator("#trips")).toBeVisible();
  });

  test("dark theme has no overflow and remains accessible", async ({ page }) => {
    await useDarkTheme(page);
    const main = await openLanding(page);
    await expect(page.locator("html")).toHaveClass(/dark/);
    await expect(main.getByRole("heading", { level: 1 })).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await expectAxeClean(page);
  });

  test("Arabic landing is RTL, filters exactly, and exposes RTL carousel controls", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await setArabic(page);
    const main = await openLanding(page);

    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(main.getByRole("heading", { level: 1 })).toContainText("أفضل جولات مصر");
    await expect(main.getByRole("link", { name: "انضم كشريك", exact: true }).first()).toBeVisible();
    await expectNoHorizontalOverflow(page);

    const nextFilter = main.getByRole("button", { name: "التالي", exact: true });
    await expect(nextFilter).toBeVisible();
    await expect(main.getByRole("button", { name: "سابق", exact: true })).toHaveCount(0);
    await nextFilter.click();
    await expect.poll(() => main.getByRole("button", { name: "سابق", exact: true }).isVisible()).toBe(true);

    const trigger = main.getByRole("link", { name: "عرض الرحلة", exact: true }).first();
    await trigger.click();
    const dialog = page.getByRole("dialog").last();
    await expect(dialog).toBeVisible();
    const dialogOverflow = await dialog.evaluate((element) => element.scrollWidth - element.clientWidth);
    expect(dialogOverflow).toBeLessThanOrEqual(1);
    await expectAxeClean(page, '[role="dialog"]');
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.reload({ waitUntil: "domcontentloaded" });
    const reloadedMain = page.locator("main").last();
    await reloadedMain.locator("#trips h3").first().waitFor({ state: "attached" });
    await page.waitForFunction(() => document.fonts.status === "loaded");
    const scroller = reloadedMain.locator("#trips [role='list']").first();
    await expect(scroller).toBeVisible();
    await expect.poll(() => scroller.evaluate((element) => element.scrollLeft)).toBe(0);
    await reloadedMain.getByRole("button", { name: "الرحلات التالية", exact: true }).click();
    await expect.poll(() => scroller.evaluate((element) => element.scrollLeft)).toBeLessThan(0);
    await reloadedMain.getByRole("button", { name: "الرحلات السابقة", exact: true }).click();
    await expect.poll(() => scroller.evaluate((element) => element.scrollLeft)).toBe(0);
    await expectNoHorizontalOverflow(page);
  });

  test("reduced motion keeps all content visible and skips autoplay", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    const main = await openLanding(page);
    await expect(main.locator('[data-reveal="out"]')).toHaveCount(0);
    await expect(main.locator("video")).toHaveCount(0);
    await expect(main.getByRole("button", { name: /Pause video|إيقاف الفيديو/ })).toHaveCount(0);

    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await page.waitForTimeout(500);
    await expect(main.locator('[data-reveal="out"]')).toHaveCount(0);
    await expect(main.getByRole("heading", { name: "Ready to sell these trips?" })).toBeVisible();
    await expectNoHorizontalOverflow(page);
  });
});
