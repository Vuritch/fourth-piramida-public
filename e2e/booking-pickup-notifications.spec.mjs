import { test, expect } from '@playwright/test';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';
import { createPrismaClient } from '../packages/database/dist/client.js';
import { resetAuthRateLimits } from './test-fixtures.mjs';

const url=process.env.TEST_DATABASE_URL;
if(!url || !/^fp_test_[a-z0-9_]+$/.test(new URL(url).searchParams.get('schema')??'')) throw new Error('Isolated database required.');
const db=createPrismaClient(url), origin={origin:'http://localhost:3007'}, password='Pickup-fixture-secure-password-2026!';
let admin,partner,product,company;
test.beforeAll(async()=>{
  const language=await db.platformLanguage.findFirst({where:{isEnabled:true,isDefault:true}});
  if(!language) await db.platformLanguage.upsert({where:{code:'en'},create:{code:'en',name:'English',nativeName:'English',isEnabled:true,isDefault:true},update:{isEnabled:true,isDefault:true}});
  await db.settlementCurrency.upsert({where:{code:'USD'},create:{code:'USD',displayName:'US dollar',isEnabled:true},update:{isEnabled:true}});
  const require=createRequire(new URL('../apps/api/package.json',import.meta.url));
  const {hashPassword}=await import(pathToFileURL(require.resolve('better-auth/crypto')).href), hash=await hashPassword(password);
  company=await db.partnerCompany.create({data:{legalName:`Pickup browser agency ${randomUUID()}`,status:'ACTIVE'}});
  async function actor(role,partnerCompanyId){
    const user=await db.user.create({data:{name:`Pickup browser ${role}`,email:`${randomUUID()}@example.invalid`,emailVerified:true,preferredLanguageCode:'en',role,partnerCompanyId}});
    await db.account.create({data:{userId:user.id,accountId:user.id,providerId:'credential',password:hash}});return user;
  }
  admin=await actor('PLATFORM_ADMIN',null);partner=await actor('PARTNER_ADMIN',company.id);
  const category=await db.productCategory.create({data:{code:`PICKUP_${randomUUID().replaceAll('-','').toUpperCase()}`,name:'Pickup browser fixture'}});
  product=await db.product.create({data:{code:`PICKUP_${randomUUID().replaceAll('-','').toUpperCase()}`,name:'Pickup browser tour',categoryId:category.id,status:'PUBLISHED',serviceLocation:'Cairo',durationMinutes:120,bookingUnit:'PER_PERSON',guideLanguageMode:'NONE',
    availabilityPolicy:{create:{serviceMode:'DATE_ONLY',timeZone:'Africa/Cairo',localStartTime:'09:00',capacityMode:'UNLIMITED'}}}});
});
test.afterAll(async()=>{await db.$disconnect();});
test.beforeEach(async()=>{await resetAuthRateLimits(db);});
async function booking(){
  const date=new Date(new Date(Date.now()+14*86400000).toISOString().slice(0,10));
  return db.booking.create({data:{productId:product.id,partnerCompanyId:company.id,serviceDate:date,departureLocalTime:'09:00',adultCount:2,businessRulesVersion:2,approvalStatus:'CONFIRMED',officialReference:`FP-PICKUP-${randomUUID().slice(0,8)}`,
    serviceStartsAt:new Date(date.getTime()+6*3600000),serviceEndsAt:new Date(date.getTime()+8*3600000),leadGuestName:'Pickup fixture guest',leadGuestPhone:'+201000000000',pickupHotelName:'Original Hotel',roomNumber:'101',settlementCurrencyCode:'USD',createdByUserId:partner.id,updatedByUserId:partner.id,
    capacityReservation:{create:{productId:product.id,serviceDate:date,capacityMode:'UNLIMITED',units:2,status:'CONFIRMED'}},commercialSnapshot:{create:{baseUsdAmount:'200',addonUsdAmount:'0',discountUsdAmount:'0',finalUsdAmount:'200',settlementAmount:'200',settlementCurrencyCode:'USD',unitsPerUsd:'1',confirmedByUserId:admin.id,details:{requirements:{documents:[],hotelName:true,roomNumber:true}}}}}});
}
async function login(page,user){const res=await page.request.post('/api/auth/sign-in/email',{headers:origin,data:{email:user.email,password}});expect(res.ok(),await res.text()).toBe(true);}

for(const width of [1440,390]) test(`Admin quick pickup edit reaches the Partner's live bell and Booking at ${width}px`,async({page,browser})=>{
  const row=await booking(), errors=[];
  page.on('pageerror',err=>errors.push(err.message));await login(page,admin);await page.goto(`/bookings?bookingId=${row.id}`);
  const detail=page.getByRole('dialog').filter({has:page.getByText('Booking Details',{exact:true})});
  await expect(detail.getByRole('button',{name:'Quick Edit Hotel & Room',exact:true})).toBeVisible();
  const context=await browser.newContext({baseURL:'http://localhost:3007',viewport:{width,height:900}}), partnerPage=await context.newPage();
  partnerPage.on('pageerror',err=>errors.push(err.message));
  try{
    await login(partnerPage,partner);await partnerPage.goto('/partner/bookings');
    // Start with the inbox open: receiving a committed event must refresh it without a page reload.
    await partnerPage.getByRole('button',{name:'Toggle notifications menu',exact:true}).click();
    const panel=partnerPage.getByRole('dialog',{name:'Notifications panel',exact:true}).filter({visible:true});
    await expect(panel).toBeVisible();
    await detail.getByRole('button',{name:'Quick Edit Hotel & Room',exact:true}).click();
    await detail.getByLabel('Hotel name',{exact:true}).fill('New Nile Hotel');await detail.getByLabel('Room number',{exact:true}).fill('202');
    await detail.getByRole('button',{name:'Save Pickup Details',exact:true}).click();
    await expect(page.getByText('Pickup details saved and Partner notified.',{exact:true})).toBeVisible();
    const alert=panel.getByRole('button').filter({has:partnerPage.getByText('Hotel and room updated by admin',{exact:true})}).filter({hasText:row.officialReference});
    await expect(alert).toBeVisible({timeout:15000});
    await expect(alert).toContainText('Hotel: Original Hotel → New Nile Hotel');await expect(alert).toContainText('Room: 101 → 202');
    await alert.click();await expect(partnerPage).toHaveURL(new RegExp(`/partner/bookings\\?bookingId=${row.id}`));
    const partnerDetail=partnerPage.getByRole('dialog').filter({has:partnerPage.getByText('Booking Details',{exact:true})});
    await expect(partnerDetail.getByText('New Nile Hotel',{exact:true})).toBeVisible();await expect(partnerDetail.getByText('202',{exact:true})).toBeVisible();
    const event=await db.bookingAdminCorrectionEvent.findFirstOrThrow({where:{bookingId:row.id}});
    expect(await db.notification.count({where:{sourceEntityId:event.id,recipientUserId:partner.id}})).toBe(1);
    expect(errors).toEqual([]);
  }finally{await context.close();}
});

for(const width of [1440,390]) test(`Admin pickup time and shared instructions reach an open Partner Booking and live alert at ${width}px`,async({page,browser})=>{
  await page.setViewportSize({width,height:1000});
  const row=await booking(), errors=[];
  await db.booking.update({where:{id:row.id},data:{pickupInternalNote:'PRIVATE vehicle Van 3'}});
  page.on('pageerror',err=>errors.push(err.message));await login(page,admin);await page.goto(`/bookings?pickupBookingId=${row.id}`);
  const desk=page.getByRole('dialog',{name:'Pickup arrangement',exact:true});
  await expect(desk.getByRole('textbox',{name:'Pickup time',exact:true})).toBeVisible();
  const context=await browser.newContext({baseURL:'http://localhost:3007',viewport:{width,height:1000}}), partnerPage=await context.newPage();
  partnerPage.on('pageerror',err=>errors.push(err.message));
  try{
    await login(partnerPage,partner);await partnerPage.goto(`/partner/bookings?bookingId=${row.id}`);
    const detail=partnerPage.getByRole('dialog').filter({has:partnerPage.getByText('Booking Details',{exact:true})});
    const pickup=detail.locator('[data-booking-pickup-summary]');
    await expect(pickup.getByText('Not arranged yet',{exact:true})).toBeVisible();
    await detail.getByRole('button',{name:'Quick Edit Hotel & Room',exact:true}).click();await detail.getByLabel('Hotel name',{exact:true}).fill('Unsaved hotel draft');
    await desk.getByRole('textbox',{name:'Pickup time',exact:true}).fill('08:30');await desk.getByLabel('Guest instructions',{exact:true}).fill('Meet in the main lobby at 08:20.\nBring your voucher.');
    await desk.getByRole('button',{name:'Save pickup',exact:true}).click();
    await expect(desk.getByRole('status')).toHaveText('Pickup saved');
    await expect(pickup.locator('[data-pickup-time]')).toHaveText(/^(08:30|8:30 AM)$/,{timeout:15000});
    await expect(pickup.locator('[data-pickup-guest-instructions]')).toContainText('Meet in the main lobby at 08:20.');
    await expect(detail.getByLabel('Hotel name',{exact:true})).toHaveValue('Unsaved hotel draft');
    await expect(detail).not.toContainText('PRIVATE');
    const response=await partnerPage.request.get(`/api/partner/bookings/submitted/${row.id}/pickup-assignment`);expect(response.ok()).toBe(true);
    const publicDetail=await response.json();expect(publicDetail.data.pickupInternalNote).toBeUndefined();expect(publicDetail.data.pickupAssignmentEvents).toBeUndefined();
    const forbidden=await partnerPage.request.put(`/api/platform/bookings/submitted/${row.id}/pickup-assignment`,{headers:origin,data:{expectedVersion:publicDetail.data.version,pickupLocalTime:'07:00',pickupPartnerNote:'Unauthorized replacement',pickupInternalNote:null,reason:'Partner must not assign pickups'}});
    expect(forbidden.status()).toBe(403);expect((await db.booking.findUniqueOrThrow({where:{id:row.id}})).pickupLocalTime).toBe('08:30');
    await detail.getByRole('button',{name:'Cancel',exact:true}).click();
    await pickup.scrollIntoViewIfNeeded();await partnerPage.screenshot({path:`${test.info().outputDir}/partner-pickup-${width}.png`,fullPage:true});
    await detail.getByRole('button',{name:'Close',exact:true}).click();
    await partnerPage.getByRole('button',{name:'Toggle notifications menu',exact:true}).click();
    const panel=partnerPage.getByRole('dialog',{name:'Notifications panel',exact:true}).filter({visible:true});
    const alert=panel.getByRole('button').filter({has:partnerPage.getByText('Pickup arranged by admin',{exact:true})}).filter({hasText:row.officialReference});
    await expect(alert).toBeVisible({timeout:15000});await expect(alert).toContainText('08:30');await expect(alert).toContainText('Meet in the main lobby');await expect(alert).not.toContainText('PRIVATE');
    await alert.click();await expect(detail.locator('[data-pickup-time]')).toHaveText(/^(08:30|8:30 AM)$/);
    const event=await db.bookingPickupAssignmentEvent.findFirstOrThrow({where:{bookingId:row.id}});expect(await db.notification.count({where:{sourceEntityId:event.id,recipientUserId:partner.id}})).toBe(1);
    expect(errors).toEqual([]);
  }finally{await context.close();}
});

test('Quick pickup editing respects the Room field after the user selects it',async({page})=>{
  const row=await booking();await login(page,admin);await page.goto(`/bookings?bookingId=${row.id}`);
  const detail=page.getByRole('dialog').filter({has:page.getByText('Booking Details',{exact:true})});
  await expect(detail.getByRole('button',{name:'Quick Edit Hotel & Room',exact:true})).toBeVisible();
  await page.clock.install();await page.clock.pauseAt(new Date(Date.now()+100));
  await detail.getByRole('button',{name:'Quick Edit Hotel & Room',exact:true}).evaluate(button=>button.click());
  const room=detail.getByLabel('Room number',{exact:true}),hotel=detail.getByLabel('Hotel name',{exact:true});
  await room.focus();await expect(room).toBeFocused();await page.clock.runFor(1000);
  await expect(room).toBeFocused();await room.fill('202');
  await expect(room).toHaveValue('202');await expect(hotel).toHaveValue('Original Hotel');
});

test('Failed pickup refresh keeps the last arrangement visible and offers a working retry',async({page,browser})=>{
  const row=await booking();await login(page,admin);
  async function assign(version,time,note){const response=await page.request.put(`/api/platform/bookings/submitted/${row.id}/pickup-assignment`,{headers:origin,data:{expectedVersion:version,pickupLocalTime:time,pickupPartnerNote:note,pickupInternalNote:'PRIVATE transport note',reason:'Pickup confirmed with hotel reception'}});expect(response.ok(),await response.text()).toBe(true);return (await response.json()).data;}
  const first=await assign(row.version,'08:30','Original lobby instructions');
  const context=await browser.newContext({baseURL:'http://localhost:3007'}),partnerPage=await context.newPage();
  try{
    await login(partnerPage,partner);await partnerPage.goto(`/partner/bookings?bookingId=${row.id}`);
    const detail=partnerPage.getByRole('dialog').filter({has:partnerPage.getByText('Booking Details',{exact:true})}),pickup=detail.locator('[data-booking-pickup-summary]');
    await expect(pickup.getByText('Original lobby instructions',{exact:true})).toBeVisible();
    const route=`**/api/partner/bookings/submitted/${row.id}`;
    await partnerPage.route(route,r=>r.fulfill({status:503,contentType:'application/json',body:JSON.stringify({message:'Temporary pickup outage'})}));
    await assign(first.version,'08:15','Updated entrance instructions');
    const refreshAlert=detail.getByRole('alert').filter({hasText:'The latest booking details could not be refreshed.'});
    await expect(refreshAlert).toBeVisible({timeout:15000});
    await expect(pickup.locator('[data-pickup-time]')).toHaveText(/^(08:30|8:30 AM)$/);await expect(pickup.getByText('Original lobby instructions',{exact:true})).toBeVisible();
    await partnerPage.unroute(route);await refreshAlert.getByRole('button',{name:'Try again',exact:true}).click();
    await expect(pickup.locator('[data-pickup-time]')).toHaveText(/^(08:15|8:15 AM)$/);await expect(pickup.getByText('Updated entrance instructions',{exact:true})).toBeVisible();await expect(refreshAlert).toHaveCount(0);
  }finally{await context.close();}
});
