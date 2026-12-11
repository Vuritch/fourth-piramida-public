import {test,expect} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {randomUUID} from 'node:crypto';
import {createPrismaClient} from '../packages/database/dist/client.js';
import {createWorkspaceRegressionFixture} from './workspace-regression-fixtures.ts';
import {resetAuthRateLimits} from './test-fixtures.mjs';
const db=createPrismaClient(process.env.TEST_DATABASE_URL),requireApi=createRequire(new URL('../apps/api/package.json',import.meta.url));
const {hashPassword}=await import(pathToFileURL(requireApi.resolve('better-auth/crypto')).href);
let world;
test.beforeAll(async()=>{world=await createWorkspaceRegressionFixture(db,hashPassword);await db.notification.create({data:{recipientUserId:world.partner.id,category:"BOOKING",title:"Contrast and recovery fixture",body:"Booking updated",deepLink:`/partner/bookings?bookingId=${world.owned.id}`,sourceEntityType:"WORKSPACE_REGRESSION",sourceEntityId:randomUUID(),bookingId:world.owned.id}});});
test.beforeEach(async()=>{await resetAuthRateLimits(db);});
test.afterAll(async()=>{await db.$disconnect();});
async function login(page,user){const r=await page.request.post('/api/auth/sign-in/email',{headers:{origin:'http://localhost:3007'},data:{email:user.email,password:world.password}});expect(r.status(),await r.text()).toBe(200);}
async function range(page){for(const field of await page.locator('input[placeholder="DD-MM-YYYY"]').all()){await field.fill('10-06-2035');await field.press('Tab');}await page.getByRole('button',{name:'Apply Filter',exact:true}).click();await expect(page.getByText('All bookings',{exact:true})).toBeVisible();}
test('report labels, cancellation and export permission agree for Partner staff and owner',async({page})=>{
 await login(page,world.reportStaff);await page.goto('/partner/reports');await range(page);
 await expect(page.getByText('All bookings',{exact:true}).locator('..').locator('h3')).toHaveText('8');
 await expect(page.getByRole('link',{name:'Export CSV',exact:true})).toHaveCount(0);
 await expect(page.getByText('Cancelled',{exact:true})).toBeVisible();
 expect((await page.request.get(`/api/partner/reports/summary?from=${world.date}&to=${world.date}&format=csv`)).status()).toBe(403);
 await login(page,world.partner);await page.goto('/partner/reports');await range(page);
 const exportLink=page.getByRole('link',{name:'Export CSV',exact:true});await expect(exportLink).toBeVisible();const csv=await page.request.get(await exportLink.getAttribute('href'));expect(csv.status()).toBe(200);expect(await csv.text()).toContain('"exception_status","readiness_status","cancellation_status"');
});
for(const initialStatus of ['SUBMITTED','UNDER_REVIEW'])test(`minimal approver can confirm ${initialStatus} directly without review-start or document powers`,async({page})=>{
 const start=new Date('2035-06-10T09:00:00Z');
 const row=await db.booking.create({data:{partnerCompanyId:world.company.id,productId:world.product.id,officialReference:'FP-APR-'+randomUUID().slice(0,8),approvalStatus:initialStatus,businessRulesVersion:2,adultCount:1,serviceDate:new Date(world.date),serviceStartsAt:start,serviceEndsAt:new Date(start.getTime()+7200000),leadGuestName:'Approval role regression',leadGuestPhone:'+48123456789',pickupHotelName:'Hotel',roomNumber:'101',settlementCurrencyCode:'USD',createdByUserId:world.partner.id,updatedByUserId:world.partner.id,capacityReservation:{create:{productId:world.product.id,serviceDate:new Date(world.date),capacityMode:'UNLIMITED',units:1,status:'HELD'}}}});
 await login(page,world.approver);await page.goto(`/approvals?bookingId=${row.id}`);
 await expect(page.getByRole('button',{name:'Confirm & lock booking',exact:true})).toBeEnabled();
 await expect(page.getByRole('button',{name:'Start review',exact:true})).toHaveCount(0);
 await expect(page.getByRole('button',{name:'Start amendment review',exact:true})).toHaveCount(0);
 expect((await db.booking.findUniqueOrThrow({where:{id:row.id}})).approvalStatus).toBe(initialStatus);
 const context=await page.request.get(`/api/platform/bookings/drafts/${row.id}/document-context`);expect(context.status()).toBe(200);
 expect((await page.request.post(`/api/platform/bookings/drafts/${row.id}/documents`,{headers:{origin:'http://localhost:3007'},data:{}})).status()).toBe(403);
 expect((await page.request.post(`/api/platform/bookings/drafts/${row.id}/documents/${randomUUID()}/review`,{headers:{origin:'http://localhost:3007'},data:{}})).status()).toBe(403);
 await page.getByRole('button',{name:'Confirm & lock booking',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:'Confirm & lock booking',exact:true}).click();
 await expect.poll(async()=>(await db.booking.findUniqueOrThrow({where:{id:row.id}})).approvalStatus).toBe('CONFIRMED');
 expect(await db.bookingLifecycleEvent.count({where:{bookingId:row.id,toStatus:'UNDER_REVIEW'}})).toBe(0);
 await page.goto(`/approvals?bookingId=${row.id}`);await expect(page.locator('input[type=file]')).toHaveCount(0);await expect(page.getByLabel('Document review reason',{exact:true})).toHaveCount(0);
});
test('malformed report is contained and retries without losing its date controls',async({page})=>{
 await login(page,world.reportStaff);let broken=true;await page.route('**/api/partner/reports/summary?*',r=>broken?r.fulfill({status:200,contentType:'application/json',body:'{"data":{}}'}):r.continue());await page.goto('/partner/reports');
 await expect(page.getByRole('main').getByRole('alert')).toContainText('unexpected reporting data');await expect(page.locator('input[placeholder="DD-MM-YYYY"]')).toHaveCount(2);
 broken=false;await page.getByRole('button',{name:'Retry report',exact:true}).click();await expect(page.getByRole('main').getByRole('alert')).toHaveCount(0);await expect(page.getByText('All bookings',{exact:true})).toBeVisible();
});
for(const malformed of [false,true])test(`notification ${malformed?'malformed response':'outage'} recovers and clears only the feed error`,async({page})=>{
 // Keep the manual recovery check independent of live-stream recovery racing the retry click.
 await page.route('**/api/notifications/stream*',r=>r.fulfill({status:503,contentType:'application/json',body:'{"message":"Test stream unavailable"}'}));
 await login(page,world.partner);const notice=await db.notification.create({data:{recipientUserId:world.partner.id,category:'BOOKING',title:'Recovery regression '+randomUUID(),body:'Open the booking',deepLink:`/partner/bookings?bookingId=${world.owned.id}`,sourceEntityType:'WORKSPACE_REGRESSION',sourceEntityId:randomUUID(),bookingId:world.owned.id}});
 let broken=true;await page.route('**/api/notifications?*',r=>broken?r.fulfill({status:malformed?200:503,contentType:'application/json',body:malformed?'{"data":{}}':'{"message":"Temporary notification outage"}'}):r.continue());await page.goto('/partner/notifications');await expect(page.getByRole('main').getByRole('alert').first()).toBeVisible();
 broken=false;if(malformed)await page.getByRole('button',{name:'Retry notifications',exact:true}).click();else await page.getByRole('button',{name:'Bookings',exact:true}).click();await expect(page.locator(`[data-notification-id="${notice.id}"]`)).toBeVisible();await expect(page.getByRole('main').getByRole('alert')).toHaveCount(0);
});
for(const theme of ['light','dark'])test(`notification timestamps meet contrast in ${theme} theme`,async({page})=>{
 await login(page,world.partner);await page.addInitScript(theme=>localStorage.setItem('fourth-piramida-theme',theme),theme);await page.goto('/partner/notifications');await expect(page.locator('[data-notification-id]').first()).toBeVisible();
 const report=await new AxeBuilder({page}).include('main').withRules(['color-contrast']).analyze();expect(report.violations).toEqual([]);
});
