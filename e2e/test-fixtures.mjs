export async function resetAuthRateLimits(database) {
  const schema = new URL(process.env.TEST_DATABASE_URL).searchParams.get("schema");
  if (!/^fp_test_[a-z0-9_]+$/.test(schema ?? "")) {
    throw new Error("Browser fixture reset requires an isolated test schema.");
  }
  // Cases share one server/IP. Start each case's sign-in budget independently;
  // keep the application's rate-limit enforcement enabled throughout the test.
  await database.authRateLimit.deleteMany();
}

/** Operates the visible custom popup, including legacy selectors targeting the hidden form element. */
export async function selectOption(locator, option) {
  const page = locator.page();
  let trigger = locator;
  if (await locator.evaluate((element) => element.tagName === "SELECT")) {
    const id = await locator.getAttribute("id");
    trigger = page.locator(`[id=${JSON.stringify(id.replace(/-native$/, ""))}]`);
  }
  await trigger.click();
  const value = typeof option === "object" ? option.value : String(option);
  if (value !== undefined) await page.locator(`[role="option"][data-value=${JSON.stringify(value)}]`).click();
  else await page.getByRole("option", { name: option.label, exact: true }).click();
}
