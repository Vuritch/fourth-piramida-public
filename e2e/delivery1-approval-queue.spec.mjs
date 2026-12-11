import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { createPrismaClient } from '../packages/database/dist/client.js';
import { resetAuthRateLimits, selectOption } from './test-fixtures.mjs';

const db = createPrismaClient(process.env.TEST_DATABASE_URL);
const requireApi = createRequire(new URL('../apps/api/package.json', import.meta.url));
const { hashPassword } = await import(pathToFileURL(requireApi.resolve('better-auth/crypto')).href);
const tag = `D1UI_${randomUUID().replaceAll('-', '').toUpperCase()}`;
const password = 'delivery-one-regression-password';
const origin = { origin: 'http://localhost:3007' };
const date = new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10);
let company, admin, partner, product;

test.beforeAll(async () => {
  company = await db.partnerCompany.create({ data: { legalName: tag, status: 'ACTIVE' } });
  const hash = await hashPassword(password);
  async function actor(role, companyId) {
    const user = await db.user.create({ data: { name: 'Delivery 1 reviewer', email: `${tag}-${role}@example.invalid`.toLowerCase(),
      role, partnerCompanyId: companyId, emailVerified: true, preferredLanguageCode: 'en' } });
    await db.account.create({ data: { accountId: user.id, userId: user.id, providerId: 'credential', password: hash } });
    return user;
  }
  admin = await actor('PLATFORM_ADMIN', null); partner = await actor('PARTNER_ADMIN', company.id);
  const category = await db.productCategory.create({ data: { code: tag, name: tag } });
  product = await db.product.create({ data: { code: tag, name: 'Delivery 1 tour', categoryId: category.id,
    serviceLocation: 'Cairo', durationMinutes: 120, bookingUnit: 'PER_PERSON', status: 'PUBLISHED', guideLanguageMode: 'NONE',
    availabilityPolicy: { create: { serviceMode: 'DATE_ONLY', timeZone: 'Africa/Cairo', localStartTime: '09:00', capacityMode: 'UNLIMITED' } },
    operatingSeasons: { create: { startDate: new Date(Date.now() - 86400000), weekdays: [0, 1, 2, 3, 4, 5, 6] } },
    basePrices: { create: { chargeUnit: 'ADULT', amount: '100.00', createdByUserId: admin.id } } } });
  await db.settlementCurrency.upsert({ where: { code: 'USD' }, update: { isEnabled: true },
    create: { code: 'USD', displayName: 'US dollar', isEnabled: true } });
});
test.beforeEach(async ({ page }) => {
  await resetAuthRateLimits(db);
  const login = await page.request.post('/api/auth/sign-in/email', { headers: origin, data: { email: admin.email, password } });
  expect(login.ok(), await login.text()).toBe(true);
});
test.afterAll(async () => { await db.$disconnect(); });

async function booking(page, pending = true) {
  const row = await db.booking.create({ data: { officialReference: `FP-D1-${randomUUID().slice(0, 8).toUpperCase()}`,
    partnerCompanyId: company.id, productId: product.id, serviceDate: new Date(date),
    adultCount: 2, leadGuestName: `${tag} guest`, leadGuestPhone: '+201000000000', pickupHotelName: 'Fixture hotel', roomNumber: '101',
    businessRulesVersion: 2, settlementCurrencyCode: 'USD', approvalStatus: 'SUBMITTED', createdByUserId: partner.id, updatedByUserId: partner.id,
    capacityReservation: { create: { productId: product.id, serviceDate: new Date(date), capacityMode: 'UNLIMITED', units: 2, status: 'HELD' } } } });
  if (!pending) return row;
  const confirm = await page.request.post(`/api/platform/bookings/submitted/${row.id}/confirm`, { headers: origin, data: {} });
  expect(confirm.ok(), await confirm.text()).toBe(true);
  const saved = await db.booking.findUniqueOrThrow({ where: { id: row.id } });
  const proposal = await db.bookingAmendment.create({ data: { bookingId: row.id, bookingVersion: saved.version,
    proposedFields: { roomNumber: '202' }, requestedById: partner.id, requestedByName: partner.name,
    requestReason: 'Partner requests another room assignment' } });
  return { ...saved, proposal };
}
async function open(page, row) {
  await page.goto(`/approvals?bookingId=${row.id}`);
  await expect(page.getByRole('heading', { name: 'Approval Queue', exact: true })).toBeVisible();
}
const apply = (page) => page.getByRole('button', { name: 'Confirm & Apply Changes', exact: true });

test('amendments can be approved directly without a review-start action while preserving confirmed commitment', async ({ page }) => {
  const row = await booking(page); await open(page, row);
  await expect(apply(page)).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Confirm & lock booking', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Request Changes', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Start amendment review', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Start review', exact: true })).toHaveCount(0);
  const retired = `/api/platform/bookings/submitted/${row.id}/review`;
  expect((await page.request.post(retired, { headers: origin, data: { expectedVersion: row.version, expectedAmendmentId: row.proposal.id } })).status()).toBe(404);
  expect((await page.request.post(`${process.env.API_INTERNAL_URL ?? 'http://localhost:4007'}${retired}`, { headers: origin, data: { expectedVersion: row.version, expectedAmendmentId: row.proposal.id } })).status()).toBe(404);
  await expect(apply(page)).toBeEnabled();
  const stored = await db.booking.findUniqueOrThrow({ where: { id: row.id }, include: { capacityReservation: true } });
  expect(stored.approvalStatus).toBe('CONFIRMED'); expect(stored.version).toBe(row.version);
  expect(stored.capacityReservation.status).toBe('CONFIRMED');
  const docs = await page.request.get(`/api/platform/bookings/drafts/${row.id}/document-context`);
  expect((await docs.json()).data.canEdit).toBe(true);
  const wrong = await page.request.post(`/api/platform/bookings/submitted/${row.id}/confirm`, { headers: origin, data: {} });
  expect(wrong.status()).toBe(409);
  await apply(page).click();
  await expect.poll(async () => (await db.bookingAmendment.findUniqueOrThrow({ where: { id: row.proposal.id } })).status).toBe('APPLIED');
  expect((await db.booking.findUniqueOrThrow({ where: { id: row.id } })).version).toBe(row.version + 1);
  expect(await db.administrativeAuditEvent.count({ where: { entityId: row.proposal.id, action: 'AMENDMENT_REVIEW_STARTED' } })).toBe(0);
});

for (const resource of ['documents', 'amendments', 'quote', 'requirements', 'corrections']) {
  test(`${resource} failure is explicit, independent and retryable`, async ({ page }) => {
    const row = await booking(page);
    const urls = { documents: `/api/platform/bookings/drafts/${row.id}/documents`,
      amendments: `/api/platform/bookings/submitted/${row.id}/amendments`, quote: `/api/platform/bookings/drafts/${row.id}/quote`,
      requirements: `/api/platform/bookings/products/${product.id}/document-requirements`,
      corrections: `/api/platform/bookings/submitted/${row.id}/admin-corrections` };
    const pattern = `**${urls[resource]}`;
    await page.route(pattern, (route) => route.fulfill({ status: 503, contentType: 'application/json',
      headers: { 'x-request-id': `d1-${resource}` }, body: JSON.stringify({ message: `${resource} temporarily unavailable` }) }));
    await open(page, row);
    const error = page.getByTestId(`approval-${resource}-error`);
    await expect(error).toContainText(`${resource} temporarily unavailable`);
    await expect(error).toContainText(`d1-${resource}`);
    if (resource === 'documents') await expect(page.getByTestId('approval-documents-empty')).toHaveCount(0);
    if (resource === 'amendments') {
      await expect(apply(page)).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Confirm & lock booking', exact: true })).toHaveCount(0);
    } else if (resource !== 'corrections') await expect(apply(page)).toBeDisabled();
    else await expect(apply(page)).toBeEnabled();
    await page.unroute(pattern); await error.getByRole('button').click();
    await expect(error).toHaveCount(0); await expect(apply(page)).toBeEnabled();
    if (resource === 'documents') await expect(page.getByTestId('approval-documents-empty')).toBeVisible();
  });
}

test('malformed successful amendment response is an error and cannot hide a pending amendment', async ({ page }) => {
  const row = await booking(page), pattern = `**/api/platform/bookings/submitted/${row.id}/amendments`;
  await page.route(pattern, (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"data":{}}' }));
  await open(page, row); const error = page.getByTestId('approval-amendments-error');
  await expect(error).toContainText('unexpected response'); await expect(apply(page)).toHaveCount(0);
  await page.unroute(pattern); await error.getByRole('button').click(); await expect(apply(page)).toBeEnabled();
});

test('document errors retain usable keyboard controls at 320px and expose permission failures', async ({ page }) => {
  const row = await booking(page); await page.setViewportSize({ width: 320, height: 800 });
  const pattern = `**/api/platform/bookings/drafts/${row.id}/documents`;
  await page.route(pattern, (route) => route.fulfill({ status: 403, contentType: 'application/json',
    body: '{"message":"Document access denied"}' }));
  await open(page, row); const error = page.getByTestId('approval-documents-error');
  await expect(error).toContainText('Document access denied'); await expect(apply(page)).toBeDisabled();
  const retry = error.getByRole('button'); await retry.focus(); await expect(retry).toBeFocused();
  const a11y = await new AxeBuilder({ page }).include('[data-testid="approval-documents-error"]').withTags(['wcag2a', 'wcag2aa']).analyze();
  expect(a11y.violations).toEqual([]);
  await page.unroute(pattern); await retry.press('Enter'); await expect(error).toHaveCount(0);
});

test('late responses from the previous booking cannot replace the current booking sections', async ({ page }) => {
  const first = await booking(page), second = await booking(page);
  let release; const blocked = new Promise((resolve) => { release = resolve; });
  let arrived; const started = new Promise((resolve) => { arrived = resolve; });
  const pattern = `**/api/platform/bookings/drafts/${first.id}/documents`;
  await page.route(pattern, async (route) => {
    const response = await route.fetch(); arrived(); await blocked;
    await route.fulfill({ response, json: { data: [{ id: randomUUID(), originalFileName: 'OLD-BOOKING-ONLY.pdf',
      requirementId: randomUUID(), requirement: { code: 'OLD', title: 'Old booking document' }, reviewStatus: 'APPROVED', passengerOrdinal: null }] } });
  });
  try {
    await open(page, first); await started;
    // Select within the same mounted queue; a page reload would conceal the race.
    await page.getByRole('button').filter({ hasText: second.officialReference }).first().click();
    await expect(apply(page)).toBeEnabled(); await expect(page.getByTestId('approval-documents-empty')).toBeVisible();
    const oldResponse = page.waitForResponse((response) => new URL(response.url()).pathname.endsWith(`/${first.id}/documents`));
    release(); await (await oldResponse).finished();
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await expect(page.getByText('OLD-BOOKING-ONLY.pdf', { exact: true })).toHaveCount(0);
    await expect(page.getByTestId('approval-documents-empty')).toBeVisible();
  } finally { release(); }
});

test('a failed amendment decision preserves the pending proposal and confirmed seats for retry', async ({ page }) => {
  const row = await booking(page), pattern = `**/api/platform/bookings/submitted/${row.id}/amendments/${row.proposal.id}/decision`;
  await page.route(pattern, (route) => route.fulfill({ status: 503, contentType: 'application/json', body: '{"message":"Decision temporarily unavailable"}' }));
  await open(page, row); await expect(apply(page)).toBeEnabled(); await apply(page).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Decision temporarily unavailable' })).toBeVisible();
  expect((await db.bookingAmendment.findUniqueOrThrow({ where: { id: row.proposal.id } })).status).toBe('PENDING');
  const stored = await db.booking.findUniqueOrThrow({ where: { id: row.id }, include: { capacityReservation: true } });
  expect(stored.approvalStatus).toBe('CONFIRMED'); expect(stored.version).toBe(row.version); expect(stored.capacityReservation.status).toBe('CONFIRMED');
  await page.unroute(pattern); await apply(page).click();
  await expect.poll(async () => (await db.bookingAmendment.findUniqueOrThrow({ where: { id: row.proposal.id } })).status).toBe('APPLIED');
});

test('initial confirmation also waits for successful document reads without requiring documents to be complete', async ({ page }) => {
  const row = await booking(page, false), pattern = `**/api/platform/bookings/drafts/${row.id}/documents`;
  await page.route(pattern, (route) => route.fulfill({ status: 503, contentType: 'application/json', body: '{"message":"Initial documents unavailable"}' }));
  await open(page, row); const error = page.getByTestId('approval-documents-error'); await expect(error).toBeVisible();
  const confirm = page.getByRole('button', { name: 'Confirm & lock booking', exact: true }); await expect(confirm).toBeDisabled();
  await page.unroute(pattern); await error.getByRole('button').click(); await expect(confirm).toBeEnabled();
});

test('failed adjustment impact blocks confirmation until a successful retry', async ({ page }) => {
  const row = await booking(page, false); const pattern = `**/api/platform/bookings/submitted/${row.id}/adjustment-preview`;
  let confirmations = 0;
  page.on('request', (request) => { if (request.method() === 'POST' && new URL(request.url()).pathname.endsWith(`/${row.id}/confirm`)) confirmations++; });
  await page.route(pattern, (route) => route.fulfill({ status: 503, contentType: 'application/json',
    body: '{"message":"Price impact temporarily unavailable"}' }));
  await open(page, row); await page.getByRole('button', { name: 'Confirm & lock booking', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Confirm & lock this booking?', exact: true });
  await dialog.getByRole('button', { name: 'Adjust price', exact: true }).click();
  await selectOption(dialog.getByLabel('Change type'), 'FIXED_DISCOUNT');
  await dialog.getByLabel('Fixed discount amount (USD)', { exact: true }).fill('10');
  await dialog.getByPlaceholder('Explain the authorized price change (min 10 characters)', { exact: true }).fill('Approved business-specific discount');
  await expect(dialog.getByTestId('approval-adjustment-error')).toContainText('Price impact temporarily unavailable');
  const confirm = dialog.getByRole('button', { name: 'Confirm & lock booking', exact: true });
  await expect(confirm).toBeDisabled(); expect(confirmations).toBe(0);
  await page.unroute(pattern); await dialog.getByRole('button', { name: 'Retry price preview', exact: true }).click();
  await expect(dialog.getByTestId('approval-adjustment-error')).toHaveCount(0); await expect(confirm).toBeEnabled();
  await confirm.click(); await expect(dialog).toHaveCount(0); expect(confirmations).toBe(1);
  expect((await db.booking.findUniqueOrThrow({ where: { id: row.id } })).approvalStatus).toBe('CONFIRMED');
});
