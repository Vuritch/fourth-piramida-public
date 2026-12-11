import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { createPrismaClient } from '../packages/database/dist/client.js';
import { resetAuthRateLimits } from './test-fixtures.mjs';
const db=createPrismaClient(process.env.TEST_DATABASE_URL),req=createRequire(new URL('../apps/api/package.json',import.meta.url));
const {hashPassword}=await import(pathToFileURL(req.resolve('better-auth/crypto')).href);
const core=await import('../apps/api/dist/modules/wallet/wallet-core.js');
const password='Fictional-financial-hardening-2026!',evidence=process.env.FINANCE_TEST_EVIDENCE;
let owner,arabicOwner,staff,company,fxCompany,reviewBooking,rowBooking,arabicBooking,unpostedBooking;
test.beforeAll(async()=>{
  for(const [code,name,direction] of [['en','English','LTR'],['ar','Arabic','RTL']])await db.platformLanguage.upsert({where:{code},create:{code,name,nativeName:name,direction,isEnabled:true},update:{isEnabled:true}});
  for(const code of ['USD','GBP'])await db.settlementCurrency.upsert({where:{code},create:{code,displayName:code,isEnabled:true},update:{isEnabled:true}});
  await db.commercialFxRate.deleteMany({where:{currencyCode:'GBP'}});
  const hash=await hashPassword(password);
  async function user(role,locale='en',accessRoleId=null){const u=await db.user.create({data:{name:'Fictional financial browser user',email:`${randomUUID()}@example.invalid`,role,emailVerified:true,preferredLanguageCode:locale,accessRoleId}});await db.account.create({data:{userId:u.id,accountId:u.id,providerId:'credential',password:hash}});return u;}
  owner=await user('PLATFORM_ADMIN');arabicOwner=await user('PLATFORM_ADMIN','ar');
  const role=await db.accessRole.create({data:{workspace:'PLATFORM',name:`Finance recorder ${randomUUID()}`,bookingScope:'ALL',permissions:['finance.view','finance.record']}});staff=await user('PLATFORM_STAFF','en',role.id);
  company=await db.partnerCompany.create({data:{legalName:'Financial Hardening Browser Agency',status:'ACTIVE'}});
  fxCompany=await db.partnerCompany.create({data:{legalName:'Financial Hardening Missing FX Agency',status:'ACTIVE'}});
  await db.paymentMethod.upsert({where:{code:'HARDENING_BROWSER'},create:{code:'HARDENING_BROWSER',name:'Fictional cash',isActive:true,forCustomerCollection:true},update:{}});
  async function booking(collected='30.00'){const b=await db.booking.create({data:{partnerCompanyId:company.id,approvalStatus:'CONFIRMED',completionStatus:'COMPLETED',businessRulesVersion:2,adultCount:1,leadGuestName:'Fictional review guest',serviceDate:new Date('2026-01-01'),serviceStartsAt:new Date('2026-01-01T10:00:00Z'),serviceEndsAt:new Date('2026-01-01T12:00:00Z'),customerCurrencyCode:'USD',settlementCurrencyCode:'USD',customerSellingAmount:'150.00',expectedFpCollectionAmount:'150.00',customerCollectionMode:'FOURTH_PIRAMIDA',createdByUserId:owner.id,updatedByUserId:owner.id}});await db.bookingCommercialSnapshot.create({data:{bookingId:b.id,baseUsdAmount:'100.00',addonUsdAmount:'0.00',discountUsdAmount:'0.00',finalUsdAmount:'100.00',settlementAmount:'100.00',settlementCurrencyCode:'USD',unitsPerUsd:'1.00000000',details:{test:true},confirmedByUserId:owner.id}});await db.bookingCustomerCollection.create({data:{bookingId:b.id,collector:'FOURTH_PIRAMIDA',kind:'PAYMENT',signedAmount:collected,currencyCode:'USD',methodCode:'HARDENING_BROWSER',occurredAt:new Date(),recordedByUserId:owner.id}});await db.bookingFinancialReview.create({data:{bookingId:b.id,reasonCodes:[collected==='30.00'?'CUSTOMER_OUTSTANDING':'CUSTOMER_OVER_COLLECTION','EXPECTED_FP_COLLECTION_MISMATCH']}});return b;}
  reviewBooking=await booking();rowBooking=await booking('160.00');arabicBooking=await booking('160.00');
  unpostedBooking=await db.booking.create({data:{partnerCompanyId:company.id,approvalStatus:'CONFIRMED',completionStatus:'COMPLETED',leadGuestName:'Fictional missing snapshot',createdByUserId:owner.id,updatedByUserId:owner.id}});
  for(const [p,currency,amount] of [[fxCompany,'GBP','25.00'],[company,'USD','-100.00']])await db.ledgerEntry.create({data:{partnerCompanyId:p.id,currencyCode:currency,signedAmount:amount,type:'MANUAL_ADJUSTMENT',origin:'PLATFORM_ADMIN',createdByUserId:owner.id,sourceEntityType:'BROWSER_HARDENING',sourceEntityId:randomUUID(),idempotencyKey:randomUUID(),postedAt:new Date()}});
  await core.walletTransaction(fxCompany.id,tx=>core.operation(tx,{partnerId:fxCompany.id,action:'BROWSER_HARDENING_CREDIT',requestId:randomUUID(),fields:[],actorId:owner.id,sourceType:'BROWSER_FIXTURE',sourceId:randomUUID(),reason:'Fictional independently funded USD wallet'},[{account:'WALLET',currency:'USD',amount:20000n},{account:'OFFLINE_CLEARING',currency:'USD',amount:-20000n}]));
});
test.afterEach(async()=>resetAuthRateLimits(db));
test.afterAll(async()=>{await db.$disconnect();await (await import("../apps/api/dist/database.js")).database.$disconnect();});
async function login(page,u){await page.goto('/login');await page.getByLabel('Email address',{exact:false}).fill(u.email);await page.getByLabel('Password',{exact:true}).fill(password);await page.getByRole('button',{name:'Sign in to Workspace',exact:true}).click();await expect(page).not.toHaveURL(/\/login$/);}

test('a legacy shortfall in the review queue posts the 70 USD difference once without manual approval',async({page})=>{
  await login(page,owner);await page.goto(`/finance?tab=reviews&bookingId=${reviewBooking.id}`);
  await page.getByRole('link',{name:'Review booking finances',exact:true}).click();
  const dialog=page.getByRole('dialog');await expect(dialog).toBeVisible();
  expect((await db.booking.findUniqueOrThrow({where:{id:reviewBooking.id}})).financialPostedAt).toBe(null);
  const axe=await new AxeBuilder({page}).include('[role="dialog"]').analyze();expect(axe.violations.filter(v=>['critical','serious'].includes(v.impact))).toEqual([]);
  await dialog.getByRole('button',{name:'Review and post finances',exact:true}).focus();await page.keyboard.press('Enter');await expect(dialog).toHaveCount(0);
  await expect.poll(async()=>(await db.booking.findUniqueOrThrow({where:{id:reviewBooking.id}})).financialPostedAt!==null).toBe(true);
  expect((await db.ledgerEntry.aggregate({where:{bookingId:reviewBooking.id},_sum:{signedAmount:true}}))._sum.signedAmount.toFixed(2)).toBe('70.00');
  expect(await db.ledgerEntry.count({where:{bookingId:reviewBooking.id,type:'BOOKING_B2B_CHARGE'}})).toBe(1);
  await page.screenshot({path:evidence+'/hardening-review-posted.png',fullPage:true});
});
async function expectOvercollectionPosted(bookingId) {
  await expect.poll(async () => (await db.booking.findUniqueOrThrow({ where: { id: bookingId } })).financialPostedAt).not.toBeNull();
  const entries = await db.ledgerEntry.findMany({ where: { bookingId } });
  expect(entries).toHaveLength(4);
  expect(Object.fromEntries(entries.map(entry => [entry.type, entry.signedAmount.toFixed(2)]))).toEqual({
    BOOKING_B2B_CHARGE: '100.00',
    FP_COLLECTION_APPLIED_TO_B2B: '-100.00',
    PARTNER_CREDIT: '-60.00',
    FINANCE_TO_WALLET: '60.00',
  });
  expect(await db.bookingFinancialReview.count({ where: { bookingId, status: 'PENDING' } })).toBe(0);
}
test('booking row posts overcollection as Partner earnings without separate approval',async({page})=>{
  await login(page,owner);await page.goto('/bookings');
  const row=page.locator(`[data-booking-id="${rowBooking.id}"]`).filter({visible:true});
  await row.getByRole('button',{name:'More booking actions',exact:true}).click();
  expect(await db.ledgerEntry.count({where:{bookingId:rowBooking.id}})).toBe(0);
  await page.getByRole('menuitem',{name:'Review and post finances',exact:true}).click();
  await expectOvercollectionPosted(rowBooking.id);
  await expect(page.getByRole('button',{name:'Approve and post finances',exact:true})).toHaveCount(0);
});
test('missing FX preserves native debt and Wallet while clearly withholding the USD estimate',async({page})=>{
  await login(page,owner);await page.goto(`/finance?partnerId=${fxCompany.id}`);
  const main=page.getByRole('main');await expect(main.getByText('Outstanding Finance for selected period',{exact:true})).toBeVisible();
  await expect(main.getByText(/^USD estimate unavailable\. Native balances remain valid/).filter({visible:true}).first()).toBeVisible();
  await expect(main.getByText('GBP',{exact:true}).filter({visible:true}).first()).toBeVisible();
  await main.getByText('Rules & Details',{exact:true}).click();
  await expect(main.getByText('This is net unpaid debt, not gross sales or wallet balance.',{exact:true})).toBeVisible();
  const state=(await (await page.request.get(`/api/platform/finance/partners/${fxCompany.id}/monthly-summary`)).json()).data;
  expect(state.walletUsd).toBe('200.00');expect(state.selected.amountUsd).toBe(null);
  await page.screenshot({path:evidence+'/hardening-missing-fx.png',fullPage:true});
});
test('Finance-only staff cannot sweep Wallet funds and eligible-credit exclusions are visible',async({page})=>{
  await login(page,staff);await page.goto('/finance');
  await expect(page.getByRole('button',{name:'Sweep Credits to Wallets',exact:true})).toHaveCount(0);
  const blocked=await page.request.post(`/api/platform/finance/partners/${company.id}/sweep-credits`,{data:{requestId:randomUUID()}});expect(blocked.status()).toBe(403);
  await page.context().clearCookies();await login(page,owner);await page.goto('/finance');
  const walletBefore = (await core.balance(db,company.id)).total;
  await page.getByRole('button',{name:'Sweep Credits to Wallets',exact:true}).click();
  await expect(page.getByText('Some credits were not eligible to transfer. Reserved, disputed, unverified or restricted funds remain unchanged.',{exact:true})).toBeVisible();
  expect((await core.balance(db,company.id)).total).toBe(walletBefore);
});
test('an empty filtered review queue still reports unposted completed bookings',async({page})=>{
  await login(page,owner);await page.goto(`/finance?tab=reviews&bookingId=${unpostedBooking.id}`);
  await expect(page.getByText(/^Completed bookings awaiting financial posting:/)).toBeVisible();
  await expect(page.getByText(/^Missing commercial snapshot:/)).toBeVisible();
  await expect(page.getByText('All platform completed bookings are audited and verified. No collection variances flagged.',{exact:true})).toHaveCount(0);
});
test('a failed review read shows unavailable rather than an empty success state and can retry',async({page})=>{
  await login(page,owner);
  await page.route('**/api/platform/bookings/financial-reviews?*',r=>r.fulfill({status:503,contentType:'application/json',body:JSON.stringify({message:'Fictional review service unavailable'})}));
  await page.goto('/finance?tab=reviews');await expect(page.getByText('Financial reviews unavailable',{exact:true})).toBeVisible();
  await expect(page.getByText('No Financial Reviews Pending',{exact:true})).toHaveCount(0);
  await page.unroute('**/api/platform/bookings/financial-reviews?*');await page.getByRole('button',{name:'Retry',exact:true}).click();
  await expect(page.getByText(/^Completed bookings awaiting financial posting:/)).toBeVisible();
});
test('Arabic mobile financial review is keyboard accessible and posts excess as Partner earnings',async({page})=>{
  await page.setViewportSize({width:360,height:800});await page.addInitScript(()=>localStorage.setItem('fourth-piramida-theme','dark'));await login(page,arabicOwner);
  await page.goto(`/bookings?financialReviewBookingId=${arabicBooking.id}`);await expect(page.locator('html')).toHaveAttribute('dir','rtl');await expect(page.locator('html')).toHaveClass(/dark/);
  const dialog=page.getByRole('dialog');
  const post=dialog.getByRole('button',{name:'مراجعة وترحيل الحسابات',exact:true});
  await expect(post).toBeVisible();
  await expect(dialog.getByRole('button',{name:'الموافقة وترحيل الحسابات',exact:true})).toHaveCount(0);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(361);
  await dialog.getByRole('button').last().focus();await page.keyboard.press('Tab');
  expect(await dialog.evaluate(el=>el.contains(document.activeElement))).toBe(true);
  await page.screenshot({path:evidence+'/hardening-arabic-mobile-dark.png',fullPage:false});
  expect((await db.booking.findUniqueOrThrow({where:{id:arabicBooking.id}})).financialPostedAt).toBe(null);
  await post.focus();
  await page.keyboard.press('Enter');
  await expectOvercollectionPosted(arabicBooking.id);
});
test('statement preparation explains its inclusive UTC end date',async({page})=>{
  await login(page,owner);await page.goto(`/statements?partnerId=${fxCompany.id}`);
  await page.getByRole('main').getByRole('button',{name:'Prepare Statement',exact:true}).click();
  await expect(page.getByRole('dialog').getByText(/actual posting dates in UTC.*end date is inclusive/)).toBeVisible();
});
