import { test, expect, request as playwrightRequest } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { createPrismaClient } from '../packages/database/dist/client.js';
import { resetAuthRateLimits } from './test-fixtures.mjs';
const db = createPrismaClient(process.env.TEST_DATABASE_URL);
const requireApi = createRequire(new URL('../apps/api/package.json', import.meta.url));
const { hashPassword } = await import(pathToFileURL(requireApi.resolve('better-auth/crypto')).href);
const tag = `D2UI_${randomUUID().replaceAll('-', '').toUpperCase()}`;
const password = 'delivery-two-regression-password', origin = { origin: 'http://localhost:3007' };
const date = new Date(Date.now() + 20 * 86400000).toISOString().slice(0, 10);
let company, admin, partner, category;
test.beforeAll(async () => {
  company = await db.partnerCompany.create({ data: { legalName: tag, status: 'ACTIVE' } });
  category = await db.productCategory.create({ data: { code: tag, name: tag } });
  const hash = await hashPassword(password);
  async function actor(role, partnerCompanyId) {
    const user = await db.user.create({ data: { name: 'Delivery 2 reviewer', email: `${tag}-${role}@example.invalid`.toLowerCase(), role, partnerCompanyId,
      emailVerified: true, preferredLanguageCode: 'en' } });
    await db.account.create({ data: { accountId: user.id, userId: user.id, providerId: 'credential', password: hash } }); return user;
  }
  admin = await actor('PLATFORM_ADMIN', null); partner = await actor('PARTNER_ADMIN', company.id);
});
test.beforeEach(async ({ page }) => {
  await resetAuthRateLimits(db);
  const login = await page.request.post('/api/auth/sign-in/email', { headers: origin, data: { email: admin.email, password } });
  expect(login.ok(), await login.text()).toBe(true);
});
test.afterAll(async () => { await db.$disconnect(); });
async function booking(page, adults = 3, limit = null) {
  const product = await db.product.create({ data: { code: `${tag}_${randomUUID().slice(0, 8).toUpperCase()}`, name: 'Delivery 2 impact tour', categoryId: category.id,
    serviceLocation: 'Cairo', durationMinutes: 120, bookingUnit: 'PER_PERSON', status: 'PUBLISHED', guideLanguageMode: 'NONE',
    availabilityPolicy: { create: { serviceMode: 'DATE_ONLY', timeZone: 'Africa/Cairo', localStartTime: '09:00', capacityMode: 'UNLIMITED' } },
    operatingSeasons: { create: { startDate: new Date(Date.now() - 86400000), weekdays: [0, 1, 2, 3, 4, 5, 6] } },
    basePrices: { create: { chargeUnit: 'ADULT', amount: '100', createdByUserId: admin.id } },
    ...(limit === null ? {} : { dateOverrides: { create: { serviceDate: new Date(date), state: 'OPEN', capacityLimit: limit } } }) } });
  const requirement = await db.productDocumentRequirement.create({ data: { productId: product.id, code: 'PASS', title: 'Passport', scope: 'PASSENGER',
    adultRequirement: 'REQUIRED', childRequirement: 'OPTIONAL', infantRequirement: 'NOT_REQUIRED', allowedMimeTypes: ['application/pdf'], maxSizeBytes: 100000 } });
  const row = await db.booking.create({ data: { officialReference: `FP-D2-${randomUUID().slice(0, 8).toUpperCase()}`, partnerCompanyId: company.id,
    productId: product.id, serviceDate: new Date(date), adultCount: 2, leadGuestName: `${tag} guest`, leadGuestPhone: '+201000000000', pickupHotelName: 'Fixture hotel', roomNumber: '101',
    businessRulesVersion: 2, settlementCurrencyCode: 'USD', approvalStatus: 'SUBMITTED', createdByUserId: partner.id, updatedByUserId: partner.id,
    capacityReservation: { create: { productId: product.id, serviceDate: new Date(date), capacityMode: 'UNLIMITED', units: 2, status: 'HELD' } } } });
  const confirm = await page.request.post(`/api/platform/bookings/submitted/${row.id}/confirm`, { headers: origin, data: {} });
  expect(confirm.ok(), await confirm.text()).toBe(true);
  const saved = await db.booking.findUniqueOrThrow({ where: { id: row.id } });
  const proposal = await db.bookingAmendment.create({ data: { bookingId: row.id, bookingVersion: saved.version,
    proposedFields: { adultCount: adults, customerCollectionMode: 'FOURTH_PIRAMIDA', customerCurrencyCode: 'USD', expectedFpCollectionAmount: '320.00' },
    requestedById: partner.id, requestedByName: partner.name, requestReason: 'Partner requests the reviewed passenger and collection change' } });
  await db.product.update({ where: { id: product.id }, data: { durationMinutes: 300 } });
  return { ...saved, proposal, product, requirement };
}
const impactUrl = row => `/api/platform/bookings/submitted/${row.id}/amendments/${row.proposal.id}/impact`;
const decisionUrl = row => `/api/platform/bookings/submitted/${row.id}/amendments/${row.proposal.id}/decision`;
const apply = page => page.getByRole('button', { name: 'Confirm & Apply Changes', exact: true });
async function open(page, row) { await page.goto(`/approvals?bookingId=${row.id}`); await expect(page.getByRole('heading', { name: 'Approval Queue', exact: true })).toBeVisible(); }
async function unchanged(row) {
  const after = await db.booking.findUniqueOrThrow({ where: { id: row.id }, include: { capacityReservation: true } });
  expect(after.version).toBe(row.version); expect(after.adultCount).toBe(2); expect(after.approvalStatus).toBe('CONFIRMED'); expect(after.capacityReservation.status).toBe('CONFIRMED'); expect(after.capacityReservation.units).toBe(2);
  expect((await db.bookingAmendment.findUniqueOrThrow({ where: { id: row.proposal.id } })).status).toBe('PENDING');
}
test('changed-only Admin impact matches backend values and preserves frozen timing when approved', async ({ page }) => {
  const row = await booking(page), preview = await page.request.get(impactUrl(row)); expect(preview.ok(), await preview.text()).toBe(true);
  const impact = (await preview.json()).data;
  await open(page, row); await expect(apply(page)).toBeEnabled();
  for (const key of ['adults', 'b2bUsd', 'collector', 'expectedCollection', 'outstandingDocs']) {
    const item = impact.rows.find(row => row.key === key);
    expect(item, `Missing authoritative impact for ${key}`).toBeDefined();
    const rendered = page.getByTestId(`impact-${item.key}`);
    await expect(rendered).toBeVisible();
    const displayed = value => item.key === 'collector' ? ({ PARTNER: 'Partner', FOURTH_PIRAMIDA: 'Fourth Piramida' })[value] : value;
    await expect(rendered.locator('[data-change-before]')).toHaveText(displayed(item.before));
    await expect(rendered.locator('[data-change-after]')).toHaveText(displayed(item.after));
  }
  for (const key of ['duration', 'capacityUnits', 'requiredDocs', 'settlement', 'product', 'date', 'departure']) await expect(page.getByTestId(`impact-${key}`)).toHaveCount(0);
  expect(impact.before.timing.durationMinutes).toBe(120); expect(impact.after.timing.durationMinutes).toBe(120);
  expect(impact.after.requirements.required).toBe(3);
  const changedDocuments = page.locator('details').filter({has:page.getByText('Document requirements that changed',{exact:true})});
  await changedDocuments.locator('summary').click();
  await expect(changedDocuments).toContainText('Passport · Traveler 3');
  await expect(changedDocuments).toContainText('Document needed');
  await expect(page.getByTestId('impact-expectedCollection')).toContainText('320.00 USD');
  const mutation = page.waitForRequest(request => request.url().endsWith(decisionUrl(row)) && request.method() === 'POST');
  await apply(page).click(); expect((await mutation).postDataJSON().impactToken).toMatch(/^[a-f0-9]{64}$/);
  await expect.poll(async () => (await db.bookingAmendment.findUniqueOrThrow({ where: { id: row.proposal.id } })).status).toBe('APPLIED');
  const after = await db.booking.findUniqueOrThrow({ where: { id: row.id } }); expect(after.serviceEndsAt.getTime()).toBe(row.serviceEndsAt.getTime());
  expect(after.adultCount).toBe(3); expect(after.version).toBe(row.version + 1); expect(after.financialPostedAt).toBe(null);
});
test('impact API requires Admin access, correct request identity and a reviewed token', async ({ page }) => {
  const row = await booking(page), anonymous = await playwrightRequest.newContext({ baseURL: 'http://localhost:3007' });
  const outsider = await playwrightRequest.newContext({ baseURL: 'http://localhost:3007' });
  try {
    expect([401,403]).toContain((await anonymous.get(impactUrl(row))).status());
    expect((await outsider.post('/api/auth/sign-in/email', { headers: origin, data: { email: partner.email, password } })).ok()).toBe(true);
    expect((await outsider.get(impactUrl(row))).status()).toBe(403);
    expect((await page.request.get(impactUrl(row).replace(row.proposal.id, randomUUID()))).status()).toBe(409);
    expect((await page.request.post(decisionUrl(row), { headers: origin, data: { approve: true, reason: 'Approve without reviewing authoritative impact' } })).status()).toBe(400);
    expect((await page.request.post(decisionUrl(row), { headers: origin, data: { approve: true, reason: 'Reject this forged and stale impact token', impactToken: '0'.repeat(64) } })).status()).toBe(409);
    await unchanged(row);
    const preview = (await (await page.request.get(impactUrl(row))).json()).data;
    expect((await page.request.post(decisionUrl(row), { headers: origin, data: { approve: true, reason: 'Approve this reviewed authoritative impact', impactToken: preview.previewToken } })).ok()).toBe(true);
  } finally { await anonymous.dispose(); await outsider.dispose(); }
});
for (const malformed of [false, true]) test(`${malformed ? 'malformed successful' : 'failed'} impact is explicit and retryable, never an empty success`, async ({ page }) => {
  const row = await booking(page), pattern = `**${impactUrl(row)}`;
  await page.route(pattern, route => route.fulfill({ status: malformed ? 200 : 503, contentType: 'application/json', headers: { 'x-request-id': 'd2-impact' },
    body: malformed ? '{"data":{}}' : '{"message":"Impact temporarily unavailable"}' }));
  await open(page, row); const error = page.getByTestId('approval-impact-error'); await expect(error).toBeVisible(); await expect(apply(page)).toBeDisabled();
  await expect(page.getByTestId('amendment-impact')).toHaveCount(0); await unchanged(row);
  if (!malformed) await expect(error).toContainText('d2-impact');
  await page.unroute(pattern); await error.getByRole('button').click(); await expect(error).toHaveCount(0); await expect(apply(page)).toBeEnabled();
});
test('capacity changes since preview require visible refresh and block approval without releasing existing seats', async ({ page }) => {
  const row = await booking(page, 3, 4); await open(page, row); await expect(apply(page)).toBeEnabled();
  await db.productDateOverride.update({ where: { productId_serviceDate: { productId: row.product.id, serviceDate: new Date(date) } }, data: { capacityLimit: 2 } });
  await apply(page).click(); const error = page.getByTestId('approval-impact-error'); await expect(error).toContainText('changed'); await expect(apply(page)).toBeDisabled(); await unchanged(row);
  await error.getByRole('button').click(); await expect(page.getByTestId('amendment-impact')).toContainText('insufficient capacity'); await expect(apply(page)).toBeDisabled();
  await db.productDateOverride.update({ where: { productId_serviceDate: { productId: row.product.id, serviceDate: new Date(date) } }, data: { capacityLimit: 4 } });
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('bookings:refresh', { detail: { remote: true } }))); await expect(apply(page)).toBeEnabled(); await apply(page).click();
  await expect.poll(async () => (await db.bookingAmendment.findUniqueOrThrow({ where: { id: row.proposal.id } })).status).toBe('APPLIED');
});
test('approved document changes invalidate impact and refresh the projected document counts', async ({ page }) => {
  const row = await booking(page); await open(page, row); await expect(apply(page)).toBeEnabled();
  expect((await (await page.request.get(`/api/platform/bookings/drafts/${row.id}/document-context`)).json()).data.canEdit).toBe(true);
  await db.bookingDocument.create({ data: { bookingId: row.id, requirementId: row.requirement.id, passengerOrdinal: 0, originalFileName: 'synthetic.pdf', mimeType: 'application/pdf', byteSize: 10, storageKey: randomUUID(), uploadedByUserId: partner.id, reviewStatus: 'APPROVED' } });
  await apply(page).click(); const error = page.getByTestId('approval-impact-error'); await expect(error).toBeVisible(); await unchanged(row);
  await error.getByRole('button').click(); await expect(page.getByTestId('impact-uploadedDocs')).toHaveCount(0); const refreshed = (await (await page.request.get(impactUrl(row))).json()).data; expect(refreshed.before.requirements.uploaded).toBe(1); expect(refreshed.after.requirements.uploaded).toBe(1);
  await expect(page.getByTestId('impact-outstandingDocs').locator('[data-change-after]')).toHaveText('2'); await expect(apply(page)).toBeEnabled();
});
test('rejection remains available during impact outage and keeps confirmed coverage', async ({ page }) => {
  const row = await booking(page); await page.route(`**${impactUrl(row)}`, route => route.fulfill({ status: 503, contentType: 'application/json', body: '{"message":"Impact service unavailable"}' }));
  await open(page, row); await expect(page.getByTestId('approval-impact-error')).toBeVisible();
  const reject = await page.request.post(decisionUrl(row), { headers: origin, data: { approve: false, reason: 'Keep the originally confirmed passenger count' } }); expect(reject.ok(), await reject.text()).toBe(true);
  const after = await db.booking.findUniqueOrThrow({ where: { id: row.id }, include: { capacityReservation: true } }); expect(after.version).toBe(row.version); expect(after.adultCount).toBe(2); expect(after.capacityReservation.status).toBe('CONFIRMED');
});
test('nonempty requirements use the code-based API contract and malformed requirements remain an error', async ({ page }) => {
  const row = await booking(page), pattern = `**/api/platform/bookings/products/${row.product.id}/document-requirements`;
  await page.route(pattern, route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: [{ id: randomUUID(), title: 'Malformed requirement' }] }) }));
  await open(page, row); const error = page.getByTestId('approval-requirements-error'); await expect(error).toContainText('unexpected response'); await expect(apply(page)).toBeDisabled();
  await page.unroute(pattern); await error.getByRole('button').click(); await expect(error).toHaveCount(0); await expect(apply(page)).toBeEnabled();
});
test('missing guide schedules leave supported languages bookable and expose no human Guide requirement', async ({ page }) => {
  const row = await booking(page); await db.product.update({ where: { id: row.product.id }, data: { guideLanguageMode: 'REQUIRED', guestLanguageCodes: ['en'] } });
  await open(page, row); await expect(page.getByTestId('amendment-impact')).not.toContainText('language is not scheduled');
  await expect(apply(page)).toBeEnabled(); await expect(page.getByTestId('impact-scheduledLanguages')).toHaveCount(0); await unchanged(row);
  const data = (await (await page.request.get(impactUrl(row))).json()).data;
  expect(data.after.language.selectedAvailable).toBe(true); expect(data.after.language).not.toHaveProperty('guideId');
});
test('late impact from the previous selection cannot enable or replace the current proposal', async ({ page }) => {
  const first = await booking(page), second = await booking(page, 5);
  let release, arrived; const blocked = new Promise(resolve => { release = resolve; }), started = new Promise(resolve => { arrived = resolve; });
  await page.route(`**${impactUrl(first)}`, async route => { const response = await route.fetch(); arrived(); await blocked; await route.fulfill({ response }); });
  try {
    await open(page, first); await started; await page.getByRole('button').filter({ hasText: second.officialReference }).first().click();
    await expect(page.getByTestId('impact-adults').locator('[data-change-after]')).toHaveText('5'); await expect(apply(page)).toBeEnabled();
    const late = page.waitForResponse(response => response.url().endsWith(impactUrl(first))); release(); await (await late).finished();
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await expect(page.getByTestId('impact-adults').locator('[data-change-after]')).toHaveText('5'); await expect(apply(page)).toBeEnabled();
  } finally { release(); }
});
test('impact comparison supports 320px RTL layout, keyboard refresh and accessible change cards', async ({ page }, testInfo) => {
  const row = await booking(page); await page.setViewportSize({ width: 320, height: 900 }); await open(page, row); await expect(apply(page)).toBeEnabled();
  await page.evaluate(() => { document.documentElement.dir = 'rtl'; document.documentElement.classList.add('dark'); });
  const panel = page.getByTestId('amendment-impact'); await expect(panel).toBeVisible();
  expect((await new AxeBuilder({ page }).include('[data-testid="amendment-impact"]').withTags(['wcag2a','wcag2aa']).analyze()).violations).toEqual([]);
  const confirmBtn = apply(page); await confirmBtn.focus(); await expect(confirmBtn).toBeFocused(); await expect(confirmBtn).toBeEnabled();
  await page.screenshot({ path: testInfo.outputPath('delivery2-impact-320-rtl-dark.png'), fullPage: true });
});
