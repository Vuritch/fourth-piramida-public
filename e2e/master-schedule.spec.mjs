import { selectOption } from "./test-fixtures.mjs";
import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { createPrismaClient } from '../packages/database/dist/client.js';
import { resetAuthRateLimits } from './test-fixtures.mjs';
const database = createPrismaClient(process.env.TEST_DATABASE_URL);
const require = createRequire(new URL('../apps/api/package.json', import.meta.url));
const { hashPassword } = await import(pathToFileURL(require.resolve('better-auth/crypto')).href);

test("schedule calendar, explicit booking move, stale cancellation preview, and zero-fee tour time slot cancellation", async ({ page }) => {
  await resetAuthRateLimits(database);
  const suffix = randomUUID().replaceAll('-', '').slice(0, 12).toUpperCase(), password = 'master-schedule-browser-password';
  const admin = await database.user.create({ data: { role: 'PLATFORM_ADMIN', name: 'Schedule admin', email: `${suffix}@example.invalid`.toLowerCase(), emailVerified: true } });
  await database.account.create({ data: { providerId: 'credential', accountId: admin.id, userId: admin.id, password: await hashPassword(password) } });
  const partner = await database.partnerCompany.create({ data: { legalName: `Schedule partner ${suffix}`, status: 'ACTIVE' } });
  const operator = await database.user.create({ data: { role: 'PARTNER_ADMIN', partnerCompanyId: partner.id, name: 'Schedule partner', email: `partner-${suffix}@example.invalid`, emailVerified: true } });
  const category = await database.productCategory.create({ data: { code: `MASTER_${suffix}`, name: 'Master schedule fixtures' } });
  const product = await database.product.create({ data: { code: `MASTER_${suffix}`, name: `Master schedule ${suffix}`, categoryId: category.id, serviceLocation: 'Cairo', bookingUnit: 'PER_PERSON', status: 'PUBLISHED', durationMinutes: 120,
    bookingCutoffMinutes: 14400, guideLanguageMode: 'NONE', availabilityPolicy: { create: { serviceMode: 'SCHEDULED', timeZone: 'Africa/Cairo', localStartTime: '09:00', capacityMode: 'UNLIMITED' } },
    operatingSeasons: { create: { startDate: new Date('2026-01-01'), endDate: null, weekdays: [0,1,2,3,4,5,6] } },
    departureRules: { create: { startDate: new Date('2026-01-01'), endDate: null, weekdays: [0,1,2,3,4,5,6], localTime: '09:00' } } } });
  const fromDate = new Date(Date.now() + 7 * 86400000).toISOString().slice(0,10), toDate = new Date(Date.now() + 8 * 86400000).toISOString().slice(0,10);
  const start = new Date(`${fromDate}T06:00:00Z`);
  const booking = await database.booking.create({ data: { partnerCompanyId: partner.id, productId: product.id, officialReference: `FP-MASTER-${suffix}`, approvalStatus: 'CONFIRMED', businessRulesVersion: 2,
    adultCount: 2, serviceDate: new Date(fromDate), departureLocalTime: '09:00', serviceStartsAt: start, serviceEndsAt: new Date(start.getTime() + 120 * 60000),
    pickupHotelName: 'Manual pickup hotel', roomNumber: '405', leadGuestName: 'Leader', leadGuestPhone: '+201234567890', createdByUserId: operator.id, updatedByUserId: operator.id,
    capacityReservation: { create: { productId: product.id, serviceDate: new Date(fromDate), departureLocalTime: '09:00', capacityMode: 'UNLIMITED', units: 2, status: 'CONFIRMED' } },
    commercialSnapshot: { create: { baseUsdAmount: '150', addonUsdAmount: '0', discountUsdAmount: '0', finalUsdAmount: '150', settlementAmount: '150', settlementCurrencyCode: 'USD', unitsPerUsd: '1', confirmedByUserId: admin.id, details: { requirements: { documents: [], roomNumber: true }, exceptionPolicy: { serviceStartsAt: start.toISOString(), rules: [] } } } } } });
  const frozen = JSON.stringify(await database.bookingCommercialSnapshot.findUnique({ where: { bookingId: booking.id } }));
  try {
    await page.goto('/login'); await page.getByLabel('Email address', { exact: false }).fill(admin.email); await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Sign in to Workspace', exact: true }).click(); await expect(page).not.toHaveURL(/\/login$/);
    const overview = await page.request.get('/api/platform/overview'); expect(overview.ok(), await overview.text()).toBe(true);
    await page.goto(`/products?productId=${product.id}`); await page.getByRole("tab", { name: "Operations", exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Tour schedule', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'List', exact: true }).click(); await expect(page.getByText('Unlimited', { exact: true }).first()).toBeVisible();
    await page.getByRole('button', { name: 'Calendar', exact: true }).click();
    await page.locator('summary').filter({ hasText: 'Recurring schedule and advanced settings' }).click();
    await expect(page.getByText('2 confirmed bookings', { exact: true })).toHaveCount(0);
    await expect(page.getByText(/09:00 · 1 confirmed bookings/)).toBeVisible();
    await page.locator('summary').filter({ hasText: 'Recurring schedule and advanced settings' }).click();
    const move = page.locator('details').filter({ has: page.locator('summary').filter({ hasText: "Move existing bookings to another tour time slot" }) });
    await move.locator('summary').click(); await move.getByLabel('From service date', { exact: true }).fill(fromDate);
    await move.getByLabel('To service date', { exact: true }).fill(toDate);
    const targetDeparture = move.getByRole('combobox', { name: "To tour time slot", exact: true });
    await expect(targetDeparture.locator('option').filter({ hasText: '09:00' })).toHaveCount(1);
    await selectOption(targetDeparture, '09:00');
    await move.getByRole('button', { name: 'Preview affected bookings', exact: true }).click(); await expect(move.getByText('1 bookings · 2 guests', { exact: true })).toBeVisible();
    const execute = move.getByRole('button', { name: 'Confirm and move bookings', exact: true }); await expect(execute).toBeDisabled();
    await move.getByLabel('Move reason', { exact: true }).fill("Move this tour time slot for operational planning"); await move.getByRole('checkbox').check(); await expect(execute).toBeEnabled(); await execute.click();
    await expect(move.getByRole('status')).toContainText('Bookings moved');
    const moved = await database.booking.findUniqueOrThrow({ where: { id: booking.id } }); expect(moved.serviceDate.toISOString().slice(0,10)).toBe(toDate); expect(moved.serviceEndsAt - moved.serviceStartsAt).toBe(120 * 60000);
    expect(JSON.stringify(await database.bookingCommercialSnapshot.findUnique({ where: { bookingId: booking.id } }))).toBe(frozen);
    const path = `/api/platform/catalog/products/${product.id}/departures`;
    const preview = await page.request.post(`${path}/cancel-preflight`, { data: { serviceDate: toDate, localTime: '09:00' } }); const previewData = (await preview.json()).data;
    expect(previewData.affectedPassengersCount).toBe(2); expect(previewData.financialExposure.partnerCancellationFee).toBe('0.00');
    await database.booking.update({ where: { id: booking.id }, data: { version: { increment: 1 } } });
    const stale = await page.request.post(`${path}/cancel`, { data: { serviceDate: toDate, localTime: '09:00', reason: "Cancel this operational tour time slot", confirm: true, previewToken: previewData.previewToken } }); expect(stale.status()).toBe(400);
    expect((await database.booking.findUniqueOrThrow({ where: { id: booking.id } })).exceptionStatus).toBe('NONE');
    const fresh = await page.request.post(`${path}/cancel-preflight`, { data: { serviceDate: toDate, localTime: '09:00' } });
    const cancelled = await page.request.post(`${path}/cancel`, { data: { serviceDate: toDate, localTime: '09:00', reason: "Cancel this operational tour time slot", confirm: true, previewToken: (await fresh.json()).data.previewToken } }); expect(cancelled.ok(), await cancelled.text()).toBe(true);
    expect((await database.booking.findUniqueOrThrow({ where: { id: booking.id } })).exceptionStatus).toBe('CANCELLED'); expect((await database.capacityReservation.findUniqueOrThrow({ where: { bookingId: booking.id } })).status).toBe('RELEASED');
    expect((await database.bookingExceptionCase.findFirstOrThrow({ where: { bookingId: booking.id } })).finalAmount.toFixed(2)).toBe('0.00');
    expect(await database.notification.count({ where: { recipientUserId: operator.id } })).toBeGreaterThan(0);
    await page.setViewportSize({ width: 393, height: 852 }); expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: '.local/master-schedule-mobile.png', fullPage: true });
  } finally { await database.product.update({ where: { id: product.id }, data: { status: 'UNPUBLISHED' } }); await database.$disconnect(); }
});
