import { test, expect, request as requestFactory } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { createPrismaClient } from '../packages/database/dist/client.js';
import { resetAuthRateLimits, selectOption } from './test-fixtures.mjs';
import { extraServiceDefaults, uiMessageId } from '../packages/localization/dist/index.js';
const db = createPrismaClient(process.env.TEST_DATABASE_URL), req = createRequire(new URL('../apps/api/package.json', import.meta.url));
const { hashPassword } = await import(pathToFileURL(req.resolve('better-auth/crypto')).href);
const tag = `D25UI_${randomUUID().replaceAll('-', '').slice(0, 12).toUpperCase()}`, password = 'paid-extra-services-test-password';
const origin = { origin: 'http://localhost:3007' }, date = new Date(Date.now() + 23 * 86400000).toISOString().slice(0, 10);
let admin, partner, outsider, company, category;
test.beforeAll(async () => {
  company = await db.partnerCompany.create({ data: { legalName: tag, status: 'ACTIVE' } });
  const other = await db.partnerCompany.create({ data: { legalName: `${tag} other`, status: 'ACTIVE' } });
  category = await db.productCategory.create({ data: { code: tag, name: tag } }); const hash = await hashPassword(password);
  async function actor(role, partnerCompanyId, suffix) {
    const user = await db.user.create({ data: { name: tag, email: `${tag}-${suffix}@example.invalid`.toLowerCase(), role, partnerCompanyId, preferredLanguageCode: 'en', emailVerified: true } });
    await db.account.create({ data: { accountId: user.id, userId: user.id, providerId: 'credential', password: hash } }); return user;
  }
  admin = await actor('PLATFORM_ADMIN', null, 'admin'); partner = await actor('PARTNER_ADMIN', company.id, 'partner'); outsider = await actor('PARTNER_ADMIN', other.id, 'outsider');
});
test.beforeEach(async ({ page }) => { await resetAuthRateLimits(db); await login(page.request, admin); });
test.afterAll(async () => { await db.$disconnect(); });
async function login(request, actor) { const response = await request.post('/api/auth/sign-in/email', { headers: origin, data: { email: actor.email, password } }); expect(response.ok(), await response.text()).toBe(true); }
async function data(response) { expect(response.ok(), await response.text()).toBe(true); return (await response.json()).data; }
async function product() {
  return db.product.create({ data: { code: `${tag}_${randomUUID().slice(0, 8).toUpperCase()}`, name: `Extra tour ${randomUUID().slice(0, 8)}`, categoryId: category.id,
    serviceLocation: 'Cairo', bookingUnit: 'PER_PERSON', durationMinutes: 120, status: 'PUBLISHED', guideLanguageMode: 'NONE', guestLanguageCodes: ['en'],
    availabilityPolicy: { create: { serviceMode: 'DATE_ONLY', timeZone: 'Africa/Cairo', localStartTime: '09:00', capacityMode: 'UNLIMITED' } },
    operatingSeasons: { create: { startDate: new Date(Date.now() - 86400000), weekdays: [0,1,2,3,4,5,6] } },
    basePrices: { create: [{ chargeUnit: 'ADULT', amount: '50', createdByUserId: admin.id }, { chargeUnit: 'CHILD', amount: '50', createdByUserId: admin.id }, { chargeUnit: 'INFANT', amount: '0', createdByUserId: admin.id }] } } });
}
const config = (label, pricingUnit = 'PER_BOOKING', amount = '25.00', rest = {}) => ({ label, pricingUnit, amount, ...rest });
async function service(page, p, input) { return data(await page.request.post(`/api/platform/catalog/products/${p.id}/extra-services`, { headers: origin, data: input })); }
async function fixtures(page) { const p = await product(); return { p, fixed: await service(page, p, config('Private transfer')), passenger: await service(page, p, config('VIP entry', 'PER_PASSENGER', '15.00')), unit: await service(page, p, config('Equipment rental', 'PER_UNIT', '10.00', { maxQuantity: 5 })) }; }
const pricing = (f, ids = [f.fixed.id, f.passenger.id, f.unit.id], quantities = { [f.unit.id]: 2 }) => ({ partnerCompanyId: company.id, productId: f.p.id, serviceDate: date, adultCount: 2, childCount: 1, infantCount: 0,
  selectedOptionChoiceIds: ids, selectedOptionQuantities: quantities, requestedCapacityUnits: 1, settlementCurrencyCode: 'USD', promotionCode: null });
async function submitted(page, f) {
  const input = pricing(f), row = await data(await page.request.post('/api/platform/bookings/drafts', { headers: origin, data: { ...input, departureLocalTime: null, leadGuestEmail: null, partnerReference: null, notes: null, customerCurrencyCode: null, customerSellingAmount: null, leadGuestName: `${tag} ${randomUUID()}`, leadGuestPhone: '+201000000000',
    pickupHotelName: 'Test hotel', roomNumber: '101', passengers: [{ ordinal: 2, name: null, nationality: null, birthDate: null, identityNumber: null, identityExpiry: null, ageYears: 8 }] } }));
  const quote = await data(await page.request.post('/api/platform/bookings/quote-preview', { headers: origin, data: input }));
  await data(await page.request.post(`/api/platform/bookings/drafts/${row.id}/submit`, { headers: origin, data: { version: row.version, acknowledgeDuplicate: true, quoteToken: quote.quoteToken } })); return row;
}
async function confirmed(page, f) { const row = await submitted(page, f); await data(await page.request.post(`/api/platform/bookings/submitted/${row.id}/confirm`, { headers: origin, data: {} })); return db.booking.findUniqueOrThrow({ where: { id: row.id } }); }
async function editor(page, p) {
  await page.goto(`/products?productId=${p.id}`); const dialog = page.getByRole('dialog');
  await dialog.locator('#product-tab-1').click(); await dialog.locator('#subnav-pill-options').click();
  await expect(page.getByTestId('extra-service-editor')).toBeVisible(); return page.getByTestId('extra-service-editor');
}
async function bookForm(page, f, mode = 'partner', counts = false) {
  if (mode === 'partner') {
    await login(page.request, partner); await page.goto('/partner/products'); await page.getByRole('textbox', { name: 'Search tours', exact: true }).fill(f.p.name);
    const card = page.getByRole('region', { name: 'Tour results', exact: true }).locator('[data-slot="card"]').filter({ has: page.getByRole('heading', { name: f.p.name, exact: true }) });
    await card.getByRole('button', { name: 'Book Experience', exact: true }).click();
  } else { await page.goto('/bookings'); await page.getByRole('button', { name: 'New Reservation', exact: true }).first().click(); }
  const dialog = page.getByRole('dialog');
  if (mode === 'platform') { if (await dialog.getByLabel('Search partners', { exact: true }).count()) await dialog.getByLabel('Search partners', { exact: true }).fill(company.legalName); await selectOption(dialog.getByLabel('Partner agency *', { exact: true }), company.id);
    await dialog.getByPlaceholder('Filter products…').fill(f.p.name); await dialog.getByRole('button', { name: new RegExp(f.p.name) }).click(); }
  await dialog.getByLabel('Tour date *', { exact: true }).fill(date);
  if (counts) { await dialog.getByRole('button', { name: 'Increase adults', exact: true }).click(); await dialog.getByRole('button', { name: 'Increase children', exact: true }).click(); }
  await expect(dialog.getByRole('button', { name: 'Continue to guest details', exact: true })).toBeEnabled(); await dialog.getByRole('button', { name: 'Continue to guest details', exact: true }).click();
  await dialog.getByLabel('Lead guest name *', { exact: true }).fill(`${tag} ${randomUUID()}`); await dialog.getByLabel('WhatsApp number', { exact: true }).fill('1234567890');
  await dialog.getByRole('button', { name: 'Continue to extras & payment', exact: true }).click(); return dialog;
}
async function selectExtras(dialog) { const selection = dialog.getByTestId('extra-service-selection'); for (const name of ['Private transfer','VIP entry','Equipment rental']) await selection.getByRole('checkbox', { name: new RegExp(name) }).check();
  await dialog.getByLabel('Extra-service quantity: Equipment rental').fill('2'); }

test('Admin edits Tour add-ons, saves quantity limits, reloads and safely deactivates', async ({ page }) => {
  const p = await product(), before = await db.product.findUniqueOrThrow({ where: { id: p.id } }), panel = await editor(page, p);
  await panel.getByRole('button', { name: 'Add extra service', exact: true }).click(); await panel.getByLabel('Service name', { exact: true }).fill('Accessible rental');
  await panel.getByLabel('USD unit price', { exact: true }).fill('10.25'); await panel.getByLabel('Service description (optional)').fill('Optional test equipment');
  await selectOption(panel.getByLabel('Extra-service pricing unit'), 'PER_UNIT'); await panel.getByLabel('Minimum units').fill('2'); await panel.getByLabel('Maximum units').fill('4');
  await panel.getByRole('button', { name: 'Save extra service', exact: true }).click(); await expect(panel.getByRole('paragraph').filter({ hasText: /^Accessible rental$/ })).toBeVisible();
  await page.reload(); const reload = await editor(page, p); await reload.getByRole('button', { name: 'Edit extra service', exact: true }).click(); await expect(reload.getByLabel('Minimum units')).toHaveValue('2');
  await expect(reload.getByLabel('Maximum units')).toHaveValue('4'); await reload.getByRole('button', { name: 'Discard extra-service edits' }).click(); await reload.getByRole('button', { name: 'Deactivate extra service' }).click();
  await expect(reload.getByText('Disabled', { exact: false }).first()).toBeVisible(); const after = await db.product.findUniqueOrThrow({ where: { id: p.id } });
  for (const key of ['name','code','bookingUnit','durationMinutes','status']) expect(after[key]).toEqual(before[key]);
});
test('Admin config rejects forged units and Partner catalog writes; Booking details enforce company scope', async ({ page }) => {
  const f = await fixtures(page), row = await confirmed(page, f), context = await requestFactory.newContext({ baseURL: 'http://localhost:3007' });
  try { await login(context, outsider); expect((await context.get(`/api/partner/bookings/submitted/${row.id}/extra-services`)).status()).toBe(404);
    expect((await context.post(`/api/platform/catalog/products/${f.p.id}/extra-services`, { headers: origin, data: config('Forged') })).status()).toBe(403);
    expect((await page.request.post(`/api/platform/catalog/products/${f.p.id}/extra-services`, { headers: origin, data: config('Invalid','VEHICLE') })).status()).toBe(400);
    expect((await context.post(`/api/platform/bookings/submitted/${row.id}/extra-services/${f.fixed.id}/consumed`, { headers: origin, data: { version: row.version, reason: 'Unauthorized consumption request' } })).status()).toBe(403);
  } finally { await context.dispose(); }
});
test('Admin on-behalf and Partner quotes use the same authoritative service amounts', async ({ page }) => {
  const f = await fixtures(page), input = pricing(f), adminQuote = await data(await page.request.post('/api/platform/bookings/quote-preview', { headers: origin, data: input }));
  await login(page.request, partner); const partnerInput = { ...input }; delete partnerInput.partnerCompanyId;
  const partnerQuote = await data(await page.request.post('/api/partner/bookings/quote-preview', { headers: origin, data: partnerInput }));
  expect(partnerQuote).toEqual(adminQuote); expect(partnerQuote.finalUsdAmount).toBe('240.00'); expect(partnerQuote.lines.filter(line => line.choiceId).map(line => line.quantity)).toEqual([1,3,2]);
  const forged = { ...partnerInput, selectedOptionQuantities: { [f.unit.id]: 0 } }; expect((await page.request.post('/api/partner/bookings/quote-preview', { headers: origin, data: forged })).status()).toBe(400);
});
for (const mode of ['partner','platform']) test(`${mode} real Booking selects multiple services, quotes 240 USD, saves and resumes`, async ({ page }) => {
  const f = await fixtures(page), dialog = await bookForm(page, f, mode, true); await selectExtras(dialog);
  await expect(dialog.locator('[data-price-breakdown]')).toContainText('240.00'); await expect(dialog.getByRole('button', { name: 'Book now', exact: true })).toBeEnabled();
  const save = page.waitForResponse(response => response.url().endsWith(`/${mode === 'partner' ? 'partner' : 'platform'}/bookings/drafts`) && response.request().method() === 'POST');
  await dialog.getByRole('button', { name: 'Save Draft', exact: true }).click(); const row = await data(await save);
  expect(row.selectedOptionChoiceIds.sort()).toEqual([f.fixed.id, f.passenger.id, f.unit.id].sort()); expect(row.selectedOptionQuantities).toEqual({ [f.unit.id]: 2 });
  await page.goto(`${mode === 'partner' ? '/partner/bookings' : '/bookings'}?draftId=${row.id}`); const resumed = page.getByRole('dialog');
  await resumed.getByRole('button', { name: 'Continue to guest details', exact: true }).click(); await resumed.getByRole('button', { name: 'Continue to extras & payment', exact: true }).click();
  await expect(resumed.getByLabel('Extra-service quantity: Equipment rental')).toHaveValue('2'); await expect(resumed.locator('[data-price-breakdown]')).toContainText('240.00');
  await resumed.getByRole('button', { name: 'Book now', exact: true }).click(); await expect.poll(async () => (await db.booking.findUniqueOrThrow({ where: { id: row.id } })).approvalStatus).toBe('SUBMITTED');
});
for (const resource of ['options','quote']) for (const malformed of [false,true]) test(`${resource} ${malformed ? 'malformed success' : 'outage'} blocks booking and retries explicitly`, async ({ page }) => {
  const f = await fixtures(page), path = resource === 'options' ? `**/api/partner/bookings/products/${f.p.id}/options` : '**/api/partner/bookings/quote-preview';
  await page.route(path, route => route.fulfill({ status: malformed ? 200 : 503, contentType: 'application/json', body: malformed ? '{"data":{}}' : '{"message":"Extra services temporarily unavailable"}' }));
  const dialog = await bookForm(page, f); await expect(dialog.getByRole('alert').filter({ hasText: malformed ? /invalid/i : /unavailable/i }).first()).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Book now', exact: true })).toBeDisabled(); await page.unroute(path);
  await dialog.getByRole('button', { name: resource === 'options' ? 'Reload extra services' : 'Retry price calculation', exact: true }).click();
  await expect(dialog.getByRole('button', { name: 'Book now', exact: true })).toBeEnabled();
});
test('confirmed service detail uses immutable identity and amounts after rename/deactivation', async ({ page }) => {
  const f = await fixtures(page), row = await confirmed(page, f), snapshot = JSON.stringify(await db.bookingCommercialSnapshot.findUniqueOrThrow({ where: { bookingId: row.id } }));
  await data(await page.request.put(`/api/platform/catalog/products/${f.p.id}/extra-services/${f.fixed.id}`, { headers: origin, data: { version: f.fixed.version, service: config('Renamed transfer','PER_BOOKING','35.00',{ isActive: false }) } }));
  await page.goto(`/approvals?bookingId=${row.id}`); const details = await data(await page.request.get(`/api/platform/bookings/submitted/${row.id}/extra-services`));
  expect(details.lines.find(line => line.choiceId === f.fixed.id)).toMatchObject({ label: 'Private transfer', unitUsd: '25.00', quantity: 1, totalSettlement: '25.00' });
  expect(JSON.stringify(await db.bookingCommercialSnapshot.findUniqueOrThrow({ where: { bookingId: row.id } }))).toBe(snapshot);
});
test('a late quote for an older extra-service quantity cannot replace the current quote', async ({ page }) => {
  const f = await fixtures(page), dialog = await bookForm(page, f); let release, arrived;
  const pause = new Promise(resolve => { release = resolve; }), started = new Promise(resolve => { arrived = resolve; });
  await page.route('**/api/partner/bookings/quote-preview', async route => {
    const body = route.request().postDataJSON();
    if (body.selectedOptionQuantities?.[f.unit.id] === 2) { const response = await route.fetch(); arrived(); await pause; await route.fulfill({ response }); }
    else await route.continue();
  });
  try { await selectExtras(dialog); await started; await dialog.getByLabel('Extra-service quantity: Equipment rental').fill('3');
    await expect(dialog.locator('[data-price-breakdown]')).toContainText('120.00'); release(); await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await expect(dialog.locator('[data-price-breakdown]')).toContainText('120.00'); await expect(dialog.getByRole('button', { name: 'Book now', exact: true })).toBeEnabled();
  } finally { release(); }
});
test('Admin amendment impact shows extra totals and quantities and rejects stale catalog decisions', async ({ page }) => {
  const f = await fixtures(page), row = await confirmed(page, f), partnerContext = await requestFactory.newContext({ baseURL: 'http://localhost:3007' });
  try { await login(partnerContext, partner); const proposal = await data(await partnerContext.post(`/api/partner/bookings/submitted/${row.id}/amendments/apply`, { headers: origin,
      data: { version: row.version, fields: { selectedOptionQuantities: { [f.unit.id]: 3 } }, reason: 'Increase the selected equipment rental quantity' } }));
    const pending = await db.bookingAmendment.findFirstOrThrow({ where: { bookingId: row.id, status: 'PENDING' } });
    await page.goto(`/approvals?bookingId=${row.id}`); await expect(page.getByTestId('impact-addonTotal')).toContainText('90.00'); await expect(page.getByTestId(`impact-addon:${f.unit.id}`)).toContainText('3');
    const apply = page.getByRole('button', { name: 'Confirm & Apply Changes', exact: true }); await expect(apply).toBeEnabled();
    await data(await page.request.put(`/api/platform/catalog/products/${f.p.id}/extra-services/${f.unit.id}`, { headers: origin, data: { version: f.unit.version, service: config('Equipment rental','PER_UNIT','12.00',{ maxQuantity: 5 }) } }));
    await apply.click(); await expect(page.getByTestId('approval-impact-error')).toBeVisible(); expect((await db.booking.findUniqueOrThrow({ where: { id: row.id } })).version).toBe(row.version);
    expect((await db.bookingAmendment.findUniqueOrThrow({ where: { id: pending.id } })).status).toBe('PENDING');
  } finally { await partnerContext.dispose(); }
});
test('Admin add-on editor supports 320px, dark RTL, keyboard and accessible fields', async ({ page }, info) => {
  const f = await fixtures(page); await page.setViewportSize({ width: 320, height: 900 }); const panel = await editor(page, f.p);
  await page.evaluate(() => { document.documentElement.dir = 'rtl'; document.documentElement.classList.add('dark'); });
  const add = panel.getByRole('button', { name: 'Add extra service', exact: true }); await add.focus(); await add.press('Enter'); await expect(panel.getByLabel('Service name', { exact: true })).toBeVisible();
  expect((await new AxeBuilder({ page }).include('[data-testid="extra-service-editor"]').withTags(['wcag2a','wcag2aa']).analyze()).violations).toEqual([]);
  const bounds = await panel.evaluate(element => ({ width: element.clientWidth, scroll: element.scrollWidth })); expect(bounds.scroll).toBeLessThanOrEqual(bounds.width + 1);
  await page.screenshot({ path: info.outputPath('addons-editor-320-rtl-dark.png'), fullPage: true });
});
test('Partner USD overrides can be saved and cleared through the Tour editor without replacing price history', async ({ page }) => {
  const f = await fixtures(page), panel = await editor(page, f.p), overrides = panel.getByTestId('extra-service-partner-prices'); await overrides.locator('summary').click();
  await selectOption(overrides.getByLabel('Partner for extra-service pricing'), company.id); await selectOption(overrides.getByLabel('Extra service for Partner pricing'), f.fixed.id);
  await overrides.getByLabel('Partner USD unit price').fill('19.99'); await overrides.getByRole('button', { name: 'Save Partner extra-service price' }).click();
  await expect.poll(() => db.partnerProductOptionPriceOverride.count({ where: { choiceId: f.fixed.id, partnerCompanyId: company.id, effectiveTo: null } })).toBe(1);
  await expect(panel.getByTestId('extra-service-partner-prices')).toBeVisible(); const reloaded = panel.getByTestId('extra-service-partner-prices'); await reloaded.locator('summary').click();
  await selectOption(reloaded.getByLabel('Partner for extra-service pricing'), company.id); await selectOption(reloaded.getByLabel('Extra service for Partner pricing'), f.fixed.id);
  await expect(reloaded.getByLabel('Partner USD unit price')).toHaveValue('19.99'); await reloaded.getByRole('button', { name: 'Use global extra-service price' }).click();
  await expect.poll(() => db.partnerProductOptionPriceOverride.count({ where: { choiceId: f.fixed.id, partnerCompanyId: company.id, effectiveTo: null } })).toBe(0);
  expect(await db.partnerProductOptionPriceOverride.count({ where: { choiceId: f.fixed.id, partnerCompanyId: company.id } })).toBe(1);
});
for (const malformed of [false,true]) test(`Admin catalog ${malformed ? 'malformed success' : 'outage'} cannot look empty or permit writes`, async ({ page }) => {
  const p = await product(), pattern = `**/api/platform/catalog/products/${p.id}/extra-services`;
  await page.route(pattern, route => route.request().method() === 'GET' ? route.fulfill({ status: malformed ? 200 : 503, contentType: 'application/json', body: malformed ? '{"data":{}}' : '{"message":"Extra catalog unavailable"}' }) : route.continue());
  const panel = await editor(page, p); await expect(panel.getByRole('alert')).toBeVisible(); await expect(panel.getByRole('button', { name: 'Add extra service', exact: true })).toBeDisabled();
  await page.unroute(pattern); await panel.getByRole('button', { name: 'Reload extra services' }).click(); await expect(panel.getByRole('button', { name: 'Add extra service', exact: true })).toBeEnabled();
});
test('Tours without enabled services omit the booking extra-service section', async ({ page }) => {
  const p = await product(), dialog = await bookForm(page, { p }); await expect(dialog.getByTestId('extra-service-selection')).toHaveCount(0); await expect(dialog.getByRole('button', { name: 'Book now', exact: true })).toBeEnabled();
});
test('malformed catalog save is an explicit failure and preserves edits for retry', async ({ page }) => {
  const p = await product(), panel = await editor(page, p), pattern = `**/api/platform/catalog/products/${p.id}/extra-services`;
  await panel.getByRole('button', { name: 'Add extra service', exact: true }).click(); await panel.getByLabel('Service name', { exact: true }).fill('Retry service'); await panel.getByLabel('USD unit price', { exact: true }).fill('5.00');
  await page.route(pattern, route => route.request().method() === 'POST' ? route.fulfill({ status: 200, contentType: 'application/json', body: '{"data":{}}' }) : route.continue());
  await panel.getByRole('button', { name: 'Save extra service', exact: true }).click(); await expect(panel.getByRole('alert')).toContainText('invalid'); await expect(panel.getByLabel('Service name', { exact: true })).toHaveValue('Retry service');
  expect(await db.productOptionChoice.count({ where: { group: { productId: p.id } } })).toBe(0); await page.unroute(pattern); await panel.getByRole('button', { name: 'Save extra service', exact: true }).click();
  await expect(panel.getByRole('paragraph').filter({ hasText: /^Retry service$/ })).toBeVisible();
});
test('Admin consumption action is audited and preserves the accepted price and financial history', async ({ page }) => {
  const f = await fixtures(page), row = await confirmed(page, f), original = JSON.stringify(await db.bookingCommercialSnapshot.findUniqueOrThrow({ where: { bookingId: row.id } }));
  await page.goto(`/bookings?bookingId=${row.id}`); const panel = page.getByTestId('booking-extra-services'); await expect(panel).toContainText('Private transfer');
  await panel.getByRole('listitem').filter({ hasText: 'Private transfer' }).getByRole('button', { name: 'Mark extra service consumed' }).click(); await panel.getByLabel('Consumption audit reason').fill('Private transfer has already been provided');
  await panel.getByRole('button', { name: 'Confirm consumed service' }).click(); await expect(panel).toContainText('Consumed service: its accepted charge is protected.');
  expect((await db.booking.findUniqueOrThrow({ where: { id: row.id } })).consumedOptionChoiceIds).toEqual([f.fixed.id]);
  expect(JSON.stringify(await db.bookingCommercialSnapshot.findUniqueOrThrow({ where: { bookingId: row.id } }))).toBe(original); expect(await db.ledgerEntry.count({ where: { bookingId: row.id } })).toBe(0);
  expect(await db.bookingAdminCorrectionEvent.count({ where: { bookingId: row.id } })).toBe(1);
});
test('Booking currency selector converts service lines on the backend and saves the selected currency', async ({ page }) => {
  const f = await fixtures(page); await db.settlementCurrency.create({ data: { code: 'XUI', displayName: 'Synthetic browser currency', isEnabled: true } });
  await db.commercialFxRate.create({ data: { currencyCode: 'XUI', unitsPerUsd: '1.20000000', effectiveFrom: new Date(Date.now() - 1000), createdByUserId: admin.id } });
  try { const dialog = await bookForm(page, f); await selectExtras(dialog); await selectOption(dialog.getByLabel('Booking payment currency'), 'XUI');
    await expect(dialog.locator('[data-price-breakdown]')).toContainText('132.00'); await expect(dialog.getByTestId(`extra-service-charge-${f.unit.id}`)).toContainText('24.00 XUI');
    await selectOption(dialog.getByLabel('Customer collected by', { exact: true }), 'FOURTH_PIRAMIDA'); await expect(dialog.getByRole('button', { name: 'Book now', exact: true })).toBeDisabled();
    await dialog.getByLabel('Amount to collect *', { exact: true }).fill('100.00'); await expect(dialog.getByRole('button', { name: 'Book now', exact: true })).toBeEnabled();
    const save = page.waitForResponse(response => response.url().endsWith('/api/partner/bookings/drafts') && response.request().method() === 'POST'); await dialog.getByRole('button', { name: 'Save Draft', exact: true }).click();
    const row = await data(await save); expect(row.settlementCurrencyCode).toBe('XUI'); expect(row.expectedFpCollectionAmount).toBe('100.00'); expect(row.customerCurrencyCode).toBe('USD');
  } finally { await db.settlementCurrency.update({ where: { code: 'XUI' }, data: { isEnabled: false } }); }
});
test('Partner amendment editor changes service quantities and Admin approves its authoritative impact', async ({ page }) => {
  const f = await fixtures(page), row = await confirmed(page, f); await login(page.request, partner); await page.goto(`/partner/bookings?bookingId=${row.id}`);
  await expect(page.getByTestId('booking-extra-services')).toContainText('Equipment rental'); await page.getByRole('button', { name: 'Amend / Correct Booking', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Operational Corrections', exact: true });
  await dialog.getByLabel('Extra-service quantity: Equipment rental').fill('3'); await dialog.locator('#amendment-reason').fill('Please increase the selected equipment quantity');
  const save = dialog.getByRole('button', { name: 'Save and notify admin', exact: true }); await expect(save).toBeEnabled(); await save.click();
  await expect.poll(() => db.bookingAmendment.count({ where: { bookingId: row.id, status: 'PENDING' } })).toBe(1);
  await login(page.request, admin); await page.goto(`/approvals?bookingId=${row.id}`); await expect(page.getByTestId('impact-addonTotal')).toContainText('90.00');
  await page.getByRole('button', { name: 'Confirm & Apply Changes', exact: true }).click(); await expect.poll(() => db.bookingCommercialRevision.count({ where: { bookingId: row.id } })).toBe(1);
  const saved = await db.booking.findUniqueOrThrow({ where: { id: row.id }, include: { capacityReservation: true } }); expect(saved.selectedOptionQuantities[f.unit.id]).toBe(3); expect(saved.serviceEndsAt).toEqual(row.serviceEndsAt); expect(saved.capacityReservation.status).toBe('CONFIRMED');
});
test('320px Partner booking service controls support keyboard, accessible labels and dark layout', async ({ page }, info) => {
  const f = await fixtures(page); await page.setViewportSize({ width: 320, height: 900 }); const dialog = await bookForm(page, f); await selectExtras(dialog);
  await page.evaluate(() => document.documentElement.classList.add('dark')); const panel = dialog.getByTestId('extra-service-selection');
  const checkbox = panel.getByRole('checkbox', { name: /Private transfer/ }); await checkbox.focus(); await checkbox.press('Space'); await expect(checkbox).not.toBeChecked();
  await checkbox.press('Space'); await expect(checkbox).toBeChecked(); await expect(dialog.locator('[data-price-breakdown]')).toContainText('110.00');
  expect((await new AxeBuilder({ page }).include('[data-testid="extra-service-selection"]').withTags(['wcag2a','wcag2aa']).analyze()).violations).toEqual([]);
  const bounds = await panel.evaluate(element => ({ width: element.clientWidth, scroll: element.scrollWidth })); expect(bounds.scroll).toBeLessThanOrEqual(bounds.width + 1);
  await page.screenshot({ path: info.outputPath('addons-booking-320-dark.png'), fullPage: true });
});
for (const locale of ['ar','pl','de']) test(`${locale} add-on runtime translations preserve placeholders and explicit Admin overrides`, async ({ page }, info) => {
  // Enable only the synthetic test language without modifying application language publication policy.
  await db.platformLanguage.update({ where: { code: locale }, data: { isEnabled: true } }); await db.localizationRevision.update({ where: { id: 1 }, data: { revision: { increment: 1 } } });
  const meta = await data(await page.request.get(`/api/localization/metadata?locale=${locale}`)); expect(meta.locale).toBe(locale);
  const catalog = await data(await page.request.get(`/api/localization/catalog?locale=${locale}&version=${meta.catalogVersion}`));
  const overrides = await db.uiTranslation.findMany({ where: { languageCode: locale } });
  for (const [source, translation] of Object.entries(extraServiceDefaults(locale))) expect(catalog.messages[uiMessageId(source)]).toBe(overrides.find(row => row.key === uiMessageId(source))?.value ?? translation);
  expect(meta.direction).toBe(locale === 'ar' ? 'RTL' : 'LTR');
  const p = await product(); await page.context().addCookies([{ name: 'fp_locale', value: locale, url: 'http://localhost:3007' }, { name: 'fp_dir', value: locale === 'ar' ? 'rtl' : 'ltr', url: 'http://localhost:3007' }]);
  await page.setViewportSize({ width: 320, height: 900 }); const panel = await editor(page, p); await expect(panel).toContainText(extraServiceDefaults(locale)['Extra Services (Add-ons)']);
  const add = panel.getByRole('button', { name: extraServiceDefaults(locale)['Add extra service'], exact: true }); await add.click(); await expect(panel.getByLabel(extraServiceDefaults(locale)['Service name'], { exact: true })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('dir', locale === 'ar' ? 'rtl' : 'ltr');
  const bounds = await panel.evaluate(element => ({ width: element.clientWidth, scroll: element.scrollWidth })); expect(bounds.scroll).toBeLessThanOrEqual(bounds.width + 1);
  const dialog = page.getByRole('dialog');
  await expect.poll(async () => dialog.evaluate(element => {
    const rect = element.getBoundingClientRect(); return { left: Math.round(rect.left), right: Math.round(rect.right), viewport: window.innerWidth };
  })).toEqual({ left: 12, right: 308, viewport: 320 });
  const panelRect = await panel.boundingBox(); expect(panelRect.x).toBeGreaterThanOrEqual(12); expect(panelRect.x + panelRect.width).toBeLessThanOrEqual(308);
  // Capture the entire document so unrelated background overflow does not offset an RTL viewport screenshot.
  await page.screenshot({ path: info.outputPath(`addons-editor-320-${locale}.png`), animations: 'disabled', fullPage: true });
  await info.attach('mobile-editor-bounds', { body: JSON.stringify(await dialog.evaluate(element => {
    const rect = element.getBoundingClientRect(); return { left: rect.left, right: rect.right, width: rect.width, viewport: window.innerWidth,
      windowScrollX: window.scrollX, rootScrollWidth: document.documentElement.scrollWidth, rootScrollLeft: document.documentElement.scrollLeft,
      bodyScrollWidth: document.body.scrollWidth, bodyScrollLeft: document.body.scrollLeft };
  })), contentType: 'application/json' });
  const source = 'Service name', key = uiMessageId(source), previous = await db.uiTranslation.findUnique({ where: { languageCode_key: { languageCode: locale, key } } });
  try { await db.uiTranslation.upsert({ where: { languageCode_key: { languageCode: locale, key } }, update: { value: `Custom ${locale} service` }, create: { languageCode: locale, key, value: `Custom ${locale} service`, updatedByUserId: admin.id } });
    await db.localizationRevision.update({ where: { id: 1 }, data: { revision: { increment: 1 } } }); const updated = await data(await page.request.get(`/api/localization/metadata?locale=${locale}`));
    const custom = await data(await page.request.get(`/api/localization/catalog?locale=${locale}&version=${updated.catalogVersion}`)); expect(custom.messages[key]).toBe(`Custom ${locale} service`);
  } finally { if (previous) await db.uiTranslation.update({ where: { languageCode_key: { languageCode: locale, key } }, data: { value: previous.value } }); else await db.uiTranslation.delete({ where: { languageCode_key: { languageCode: locale, key } } }); await db.localizationRevision.update({ where: { id: 1 }, data: { revision: { increment: 1 } } }); }
});
