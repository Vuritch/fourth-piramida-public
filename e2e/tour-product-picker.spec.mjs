import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { createPrismaClient } from '../packages/database/dist/client.js';
import { resetAuthRateLimits, selectOption } from './test-fixtures.mjs';

const database = createPrismaClient(process.env.TEST_DATABASE_URL);
const requireApi = createRequire(new URL('../apps/api/package.json', import.meta.url));
const { hashPassword } = await import(pathToFileURL(requireApi.resolve('better-auth/crypto')).href);
const suffix = randomUUID().replaceAll('-', '').slice(0, 12).toUpperCase();
const password = 'tour-picker-browser-password';
const prefix = `Infinite picker ${suffix}`;
let company, admin, products;

test.beforeAll(async () => {
  const hash = await hashPassword(password);
  company = await database.partnerCompany.create({ data: { legalName: `Picker agency ${suffix}`, status: 'ACTIVE' } });
  admin = await database.user.create({ data: {
    name: 'Picker reviewer', email: `picker-${suffix}@example.invalid`.toLowerCase(),
    role: 'PLATFORM_ADMIN', emailVerified: true, preferredLanguageCode: 'en',
  } });
  await database.account.create({ data: { accountId: admin.id, userId: admin.id, providerId: 'credential', password: hash } });
  const category = await database.productCategory.create({ data: { code: `PICKER_${suffix}`, name: `Picker tours ${suffix}` } });
  products = [];
  for (let index = 1; index <= 31; index += 1) {
    const number = String(index).padStart(2, '0');
    products.push(await database.product.create({ data: {
      code: `PICKER_${suffix}_${number}`, name: `${prefix} ${number}`, categoryId: category.id,
      serviceLocation: 'Cairo', durationMinutes: 60, bookingUnit: 'PER_PERSON', status: 'PUBLISHED',
    } }));
  }
});
test.beforeEach(async () => { await resetAuthRateLimits(database); });
test.afterAll(async () => { await database.$disconnect(); });

test('admin tour picker appends tours on scroll without pagination', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Email address', { exact: false }).fill(admin.email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in to Workspace', exact: true }).click();
  await expect(page).not.toHaveURL(/\/login$/);
  await page.goto('/bookings');
  await page.getByRole('button', { name: 'New Reservation', exact: true }).first().click();

  const dialog = page.getByRole('dialog');
  if (await dialog.getByLabel('Search partners', { exact: true }).count()) await dialog.getByLabel('Search partners', { exact: true }).fill(company.legalName);
  await selectOption(dialog.getByLabel('Partner agency *', { exact: true }), company.id);

  const picker = dialog.locator('[data-tour-picker]');
  const search = picker.getByPlaceholder('Filter products…', { exact: true });
  const list = picker.locator('[data-product-list]');
  const cards = picker.locator('[data-product-id]');
  const requests = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.pathname === '/api/platform/catalog/products/lookup' && url.searchParams.get('search') === prefix) {
      requests.push(Object.fromEntries(url.searchParams));
    }
  });

  const firstPageResponse = page.waitForResponse((response) => {
    const url = new URL(response.url());
    return url.pathname === '/api/platform/catalog/products/lookup'
      && url.searchParams.get('search') === prefix
      && !url.searchParams.get('cursor');
  });
  await search.fill(prefix);
  await firstPageResponse;
  await expect(picker.getByText('31 matching tours', { exact: true })).toBeVisible();
  await expect(cards).toHaveCount(25);
  const initialIds = await cards.evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-product-id')));
  expect(new Set(initialIds).size).toBe(initialIds.length);
  await expect(picker.getByRole('navigation')).toHaveCount(0);
  await expect(picker.getByRole('button', { name: 'Next', exact: true })).toHaveCount(0);
  await expect(picker.getByRole('button', { name: 'Previous', exact: true })).toHaveCount(0);

  const nextPageResponse = page.waitForResponse((response) => {
    const url = new URL(response.url());
    return url.pathname === '/api/platform/catalog/products/lookup'
      && url.searchParams.get('search') === prefix
      && Boolean(url.searchParams.get('cursor'));
  });
  const appendStarted = Date.now();
  await list.evaluate((node) => { node.scrollTop = node.scrollHeight; });
  await nextPageResponse;
  await expect(cards).toHaveCount(31);
  const appendMs = Date.now() - appendStarted;
  const appendedIds = await cards.evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-product-id')));
  expect(new Set(appendedIds).size).toBe(appendedIds.length);
  expect(appendedIds).toEqual(expect.arrayContaining(products.map((product) => product.id)));
  await expect(picker.getByText('All tours', { exact: true })).toBeVisible();
  expect(requests[0]).toMatchObject({ paged: '1', limit: '25', search: prefix });
  expect(requests.some((params) => Boolean(params.cursor))).toBe(true);
  expect(requests.every((params) => params.limit === '25')).toBe(true);
  console.log(`[tour-picker] appended the second page of 6 tours in ${appendMs}ms (test polling included)`);

  const last = products.at(-1);
  await picker.locator(`[data-product-id="${last.id}"]`).click();
  await expect(picker.locator('[data-selected-tour]')).toContainText(last.name);
  await expect(picker.locator(`[data-product-id="${last.id}"]`)).toHaveAttribute('aria-pressed', 'true');
  await expect(cards).toHaveCount(31);
  await page.screenshot({ path: '.local/tour-picker-selected.png' });
  await picker.screenshot({ path: '.local/tour-picker-panel.png' });

  await search.fill(products[0].name);
  await expect(cards).toHaveCount(1);
  await expect(picker.locator('[data-selected-tour]')).toContainText(last.name);

  await picker.getByRole('button', { name: 'Clear search', exact: true }).click();
  await expect(search).toHaveValue('');
  await expect(cards).toHaveCount(25);
  await expect(picker.locator('[data-selected-tour]')).toContainText(last.name);
  await page.screenshot({ path: '.local/tour-picker-cleared.png' });
});
