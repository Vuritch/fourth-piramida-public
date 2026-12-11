import { test, expect, request as playwrightRequest } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { createPrismaClient } from '../packages/database/dist/client.js';
import { bookingDetailsDefaults, readinessDefaults, uiMessageId } from '../packages/localization/dist/index.js';
import { resetAuthRateLimits } from './test-fixtures.mjs';
const db = createPrismaClient(process.env.TEST_DATABASE_URL), requireApi = createRequire(new URL('../apps/api/package.json', import.meta.url));
const { hashPassword } = await import(pathToFileURL(requireApi.resolve('better-auth/crypto')).href);
const tag = `D3UI_${randomUUID().replaceAll('-', '').toUpperCase()}`, password = 'delivery-three-regression-password', origin = { origin: 'http://localhost:3007' };
let company, other, admin, partner, outsider, category;
const bytes = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAD0lEQVQImWP4jwMwDC0JALoev0GybL49AAAAAElFTkSuQmCC', 'base64');
const data = async response => { expect(response.ok(), await response.text()).toBe(true); return (await response.json()).data; };
const login = async (request, user) => data(await request.post('/api/auth/sign-in/email', { headers: origin, data: { email: user.email, password } }));
test.beforeAll(async () => {
  company = await db.partnerCompany.create({ data: { legalName: tag, status: 'ACTIVE' } }); other = await db.partnerCompany.create({ data: { legalName: `${tag} other`, status: 'ACTIVE' } });
  category = await db.productCategory.create({ data: { code: tag, name: tag } }); const hash = await hashPassword(password);
  async function actor(role, partnerCompanyId, label) { const user = await db.user.create({ data: { name: label, email: `${tag}-${label}@example.invalid`.toLowerCase(), role, partnerCompanyId, emailVerified: true, preferredLanguageCode: 'en' } });
    await db.account.create({ data: { accountId: user.id, userId: user.id, providerId: 'credential', password: hash } }); return user; }
  admin = await actor('PLATFORM_ADMIN', null, 'Reviewer'); partner = await actor('PARTNER_ADMIN', company.id, 'Partner'); outsider = await actor('PARTNER_ADMIN', other.id, 'Outsider');
});
test.beforeEach(async ({ page }) => { await resetAuthRateLimits(db); await login(page.request, admin); });
test.afterAll(async () => { await db.$disconnect(); });
async function fixture({ scope = 'BOOKING', completed = false, optional = false, hotel = 'Hotel', room = '101', waived = false, malformed = false } = {}) {
  const product = await db.product.create({ data: { code: `${tag}_${randomUUID().slice(0,8).toUpperCase()}`, name: 'Delivery 3 documents tour', categoryId: category.id, bookingUnit: 'PER_PERSON', serviceLocation: 'Cairo', durationMinutes: 120, status: 'PUBLISHED' } });
  const rule = await db.productDocumentRequirement.create({ data: { productId: product.id, code: 'PASS', title: 'Passport', scope, isRequired: !optional, adultRequirement: optional ? 'OPTIONAL' : 'REQUIRED', childRequirement: 'OPTIONAL', infantRequirement: 'NOT_REQUIRED', allowedMimeTypes: ['image/png'], maxSizeBytes: 100000 } });
  const start = new Date(Date.now() + (completed ? -3 * 3600000 : 3 * 86400000));
  const row = await db.booking.create({ data: { officialReference: `FP-D3-${randomUUID().slice(0,8).toUpperCase()}`, productId: product.id, partnerCompanyId: company.id,
    approvalStatus: 'CONFIRMED', businessRulesVersion: 2, completionStatus: completed ? 'COMPLETED' : 'NOT_READY', serviceDate: start, serviceStartsAt: start, serviceEndsAt: new Date(start.getTime()+7200000), submittedAt: new Date(),
    adultCount: 2, childCount: 1, infantCount: 1, leadGuestName: tag, leadGuestPhone: '+201000000000', pickupHotelName: hotel, roomNumber: room, createdByUserId: partner.id, updatedByUserId: partner.id,
    commercialSnapshot: { create: { baseUsdAmount: '200', addonUsdAmount: '0', discountUsdAmount: '0', finalUsdAmount: '200', settlementAmount: '200', settlementCurrencyCode: 'USD', unitsPerUsd: '1', confirmedByUserId: admin.id,
      details: { lines:[{kind:'BASE',code:'ADULT',label:'Adult',quantity:2,amountUsd:'100.00',totalUsd:'200.00'}], requirements: { documents: malformed ? 'invalid frozen documents' : [{ id: rule.id, code: 'PASS', title: rule.title, scope, isRequired: !optional, adultRequirement: rule.adultRequirement, childRequirement: 'OPTIONAL', infantRequirement: 'NOT_REQUIRED' }], hotelName: !optional, roomNumber: !optional } } } } } });
  if (waived) await db.bookingRequirementWaiver.createMany({ data: ['hotel-name','room-number',`document:${rule.id}:booking`].map(requirementKey => ({ bookingId: row.id, requirementKey, partyRevision: row.partyRevision, actorId: admin.id, reason: 'Approved predeparture waiver for this requirement' })) });
  return { ...row, rule, product };
}
const base = mode => `/api/${mode === 'partner' ? 'partner' : 'platform'}/bookings`;
async function refresh(page, row, mode = 'platform') { return data(await page.request.post(`${base(mode)}/submitted/${row.id}/requirements/retry`, { headers: origin, data: {} })); }
async function uploadApi(page, row, ordinal = null, mode = 'platform') { return data(await page.request.post(`${base(mode)}/drafts/${row.id}/documents`, { headers: { ...origin, 'content-type': 'image/png', 'x-document-code': 'PASS', 'x-file-name': 'passport.png', ...(ordinal === null ? {} : { 'x-passenger-ordinal': String(ordinal) }) }, data: bytes })); }
async function open(page, row, mode = 'platform') { await page.goto(`${mode === 'partner' ? '/partner' : ''}/bookings?bookingId=${row.id}`); const dialog = page.getByRole('dialog'); await expect(dialog).toBeVisible(); await expect(dialog.getByText('Loading booking requirements…', { exact: true })).toHaveCount(0); return dialog; }
async function documents(page, row, mode = 'platform') { const dialog = await open(page,row,mode); await dialog.getByRole('button',{name:'Required Documents',exact:true}).first().click(); await expect(dialog.locator('#booking-document-upload')).toBeVisible(); return dialog; }
test('Admin rejection of an automatically accepted file exposes reason/reviewer/time and Partner can replace during amendment review', async ({ page }) => {
  const row = await fixture(); const doc = await uploadApi(page,row); await db.bookingAmendment.create({data:{bookingId:row.id,bookingVersion:row.version,requestedById:partner.id,requestedByName:partner.name,proposedFields:{roomNumber:'202'},requestReason:'Pending room correction does not block documents'}});
  let dialog = await open(page,row); await dialog.getByRole('button',{name:/Documents/}).first().click();
  await dialog.getByLabel('Document review reason',{exact:true}).fill('Wrong passport; replace with the correct traveler document');
  const request = page.waitForRequest(request=>request.url().endsWith(`/documents/${doc.id}/review`)); await dialog.getByRole('button',{name:'Reject',exact:true}).click();
  expect((await request).postDataJSON().reviewVersion).toBe(0);
  await expect(dialog.getByText('Wrong passport; replace with the correct traveler document',{exact:false})).toBeVisible(); await expect(dialog.getByText('Reviewed by',{exact:false})).toBeVisible();
  await login(page.request,partner); dialog = await documents(page,row,'partner');
  await dialog.locator('input[type=file]').setInputFiles({name:'replacement.png',mimeType:'image/png',buffer:bytes}); 
  await expect.poll(async()=>db.bookingDocument.count({where:{bookingId:row.id,reviewStatus:'APPROVED',deletedAt:null}})).toBe(1);
  await expect.poll(async()=>(await data(await page.request.get(`${base('partner')}/submitted/${row.id}/requirements`))).status).toBe('READY'); await expect(dialog.getByRole('alert')).toHaveCount(0); expect((await db.booking.findUniqueOrThrow({where:{id:row.id}})).version).toBe(row.version);
});
test('PASSENGER selector remains available after one slot upload and optional/NOT_REQUIRED children are not falsely missing', async ({ page }) => {
  const row=await fixture({scope:'PASSENGER'}); await uploadApi(page,row,0); const dialog=await documents(page,row);
  const selector=dialog.getByRole('combobox',{name:'Select Passenger',exact:true}); await selector.click();
  await page.getByRole('option',{name:/Adult 2/}).click();
  await expect(dialog.getByRole('button',{name:'Choose Document File',exact:true})).toBeVisible();
  const context=await data(await page.request.get(`${base('platform')}/submitted/${row.id}/requirements`)); expect(context.missing.map(item=>item.passengerOrdinal)).toEqual([1]);
});
test('Approval Queue exposes the confirmed Booking document lifecycle during pending amendment review',async({page})=>{
  const row=await fixture(), doc=await uploadApi(page,row);
  await db.bookingAmendment.create({data:{bookingId:row.id,bookingVersion:row.version,requestedById:partner.id,requestedByName:partner.name,proposedFields:{roomNumber:'202'},requestReason:'Review this pending room amendment'}});
  await page.goto(`/approvals?bookingId=${row.id}`);
  await expect(page.getByText('Booking documents',{exact:true})).toBeVisible();
  await page.getByLabel('Document review reason',{exact:true}).fill('Reject incorrect passport without changing booked coverage');
  await page.locator('#booking-document-upload').getByRole('button',{name:'Reject',exact:true}).click();
  await expect.poll(async()=>(await db.bookingDocument.findUniqueOrThrow({where:{id:doc.id}})).reviewStatus).toBe('REJECTED');
  expect((await db.booking.findUniqueOrThrow({where:{id:row.id}})).approvalStatus).toBe('CONFIRMED');
  expect((await db.booking.findUniqueOrThrow({where:{id:row.id}})).version).toBe(row.version);
});
for(const resource of ['requirements','documents','document-check','document-context']) for(const malformed of [false,true]) test(`${resource}: ${malformed?'malformed success':'service failure'} is visible and reloadable`,async({page})=>{
  const row=await fixture(); const endpoint=resource==='requirements'?`${base('platform')}/submitted/${row.id}/requirements`:`${base('platform')}/drafts/${row.id}/${resource}`;
  await page.route(`**${endpoint}`,route=>route.fulfill({status:malformed?200:503,contentType:'application/json',body:malformed?'{"data":{}}':'{"message":"Temporary requirement service failure"}'}));
  const dialog=await open(page,row);
  if(['documents','document-check'].includes(resource)) await dialog.getByRole('button',{name:'Required Documents',exact:true}).first().click();
  await expect(dialog.getByRole('alert').first()).toBeVisible(); await expect(dialog.getByText('All effective document requirements are satisfied.',{exact:true})).toHaveCount(0);
  await page.unroute(`**${endpoint}`); const reload = dialog.getByRole('button',{name:/Reload (document|requirement) details/}).first(); if(await reload.isVisible()) await reload.click({timeout:3000}).catch(async()=>{await expect(dialog.getByRole('alert')).toHaveCount(0);});
  await expect(dialog.getByRole('alert')).toHaveCount(0);
});
test('failed refresh after committed upload is explicit and reload does not resubmit the file',async({page})=>{
  const row=await fixture(); const dialog=await documents(page,row); let reads=0;
  await expect(dialog.locator('input[type=file]')).toHaveCount(1);
  await page.route(`**${base('platform')}/drafts/${row.id}/documents`,route=>route.request().method()==='GET' ? (reads++,route.fulfill({status:503,contentType:'application/json',body:'{"message":"Read failed after upload"}'})) : route.continue());
  await dialog.locator('input[type=file]').setInputFiles({name:'saved.png',mimeType:'image/png',buffer:bytes}); 
  await expect(dialog.getByRole('alert')).toContainText('Change saved. Reload document details before continuing.');
  expect(await db.bookingDocument.count({where:{bookingId:row.id}})).toBe(1); expect(reads).toBeGreaterThan(0);
  await page.unroute(`**${base('platform')}/drafts/${row.id}/documents`); await dialog.getByRole('button',{name:'Reload document details',exact:true}).click();
  await expect(dialog.getByRole('alert')).toHaveCount(0); expect(await db.bookingDocument.count({where:{bookingId:row.id}})).toBe(1);
});
test('malformed frozen policy returns explicit Admin review conflicts and retains durable ATTENTION work',async({page})=>{
  const row=await fixture({malformed:true});
  for(const endpoint of [`${base('platform')}/submitted/${row.id}/requirements`,`${base('platform')}/drafts/${row.id}/document-context`,`${base('platform')}/drafts/${row.id}/document-check`]) {
    const response=await page.request.get(endpoint); expect(response.status()).toBe(409); expect((await response.json()).message).toContain('needs Admin review');
  }
  const retry=await page.request.post(`${base('platform')}/submitted/${row.id}/requirements/retry`,{headers:origin,data:{}});
  expect(retry.status()).toBe(409); expect((await db.bookingReadinessWork.findUniqueOrThrow({where:{bookingId:row.id}})).status).toBe('ATTENTION');
  const dialog=await open(page,row); await expect(dialog.getByRole('alert').first()).toContainText('needs Admin review');
});
for(const operation of ['upload','review']) test(`malformed ${operation} success is shown as an error instead of a successful document change`,async({page})=>{
  const row=await fixture(); const doc=operation==='review'?await uploadApi(page,row):null;
  const dialog=doc?await open(page,row):await documents(page,row);
  if(doc){await dialog.getByRole('button',{name:/Documents/}).first().click(); await expect(dialog.getByLabel('Document review reason',{exact:true})).toBeVisible();}
  else await expect(dialog.locator('input[type=file]')).toHaveCount(1);
  const endpoint=`${base('platform')}/drafts/${row.id}/documents${doc?`/${doc.id}/review`:''}`;
  await page.route(`**${endpoint}`,route=>route.request().method()==='POST'?route.fulfill({status:200,contentType:'application/json',body:'{"data":{}}'}):route.continue());
  if(doc){await dialog.getByLabel('Document review reason',{exact:true}).fill('Review response must be validated before declaring success'); await dialog.getByRole('button',{name:'Reject',exact:true}).click();}
  else {await dialog.locator('input[type=file]').setInputFiles({name:'invalid-response.png',mimeType:'image/png',buffer:bytes}); }
  await expect(dialog.getByRole('alert').first()).toBeVisible();
  expect(await db.bookingDocument.count({where:{bookingId:row.id}})).toBe(doc?1:0);
  if(doc) expect((await db.bookingDocument.findUniqueOrThrow({where:{id:doc.id}})).reviewStatus).toBe('APPROVED');
});
for(const kind of ['optional','waived','missing']) test(`completed ${kind} uses effective requirements and never reopens document editing`,async({page})=>{
  const row=await fixture({completed:true,hotel:null,room:null,optional:kind==='optional',waived:kind==='waived'}); await refresh(page,row);
  const dialog=await open(page,row); if(kind==='missing') await expect(dialog.getByText('Tour completed with missing details. Financial settlement remains separate.',{exact:true})).toBeVisible();
  else await expect(dialog.getByText('Tour completed with missing details. Financial settlement remains separate.',{exact:true})).toHaveCount(0);
  await dialog.getByRole('button',{name:'Required Documents',exact:true}).click(); await expect(dialog.locator('#booking-document-upload input[type=file]')).toHaveCount(0); await expect(dialog.getByRole('button',{name:'Waive requirement',exact:true})).toHaveCount(0);
});
test('readiness API, review, waiver and documents enforce authentication, Admin privilege and company boundaries',async({page})=>{
  const row=await fixture(),doc=await uploadApi(page,row), anonymous=await playwrightRequest.newContext({baseURL:'http://localhost:3007'}), outside=await playwrightRequest.newContext({baseURL:'http://localhost:3007'});
  try{ expect([401,403]).toContain((await anonymous.get(`${base('platform')}/submitted/${row.id}/requirements`)).status()); await login(outside,outsider);
    for(const endpoint of [`${base('partner')}/submitted/${row.id}/requirements`,`${base('partner')}/drafts/${row.id}/documents`,`${base('partner')}/drafts/${row.id}/documents/${doc.id}`]) expect([404,409]).toContain((await outside.get(endpoint)).status());
    expect([404,409]).toContain((await outside.post(`${base('partner')}/submitted/${row.id}/requirements/retry`,{headers:origin,data:{}})).status());
    await login(outside,partner); expect((await outside.post(`${base('platform')}/drafts/${row.id}/documents/${doc.id}/review`,{headers:origin,data:{action:'REJECT_UPLOAD',reason:'Forged Partner document review',reviewVersion:0}})).status()).toBe(403);
    expect((await outside.post(`${base('platform')}/submitted/${row.id}/requirements/waive`,{headers:origin,data:{key:'room-number',reason:'Forged Partner waiver'}})).status()).toBe(403);
    expect((await page.request.post(`${base('platform')}/drafts/${row.id}/documents/${doc.id}/review`,{headers:origin,data:{action:'REJECT_UPLOAD',reason:'Bad',reviewVersion:0}})).status()).toBe(400);
    expect((await page.request.post(`${base('platform')}/drafts/${row.id}/documents/${doc.id}/review`,{headers:origin,data:{action:'REJECT_UPLOAD',reason:'Stale document version must fail',reviewVersion:99}})).status()).toBe(409);
  }finally{await anonymous.dispose();await outside.dispose();}
});
test('keyboard navigation reaches requirements, document upload and versioned review without critical accessibility violations',async({page})=>{
  const row=await fixture(); const dialog=await open(page,row); const add=dialog.getByRole('button',{name:'Required Documents',exact:true}).first(); await add.focus(); await page.keyboard.press('Enter');
  await expect(dialog.locator('#booking-document-upload')).toBeVisible(); await expect(add).toBeFocused(); await page.keyboard.press('Tab');
  const report=await new AxeBuilder({page}).include('[role="dialog"]').disableRules(['color-contrast']).analyze(); expect(report.violations.filter(item=>['critical','serious'].includes(item.impact))).toEqual([]);
});
for(const mode of ['platform','partner']) for(const theme of ['light','dark']) test(`${mode} Arabic RTL ${theme} readiness/documents fit 320px with real translated controls`,async({page},info)=>{
  const row=await fixture(); if(mode==='partner') await login(page.request,partner);
  const locale='ar', translations=readinessDefaults(locale),meta=await data(await page.request.get(`/api/localization/metadata?locale=${locale}`));
  const catalog=await data(await page.request.get(`/api/localization/catalog?locale=${locale}&version=${meta.catalogVersion}`));
  expect(catalog.messages[uiMessageId('Requirement verification pending')]).toBe(translations['Requirement verification pending']);
  await page.context().addCookies([{name:'fp_locale',value:locale,url:'http://localhost:3007'},{name:'fp_dir',value:'rtl',url:'http://localhost:3007'}]);
  await page.addInitScript(theme=>localStorage.setItem('fourth-piramida-theme',theme),theme); await page.setViewportSize({width:320,height:900});
  await page.goto(`${mode==='partner'?'/partner':''}/bookings?bookingId=${row.id}`); const dialog=page.getByRole('dialog'); await expect(dialog).toBeVisible();
  await expect(dialog).toContainText(translations['Requirement verification pending']); await expect(page.locator('html')).toHaveAttribute('dir','rtl');
  await expect(page.locator('html')).toHaveClass(new RegExp(`\\b${theme}\\b`));
  const retry=dialog.getByRole('button',{name:catalog.messages[uiMessageId('Retry verification')]||'Retry verification',exact:true}); await retry.click(); await expect(dialog).toContainText(bookingDetailsDefaults(locale)["Action needed before the tour time slot"]); await expect.poll(async()=>(await data(await page.request.get(`/api/${mode==='partner'?'partner':'platform'}/bookings/submitted/${row.id}/requirements`))).freshness.status).toBe('CURRENT');
  await expect.poll(()=>dialog.evaluate(el=>{const r=el.getBoundingClientRect();return {left:Math.round(r.left),right:Math.round(r.right),viewport:window.innerWidth,overflow:el.scrollWidth>el.clientWidth+1};})).toEqual({left:12,right:308,viewport:320,overflow:false});
  await page.screenshot({path:info.outputPath(`readiness-320-ar-${mode}-${theme}.png`),fullPage:true,animations:'disabled'});
  await dialog.screenshot({path:info.outputPath(`readiness-panel-320-ar-${mode}-${theme}.png`),animations:'disabled'});
  await dialog.getByRole('button',{name:catalog.messages[uiMessageId('Required Documents')]||'Required Documents',exact:true}).first().click();
  await expect(dialog.locator('input[type=file]')).toHaveCount(1);
  await expect(dialog).toContainText(translations['One Booking document covers all applicable travelers.']);
  const bounds=await dialog.locator('#booking-document-upload').evaluate(el=>{const r=el.getBoundingClientRect();return {left:r.left,right:r.right,overflow:el.scrollWidth>el.clientWidth+1};});
  expect(bounds.left).toBeGreaterThanOrEqual(12); expect(bounds.right).toBeLessThanOrEqual(308); expect(bounds.overflow).toBe(false);
  await page.screenshot({path:info.outputPath(`documents-320-ar-${mode}-${theme}.png`),fullPage:true,animations:'disabled'});
  await dialog.locator('#booking-document-upload').scrollIntoViewIfNeeded();
  await dialog.screenshot({path:info.outputPath(`documents-panel-320-ar-${mode}-${theme}.png`),animations:'disabled'});
});
