import {test,expect} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {createPrismaClient} from '../packages/database/dist/client.js';
import {resetAuthRateLimits} from './test-fixtures.mjs';
if(!/^fp_test_[a-z0-9_]+$/.test(new URL(process.env.TEST_DATABASE_URL).searchParams.get('schema')??''))throw Error('An isolated test schema is required.');
const db=createPrismaClient(process.env.TEST_DATABASE_URL),apiRequire=createRequire(new URL('../apps/api/package.json',import.meta.url));
const {hashPassword}=await import(pathToFileURL(apiRequire.resolve('better-auth/crypto')).href);
const tag=randomUUID().replaceAll('-','').toUpperCase(),password='cancellation-browser-regression-2026',origin={origin:'http://localhost:3007'};
let company,admin,partner,product;
const data=async response=>{expect(response.ok(),await response.text()).toBe(true);return(await response.json()).data;};
async function login(page,user){await data(await page.request.post('/api/auth/sign-in/email',{headers:origin,data:{email:user.email,password}}));}
test.beforeAll(async()=>{
 company=await db.partnerCompany.create({data:{legalName:`Cancellation regression ${tag}`,status:'ACTIVE'}});
 const user=async role=>{const row=await db.user.create({data:{name:`Cancellation ${role}`,email:`cancellation-${role}-${tag}@example.invalid`.toLowerCase(),role,emailVerified:true,preferredLanguageCode:'en',...(role==='PARTNER_ADMIN'?{partnerCompanyId:company.id}:{})}});await db.account.create({data:{userId:row.id,accountId:row.id,providerId:'credential',password:await hashPassword(password)}});return row;};
 admin=await user('PLATFORM_ADMIN');partner=await user('PARTNER_ADMIN');
 const category=await db.productCategory.create({data:{code:`CAN_${tag}`,name:'Cancellation regression'}});
 product=await db.product.create({data:{categoryId:category.id,code:`CAN_${tag}`,name:'Cancellation regression tour',status:'PUBLISHED',serviceLocation:'Cairo',durationMinutes:120,bookingUnit:'PER_PERSON',guideLanguageMode:'NONE',
   availabilityPolicy:{create:{serviceMode:'DATE_ONLY',timeZone:'UTC',localStartTime:'09:00',capacityMode:'UNLIMITED'}},operatingSeasons:{create:{startDate:new Date('2020-01-01'),weekdays:[0,1,2,3,4,5,6]}}}});
});
test.beforeEach(async()=>{await resetAuthRateLimits(db);});
test.afterAll(async()=>{await db.$disconnect();});
async function confirmed(count=2,free=false){
 const start=new Date(Date.now()+(free?120:6)*3600000),date=new Date(start.toISOString().slice(0,10)),amount=(count*100).toFixed(2);
 return db.booking.create({data:{partnerCompanyId:company.id,productId:product.id,approvalStatus:'CONFIRMED',businessRulesVersion:2,officialReference:`FP-CAN-${randomUUID().slice(0,10)}`,
  adultCount:count,serviceDate:date,serviceStartsAt:start,serviceEndsAt:new Date(start.getTime()+7200000),leadGuestName:'Cancellation regression guests',leadGuestPhone:'+48123456789',pickupHotelName:'Regression hotel',roomNumber:'101',
  settlementCurrencyCode:'USD',customerCurrencyCode:'USD',createdByUserId:partner.id,updatedByUserId:admin.id,capacityReservation:{create:{productId:product.id,serviceDate:date,capacityMode:'UNLIMITED',units:count,status:'CONFIRMED'}},
  commercialSnapshot:{create:{baseUsdAmount:amount,addonUsdAmount:'0',discountUsdAmount:'0',finalUsdAmount:amount,settlementAmount:amount,settlementCurrencyCode:'USD',unitsPerUsd:'1',confirmedByUserId:admin.id,
   details:{travelerCounts:{adultCount:count,childCount:0,infantCount:0},requirements:{hotelName:true,roomNumber:true,documents:[]},exceptionPolicy:{serviceStartsAt:start.toISOString(),rules:[{kind:'CANCELLATION',minimumHoursBeforeService:0,chargeKind:'PERCENTAGE',chargeValue:'25.00'}]},lines:[{kind:'BASE',code:'ADULT',quantity:count,amountUsd:'100.00',totalUsd:amount}]}}}}});
}
async function selectFee(page,label){await page.getByRole('combobox',{name:'Cancellation fee',exact:true}).click();await page.getByRole('option',{name:label,exact:true}).click();}
test('Admin sees the exact fee; pending save blocks dismissal; refresh retry never posts a second change',async({page},info)=>{
 const row=await confirmed();await login(page,admin);
 const cancelled=await data(await page.request.post(`/api/platform/bookings/submitted/${row.id}/cancellation-request`,{headers:origin,data:{expectedVersion:row.version,note:'Cancel the two accepted adult guests.',fee:{mode:'POLICY'}}}));
 expect(cancelled.finalAmount).toBe('50');
 await page.goto(`/bookings?bookingId=${row.id}&action=cancellation`);
 const dialog=page.getByRole('dialog').last();await selectFee(page,'Percentage of tour price (%)');
 await dialog.getByRole('textbox',{name:'Fee value',exact:true}).fill('50');
 await expect(dialog.getByText('Total canceled tour value',{exact:true}).locator('..')).toContainText('200.00 USD');
 await expect(dialog.getByText('Calculated cancellation fee',{exact:true}).locator('..')).toContainText('100.00 USD');
 let release,started=false,refreshFails=true,writes=0;const held=new Promise(resolve=>{release=resolve;});
 await page.route(`**/api/platform/bookings/submitted/${row.id}/cancellation-revisions`,async route=>{if(route.request().method()!=='POST')return route.continue();writes++;started=true;await held;await route.continue();});
 await page.route(`**/api/platform/bookings/submitted/${row.id}`,async route=>{if(started&&refreshFails&&route.request().method()==='GET')return route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({message:'Temporary details reload failure.'})});await route.continue();});
 try{
  await dialog.getByRole('textbox',{name:'Reason',exact:true}).fill('Review and revise the cancellation to half the accepted tour value.');
  await dialog.getByRole('button',{name:'Save cancellation fee and reason',exact:true}).click();await page.getByRole('alertdialog').getByRole('button',{name:'Continue',exact:true}).click();
  await expect.poll(()=>started).toBe(true);await expect(dialog.getByRole('button',{name:'Close',exact:true})).toBeDisabled();await page.keyboard.press('Escape');await expect(dialog).toBeVisible();
  release();await expect(dialog.getByText('Cancellation change saved.',{exact:true})).toBeVisible();await expect(dialog).toContainText('refresh');
  await expect.poll(()=>db.bookingCancellationRevision.count({where:{bookingId:row.id,action:'FEE_EDIT'}})).toBe(1);
  refreshFails=false;await dialog.getByRole('button',{name:'Retry refresh',exact:true}).click();
  await expect(dialog.getByRole('button',{name:'Retry refresh',exact:true})).toHaveCount(0);expect(writes).toBe(1);
  const saved=await db.bookingExceptionCase.findUniqueOrThrow({where:{id:cancelled.id}});expect(saved.finalAmount.toFixed(2)).toBe('100.00');
  await page.screenshot({path:info.outputPath('admin-reviewed-fee.png')});
 }finally{release();}
});
test('Admin reviews one affected guest, blocks malformed fees, and approves the exact amount',async({page})=>{
 const row=await confirmed();await login(page,partner);
 const pending=await data(await page.request.post(`/api/partner/bookings/submitted/${row.id}/cancellation-request`,{headers:origin,data:{expectedVersion:row.version,note:'One adult guest can no longer attend.',selection:{travelerOrdinals:[0],expectedVersion:row.version}}}));
 await login(page,admin);await page.goto(`/bookings?bookingId=${row.id}&action=cancellation`);const dialog=page.getByRole('dialog').last();
 await selectFee(page,'Fixed fee per traveler');const field=dialog.getByRole('textbox',{name:'Fee value',exact:true});await field.fill('12abc');
 await expect(dialog.getByRole('button',{name:'Approve cancellation',exact:true})).toBeDisabled();await expect(dialog).toContainText('Enter a fee of 0 or more with no more than 2 decimal places.');
 await field.fill('10');await expect(dialog.getByText('Calculated cancellation fee',{exact:true}).locator('..')).toContainText('10.00 USD');
 await expect(dialog.getByText('Total canceled tour value',{exact:true}).locator('..')).toContainText('100.00 USD');
 await dialog.getByRole('textbox',{name:'Decision reason / notes',exact:true}).fill('Approve the reviewed fee for the selected adult only.');
 await dialog.getByRole('button',{name:'Approve cancellation',exact:true}).click();await page.getByRole('alertdialog').getByRole('button',{name:'Continue',exact:true}).click();
 await expect.poll(async()=>(await db.bookingExceptionCase.findUniqueOrThrow({where:{id:pending.id}})).finalAmount?.toFixed(2)).toBe('10.00');
 expect((await db.booking.findUniqueOrThrow({where:{id:row.id}})).adultCount).toBe(1);
});
test('Partner can cancel all 101 guests using the reviewed large selection',async({page},info)=>{
 const row=await confirmed(101,true);await login(page,partner);await page.goto(`/partner/bookings?bookingId=${row.id}&action=cancellation`);
 const dialog=page.getByRole('dialog').last(),button=dialog.getByRole('button',{name:'Confirm free cancellation',exact:true});await expect(button).toBeEnabled();
 await button.click();await page.getByRole('alertdialog').getByRole('button',{name:'Continue',exact:true}).click();
 await expect.poll(async()=>(await db.booking.findUniqueOrThrow({where:{id:row.id}})).exceptionStatus).toBe('CANCELLED');
 const cancellation=await db.bookingExceptionCase.findFirstOrThrow({where:{bookingId:row.id}});expect(cancellation.affectedAdultCount).toBe(101);expect(cancellation.finalAmount.toFixed(2)).toBe('0.00');
 expect((await db.capacityReservation.findUniqueOrThrow({where:{bookingId:row.id}})).status).toBe('RELEASED');await page.screenshot({path:info.outputPath('partner-101-guests.png')});
});
