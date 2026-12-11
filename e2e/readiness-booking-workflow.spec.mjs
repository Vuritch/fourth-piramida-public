import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { createPrismaClient } from '../packages/database/dist/client.js';
import { resetAuthRateLimits } from './test-fixtures.mjs';
const db=createPrismaClient(process.env.TEST_DATABASE_URL), requireApi=createRequire(new URL('../apps/api/package.json',import.meta.url));
const {hashPassword}=await import(pathToFileURL(requireApi.resolve('better-auth/crypto')).href);
const tag=`D4UI_${randomUUID().replaceAll('-','').toUpperCase()}`, password='delivery-four-browser-password', origin={origin:'http://localhost:3007'};
let company,admin,partner,category,product;
const data=async response=>{expect(response.ok(),await response.text()).toBe(true);return (await response.json()).data;};
async function signIn(request,user){return data(await request.post('/api/auth/sign-in/email',{headers:origin,data:{email:user.email,password}}));}
async function actor(role,partnerCompanyId,label){const hash=await hashPassword(password),user=await db.user.create({data:{name:label,email:`${tag}-${label}-${randomUUID()}@example.invalid`.toLowerCase(),role,partnerCompanyId,emailVerified:true,preferredLanguageCode:'en'}});await db.account.create({data:{accountId:user.id,userId:user.id,providerId:'credential',password:hash}});return user;}
test.beforeAll(async()=>{
  company=await db.partnerCompany.create({data:{legalName:tag,status:'ACTIVE'}});
  category=await db.productCategory.create({data:{code:tag,name:tag}});product=await db.product.create({data:{code:tag,name:'Delivery 4 readiness tour',categoryId:category.id,bookingUnit:'PER_PERSON',serviceLocation:'Cairo',durationMinutes:120,status:'PUBLISHED'}});
  admin=await actor('PLATFORM_ADMIN',null,'Reviewer');partner=await actor('PARTNER_ADMIN',company.id,'Partner');

});
test.beforeEach(async({page})=>{await resetAuthRateLimits(db);await signIn(page.request,admin);});
test.afterAll(async()=>{await db.$disconnect();});
async function fixture({completed=false,room=null,hotel=null,policy=true}={}){
  const start=new Date(Date.now()+(completed?-3*3600000:2*86400000)),end=new Date(start.getTime()+7200000);
  return db.booking.create({data:{officialReference:`FP-D4-${randomUUID().slice(0,8).toUpperCase()}`,partnerCompanyId:company.id,productId:product.id,approvalStatus:'CONFIRMED',businessRulesVersion:2,completionStatus:completed?'COMPLETED':'NOT_READY',adultCount:1,settlementCurrencyCode:'USD',customerCurrencyCode:'USD',serviceDate:start,serviceStartsAt:start,serviceEndsAt:end,pickupHotelName:hotel,roomNumber:room,leadGuestName:'D4 guest',leadGuestPhone:'+201000000000',createdByUserId:partner.id,updatedByUserId:partner.id,commercialSnapshot:{create:{baseUsdAmount:'100',addonUsdAmount:'0',discountUsdAmount:'0',finalUsdAmount:'100',settlementAmount:'100',settlementCurrencyCode:'USD',unitsPerUsd:'1',confirmedByUserId:admin.id,details:policy?{requirements:{documents:[],hotelName:true,roomNumber:true},serviceTiming:{timeZone:'Africa/Cairo',serviceStartsAt:start.toISOString(),serviceEndsAt:end.toISOString()}}:{}}}}});
}
test('the retired readiness URL opens bookings and each booking retains authoritative requirement warnings',async({page})=>{
  const missing=await fixture(),ready=await fixture({room:'101',hotel:'Hotel'}),completed=await fixture({completed:true}),legacy=await fixture({policy:false});
  for(const row of [missing,ready,completed,legacy]) await data(await page.request.post(`/api/platform/bookings/submitted/${row.id}/requirements/retry`,{headers:origin,data:{}}));
  await page.goto('/readiness');await expect(page).toHaveURL(/\/bookings$/);
  for(const [row,label]of [[missing,"Action needed before the tour time slot"],[ready,"Ready for the tour time slot"],[completed,'Completed · details still missing'],[legacy,"Action needed before the tour time slot"]]){
    await page.goto('/bookings?bookingId='+row.id);const panel=page.getByRole('dialog').getByTestId('booking-requirements');
    await expect(panel.getByText(label,{exact:true})).toBeVisible();
    if(row===legacy)await expect(panel.getByText('Historical requirement state is unverified',{exact:true})).toBeVisible();
  }
});
for(const malformed of [false,true]) test(`booking requirements ${malformed?'malformed success':'503 outage'} stays visible and recovers`,async({page})=>{
  const row=await fixture(),endpoint='/api/platform/bookings/submitted/'+row.id+'/requirements';
  await page.route('**'+endpoint,route=>route.fulfill({status:malformed?200:503,contentType:'application/json',body:malformed?'{"data":{}}':'{"message":"Readiness outage"}'}));
  await page.goto('/bookings?bookingId='+row.id);const dialog=page.getByRole('dialog');
  await expect(dialog.getByRole('alert')).toBeVisible();
  await expect(dialog.getByRole('button',{name:'Reload requirement details',exact:true})).toBeVisible();
  await expect(dialog.getByText("Ready for the tour time slot",{exact:true})).toHaveCount(0);
  await page.unroute('**'+endpoint);await dialog.getByRole('button',{name:'Reload requirement details',exact:true}).click();
  await expect(dialog.getByTestId('booking-requirements').getByText("Action needed before the tour time slot",{exact:true})).toBeVisible();
});
