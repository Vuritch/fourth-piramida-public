import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { createPrismaClient } from '../packages/database/dist/client.js';
import { resetAuthRateLimits } from './test-fixtures.mjs';

const database = createPrismaClient(process.env.TEST_DATABASE_URL);
const require = createRequire(new URL('../apps/api/package.json', import.meta.url));
const { hashPassword } = await import(pathToFileURL(require.resolve('better-auth/crypto')).href);

test("document upload and removal update tour time slot readiness without reloading the booking", async ({ page }) => {
  await resetAuthRateLimits(database);
  const suffix = randomUUID().replaceAll('-', '').slice(0, 12).toUpperCase();
  const password = 'readiness-browser-password-2026';
  const partner = await database.partnerCompany.create({ data: { legalName: `Readiness partner ${suffix}`, status: 'ACTIVE' } });
  const operator = await database.user.create({ data: { name: 'Readiness partner', email: `readiness-${suffix}@example.invalid`.toLowerCase(),
    role: 'PARTNER_ADMIN', partnerCompanyId: partner.id, emailVerified: true } });
  await database.account.create({ data: { userId: operator.id, accountId: operator.id, providerId: 'credential', password: await hashPassword(password) } });
  const category = await database.productCategory.create({ data: { code: `READY_${suffix}`, name: `Readiness ${suffix}` } });
  const product = await database.product.create({ data: { code: `READY_${suffix}`, name: `Readiness tour ${suffix}`, categoryId: category.id,
    bookingUnit: 'PER_PERSON', serviceLocation: 'Cairo', durationMinutes: 120, status: 'PUBLISHED' } });
  const requirement = await database.productDocumentRequirement.create({ data: { productId: product.id, code: 'PASSPORT', title: 'Passport', scope: 'PASSENGER',
    isRequired: true, adultRequirement: 'REQUIRED', childRequirement: 'NOT_REQUIRED', infantRequirement: 'NOT_REQUIRED',
    allowedMimeTypes: ['image/png'], maxSizeBytes: 100000 } });
  const start = new Date(Date.now() + 7 * 86400000);
  const booking = await database.booking.create({ data: { productId: product.id, partnerCompanyId: partner.id,
    officialReference: `FP-READY-${suffix}`, approvalStatus: 'CONFIRMED', businessRulesVersion: 2, adultCount: 1,
    serviceDate: start, serviceStartsAt: start, serviceEndsAt: new Date(start.getTime() + 120 * 60000),
    pickupHotelName: 'Manual hotel', roomNumber: '101', leadGuestName: 'Leader', leadGuestPhone: '+201234567890',
    createdByUserId: operator.id, updatedByUserId: operator.id,
    commercialSnapshot: { create: { baseUsdAmount: '100', addonUsdAmount: '0', discountUsdAmount: '0', finalUsdAmount: '100',
      settlementAmount: '100', settlementCurrencyCode: 'USD', unitsPerUsd: '1', confirmedByUserId: operator.id,
      details: { requirements: { hotelName: true, roomNumber: true, documents: [{ id: requirement.id, code: requirement.code, title: requirement.title,
        scope: 'PASSENGER', adultRequirement: 'REQUIRED', childRequirement: 'NOT_REQUIRED', infantRequirement: 'NOT_REQUIRED' }] } } } }
  } });
  try {
    await page.goto('/login');
    await page.getByLabel('Email address', { exact: false }).fill(operator.email);
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Sign in to Workspace', exact: true }).click();
    await expect(page).not.toHaveURL(/\/login$/);
    await page.goto(`/partner/bookings?bookingId=${booking.id}`);
    const add = page.getByRole('button', { name: 'View Documents', exact: true });
    await expect(add).toBeVisible();
    await expect(page.getByText('Guest language', { exact: true })).toHaveCount(0);
    await add.click();
    await page.locator('input[type=file]').setInputFiles({ name: 'passport.png', mimeType: 'image/png',
      buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAD0lEQVQImWP4jwMwDC0JALoev0GybL49AAAAAElFTkSuQmCC', 'base64') });
    await page.getByRole('button', { name: 'Upload File', exact: true }).click();
    await expect(page.getByRole('dialog').getByText("Ready for the tour time slot", { exact: true })).toHaveCount(0);
    await expect(add).toHaveCount(0);
    await expect(page.locator('input[type=file]')).toHaveCount(0); // Covered requirements close the upload form; no stale file remains.
    await page.screenshot({ path: '.local/review-readiness-desktop.png', fullPage: true });
    await page.setViewportSize({ width: 393, height: 852 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: '.local/review-readiness-mobile.png', fullPage: true });
    const document = await database.bookingDocument.findFirstOrThrow({ where: { bookingId: booking.id, deletedAt: null } });
    expect(document.passengerOrdinal).toBe(0);
    expect(document.reviewStatus).toBe('APPROVED');
    await page.getByRole('button', { name: 'Remove', exact: true }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Continue', exact: true }).click();
    // The approved D3 operation permits direct Partner removal before departure.
    await expect.poll(async () => Boolean((await database.bookingDocument.findUniqueOrThrow({ where: { id: document.id } })).deletedAt)).toBe(true);
    await expect(page.getByRole('dialog').getByRole('button', { name: 'View Documents', exact: true })).toBeVisible();
    await expect(page.getByRole('dialog').getByText("Ready for the tour time slot", { exact: true })).toHaveCount(0);
    expect((await database.booking.findUniqueOrThrow({ where: { id: booking.id } })).approvalStatus).toBe('CONFIRMED');
  } finally {
    await database.product.update({ where: { id: product.id }, data: { status: 'UNPUBLISHED' } });
    await database.$disconnect();
  }
});

test('partners withdraw drafts on desktop and mobile while preserving their audit history', async ({ page }) => {
  await resetAuthRateLimits(database);
  const suffix = randomUUID().replaceAll('-', '').slice(0, 12).toLowerCase();
  const password = 'withdrawal-browser-password-2026';
  const partner = await database.partnerCompany.create({ data: { legalName: `Withdrawal partner ${suffix}`, status: 'ACTIVE' } });
  const operator = await database.user.create({ data: { name: 'Withdrawal partner', email: `withdrawal-${suffix}@example.invalid`,
    role: 'PARTNER_ADMIN', partnerCompanyId: partner.id, emailVerified: true } });
  await database.account.create({ data: { userId: operator.id, accountId: operator.id, providerId: 'credential', password: await hashPassword(password) } });
  const drafts = [];
  for (let i = 0; i < 2; i++) drafts.push(await database.booking.create({ data: { partnerCompanyId: partner.id,
    officialReference: `FP-WITHDRAW-${suffix}-${i}`, approvalStatus: 'DRAFT', businessRulesVersion: 2, adultCount: 1,
    createdByUserId: operator.id, updatedByUserId: operator.id } }));
  try {
    await page.goto('/login');
    await page.getByLabel('Email address', { exact: false }).fill(operator.email);
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Sign in to Workspace', exact: true }).click();
    await expect(page).not.toHaveURL(/\/login$/);
    for (const [index, draft] of drafts.entries()) {
      if (index === 1) await page.setViewportSize({ width: 393, height: 852 });
      await page.goto('/partner/bookings');
      await page.getByPlaceholder('Search by reference, guest name, partner, or tour…', { exact: true }).fill(draft.officialReference);
      await page.locator(`[data-booking-id="${draft.id}"]`).getByRole('button', { name: 'More booking actions', exact: true }).click();
      const withdraw = page.getByRole('menuitem', { name: 'Withdraw Booking', exact: true });
      await expect(withdraw).toHaveCount(1);
      await withdraw.click();
      const confirmation = page.getByRole('alertdialog', { name: 'Please confirm', exact: true });
      await expect(confirmation).toBeVisible();
      await confirmation.getByRole('button', { name: 'Continue', exact: true }).click();
      await expect(page.getByText('Booking withdrawn.', { exact: true })).toBeVisible();
      expect((await database.booking.findUniqueOrThrow({ where: { id: draft.id } })).approvalStatus).toBe('WITHDRAWN');
      expect(await database.bookingLifecycleEvent.count({ where: { bookingId: draft.id, toStatus: 'WITHDRAWN' } })).toBe(1);
      expect(await database.ledgerEntry.count({ where: { bookingId: draft.id } })).toBe(0);
    }
  } finally { await database.$disconnect(); }
});
