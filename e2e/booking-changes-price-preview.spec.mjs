import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { createPrismaClient } from '../packages/database/dist/client.js';
import { resetAuthRateLimits, selectOption } from './test-fixtures.mjs';

const database = createPrismaClient(process.env.TEST_DATABASE_URL);
const requireApi = createRequire(new URL('../apps/api/package.json', import.meta.url));
const { hashPassword } = await import(pathToFileURL(requireApi.resolve('better-auth/crypto')).href);
const suffix = randomUUID().replaceAll('-', '').slice(0, 12).toUpperCase();
const password = 'changes-preview-browser-password';
const date = new Date(Date.now() + 21 * 86400000).toISOString().slice(0, 10);
const origin = { origin: 'http://localhost:3007' };
let company, admin, partner, other, product, alternate, privateTour, standard, premium;

test.beforeAll(async () => {
  const hash = await hashPassword(password);
  company = await database.partnerCompany.create({ data: { legalName: `Preview agency ${suffix}`, status: 'ACTIVE' } });
  const second = await database.partnerCompany.create({ data: { legalName: `Other preview agency ${suffix}`, status: 'ACTIVE' } });
  async function user(role, partnerCompanyId) {
    const actor = await database.user.create({ data: { name: 'Preview reviewer', email: `${role}-${partnerCompanyId ?? suffix}@example.invalid`.toLowerCase(),
      role, partnerCompanyId, emailVerified: true, preferredLanguageCode: 'en' } });
    await database.account.create({ data: { accountId: actor.id, userId: actor.id, providerId: 'credential', password: hash } }); return actor;
  }
  admin = await user('PLATFORM_ADMIN', null); partner = await user('PARTNER_ADMIN', company.id); other = await user('PARTNER_ADMIN', second.id);
  const category = await database.productCategory.create({ data: { code: `PREVIEW_UI_${suffix}`, name: 'Price preview tours' } });
  product = await database.product.create({ data: { code: `PREVIEW_UI_${suffix}`, name: `Live price tour ${suffix}`, categoryId: category.id,
    serviceLocation: 'Cairo', durationMinutes: 120, bookingUnit: 'PER_PERSON', status: 'PUBLISHED',
    availabilityPolicy: { create: { serviceMode: 'DATE_ONLY', timeZone: 'Africa/Cairo', localStartTime: '09:00', capacityMode: 'UNLIMITED' } },
    operatingSeasons: { create: { startDate: new Date(Date.now() - 86400000), endDate: new Date(Date.now() + 365 * 86400000), weekdays: [0, 1, 2, 3, 4, 5, 6] } } } });
  alternate = await database.product.create({ data: { code: `PREVIEW_ALT_${suffix}`, name: `Alternate tour ${suffix}`,
    categoryId: category.id, serviceLocation: 'Cairo', bookingUnit: 'PER_PERSON', status: 'PUBLISHED' } });
  privateTour = await database.product.create({ data: { code: `PREVIEW_PRIVATE_${suffix}`, name: `Private tour ${suffix}`,
    categoryId: category.id, serviceLocation: 'Cairo', bookingUnit: 'PER_PERSON', status: 'PUBLISHED', partnerAccessMode: 'RESTRICTED' } });
  await database.productBasePrice.create({ data: { productId: product.id, chargeUnit: 'ADULT', amount: '50.00', createdByUserId: admin.id } });
  await database.partnerProductPriceOverride.create({ data: { productId: product.id, partnerCompanyId: company.id, chargeUnit: 'ADULT', amount: '40.00', createdByUserId: admin.id } });
  const group = await database.productOptionGroup.create({ data: { productId: product.id, code: 'TRANSFER', label: 'Transfer', isRequired: true, selectionMode: 'SINGLE' } });
  standard = await database.productOptionChoice.create({ data: { groupId: group.id, code: 'STANDARD', label: 'Standard transfer' } });
  premium = await database.productOptionChoice.create({ data: { groupId: group.id, code: 'PREMIUM', label: 'Premium transfer' } });
  for (const [choice, amount] of [[standard, '15.00'], [premium, '30.00']]) await database.productOptionBasePrice.create({ data: { choiceId: choice.id, unit: 'BOOKING', amount, createdByUserId: admin.id } });
  await database.settlementCurrency.upsert({ where: { code: 'USD' }, update: { isEnabled: true }, create: { code: 'USD', displayName: 'US dollar', isEnabled: true } });
});
test.beforeEach(async () => { await resetAuthRateLimits(database); });
test.afterAll(async () => { await database.$disconnect(); });
async function login(page, user) {
  await page.goto('/login'); await page.getByLabel('Email address', { exact: false }).fill(user.email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in to Workspace', exact: true }).click();
  await expect(page).not.toHaveURL(/\/login$/);
}
async function newBooking(page, mode, guest) {
  await login(page, mode === 'partner' ? partner : admin);
  await page.goto(mode === 'partner' ? '/partner/bookings' : '/bookings');
  await page.getByRole('button', { name: 'New Reservation', exact: true }).first().click();
  if (mode === 'partner') {
    await expect(page).toHaveURL(/\/partner\/products$/);
    await openTour(page, product);
  }
  const dialog = page.getByRole('dialog');
  if (mode === 'platform') {
    if (await dialog.getByLabel('Search partners', { exact: true }).count()) await dialog.getByLabel('Search partners', { exact: true }).fill(company.legalName);
    await selectOption(dialog.getByLabel('Partner agency *', { exact: true }), company.id);
    await dialog.getByPlaceholder('Filter products…', { exact: true }).fill(product.name);
    await dialog.getByRole('button', { name: new RegExp(product.name) }).click();
  } else {
    await expect(dialog.getByPlaceholder('Filter products…', { exact: true })).toHaveCount(0);
    await expect(dialog.getByRole('heading', { name: product.name, exact: true })).toBeVisible();
  }
  await dialog.getByLabel('Tour date *', { exact: true }).fill(date);
  await dialog.getByRole('button', { name: 'Continue to guest details', exact: true }).click();
  await dialog.locator('#lead-name').fill(guest);
  await dialog.locator('#lead-phone').fill('1234567890');
  await dialog.locator('#pickup-hotel').fill('Audit Riverside Hotel');
  await dialog.locator('h3 button').filter({ hasText: 'Extras & payment' }).click();
  return dialog;
}
async function openTour(page, tour) {
  await page.getByRole('textbox', { name: 'Search tours', exact: true }).fill(tour.name);
  const card = page.getByRole('region', { name: 'Tour results', exact: true }).locator('[data-slot="card"]')
    .filter({ has: page.getByRole('heading', { name: tour.name, exact: true }) });
  await card.getByRole('button', { name: 'Book Experience', exact: true }).click();
}
function pricingInput() {
  return { productId: product.id, serviceDate: date, adultCount: 1, childCount: 0, infantCount: 0,
    settlementCurrencyCode: 'USD', requestedCapacityUnits: 1, selectedOptionChoiceIds: [standard.id], promotionCode: null };
}
async function savedBooking(guest) {
  return database.booking.create({ data: { ...pricingInput(), serviceDate: new Date(`${date}T00:00:00Z`), partnerCompanyId: company.id,
    leadGuestName: guest, leadGuestPhone: '+201234567890', pickupHotelName: 'Audit Riverside Hotel', businessRulesVersion: 2, createdByUserId: partner.id, updatedByUserId: partner.id } });
}

test('partner starts from the empty bookings page, closes a fixed tour to choose another, and resumes a fixed draft', async ({ page }) => {
  await login(page, partner); await page.goto('/partner/bookings');
  await expect(page.getByText('No bookings yet', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'New Reservation', exact: true }).last().click();
  await expect(page).toHaveURL(/\/partner\/products$/);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const lookups = []; page.on('request', (request) => {
    const url = new URL(request.url()); if (url.pathname === '/api/partner/catalog/lookup') lookups.push(url.searchParams);
  });
  await openTour(page, product);
  let dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: product.name, exact: true })).toBeVisible();
  await expect(dialog.getByPlaceholder('Filter products…', { exact: true })).toHaveCount(0);
  await expect(dialog.getByText(alternate.name, { exact: true })).toHaveCount(0);
  await dialog.getByLabel('Tour date *', { exact: true }).fill(date);
  await dialog.getByRole('button', { name: 'Close dialog', exact: true }).click();
  const discard = page.getByRole('dialog', { name: 'Close this form?', exact: true });
  await expect(discard).toBeVisible(); await discard.getByRole('button', { name: 'Keep editing', exact: true }).click();
  await expect(dialog.getByLabel('Tour date *', { exact: true })).toHaveValue(date.split('-').reverse().join('-'));
  await dialog.getByRole('button', { name: 'Close dialog', exact: true }).click();
  await discard.getByRole('button', { name: 'Close form', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await openTour(page, alternate); dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: alternate.name, exact: true })).toBeVisible();
  await expect(dialog.getByText(product.name, { exact: true })).toHaveCount(0);
  await expect(dialog.getByLabel('Tour date *', { exact: true })).toHaveValue('');
  await dialog.getByRole('button', { name: 'Close dialog', exact: true }).click();
  const booking = await savedBooking(`Fixed draft ${suffix}`);
  await page.goto('/partner/bookings');
  const row = page.locator(`[data-booking-id="${booking.id}"]:visible`);
  await row.getByRole('button', { name: 'Resume Draft', exact: true }).click(); dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { level: 2 })).toContainText(product.name);
  await expect(dialog.getByPlaceholder('Filter products…', { exact: true })).toHaveCount(0);
  await expect(dialog.getByText(alternate.name, { exact: true })).toHaveCount(0);
  await expect.poll(() => lookups.length).toBeGreaterThan(1);
  expect(lookups.every((params) => params.get('selectedOnly') === '1' && [product.id, alternate.id].includes(params.get('selectedId')))).toBe(true);
  expect((await database.booking.findUniqueOrThrow({ where: { id: booking.id } })).productId).toBe(product.id);
  await dialog.getByRole('button', { name: 'Close dialog', exact: true }).click();
  const incomplete = await database.booking.create({ data: { partnerCompanyId: company.id,
    createdByUserId: partner.id, updatedByUserId: partner.id, settlementCurrencyCode: 'USD' } });
  await page.goto(`/partner/bookings?draftId=${incomplete.id}`); dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Choose a tour from Tours & Experiences to start a reservation.', { exact: true })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Save Draft', exact: true })).toBeDisabled();
  await expect(dialog.getByPlaceholder('Filter products…', { exact: true })).toHaveCount(0);
  await dialog.getByRole('link', { name: 'Browse tours', exact: true }).click();
  await expect(page).toHaveURL(/\/partner\/products$/); await expect(page.getByRole('dialog')).toHaveCount(0);
  expect((await database.booking.findUniqueOrThrow({ where: { id: incomplete.id } })).productId).toBeNull();
});

test('fixed tour lookup returns only the authorized selection and rejects missing identifiers', async ({ page }) => {
  await login(page, partner);
  const response = await page.request.get(`/api/partner/catalog/lookup?selectedOnly=1&selectedId=${product.id}&locale=en`);
  expect(response.ok()).toBe(true);
  expect((await response.json()).data).toEqual({ items: [{ id: product.id, name: product.name }],
    selected: { id: product.id, name: product.name }, total: 1, nextCursor: null });
  const denied = await page.request.get(`/api/partner/catalog/lookup?selectedOnly=1&selectedId=${privateTour.id}&locale=en`);
  expect(denied.ok()).toBe(true); expect((await denied.json()).data).toEqual({ items: [], selected: null, total: 0, nextCursor: null });
  expect((await page.request.get('/api/partner/catalog/lookup?selectedOnly=1&locale=en')).status()).toBe(400);
});

for (const mode of ['partner', 'platform']) test(`${mode} sees an accurate unsaved price and can book directly on ${mode === 'partner' ? 'mobile' : 'desktop'}`, async ({ page }) => {
  if (mode === 'partner') await page.setViewportSize({ width: 393, height: 852 });
  const errors = []; page.on('pageerror', (error) => errors.push(error.message));
  const guest = `${mode} live preview ${suffix}`;
  const writes = []; page.on('request', (request) => {
    if (['POST', 'PATCH'].includes(request.method()) && /\/bookings\/drafts(?:\/[^/]+)?$/.test(new URL(request.url()).pathname)) writes.push(request.url());
  });
  const dialog = await newBooking(page, mode, guest);
  const book = dialog.getByRole('button', { name: 'Book now', exact: true });
  await expect(book).toBeDisabled();
  await dialog.getByRole('button', { name: /Standard transfer/ }).click();
  await dialog.locator('[data-price-breakdown]').scrollIntoViewIfNeeded();
  await expect(dialog.locator('[data-price-breakdown]')).toContainText('55.00');
  await expect(book).toBeEnabled();
  if (mode === 'platform') {
    await selectOption(dialog.getByLabel('Customer collected by', { exact: true }), 'FOURTH_PIRAMIDA');
    await expect(book).toBeDisabled();
  }
  await dialog.locator('[data-price-breakdown]').scrollIntoViewIfNeeded();
  await expect(dialog.locator('[data-price-breakdown]')).toContainText('55.00');
  await dialog.locator('#fp-coll').fill('100.00');
  await dialog.getByRole('button', { name: /Premium transfer/ }).click();
  await dialog.locator('[data-price-breakdown]').scrollIntoViewIfNeeded();
  await expect(dialog.locator('[data-price-breakdown]')).toContainText('70.00');
  await dialog.locator('h3 > button').filter({ hasText: 'Date & participants' }).click();
  await dialog.getByRole('button', { name: 'Increase adults', exact: true }).click();
  await dialog.locator('h3 > button').filter({ hasText: 'Extras & payment' }).click();
  await dialog.locator('[data-price-breakdown]').scrollIntoViewIfNeeded();
  await expect(dialog.locator('[data-price-breakdown]')).toContainText('110.00');
  await dialog.locator('#fp-coll').fill('200.00');
  expect(writes).toEqual([]);
  expect(await database.booking.count({ where: { partnerCompanyId: company.id, leadGuestName: guest } })).toBe(0);
  await expect(dialog.getByText(/Save draft to (see|update)/)).toHaveCount(0);
  const accessibility = await new AxeBuilder({ page }).include('[data-slot="dialog-content"]').withTags(['wcag2a', 'wcag2aa']).analyze();
  expect(accessibility.violations.filter((item) => ['serious', 'critical'].includes(item.impact))).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await dialog.locator('[data-price-breakdown]').scrollIntoViewIfNeeded();
  await page.screenshot({ path: `.local/booking-live-price-${mode}.png` });
  await book.click(); await expect(dialog).toHaveCount(0);
  const saved = await database.booking.findFirstOrThrow({ where: { partnerCompanyId: company.id, leadGuestName: guest } });
  expect(saved.approvalStatus).toBe('SUBMITTED'); expect(saved.selectedOptionChoiceIds).toEqual([premium.id]);
  expect(saved.adultCount).toBe(2); expect(saved.expectedFpCollectionAmount.toFixed(2)).toBe('200.00'); expect(writes).toHaveLength(1); expect(errors).toEqual([]);
});

test('admin requests changes, partner opens the notification on the same page, reviews instructions and resubmits the same reference', async ({ page, browser }) => {
  const booking = await savedBooking(`Revision guest ${suffix}`);
  const partnerContext = await browser.newContext({ viewport: { width: 393, height: 852 } });
  const partnerPage = await partnerContext.newPage();
  try {
    await login(partnerPage, partner);
    const submitted = await partnerPage.request.post(`/api/partner/bookings/drafts/${booking.id}/submit`, { headers: origin, data: { version: 0, acknowledgeDuplicate: false } });
    expect(submitted.ok(), await submitted.text()).toBe(true);
    const reference = (await submitted.json()).data.officialReference;
    await login(page, admin); await page.goto('/bookings');
    // Reservations Desk now defaults to confirmed commitments; submitted work
    // belongs to All bookings/Awaiting review, with the same decision assertions.
    await page.getByRole('button', { name: /^All bookings/ }).click();
    await page.getByPlaceholder('Search by reference, guest name, partner, or tour…', { exact: true }).fill(reference);
    const row = page.locator(`[data-booking-id="${booking.id}"]:visible`);
    await row.getByRole('button', { name: 'More booking actions', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Request changes', exact: true }).click();
    const decision = page.getByRole('dialog', { name: 'Request Changes from Partner', exact: true });
    await decision.getByRole('button', { name: 'Guest Manifest & Counts', exact: true }).click();
    await decision.getByRole('button', { name: 'Pickup Details & Location', exact: true }).click();
    const reason = 'Please correct the lead guest to Maria Nowak and change the pickup hotel to Riverside Hotel.';
    await decision.getByRole('textbox').fill(reason);
    await decision.getByRole('button', { name: 'Send Change Request', exact: true }).click();
    await expect(decision).toHaveCount(0);
    await partnerPage.goto('/partner/bookings');
    await partnerPage.getByPlaceholder('Search by reference, guest name, partner, or tour…', { exact: true }).fill(reference);
    const partnerRow = partnerPage.locator(`[data-booking-id="${booking.id}"]:visible`);
    await expect(partnerRow.getByRole('button', { name: 'Changes requested', exact: true })).toBeVisible();
    await expect(partnerRow).toContainText(reason);
    await expect(partnerRow.getByRole('button', { name: 'Review & update', exact: true })).toBeVisible();
    await expect(partnerRow.getByRole('button', { name: 'Resume Draft', exact: true })).toHaveCount(0);
    await partnerPage.getByPlaceholder('Search by reference, guest name, partner, or tour…', { exact: true }).fill('No matching booking here');
    await expect(partnerRow).toHaveCount(0);
    await partnerPage.route(`**/api/partner/bookings/drafts/${booking.id}/change-request`, (route) => route.fulfill({ status: 503,
      contentType: 'application/json', body: '{"message":"Review instructions temporarily unavailable"}' }));
    await partnerPage.getByRole('button', { name: 'Toggle notifications menu', exact: true }).click();
    const notifications = partnerPage.getByRole('dialog', { name: 'Notifications panel' });
    await notifications.getByText('Booking changes requested', { exact: true }).first().click();
    const editor = partnerPage.getByRole('dialog').filter({ has: partnerPage.locator('[data-booking-editor]') });
    await expect(editor.getByRole('alert')).toContainText('Review instructions temporarily unavailable', { timeout: 15000 });
    await expect(editor.getByRole('button', { name: 'Resubmit Reservation', exact: true })).toBeDisabled();
    await partnerPage.unroute(`**/api/partner/bookings/drafts/${booking.id}/change-request`);
    await editor.getByRole('button', { name: 'Retry review instructions', exact: true }).click();
    await expect(editor.locator('[data-change-request]')).toContainText(reason, { timeout: 15000 });
    await expect(editor.getByRole('heading', { level: 2 })).toContainText(product.name);
    await expect(editor.getByPlaceholder('Filter products…', { exact: true })).toHaveCount(0);
    await expect(editor.getByText(alternate.name, { exact: true })).toHaveCount(0);
    await expect(editor.locator('#lead-name')).toBeVisible();
    await editor.locator('#lead-name').fill('Maria Nowak');
    await editor.locator('[data-change-request]').getByRole('button', { name: 'Pickup', exact: true }).click();
    await expect(editor.locator('#pickup-hotel')).toBeVisible();
    await editor.locator('#pickup-hotel').fill('Riverside Hotel');
    await editor.locator('h3 button').filter({ hasText: 'Extras & payment' }).click();
    await editor.locator('[data-price-breakdown]').scrollIntoViewIfNeeded();
    await expect(editor.locator('[data-price-breakdown]')).toContainText('55.00');
    const a11y = await new AxeBuilder({ page: partnerPage }).include('[data-slot="dialog-content"]').withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(a11y.violations.filter((item) => ['serious', 'critical'].includes(item.impact))).toEqual([]);
    await partnerPage.screenshot({ path: '.local/booking-requested-updates-mobile.png' });
    await editor.getByRole('button', { name: 'Resubmit Reservation', exact: true }).click();
    await expect(editor).toHaveCount(0);
    const updated = await database.booking.findUniqueOrThrow({ where: { id: booking.id } });
    expect(updated.approvalStatus).toBe('RESUBMITTED'); expect(updated.officialReference).toBe(reference);
    expect(updated.productId).toBe(product.id);
    expect(updated.leadGuestName).toBe('Maria Nowak'); expect(updated.pickupHotelName).toBe('Riverside Hotel');
    await page.goto('/bookings'); await page.getByRole('button', { name: /^All bookings/ }).click();
    await expect(page.locator(`[data-booking-id="${booking.id}"]:visible`)).toContainText('Resubmitted');
  } finally { await partnerContext.close(); }
});

test('price failures recover, stale responses cannot replace newer prices, and partner payloads cannot select another agency', async ({ page }) => {
  const dialog = await newBooking(page, 'partner', `Recovery guest ${suffix}`);
  await page.route('**/api/partner/bookings/quote-preview', (route) => route.fulfill({ status: 503, contentType: 'application/json', body: '{"message":"Test price unavailable"}' }));
  await dialog.getByRole('button', { name: /Standard transfer/ }).click();
  await expect(dialog.getByRole('alert')).toContainText('Test price unavailable');
  await expect(dialog.getByRole('button', { name: 'Book now', exact: true })).toBeDisabled();
  await page.unroute('**/api/partner/bookings/quote-preview');
  await dialog.getByRole('button', { name: 'Retry price calculation', exact: true }).click();
  await dialog.locator('[data-price-breakdown]').scrollIntoViewIfNeeded();
  await expect(dialog.locator('[data-price-breakdown]')).toContainText('55.00');
  let intercepted = false, delayedDone = false;
  await page.route('**/api/partner/bookings/quote-preview', async (route) => {
    const response = await route.fetch();
    if (route.request().postDataJSON().selectedOptionChoiceIds.includes(premium.id)) {
      intercepted = true; await new Promise((resolve) => setTimeout(resolve, 1600));
    }
    await route.fulfill({ response }).catch(() => {});
    if (route.request().postDataJSON().selectedOptionChoiceIds.includes(premium.id)) delayedDone = true;
  });
  await dialog.getByRole('button', { name: /Premium transfer/ }).click();
  await expect.poll(() => intercepted).toBe(true);
  await dialog.getByRole('button', { name: /Standard transfer/ }).click();
  await dialog.locator('[data-price-breakdown]').scrollIntoViewIfNeeded();
  await expect(dialog.locator('[data-price-breakdown]')).toContainText('55.00');
  await expect.poll(() => delayedDone).toBe(true);
  await dialog.locator('[data-price-breakdown]').scrollIntoViewIfNeeded();
  await expect(dialog.locator('[data-price-breakdown]')).toContainText('55.00');
  await dialog.locator('[data-price-breakdown]').scrollIntoViewIfNeeded();
  await expect(dialog.locator('[data-price-breakdown]')).not.toContainText('70.00');
  const forged = await page.request.post('/api/partner/bookings/quote-preview', { headers: origin, data: { ...pricingInput(), partnerCompanyId: other.partnerCompanyId } });
  expect(forged.status()).toBe(400);
  const denied = await page.request.post('/api/platform/bookings/quote-preview', { headers: origin, data: { ...pricingInput(), partnerCompanyId: company.id } });
  expect(denied.status()).toBe(403);
  const payloads = []; page.on('request', (request) => { if (request.url().endsWith('/quote-preview')) payloads.push(request.postDataJSON()); });
  await dialog.getByRole('button', { name: /Premium transfer/ }).click();
  await dialog.locator('[data-price-breakdown]').scrollIntoViewIfNeeded();
  await expect(dialog.locator('[data-price-breakdown]')).toContainText('70.00');
  expect(payloads.length).toBeGreaterThan(0);
  expect(payloads.every((payload) => !('leadGuestName' in payload) && !('leadGuestPhone' in payload))).toBe(true);
});

test('live cancellation: Partner cancels, requests selected guests back, and owner approves in the queue', async ({ page, browser }, info) => {
  test.setTimeout(120000);
  const startsAt = new Date(`${date}T07:00:00Z`), endsAt = new Date(startsAt.getTime() + 7200000);
  const row = await database.booking.create({ data: {
    productId: product.id, partnerCompanyId: company.id, officialReference: `FP-CANAUD-${randomUUID().slice(0,10).toUpperCase()}`,
    approvalStatus: 'CONFIRMED', businessRulesVersion: 2, adultCount: 2, childCount: 1, infantCount: 0,
    serviceDate: new Date(date), serviceStartsAt: startsAt, serviceEndsAt: endsAt, serviceTimingSource: 'CONFIRMATION',
    confirmedAt: new Date(), leadGuestName: 'Audit cancellation guests', leadGuestPhone: '+48123456789', pickupHotelName: 'Audit Riverside Hotel', roomNumber: '101',
    settlementCurrencyCode: 'USD', customerCurrencyCode: 'USD', createdByUserId: partner.id, updatedByUserId: admin.id,
    capacityReservation: { create: { productId: product.id, serviceDate: new Date(date), capacityMode: 'UNLIMITED', units: 3, status: 'CONFIRMED' } },
    commercialSnapshot: { create: { baseUsdAmount: '250', addonUsdAmount: '0', discountUsdAmount: '0', finalUsdAmount: '250', settlementAmount: '250', settlementCurrencyCode: 'USD', unitsPerUsd: '1', confirmedByUserId: admin.id,
      details: { travelerCounts: { adultCount: 2, childCount: 1, infantCount: 0 }, requirements: { hotelName: true, roomNumber: true, documents: [] },
        exceptionPolicy: { serviceStartsAt: startsAt.toISOString(), rules: [{ kind: 'CANCELLATION', minimumHoursBeforeService: 0, chargeKind: 'PERCENTAGE', chargeValue: '50.00' }] },
        lines: [{ kind: 'BASE', code: 'ADULT', amountUsd: '100.00', totalUsd: '200.00', quantity: 2 }, { kind: 'BASE', code: 'CHILD', amountUsd: '50.00', totalUsd: '50.00', quantity: 1 }] } } },
  } });
  await login(page, partner);
  await page.goto(`/partner/bookings?bookingId=${row.id}&action=cancellation`);
  const cancellation = page.getByRole('dialog').last();
  await cancellation.getByRole('button', { name: 'Confirm free cancellation', exact: true }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Continue', exact: true }).click();
  await expect.poll(async () => (await database.booking.findUniqueOrThrow({ where: { id: row.id } })).exceptionStatus).toBe('CANCELLED');
  await expect(cancellation.getByText('Booking Cancelled', { exact: true })).toBeVisible();
  expect((await database.capacityReservation.findUniqueOrThrow({ where: { bookingId: row.id } })).status).toBe('RELEASED');
  await cancellation.getByRole('button', { name: 'Request guest restoration', exact: true }).click();
  const restoration = page.getByRole('dialog').last();
  await expect(restoration.getByRole('checkbox')).toHaveCount(3);
  await restoration.getByRole('checkbox').nth(1).uncheck();
  await restoration.getByRole('checkbox').nth(2).uncheck();
  await restoration.getByRole('textbox', { name: 'Correction reason', exact: true }).fill('One adult guest wishes to rejoin the approved tour.');
  await restoration.getByRole('button', { name: 'Send restoration request', exact: true }).click();
  await expect.poll(() => database.bookingRestorationRequest.count({ where: { bookingId: row.id, status: 'PENDING' } })).toBe(1);
  const request = await database.bookingRestorationRequest.findFirstOrThrow({ where: { bookingId: row.id, status: 'PENDING' } });
  expect((await database.booking.findUniqueOrThrow({ where: { id: row.id } })).exceptionStatus).toBe('CANCELLED');
  const ownerContext = await browser.newContext({ baseURL: 'http://localhost:3007' });
  try {
    const ownerPage = await ownerContext.newPage(); await login(ownerPage, admin);
    await ownerPage.goto(`/approvals?restorationRequestId=${request.id}&bookingId=${row.id}`);
    const review = ownerPage.getByRole('dialog').last();
    await expect(review.getByText('Reviewed impact', { exact: true })).toBeVisible();
    await review.getByRole('textbox', { name: 'Correction reason', exact: true }).fill('Owner reviewed the requested adult and accepted financial impact.');
    await review.getByRole('button', { name: 'Approve restoration', exact: true }).click();
    await expect.poll(async () => (await database.bookingRestorationRequest.findUniqueOrThrow({ where: { id: request.id } })).status).toBe('APPROVED');
    const saved = await database.booking.findUniqueOrThrow({ where: { id: row.id } });
    expect(saved.exceptionStatus).toBe('NONE'); expect(saved.adultCount).toBe(1); expect(saved.childCount).toBe(0);
    expect(saved.cancelledEntitlementAmount.toFixed(2)).toBe('150.00');
    const seats = await database.capacityReservation.findUniqueOrThrow({ where: { bookingId: row.id } });
    expect(seats.status).toBe('CONFIRMED'); expect(seats.units).toBe(1);
    await ownerPage.screenshot({ path: info.outputPath('live-owner-restoration.png') });
  } finally { await ownerContext.close(); }
});
