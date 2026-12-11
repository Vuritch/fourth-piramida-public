import { chromium } from "@playwright/test";

async function testLogin() {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();

  page.on("console", msg => console.log("PAGE LOG:", msg.text()));
  page.on("pageerror", err => console.log("PAGE ERROR:", err));

  console.log("Navigating to login...");
  await page.goto("http://localhost:3000/login", { waitUntil: "networkidle" });

  console.log("Filling form with partner.admin@tui.com...");
  await page.fill('input[type="email"]', "partner.admin@tui.com");
  await page.fill('input[type="password"]', "test123123123");
  
  await Promise.all([
    page.waitForNavigation({ timeout: 10000 }).catch(e => console.log("Nav timeout:", e.message)),
    page.click('button[type="submit"]'),
  ]);

  console.log("Current URL after login:", page.url());
  const errorMsg = await page.locator('[role="alert"]').textContent().catch(() => null);
  console.log("Alert on page:", errorMsg);

  await browser.close();
}

testLogin().catch(console.error);
