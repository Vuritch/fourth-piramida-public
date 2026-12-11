import {test,expect} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {createPrismaClient} from '../packages/database/dist/client.js';
import {resetAuthRateLimits} from './test-fixtures.mjs';
const db=createPrismaClient(process.env.TEST_DATABASE_URL),req=createRequire(new URL('../apps/api/package.json',import.meta.url));
const {hashPassword}=await import(pathToFileURL(req.resolve('better-auth/crypto')).href);
const tag=('PA_'+randomUUID().slice(0,8)).toUpperCase(),password='Partner-audit-test-password-2026!',origin={origin:'http://localhost:3007'};
let owner,staff,company,product;
test.beforeAll(async()=>{
 company=await db.partnerCompany.create({data:{legalName:'Partner audit '+tag,status:'ACTIVE'}});
 const role=await db.accessRole.create({data:{workspace:'PARTNER',partnerCompanyId:company.id,name:'Audit tour viewer',permissions:['overview.view','tours.view']}});
 const hash=await hashPassword(password);
 for(const [kind,roleName,roleId]of [['owner','PARTNER_ADMIN',null],['staff','PARTNER_STAFF',role.id]]){
  const user=await db.user.create({data:{name:kind+' '+tag,email:kind+'-'+tag.toLowerCase()+'@example.invalid',role:roleName,partnerCompanyId:company.id,accessRoleId:roleId,emailVerified:true,preferredLanguageCode:'en'}});
  await db.account.create({data:{userId:user.id,accountId:user.id,providerId:'credential',password:hash}});if(kind==='owner')owner=user;else staff=user;
 }
 const category=await db.productCategory.create({data:{code:tag,name:'Partner audit category'}});
 product=await db.product.create({data:{code:tag,name:'Partner audit experience '+tag,categoryId:category.id,status:'PUBLISHED',bookingUnit:'PER_PERSON',durationMinutes:120,serviceLocation:'Cairo',guideLanguageMode:'NONE',availabilityPolicy:{create:{serviceMode:'DATE_ONLY',timeZone:'Africa/Cairo',localStartTime:'09:00',capacityMode:'UNLIMITED'}},basePrices:{create:{chargeUnit:'ADULT',amount:'90',createdByUserId:owner.id}}}});
});
test.beforeEach(async()=>resetAuthRateLimits(db));test.afterAll(async()=>db.$disconnect());
async function login(page,user){const result=await page.request.post('/api/auth/sign-in/email',{headers:origin,data:{email:user.email,password}});expect(result.ok(),await result.text()).toBe(true);}
test('partner owner non-finance pages load without runtime errors',async({page})=>{
 await login(page,owner);const errors=[];page.on('pageerror',e=>errors.push(e.message));
 for(const path of ['/partner','/partner/products','/partner/bookings','/partner/settings','/partner/notifications','/partner/search','/partner/team']){await page.goto(path);await expect(page.locator('main')).toBeVisible();await expect(page.getByText('Application error: a client-side exception has occurred',{exact:false})).toHaveCount(0);}
 expect(errors).toEqual([]);expect((await page.request.get('/api/platform/bookings/submitted')).status()).toBe(403);
});
test('tour-only staff can inspect experiences while booking actions stay disabled',async({page})=>{
 await login(page,staff);await page.goto('/partner');await expect(page.getByRole('heading',{name:'Your workspace',exact:true})).toBeVisible();await expect(page.getByText('Partner Portal Could Not Load',{exact:true})).toHaveCount(0);
 await expect(page.getByRole('link',{name:'New Reservation',exact:true})).toHaveCount(0);
 await page.goto('/partner/products');await page.getByRole('textbox',{name:'Search tours',exact:true}).fill(tag);
 const card=page.getByRole('region',{name:'Tour results',exact:true}).locator('[data-slot="card"]').filter({has:page.getByRole('heading',{name:product.name,exact:true})});
 const book=card.getByRole('button',{name:'Book Experience',exact:true});await expect(book).toBeDisabled();await card.getByRole('button',{name:'View details',exact:true}).click();
 const details=page.getByRole('dialog');for(const action of await details.getByRole('button',{name:'Book Experience',exact:true}).all())await expect(action).toBeDisabled();
 expect((await page.request.post('/api/partner/bookings/drafts',{headers:origin,data:{}})).status()).toBe(403);
});
test('partner malformed catalog data recovers through the page error screen',async({page})=>{
 await login(page,owner);const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/api/partner/catalog?*',route=>route.fulfill({contentType:'application/json',body:'{"data":{}}'}));await page.goto('/partner/products');
 await expect(page.getByRole('heading',{name:"We couldn't load this page",exact:true})).toBeVisible();await page.unroute('**/api/partner/catalog?*');await page.getByRole('button',{name:'Try again',exact:true}).click();await expect(page.getByRole('heading',{name:'Tours & Experiences',exact:true})).toBeVisible();
});
test('global search opens the selected tour details',async({page})=>{
 await login(page,owner);const result=await page.request.get('/api/partner/search?paged=1&q='+encodeURIComponent(tag));expect(result.ok(),await result.text()).toBe(true);
 const payload=await result.json(),text=JSON.stringify(payload);expect(text).toContain(product.name);const selected=payload.data.items.find(item=>item.id===product.id);expect(selected.href).toBe('/partner/products?tour='+encodeURIComponent(product.code));
 await page.goto(selected.href);await expect(page.getByRole('dialog').getByRole('heading',{name:product.name,exact:true})).toBeVisible();
});

test('document staff can retry only their assigned company bookings',async({page})=>{
 const role=await db.accessRole.create({data:{workspace:'PARTNER',partnerCompanyId:company.id,name:'Scoped document operator '+randomUUID(),permissions:['bookings.view','bookings.documents'],bookingScope:'ASSIGNED'}});
 const operator=await db.user.create({data:{name:'Scoped documents operator',email:randomUUID()+'@example.invalid',role:'PARTNER_STAFF',partnerCompanyId:company.id,accessRoleId:role.id,emailVerified:true}});
 await db.account.create({data:{userId:operator.id,accountId:operator.id,providerId:'credential',password:await hashPassword(password)}});
 const other=await db.partnerCompany.create({data:{legalName:'Other scoped company '+randomUUID(),status:'ACTIVE'}});
 const start=new Date(Date.now()+3*86400000),rows=[];
 for(const partnerCompanyId of [company.id,company.id,other.id])rows.push(await db.booking.create({data:{partnerCompanyId,productId:product.id,officialReference:'FP-SCOPED-'+randomUUID().slice(0,8),approvalStatus:'CONFIRMED',adultCount:1,serviceDate:start,serviceStartsAt:start,serviceEndsAt:new Date(start.getTime()+7200000),createdByUserId:owner.id,updatedByUserId:owner.id}}));
 await db.bookingStaffAssignment.create({data:{bookingId:rows[0].id,userId:operator.id,assignedByUserId:owner.id}});
 await login(page,operator);
 const retry=await page.request.post(`/api/partner/bookings/submitted/${rows[0].id}/requirements/retry`,{headers:origin,data:{}});expect(retry.ok(),await retry.text()).toBe(true);
 for(const row of rows.slice(1))expect((await page.request.post(`/api/partner/bookings/submitted/${row.id}/requirements/retry`,{headers:origin,data:{}})).status()).toBe(404);
 await login(page,staff);expect((await page.request.post(`/api/partner/bookings/submitted/${rows[0].id}/requirements/retry`,{headers:origin,data:{}})).status()).toBe(403);
});
test('pending partner sees approval status and can refresh after activation',async({page})=>{
 try{
  await login(page,owner);
  for(const [status,title]of [['DRAFT','Complete your agency application'],['CHANGES_REQUESTED','Application changes requested'],['PENDING_REVIEW','Awaiting admin approval']]){
   await db.partnerCompany.update({where:{id:company.id},data:{status}});
   await page.goto('/partner');await expect(page.getByText(title,{exact:true})).toBeVisible();
   await expect(page.getByText('Partner Portal Could Not Load',{exact:true})).toHaveCount(0);
   await expect(page.getByRole('link',{name:'Review agency details',exact:true})).toHaveAttribute('href','/partner/settings');
   expect((await page.request.get('/api/partner/overview')).status()).toBe(403);
  }
  await db.partnerCompany.update({where:{id:company.id},data:{status:'ACTIVE'}});
  await page.getByRole('button',{name:'Check approval status',exact:true}).click();
  await expect(page.getByRole('heading',{name:company.legalName,exact:true})).toBeVisible();
 }finally{await db.partnerCompany.update({where:{id:company.id},data:{status:'ACTIVE'}});}
});

test('partner current staff creation and password setup work end to end',async({page,browser})=>{
 await login(page,owner);await page.goto('/partner/team');await page.getByRole('button',{name:'Add user',exact:true}).click();const dialog=page.getByRole('dialog');
 await dialog.getByRole('button',{name:'Booking User',exact:true}).click();
 const email='teammate-'+randomUUID()+'@example.invalid';await dialog.getByLabel('Full name',{exact:true}).fill('Partner audit teammate');await dialog.getByLabel('Email address',{exact:true}).fill(email);
 await dialog.getByText('Temporary password',{exact:true}).click();await dialog.getByLabel('Temporary password',{exact:true}).fill(password);await dialog.getByRole('button',{name:'Create account',exact:true}).click();
 await expect.poll(()=>db.user.count({where:{email}})).toBe(1);const teammate=await db.user.findUniqueOrThrow({where:{email}});expect(teammate.mustChangePassword).toBe(true);
 await db.user.update({where:{id:teammate.id},data:{emailVerified:true}});
 const context=await browser.newContext({baseURL:'http://localhost:3007'}),p=await context.newPage();try{
 await login(p,teammate);await p.goto('/partner');await expect(p).toHaveURL(/account-setup/);
 await p.getByLabel('Temporary password',{exact:true}).fill(password);await p.getByLabel('New password',{exact:true}).fill(password+'Changed');await p.getByLabel('Confirm new password',{exact:true}).fill(password+'Changed');await p.getByRole('button',{name:'Save password',exact:true}).click();
 await expect(p.getByRole('status')).toContainText('Your password was changed.');
 const result=await p.request.post('/api/auth/sign-in/email',{headers:origin,data:{email,password:password+'Changed'}});expect(result.ok(),await result.text()).toBe(true);
 await p.goto('/partner/bookings');await expect(p.locator('main')).toBeVisible();expect((await p.request.get('/api/partner/users')).status()).toBe(403);
 }finally{await context.close();}
});
test('partner current documents tab uploads removes and refreshes readiness',async({page})=>{
 const rule=await db.productDocumentRequirement.create({data:{productId:product.id,code:'PASS',title:'Passport',scope:'BOOKING',isRequired:true,allowedMimeTypes:['image/png'],maxSizeBytes:100000}});
 const start=new Date(Date.now()+3*86400000),row=await db.booking.create({data:{partnerCompanyId:company.id,productId:product.id,officialReference:'FP-'+tag,approvalStatus:'CONFIRMED',adultCount:1,businessRulesVersion:2,serviceDate:start,serviceStartsAt:start,serviceEndsAt:new Date(start.getTime()+7200000),leadGuestName:'Partner audit guest',leadGuestPhone:'+201000000000',pickupHotelName:'Hotel',roomNumber:'101',createdByUserId:owner.id,updatedByUserId:owner.id,commercialSnapshot:{create:{baseUsdAmount:'90',addonUsdAmount:'0',discountUsdAmount:'0',finalUsdAmount:'90',settlementAmount:'90',settlementCurrencyCode:'USD',unitsPerUsd:'1',confirmedByUserId:owner.id,details:{requirements:{documents:[{id:rule.id,code:'PASS',title:'Passport',scope:'BOOKING',isRequired:true}],hotelName:true,roomNumber:true}}}}}});
 await login(page,owner);const retry=await page.request.post(`/api/partner/bookings/submitted/${row.id}/requirements/retry`,{headers:origin,data:{}});expect(retry.ok(),await retry.text()).toBe(true);
 await page.goto('/partner/bookings?bookingId='+row.id);const dialog=page.getByRole('dialog');await dialog.getByRole('button',{name:'View Documents',exact:true}).click();
 await dialog.locator('input[type=file]').setInputFiles({name:'passport.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAD0lEQVQImWP4jwMwDC0JALoev0GybL49AAAAAElFTkSuQmCC','base64')});await dialog.getByRole('button',{name:'Upload File',exact:true}).click();
 await expect.poll(()=>db.bookingDocument.count({where:{bookingId:row.id,deletedAt:null,reviewStatus:'APPROVED'}})).toBe(1);await expect(dialog.getByText("Ready for the tour time slot",{exact:true})).toBeVisible();
 await dialog.getByRole('button',{name:'Remove',exact:true}).click();await page.getByRole('alertdialog').getByRole('button',{name:'Continue',exact:true}).click();
 await expect.poll(()=>db.bookingDocument.count({where:{bookingId:row.id,deletedAt:null}})).toBe(0);await expect(dialog.getByText("Ready for the tour time slot",{exact:true})).toHaveCount(0);
});
test('partner catalog opens the selected booking and fits mobile',async({page})=>{
 await login(page,owner);await page.setViewportSize({width:390,height:844});await page.goto('/partner/products');await page.getByRole('textbox',{name:'Search tours',exact:true}).fill(tag);
 const card=page.getByRole('region',{name:'Tour results',exact:true}).locator('[data-slot="card"]').filter({has:page.getByRole('heading',{name:product.name,exact:true})});await expect(card).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);await card.getByRole('button',{name:'Book Experience',exact:true}).click();await expect(page.getByRole('dialog').getByRole('heading',{name:product.name,exact:true})).toBeVisible();
});
