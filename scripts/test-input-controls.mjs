import assert from "node:assert/strict";
import { before, after, beforeEach, afterEach, test } from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const loader = fs.realpathSync(createRequire(path.join(root, "apps/api/package.json")).resolve("tsx"));
const { build } = createRequire(loader)("esbuild");
let browser, server, directory, base, page, pageErrors = [];
before(async () => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), "fp-input-tests-"));
  const buildOptions = { entryPoints: [path.join(root, "scripts/input-controls-fixture.tsx")], outfile: path.join(directory, "fixture.js"),
    bundle: true, platform: "browser", format: "iife", jsx: "automatic", define: { "process.env.NODE_ENV": '"production"', "process.env": "{}" },
    nodePaths: [path.join(root, "apps/web/node_modules"), path.join(root, "node_modules")],
    plugins: [{ name: "workspace-alias", setup(builder) {
      builder.onResolve({ filter: /^@\// }, (args) => {
        const source = path.join(root, "apps/web", args.path.slice(2));
        return { path: [source, source + ".tsx", source + ".ts"].find((candidate) => fs.existsSync(candidate)) };
      });
      builder.onResolve({ filter: /^next\/navigation$/ }, () => ({ path: "navigation", namespace: "fixture" }));
      builder.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({ contents: "export function useRouter() { return { refresh() {}, push() {}, replace() {} }; } export function useSearchParams() { return new URLSearchParams(location.search); } export function usePathname() { return location.pathname; }", loader: "js" }));
      builder.onResolve({ filter: /^next\/link$/ }, () => ({ path: "link", namespace: "fixture-link" }));
      builder.onLoad({ filter: /.*/, namespace: "fixture-link" }, () => ({ contents: 'import { createElement } from "react"; export default function Link({children, href, ...props}) { return createElement("a", {...props, href}, children); }', loader: "js", resolveDir: path.join(root, "apps/web") }));
    } }],
  };
  await build(buildOptions);
  await build({ ...buildOptions, outfile: path.join(directory, "development.js"), define: { "process.env.NODE_ENV": '"development"', "process.env": "{}" } });
  const webRequire = createRequire(path.join(root, "apps/web/package.json"));
  const postcss = createRequire(webRequire.resolve("@tailwindcss/postcss"))("postcss");
  const css = (await postcss([webRequire("@tailwindcss/postcss")({ base: path.join(root, "apps/web") })]).process(fs.readFileSync(path.join(root, "apps/web/app/globals.css"), "utf8"), { from: path.join(root, "apps/web/app/globals.css") })).css;
  server = http.createServer((request, response) => {
    if (request.url === "/fixture.css") { response.setHeader("content-type", "text/css"); response.end(css); return; }
    const params = new URL(request.url, "http://fixture.invalid").searchParams;
    const script = request.url === "/fixture.js" || request.url === "/development.js";
    response.setHeader("content-type", script ? "text/javascript" : "text/html");
    response.end(script ? fs.readFileSync(path.join(directory, request.url.slice(1))) :
      '<html><head><meta name="viewport" content="width=device-width,initial-scale=1">' + (params.has("visual") ? '<link rel="stylesheet" href="/fixture.css"><style>body{font-family:system-ui}#root{padding:24px}</style>' : '<style>svg{width:16px;height:16px}input,button{margin:5px;padding:5px}[aria-hidden="true"]{pointer-events:none}</style>') + '</head><body><div id="root"></div><script>window.process=window.process||{env:{NODE_ENV:"' + (params.has("strict") ? "development" : "production") + '"}};</script><script src="/' + (params.has("strict") ? "development.js" : "fixture.js") + '"></script></body></html>');
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ headless: true });
});
beforeEach(async () => {
  page = await browser.newPage(); page.setDefaultTimeout(5000); pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.goto(base);
  try { await page.locator("#date").waitFor(); }
  catch (error) { throw new Error(pageErrors.join("; ") || error.message); }
});
afterEach(async () => { await page?.close(); });
after(async () => {
  await browser?.close();
  if (server) await new Promise((resolve) => server.close(resolve));
  // Only remove the verified temporary directory created by this test.
  if (directory && path.dirname(directory) === os.tmpdir() && path.basename(directory).startsWith("fp-input-tests-")) fs.rmSync(directory, { recursive: true });
});

test("incomplete date typing preserves tour time slot and blocks submission until valid", async () => {
  await page.locator("#date").fill("2030-11-");
  assert.equal(await page.locator("#canonical").textContent(), "2030-10-10");
  assert.equal(await page.locator("#departure").textContent(), "09:00");
  assert.equal(await page.locator("#date").evaluate((input) => input.checkValidity()), false);
  await page.locator("#submit").click();
  assert.equal(await page.evaluate(() => window.submitted), undefined);
  await page.locator("#date").fill("2030-11-20");
  assert.equal(await page.locator("#canonical").textContent(), "2030-11-20");
  assert.equal(await page.locator("#departure").textContent(), "");
  await page.locator("#submit").click();
  assert.equal(await page.evaluate(() => window.submitted.serviceDate), "2030-11-20");
});

test("date bounds and explicit empty values remain validated", async () => {
  for (const value of ["2030-09-30", "2031-01-01", "2030-11-31", ""]) {
    await page.locator("#date").fill(value);
    assert.equal(await page.locator("#date").evaluate((input) => input.checkValidity()), false, value);
  }
  assert.equal(await page.locator("#canonical").textContent(), "");
});

test("an invalid date draft is invalidated on blur without rewriting typed text", async () => {
  await page.locator("#date").fill("2030-11-");
  assert.equal(await page.locator("#canonical").textContent(), "2030-10-10");
  await page.locator("#sibling").focus();
  assert.equal(await page.locator("#canonical").textContent(), "");
  assert.equal(await page.locator("#date").inputValue(), "2030-11-");
  assert.equal(await page.locator("#date").evaluate((input) => input.checkValidity()), false);
});

test("controlled dates synchronize external resets back to a previously typed value", async () => {
  await page.locator("#date").fill("2030-10-11");
  await page.locator("#reset-date").click();
  await page.waitForFunction(() => document.getElementById("date").value === "25-11-2030");
  assert.equal(await page.locator("#date").inputValue(), "25-11-2030");
  await page.locator("#restore-date").click();
  await page.waitForFunction(() => document.getElementById("date").value === "11-10-2030");
  assert.equal(await page.locator("#date").inputValue(), "11-10-2030");
});

test("calendar keyboard navigation, selection and focus restoration work", async () => {
  await page.locator("#date").focus(); await page.keyboard.press("Alt+ArrowDown");
  const day = page.locator('[data-day="2030-10-10"]'); await day.waitFor(); await day.focus();
  await page.keyboard.press("ArrowRight");
  await page.waitForFunction(() => document.activeElement.dataset.day === "2030-10-11");
  assert.equal(await page.evaluate(() => document.activeElement.dataset.day), "2030-10-11");
  await page.keyboard.press("Enter");
  assert.equal(await page.locator("#canonical").textContent(), "2030-10-11");
  await page.waitForFunction(() => document.activeElement.id === "date");
});

test("time and datetime typing and disabled/read-only controls retain their contracts", async () => {
  await page.locator("#time").fill("12:45");
  assert.equal(await page.locator("#time").evaluate((input) => input.checkValidity()), true);
  await page.locator("#time").fill("25:00");
  assert.equal(await page.locator("#time").evaluate((input) => input.checkValidity()), false);
  await page.locator("#datetime").fill("2030-12-20T13:45");
  assert.equal(await page.locator("#datetime").evaluate((input) => input.checkValidity()), true);
  assert.equal(await page.locator("#disabled-date").isDisabled(), true);
  assert.equal(await page.locator("#readonly-date").getAttribute("readonly"), "");
});

test("unchanged closed calendars construct no formatters while typing in a sibling", async () => {
  await page.evaluate(() => { window.formatterCalls = 0; });
  await page.locator("#sibling").pressSequentially("fast typing check");
  assert.equal(await page.evaluate(() => window.formatterCalls), 0);
  assert.equal(await page.locator("#sibling").inputValue(), "fast typing check");
});

test("select supports closed typeahead, native form values and popup option de-duplication", async () => {
  const select = page.getByRole("combobox", { name: "Options", exact: true });
  await select.focus(); await page.keyboard.press("b");
  await page.waitForFunction(() => document.getElementById("selected").textContent === "b");
  await page.locator("#submit").click();
  assert.equal(await page.evaluate(() => window.submitted.option), "b");
  await select.click();
  assert.equal(await page.getByRole("option", { name: "Beta", exact: true }).count(), 1);
  assert.equal(await page.getByRole("option", { name: "Disabled", exact: true }).getAttribute("data-disabled"), "");
  await page.keyboard.press("Escape");
});

test("select updates asynchronous options and still validates the empty sentinel", async () => {
  await page.locator("#add-option").click();
  const select = page.getByRole("combobox", { name: "Options", exact: true });
  await select.click(); await page.getByRole("option", { name: "Charlie", exact: true }).click();
  assert.equal(await page.locator("#selected").textContent(), "c");
  await select.click(); await page.getByRole("option", { name: "Choose one", exact: true }).click();
  assert.equal(await page.locator("#options-native").evaluate((input) => input.checkValidity()), false);
  assert.equal(await select.getAttribute("aria-invalid"), "true");
});

test("uncontrolled date and select reset their form values", async () => {
  await page.locator("#uncontrolled-date").fill("2030-11-15");
  await page.getByRole("combobox", { name: "Reset options" }).click();
  await page.getByRole("option", { name: "Alpha", exact: true }).click();
  await page.locator("#reset-form").click();
  await page.waitForFunction(() => document.getElementById("uncontrolled-select-native").value === "b");
  assert.equal(await page.locator("#uncontrolled-date").inputValue(), "12-10-2030");
  assert.equal(await page.locator("#uncontrolled-select-native").inputValue(), "b");
});

test("search keeps typing immediate and publishes one settled query", async () => {
  await page.locator("#search").pressSequentially("instant text", { delay: 5 });
  assert.equal(await page.locator("#search").inputValue(), "instant text");
  assert.deepEqual(await page.evaluate(() => window.published), []);
  await page.waitForFunction(() => window.published.length === 1);
  assert.deepEqual(await page.evaluate(() => window.published), ["instant text"]);
});

test("reset cancels pending search even when the published value is already empty", async () => {
  await page.locator("#search").fill("pending");
  await page.locator("#reset-search").evaluate((button) => button.click());
  await page.waitForTimeout(400);
  assert.equal(await page.locator("#search").inputValue(), "");
  assert.equal(await page.locator("#query").textContent(), "");
  assert.deepEqual(await page.evaluate(() => window.published), []);
});

test("search flushes on blur and does not publish during IME composition", async () => {
  const input = page.locator("#search");
  await input.focus();
  await input.dispatchEvent("compositionstart"); await input.fill("日本語");
  await page.waitForTimeout(400);
  assert.deepEqual(await page.evaluate(() => window.published), []);
  await input.dispatchEvent("compositionend");
  await page.waitForFunction(() => window.published.length === 1);
  await input.fill("next query"); await page.locator("#sibling").focus();
  assert.deepEqual(await page.evaluate(() => window.published), ["日本語", "next query"]);
});

test("quantity can stay empty while editing and preserves min/max/integer validation", async () => {
  const input = page.locator('input[type="number"][max="10000"]');
  await input.fill("");
  assert.equal(await input.inputValue(), "");
  assert.equal(await input.evaluate((element) => element.checkValidity()), false);
  await input.pressSequentially("12345");
  assert.equal(await input.inputValue(), "12345");
  assert.equal(await input.evaluate((element) => element.checkValidity()), false);
  await input.fill("1.5"); assert.equal(await input.evaluate((element) => element.checkValidity()), false);
  await input.fill("12"); assert.equal(await input.evaluate((element) => element.checkValidity()), true);
  await page.getByRole("checkbox").uncheck(); await page.getByRole("checkbox").check();
  assert.equal(await input.inputValue(), "1");
});

test("controlled quantities synchronize external resets back to a previously typed value", async () => {
  const input = page.locator('input[type="number"][max="10000"]');
  await input.fill("12"); await page.locator("#reset-quantity").click();
  await page.waitForFunction(() => document.querySelector('input[type="number"]').value === "77");
  assert.equal(await input.inputValue(), "77");
  await page.locator("#restore-quantity").click();
  await page.waitForFunction(() => document.querySelector('input[type="number"]').value === "12");
  assert.equal(await input.inputValue(), "12");
});

test("RTL locale preserves calendar and dropdown keyboard interaction", async () => {
  await page.goto(base + "/?locale=ar");
  await page.locator("#date").focus(); await page.keyboard.press("Alt+ArrowDown");
  await page.locator('[data-day="2030-10-10"]').focus(); await page.keyboard.press("ArrowLeft");
  await page.waitForFunction(() => document.activeElement.dataset.day === "2030-10-11");
  assert.equal(await page.evaluate(() => document.activeElement.dataset.day), "2030-10-11");
  await page.keyboard.press("Enter");
  assert.equal(await page.locator("#canonical").textContent(), "2030-10-11");
  const select = page.getByRole("combobox", { name: "Options", exact: true });
  await select.click(); await page.getByRole("option", { name: "Beta", exact: true }).click();
  assert.equal(await page.locator("#selected").textContent(), "b");
});

for (const mode of ["platform", "partner"]) {
  test(`${mode} Booking development replay loads and remote bursts update without corrupt text or lost focus`, async () => {
    await page.goto(base + `/?case=bookings-list&mode=${mode}&strict=1`);
    await page.waitForFunction(() => window.strictEffectRuns === 2);
    const row = page.locator('[data-booking-id="booking-0"]'); await row.waitFor();
    const search = page.getByRole("textbox", { name: "Search bookings", exact: true });
    assert.equal(await search.getAttribute("placeholder"), "Search by reference, guest name, partner, or tour…");
    await search.focus();
    const before = await page.evaluate(() => window.workspaceRequests.filter(request => request.path.includes("/bookings/list")).length);
    await page.evaluate(() => {
      window.bookingPatch = { leadGuestName: "Latest remote guest" };
      for (let index = 0; index < 10; index++) {
        window.dispatchEvent(new CustomEvent("bookings:refresh", { detail: { remote: true } }));
        window.dispatchEvent(new Event("notifications:changed"));
      }
    });
    await row.getByText("Latest remote guest", { exact: true }).waitFor();
    assert.equal(await page.evaluate(() => window.workspaceRequests.filter(request => request.path.includes("/bookings/list")).length), before + 1);
    assert.equal(await search.evaluate(element => element === document.activeElement), true);
    assert.doesNotMatch(await page.locator("body").innerText(), /â|Â|�/);
  });

  test(`${mode} amendment preview ignores out-of-order results and hides stale validation`, async () => {
    await page.goto(base + `/?case=amendment&mode=${mode}`);
    const name = page.locator("#amendment-lead-name"); await name.waitFor();
    await page.evaluate(() => { window.previewBehavior = "out-of-order"; });
    await name.fill("Old edits"); await page.waitForFunction(() => window.previewRequests.length === 1);
    await name.fill("Latest edits");
    assert.equal(await page.getByText("Validated", { exact: true }).count(), 0);
    await page.getByText("Validated", { exact: true }).waitFor();
    await page.waitForTimeout(850);
    assert.equal(await page.getByText("999.00 USD", { exact: false }).count(), 0);
    assert.equal(await name.inputValue(), "Latest edits");
    assert.equal(await page.evaluate(() => window.previewRequests.at(-1).fields.leadGuestName), "Latest edits");
    assert.equal(await page.evaluate(() => window.previewRequests.at(-1).version), 1);
  });

  test(`${mode} amendment failed and malformed previews remain errors and can be retried`, async () => {
    await page.goto(base + `/?case=amendment&mode=${mode}`);
    const name = page.locator("#amendment-lead-name"); await name.waitFor();
    await page.evaluate(() => { window.previewBehavior = "failure"; });
    await name.fill("Changed name");
    const retry = page.getByRole("button", { name: "Retry extra-service amendment quote" }); await retry.waitFor();
    assert.equal(await page.getByText("Validated", { exact: true }).count(), 0);
    await page.evaluate(() => { window.previewBehavior = "malformed"; }); await retry.click();
    await retry.waitFor();
    assert.equal(await page.getByText("Validated", { exact: true }).count(), 0);
    await page.evaluate(() => { window.previewBehavior = "success"; }); await retry.click();
    await page.getByText("Validated", { exact: true }).waitFor();
    assert.equal(await name.inputValue(), "Changed name");
    assert.equal(await page.evaluate(() => window.previewRequests.length), 3);
  });

  test(`${mode} corrections never submit a preview token from older edits`, async () => {
    await page.goto(base + `/?case=amendment&mode=${mode}`);
    const name = page.locator("#amendment-lead-name"); await name.waitFor();
    await name.fill("First edits"); await page.getByText("Validated", { exact: true }).waitFor();
    await name.fill("Second edits");
    await page.getByRole("button", { name: mode === "partner" ? "Send changes for Admin review" : "Save and notify partner" }).click();
    await page.waitForFunction(() => Boolean(window.attemptedApply));
    assert.equal(await page.evaluate(() => window.attemptedApply.fields.leadGuestName), "Second edits");
    assert.equal(await page.evaluate(() => window.attemptedApply.previewToken), mode === "partner" ? "a".repeat(64) : undefined);
  });
}

test("editing a tour time slot row preserves sibling values and copy/remove actions", async () => {
  await page.goto(base + "/?case=schedule");
  const capacities = page.locator('input[type="number"][placeholder^="Unlimited"]');
  await capacities.first().waitFor();
  const initialCount = await capacities.count();
  await capacities.first().fill("37");
  assert.equal(await capacities.first().inputValue(), "37");
  assert.equal(await capacities.nth(1).inputValue(), "");
  await page.getByTitle("Copy tour time slot rule", { exact: true }).first().click();
  assert.equal(await capacities.count(), initialCount + 1);
  assert.equal(await capacities.last().inputValue(), "37");
  await page.getByTitle("Remove rule", { exact: true }).last().click();
  assert.equal(await capacities.count(), initialCount);
  assert.equal(await capacities.first().inputValue(), "37");
});

test("numeric drafts preserve clearing, clamped counts and integer validation", async () => {
  const input = page.locator("#count-draft");
  await input.fill("");
  assert.equal(await input.inputValue(), "");
  assert.equal(await page.locator("#count-value").textContent(), "0");
  assert.equal(await input.evaluate(element => element.checkValidity()), false);
  await input.pressSequentially("3");
  assert.equal(await input.inputValue(), "3");
  await input.fill("99");
  assert.equal(await input.inputValue(), "99");
  assert.equal(await page.locator("#count-value").textContent(), "5");
  await page.locator("#sibling").focus();
  assert.equal(await input.inputValue(), "5");
  await input.fill("2.5");
  assert.equal(await input.evaluate(element => element.checkValidity()), false);
  await page.locator("#numeric-submit").click();
  assert.equal(await page.evaluate(() => window.numericSubmitted), undefined);
});

test("decimal drafts retain byte/minute conversions and enforce bounds", async () => {
  await page.locator("#byte-draft").fill("");
  await page.locator("#byte-draft").pressSequentially("1.5");
  assert.equal(await page.locator("#byte-draft").inputValue(), "1.5");
  assert.equal(await page.locator("#byte-value").textContent(), "1572864");
  await page.locator("#lead-draft").fill("1.25");
  assert.equal(await page.locator("#lead-value").textContent(), "75");
  await page.locator("#byte-draft").fill("21");
  assert.equal(await page.locator("#byte-draft").evaluate(element => element.checkValidity()), false);
});

test("numeric drafts synchronize external resets, nullable clearing and native form resets", async () => {
  await page.locator("#count-draft").fill("2");
  await page.locator("#numeric-external-reset").click();
  assert.equal(await page.locator("#count-draft").inputValue(), "4");
  await page.locator("#numeric-external-restore").click();
  assert.equal(await page.locator("#count-draft").inputValue(), "2");
  await page.locator("#advance-draft").fill("");
  assert.equal(await page.locator("#advance-value").textContent(), "null");
  await page.locator("#count-draft").fill("3");
  await page.locator("#numeric-reset").click();
  await page.waitForFunction(() => document.getElementById("count-draft").value === "3");
  assert.equal(await page.locator("#count-value").textContent(), "3");
  assert.equal(await page.locator("#advance-draft").inputValue(), "");
});

test("native numeric caret editing and temporarily incomplete exponents do not save an old value", async () => {
  const input = page.locator("#lead-draft");
  await input.fill("12"); await input.press("Home"); await input.press("Delete");
  assert.equal(await input.inputValue(), "2");
  await input.fill("1"); await input.press("e");
  assert.equal(await input.evaluate(element => element.validity.badInput), true);
  assert.equal(await page.locator("#lead-value").textContent(), "NaN");
  await input.press("2");
  assert.equal(await input.inputValue(), "1e2");
  assert.equal(await page.locator("#lead-value").textContent(), "6000");
});

for (const mode of ["platform", "partner"]) {
  test(`${mode} Booking list renders responsive layout and confirms retired bulk selection is absent`, async () => {
    await page.goto(base + `/?case=bookings-list&mode=${mode}`);
    const rows = page.locator("[data-booking-id]");
    try { await rows.first().waitFor(); }
    catch (error) { throw new Error(`${error.message}\nPage errors: ${pageErrors.join("; ") || "none"}\n${await page.locator("body").innerText()}`); }
    assert.equal(await rows.count(), 8);
    const bulk = page.getByRole("button", { name: "Select bookings", exact: true });
    assert.equal(await bulk.count(), 0);
    await page.setViewportSize({ width: 393, height: 852 });
    await page.waitForFunction(() => document.querySelector("[data-booking-id]").tagName !== "TR");
    assert.equal(await rows.count(), 8);
    await page.setViewportSize({ width: 1440, height: 980 });
    await page.waitForFunction(() => document.querySelector("[data-booking-id]").tagName === "TR");
    assert.equal(await rows.count(), 8);
  });

  test(`${mode} refreshed Booking rows show changed readiness and cancellation at the same version`, async () => {
    await page.goto(base + `/?case=bookings-list&mode=${mode}`);
    const row = page.locator('[data-booking-id="booking-0"]'); await row.waitFor();
    await page.evaluate(() => { window.bookingPatch = { readinessStatus: "NOT_READY", readinessFreshness: { status: "PENDING" }, requirementsSummary: { state: "CURRENT", missing: [{ key: "ROOM_NUMBER", kind: "ROOM_NUMBER", title: "Room" }] }, missingRequirements: [], leadGuestName: "Updated readiness guest" }; });
    await page.getByRole("button", { name: "Refresh bookings", exact: true }).click();
    await row.getByText("Room missing", { exact: true }).waitFor();
    await row.getByText("Updated readiness guest", { exact: true }).waitFor();
    await page.evaluate(() => { window.bookingPatch = { exceptionStatus: "CANCELLED" }; });
    await page.getByRole("button", { name: "Refresh bookings", exact: true }).click();
    await row.getByText("Cancelled", { exact: true }).waitFor();
    await row.getByRole("button", { name: "More booking actions", exact: true }).click();
    assert.equal(await page.getByRole("menuitem", { name: "Amend / Correct Booking", exact: true }).count(), 0);
    await page.keyboard.press("Escape");
  });

  test(`${mode} Booking sections retain the latest guest data when switched and draft save fails`, async () => {
    await page.goto(base + `/?case=booking&mode=${mode}&count=5`);
    const guestSection = page.locator("h3 button").filter({ hasText: "Guest details & pickup" });
    await guestSection.waitFor(); await guestSection.click();
    await page.locator("#lead-name").fill("Latest guest");
    await page.locator("#room-no").fill("204");
    assert.equal(await page.locator("#partner-ref").count(), 0);
    await page.locator("#notes").fill("Preserve these latest notes.");
    await page.locator("h3 button").filter({ hasText: /Date & (travelers|participants)/ }).click();
    assert.equal(await page.locator("#service-date").inputValue(), "10-10-2099");
    await guestSection.click();
    assert.equal(await page.locator("#lead-name").inputValue(), "Latest guest");
    assert.equal(await page.locator("#notes").inputValue(), "Preserve these latest notes.");
    await page.getByRole("button", { name: "Book now", exact: true }).click();
    await page.waitForFunction(() => Boolean(window.attemptedDraft));
    const payload = await page.evaluate(() => window.attemptedDraft);
    assert.equal(payload.leadGuestName, "Latest guest");
    assert.equal(payload.roomNumber, "204");
    assert.equal(payload.notes, "Preserve these latest notes.");
    assert.equal(payload.partnerReference, "AUDIT");
    assert.equal(payload.departureLocalTime, "09:00");
    assert.equal(payload.passengers.find(item => item.ordinal === 0).name, "Guest 0");
    assert.equal(payload.passengers.find(item => item.ordinal === 1).name, "Guest 1");
    try { await page.getByText("Fixture write intentionally blocked.", { exact: false }).first().waitFor(); }
    catch (error) { throw new Error(`${error.message}\n${await page.locator("body").innerText()}`); }
    assert.equal(await page.locator("#lead-name").inputValue(), "Latest guest");
  });
}

test("Booking search read failures remain errors and retry restores the list", async () => {
  await page.goto(base + "/?case=bookings-list");
  await page.locator("[data-booking-id]").first().waitFor();
  await page.evaluate(() => { window.failWorkspaceRead = true; });
  await page.getByRole("button", { name: "Refresh bookings", exact: true }).click();
  await page.getByText("Fixture read failure. Support reference: booking-read-123", { exact: true }).waitFor();
  assert.equal(await page.getByText("No matching bookings", { exact: true }).count(), 0);
  await page.evaluate(() => { window.failWorkspaceRead = false; });
  await page.getByRole("button", { name: "Try again", exact: true }).click();
  await page.getByText("Fixture read failure. Support reference: booking-read-123", { exact: true }).waitFor({ state: "hidden" });
  assert.equal(await page.locator("[data-booking-id]").count(), 8);
});

test("Tour rows render a single layout and remain usable across breakpoints", async () => {
  await page.goto(base + "/?case=products");
  try { await page.getByText("Fixture tour 0", { exact: true }).waitFor(); }
  catch (error) { throw new Error(`${error.message}\n${await page.locator("body").innerText()}`); }
  assert.equal(await page.getByText("Fixture tour 0", { exact: true }).count(), 1);
  await page.setViewportSize({ width: 393, height: 852 });
  await page.waitForFunction(() => document.querySelector("tbody tr") === null);
  assert.equal(await page.getByText("Fixture tour 0", { exact: true }).count(), 1);
  await page.getByRole("button", { name: "Actions", exact: true }).first().click();
  await page.getByRole("menuitem", { name: "Duplicate tour", exact: true }).click();
  await page.getByRole("dialog").waitFor();
});

test("readiness labels identify the exact missing item without generic countdown labels", async () => {
  await page.goto(base + "/?case=bookings-list&count=1");
  const row = page.locator('[data-booking-id="booking-0"]'); await row.waitFor();
  await page.evaluate(() => { window.bookingPatch = { readinessStatus: "NOT_READY", missingRequirements: [{ key: "ROOM_NUMBER", kind: "ROOM_NUMBER", title: "Room" }] }; });
  await page.getByRole("button", { name: "Refresh bookings", exact: true }).click();
  await row.getByText("Room missing", { exact: true }).waitFor();
  assert.equal(await row.getByText("Ready for the tour time slot", { exact: true }).count(), 0);
  assert.equal(await row.getByText("Pickup info needed", { exact: true }).count(), 0);
});

test("Approval search retains cards while loading and prevents selection until successful retry", async () => {
  await page.goto(base + "/?case=approvals&count=2");
  const card = page.getByRole("button").filter({ hasText: "FP-2099-0" }); await card.waitFor();
  await card.evaluate(element => { element.dataset.preserved = "yes"; });
  await page.evaluate(() => { window.holdQueueRead = true; window.failWorkspaceRead = true; });
  await page.getByPlaceholder("Search reference, tour, partner, guest...").fill("review search");
  await page.waitForFunction(() => window.queueReadResolvers.length > 0);
  await page.getByText("Updating results...", { exact: true }).waitFor();
  assert.equal(await card.getAttribute("data-preserved"), "yes");
  assert.equal(await card.evaluate(element => Boolean(element.closest("[inert]"))), true);
  await card.evaluate(element => element.click());
  assert.equal(await page.evaluate(() => window.workspaceRequests.filter(request => request.path === "/api/platform/bookings/submitted/booking-0").length), 0);
  await page.evaluate(() => { window.holdQueueRead = false; window.queueReadResolvers.splice(0).forEach(resolve => resolve()); });
    await page.getByText("Fixture read failure. Support reference: booking-read-123", { exact: true }).waitFor();
  assert.equal(await page.getByText("No bookings in queue", { exact: true }).count(), 0);
  assert.equal(await card.getAttribute("data-preserved"), "yes");
  assert.equal(await card.evaluate(element => Boolean(element.closest("[inert]"))), true);
  await page.evaluate(() => { window.failWorkspaceRead = false; });
  await page.getByRole("button", { name: "Try again", exact: true }).click();
    await page.getByText("Fixture read failure. Support reference: booking-read-123", { exact: true }).waitFor({ state: "hidden" });
  // The error clears when retry starts; wait for the retained card to become
  // interactive after the successful response before asserting its final state.
  await page.waitForFunction(() => {
    const retained = document.querySelector('[data-preserved="yes"]');
    return retained && !retained.closest("[inert]");
  });
  assert.equal(await card.getAttribute("data-preserved"), "yes");
  assert.equal(await card.evaluate(element => Boolean(element.closest("[inert]"))), false);
  await card.click();
  await page.waitForFunction(() => window.workspaceRequests.some(request => request.path === "/api/platform/bookings/submitted/booking-0"));
});

test("Approval search automatically recovers a transient read without repeating an action", async () => {
  await page.goto(base + "/?case=approvals&count=2");
  const card = page.getByRole("button").filter({ hasText: "FP-2099-0" }); await card.waitFor();
  await page.evaluate(() => { window.transientReadFailures = 1; });
  await page.getByPlaceholder("Search reference, tour, partner, guest...").fill("recover");
  await page.waitForFunction(() => window.workspaceRequests.filter(request => request.path.includes('/submitted?') && request.path.includes('search=recover')).length === 2);
  await page.waitForFunction(() => !document.querySelector('[inert]'));
  assert.equal(await page.getByText("Fixture read failure. Support reference: booking-read-123", { exact: true }).count(), 0);
  assert.equal(await page.evaluate(() => window.workspaceRequests.filter(request => request.method !== 'GET').length), 0);
});

test("failed Approval counts leave the loaded queue usable and recover independently", async () => {
  await page.goto(base + "/?case=approvals&count=2&failStats=1");
  const card = page.getByRole("button").filter({ hasText: "FP-2099-0" }); await card.waitFor();
  await page.getByText("Dashboard counts could not be refreshed. Booking results can still be used.", { exact: true }).waitFor();
  assert.equal(await card.evaluate(element => Boolean(element.closest('[inert]'))), false);
  await page.getByText(/Support reference: overview-read-123/).waitFor();
  const before = await page.evaluate(() => window.workspaceRequests.filter(request => request.path.includes('/submitted?')).length);
  await page.evaluate(() => { window.failOverviewRead = false; });
  await page.getByRole('button', { name: 'Retry counts', exact: true }).click();
  await page.getByRole('button', { name: 'Retry counts', exact: true }).waitFor({ state: 'hidden' });
  assert.equal(await page.evaluate(() => window.workspaceRequests.filter(request => request.path.includes('/submitted?')).length), before);
});

test("a confirmed save followed by a failed read offers a read-only retry and clears after recovery", async () => {
  await page.goto(base + '/?case=saved-read');
  await page.getByRole('button', { name: 'Save once', exact: true }).click();
  await page.getByText(/Your change was saved, but the latest details could not be loaded/).waitFor();
  assert.equal(await page.getByTestId('saved-result').textContent(), 'Saved successfully');
  assert.equal(await page.getByRole('button', { name: 'Save once', exact: true }).isDisabled(), true);
  assert.deepEqual(await page.evaluate(() => ({ saves: window.recoveryAudit.saves, reads: window.recoveryAudit.reads })), { saves: 1, reads: 3 });
  await page.getByText(/Support reference: recovery-read-123/).waitFor();
  await page.evaluate(() => { window.recoveryAudit.failReload = false; });
  await page.getByRole('button', { name: 'Reload latest details', exact: true }).click();
  await page.getByTestId('latest-result').getByText('Latest details loaded', { exact: true }).waitFor();
  await page.getByText(/Your change was saved, but the latest details could not be loaded/).waitFor({ state: 'hidden' });
  assert.deepEqual(await page.evaluate(() => ({ saves: window.recoveryAudit.saves, reads: window.recoveryAudit.reads })), { saves: 1, reads: 4 });
});

test("a failed parent callback cannot turn a committed save into a replayable action", async () => {
  await page.goto(base + '/?case=saved-callback');
  await page.getByRole('button', { name: 'Save once', exact: true }).click();
  await page.getByText(/Support reference: parent-callback-123/).waitFor();
  assert.equal(await page.getByTestId('saved-result').textContent(), 'Saved successfully');
  assert.equal(await page.getByRole('button', { name: 'Reload latest details', exact: true }).count(), 0);
  assert.deepEqual(await page.evaluate(() => ({ saves: window.recoveryAudit.saves, callbacks: window.recoveryAudit.callbacks })), { saves: 1, callbacks: 1 });
});

test("booking documents require review and explicit upload before silent draft save and submission", async () => {
  const documentBytes = Buffer.from("%PDF-1.4\nfixture");
  await page.route("**/api/partner/bookings/drafts/*/documents", async route => {
    const request = route.request();
    assert.equal(request.method(), "POST");
    assert.equal(request.headers()["x-document-code"], "PASSPORT");
    assert.deepEqual(request.postDataBuffer(), documentBytes);
    const fixture = await page.evaluate(async url => {
      const response = await window.fetch(url, { method: "POST" });
      return { status: response.status, body: await response.text() };
    }, request.url());
    await route.fulfill({ ...fixture, contentType: "application/json" });
  });
  await page.goto(base + "/?case=booking&mode=partner&documents=1");
  const guestSection = page.locator("h3 button").filter({ hasText: "Guest details" }); await guestSection.waitFor(); await guestSection.click();
  await page.locator("#pickup-hotel").fill("Updated upload hotel");
  const extrasSection = page.locator("h3 button").filter({ hasText: "Extras & payment" }); await extrasSection.waitFor(); await extrasSection.click();
  await page.locator("[data-booking-documents]").scrollIntoViewIfNeeded();
  assert.equal(await page.locator("[data-booking-documents]").isVisible(), true);
  const file = page.locator('input[type="file"]').first();
  await file.setInputFiles({ name: "passport.pdf", mimeType: "application/pdf", buffer: documentBytes });
  await page.getByText("passport.pdf", { exact: true }).first().waitFor();
  assert.equal(await page.evaluate(() => window.workspaceRequests.filter(r => r.method === "POST" && r.path.endsWith("/documents")).length), 0);
  await page.getByRole("button", { name: "Upload selected document", exact: true }).click();
  await page.waitForFunction(() => window.workspaceRequests.some(r => r.method === "POST" && r.path.endsWith("/documents")));
  await page.getByRole("button", { name: "Book now", exact: true }).click();
  await page.waitForFunction(() => window.workspaceRequests.some(r => r.method === "POST" && r.path.endsWith("/submit")));
});

test("required documents show 12-hour warning, require upload later action, and render modern skipped UX", async () => {
  await page.goto(base + "/?case=booking&mode=partner&documents=1");
  const guestSection = page.locator("h3 button").filter({ hasText: "Guest details" }); await guestSection.waitFor(); await guestSection.click();
  await page.locator("#pickup-hotel").fill("Updated upload hotel");
  const extrasSection = page.locator("h3 button").filter({ hasText: "Extras & payment" }); await extrasSection.waitFor(); await extrasSection.click();
  await page.locator("[data-booking-documents]").scrollIntoViewIfNeeded();
  assert.equal(await page.locator("[data-booking-documents]").isVisible(), true);
  const uploadLaterBtn = page.getByRole("button", { name: /Upload later/ }).first();
  await uploadLaterBtn.waitFor();
  assert.equal(await uploadLaterBtn.isVisible(), true);
  await page.getByText(/Required at least 12 hours before departure|Upload required documents at least 12 hours/i).first().waitFor();
  assert.match(await page.locator("[data-booking-documents]").innerText(), /12 hours before the tour|due 12h prior|missing 12 hours before/i);
  await page.getByRole("button", { name: "Book now", exact: true }).click();
  await page.waitForTimeout(100);
  assert.match(await page.locator("[data-booking-documents]").innerText(), /Upload later|required documents/i);
  await uploadLaterBtn.click();
  await page.getByText("Document upload skipped for now").waitFor();
  assert.match(await page.locator("[data-booking-documents]").innerText(), /Upload later active/);
  assert.match(await page.locator("[data-booking-documents]").innerText(), /Required documents can be uploaded anytime|upload required documents later/i);
  const uploadNowBtn = page.getByRole("button", { name: /Upload documents now/ });
  await uploadNowBtn.waitFor();
  await uploadNowBtn.click();
  const uploadLaterAgain = page.getByRole("button", { name: /Upload later/ }).first();
  await uploadLaterAgain.waitFor();
  assert.equal(await uploadLaterAgain.isVisible(), true);
  await uploadLaterAgain.click();
  await page.getByText("Document upload skipped for now").waitFor();
  await page.getByRole("button", { name: "Book now", exact: true }).click();
  await page.waitForFunction(() => window.workspaceRequests.some(r => r.method === "POST" && r.path.endsWith("/submit")));
  assert.equal(await page.evaluate(() => window.workspaceRequests.filter(r => r.method === "POST" && r.path.endsWith("/documents")).length), 0);
});

for (const mode of ["partner", "platform"]) test(`${mode} booking collection validation explains invalid values and prevents silent draft loss`, async () => {
  await page.goto(base + `/?case=booking&mode=${mode}&documents=1`);
  await page.locator("h3 button").filter({ hasText: "Extras & payment" }).click();
  if (mode === "platform") {
    await page.locator("#customer-collector").click();
    await page.getByRole("option", { name: "Fourth Piramida", exact: true }).click();
  }
  const amount = page.locator("#fp-coll");
  for (const value of ["assadas", "-1", "0", "1.234", "1e3", "1000000000000"]) {
    await amount.fill(value);
    assert.equal(await amount.getAttribute("aria-invalid"), "true", value);
    assert.equal(await amount.evaluate(input => input.checkValidity()), false, value);
    assert.ok((await page.locator("#fp-coll-help").innerText()).length > 20);
  }
  const before = await page.evaluate(() => window.workspaceRequests.filter(request => request.method !== "GET" && !request.path.endsWith("preview")).length);
  await page.getByRole("button", { name: "Save Draft", exact: true }).click();
  await page.waitForTimeout(100);
  assert.equal(await page.evaluate(() => window.workspaceRequests.filter(request => request.method !== "GET" && !request.path.endsWith("preview")).length), before);
  await amount.fill("150.25");
  assert.equal(await amount.evaluate(input => input.checkValidity()), true);
  assert.notEqual(await amount.getAttribute("aria-invalid"), "true");
  const uploadLaterBtn = page.getByRole("button", { name: /Upload later/ });
  if (await uploadLaterBtn.count() > 0) {
    await uploadLaterBtn.first().click();
  }
  await page.getByRole("button", { name: "Book now", exact: true }).click();
  await page.waitForFunction(() => window.workspaceRequests.some(request => request.path.endsWith("/submit")));
  const saved = await page.evaluate(() => window.workspaceRequests.filter(request => request.method === "PATCH" && request.path.endsWith("/drafts/draft-1")).at(-1));
  assert.equal(saved.body.expectedFpCollectionAmount, "150.25");
});

test("WhatsApp errors are inline, clear on correction, and handle formatted international paste", async () => {
  await page.goto(base + "/?case=booking&mode=partner&documents=1");
  await page.locator("h3 button").filter({ hasText: "Guest details" }).click();
  const phone = page.locator("#lead-phone");
  for (const value of ["123", "not-a-number", "1234567890123456"]) {
    await phone.fill(value);
    assert.equal(await phone.getAttribute("aria-invalid"), "true");
    assert.equal(await phone.evaluate(input => input.checkValidity()), false);
    assert.match(await page.locator("#lead-phone-help").innerText(), /valid WhatsApp number/);
  }
  await phone.fill(""); await phone.blur();
  assert.match(await page.locator("#lead-phone-help").innerText(), /Enter the guest's WhatsApp number/);
  await phone.evaluate(input => {
    const clipboardData = new DataTransfer(); clipboardData.setData("text/plain", "0048 123 456 789");
    input.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }));
  });
  assert.equal(await phone.inputValue(), "123456789");
  assert.notEqual(await phone.getAttribute("aria-invalid"), "true");
  assert.equal(await phone.evaluate(input => input.checkValidity()), true);
  await phone.evaluate(input => {
    const clipboardData = new DataTransfer(); clipboardData.setData("text/plain", "+999 123 456 789");
    input.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }));
  });
  assert.match(await page.locator("#lead-phone-help").innerText(), /supported country calling code/);
  await phone.fill("123456789");
  assert.equal(await phone.evaluate(input => input.checkValidity()), true);
});

test("File selection uploads directly for a saved draft", async () => {
  await page.goto(base + "/?case=booking&mode=partner&documents=1");
  const guestSection = page.locator("h3 button").filter({ hasText: "Guest details" }); await guestSection.waitFor(); await guestSection.click();
  await page.locator("#pickup-hotel").fill("Updated upload hotel");
  const extrasSection = page.locator("h3 button").filter({ hasText: "Extras & payment" }); await extrasSection.waitFor(); await extrasSection.click();
  await page.locator("[data-booking-documents]").scrollIntoViewIfNeeded();
  const file = page.locator('input[type="file"]').first();
  await file.setInputFiles({ name: "passport.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\nfixture") });
  await page.getByText("passport.pdf", { exact: true }).first().waitFor();
  assert.equal(await page.getByText("passport.pdf", { exact: true }).first().isVisible(), true);
});

test("initial Approval load failure offers recovery without displaying an empty queue", async () => {
  await page.goto(base + "/?case=approvals&failRead=1");
  await page.getByText("Fixture read failure. Support reference: booking-read-123", { exact: true }).waitFor();
  assert.equal(await page.getByText("No bookings in queue", { exact: true }).count(), 0);
  await page.evaluate(() => { window.failWorkspaceRead = false; });
  await page.getByRole("button", { name: "Try again", exact: true }).click();
  await page.getByRole("button").filter({ hasText: "FP-2099-0" }).waitFor();
});

test("booking rows show total pax, abbreviated breakdown and an independently visible room", async () => {
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.goto(base + "/?case=bookings-list&mode=partner&visual=1");
  await page.locator('[data-booking-id="booking-0"]').waitFor();
  await page.evaluate(() => { window.bookingPatch = { adultCount: 2, childCount: 1, infantCount: 1, pickupHotelName: "A very long hotel name which must never conceal the room number", roomNumber: "B704" }; });
  await page.getByRole("button", { name: "Refresh bookings", exact: true }).evaluate(button => button.click());
  const row = page.locator('[data-booking-id="booking-0"]');
  await page.waitForFunction(() => document.querySelector('[data-booking-id="booking-0"]').textContent.includes("4 pax"));
  assert.match(await row.innerText(), /2 AD · 1 CH · 1 INF/);
  assert.equal(await row.getByText("B704", { exact: true }).isVisible(), true);
  fs.mkdirSync(path.join(root, "output/booking-ux"), { recursive: true });
  await page.screenshot({ path: path.join(root, "output/booking-ux/bookings-desktop.png"), fullPage: true });
  await page.setViewportSize({ width: 390, height: 900 });
  await page.waitForFunction(() => document.querySelector('[data-booking-id="booking-0"]').tagName !== "TR");
  assert.equal(await row.getByText("B704", { exact: true }).isVisible(), true);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
  await page.screenshot({ path: path.join(root, "output/booking-ux/bookings-mobile.png"), fullPage: true });
});

test("booking guest fields, adjacent document actions and numeric dates fit English and RTL layouts", async () => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  fs.mkdirSync(path.join(root, "output/booking-ux"), { recursive: true });
  for (const locale of ["en", "ar"]) {
    await page.setViewportSize({ width: locale === "en" ? 1440 : 390, height: 960 });
    await page.goto(base + `/?case=booking&mode=partner&visual=1&documents=1&locale=${locale}`);
    if (locale === "ar") await page.evaluate(() => document.documentElement.classList.add("dark"));
    const guest = page.locator("h3 button").filter({ hasText: "Guest details" });
    await guest.waitFor(); await guest.click();
    assert.equal(await page.locator("#lead-name").getAttribute("required"), "");
    assert.equal(await page.locator("#lead-phone").getAttribute("required"), "");
    assert.equal(await page.locator("#pickup-hotel").getAttribute("required"), "");
    const extras = page.locator("h3 button").filter({ hasText: "Extras & payment" });
    await extras.waitFor(); await extras.click();
    await page.locator("[data-booking-documents]").scrollIntoViewIfNeeded();
    assert.equal(await page.locator("[data-booking-documents]").isVisible(), true);
    await page.getByRole("dialog").screenshot({ path: path.join(root, `output/booking-ux/booking-guests-${locale}.png`) });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
    await page.locator("h3 button").filter({ hasText: /Date & (travelers|participants)/ }).click();
    assert.equal(await page.locator("#service-date").inputValue(), "10-10-2099");
    assert.equal(await page.locator("#service-date").getAttribute("dir"), "ltr");
  }
});
