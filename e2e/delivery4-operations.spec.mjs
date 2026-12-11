import { test, expect, request as playwrightRequest } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { createPrismaClient } from '../packages/database/dist/client.js';
import { delivery4Defaults, uiMessageId } from '../packages/localization/dist/index.js';
import { resetAuthRateLimits, selectOption } from './test-fixtures.mjs';
const db=createPrismaClient(process.env.TEST_DATABASE_URL), requireApi=createRequire(new URL('../apps/api/package.json',import.meta.url));
const {hashPassword}=await import(pathToFileURL(requireApi.resolve('better-auth/crypto')).href);
const tag=`D4UI_${randomUUID().replaceAll('-','').toUpperCase()}`, password='delivery-four-browser-password', origin={origin:'http://localhost:3007'};
let company,other,admin,partner,outsider,category,product;
const data=async response=>{expect(response.ok(),await response.text()).toBe(true);return (await response.json()).data;};
async function signIn(request,user){return data(await request.post('/api/auth/sign-in/email',{headers:origin,data:{email:user.email,password}}));}
async function actor(role,partnerCompanyId,label){const hash=await hashPassword(password),user=await db.user.create({data:{name:label,email:`${tag}-${label}-${randomUUID()}@example.invalid`.toLowerCase(),role,partnerCompanyId,emailVerified:true,preferredLanguageCode:'en'}});await db.account.create({data:{accountId:user.id,userId:user.id,providerId:'credential',password:hash}});return user;}
test.beforeAll(async()=>{
  company=await db.partnerCompany.create({data:{legalName:tag,status:'ACTIVE'}});other=await db.partnerCompany.create({data:{legalName:`${tag} other`,status:'ACTIVE'}});
  category=await db.productCategory.create({data:{code:tag,name:tag}});product=await db.product.create({data:{code:tag,name:'Delivery 4 readiness tour',categoryId:category.id,bookingUnit:'PER_PERSON',serviceLocation:'Cairo',durationMinutes:120,status:'PUBLISHED'}});
  admin=await actor('PLATFORM_ADMIN',null,'Reviewer');partner=await actor('PARTNER_ADMIN',company.id,'Partner');outsider=await actor('PARTNER_ADMIN',other.id,'Outsider');
  await db.platformLanguage.updateMany({where:{code:{in:['ar','pl','de']}},data:{isEnabled:true}});
});
test.beforeEach(async({page},info)=>{await resetAuthRateLimits(db);
  // The matrix checks independent pages, not cumulative per-user throttling.
  // Use real independent actors rather than disabling or increasing API limits.
  const matrix=info.title.includes('measured responsive bounds'),isPartner=info.title.startsWith('partner ');
  const viewer=matrix?await actor(isPartner?'PARTNER_ADMIN':'PLATFORM_ADMIN',isPartner?company.id:null,isPartner?'Partner':'Reviewer'):admin;
  await signIn(page.request,viewer);
});
test.afterAll(async()=>{await db.$disconnect();});
async function fixture({completed=false,room=null,hotel=null,policy=true}={}){
  const start=new Date(Date.now()+(completed?-3*3600000:2*86400000)),end=new Date(start.getTime()+7200000);
  return db.booking.create({data:{officialReference:`FP-D4-${randomUUID().slice(0,8).toUpperCase()}`,partnerCompanyId:company.id,productId:product.id,approvalStatus:'CONFIRMED',businessRulesVersion:2,completionStatus:completed?'COMPLETED':'NOT_READY',adultCount:1,settlementCurrencyCode:'USD',customerCurrencyCode:'USD',serviceDate:start,serviceStartsAt:start,serviceEndsAt:end,pickupHotelName:hotel,roomNumber:room,leadGuestName:'D4 guest',leadGuestPhone:'+201000000000',createdByUserId:partner.id,updatedByUserId:partner.id,commercialSnapshot:{create:{baseUsdAmount:'100',addonUsdAmount:'0',discountUsdAmount:'0',finalUsdAmount:'100',settlementAmount:'100',settlementCurrencyCode:'USD',unitsPerUsd:'1',confirmedByUserId:admin.id,details:policy?{requirements:{documents:[],hotelName:true,roomNumber:true},serviceTiming:{timeZone:'Africa/Cairo',serviceStartsAt:start.toISOString(),serviceEndsAt:end.toISOString()}}:{}}}}});
}
async function openActivity(page,row,mode='platform'){
  await page.goto(`${mode==='partner'?'/partner':''}/bookings?bookingId=${row.id}`);const dialog=page.getByRole('dialog');await expect(dialog).toBeVisible();await expect(dialog.getByText(row.officialReference,{exact:true})).toBeVisible();
  await dialog.locator('[data-booking-activity-toggle]').click();const panel=dialog.locator('[data-booking-activity]');await expect(panel).toBeVisible();const allBtn=panel.getByRole('button',{name:'All activity',exact:true});if(await allBtn.count()>0)await allBtn.click();return panel;
}
for(const mode of ['platform','partner']) test(`${mode} activity browses more than 100 amendments with no duplicate event pages and safe redaction`,async({page})=>{
  const row=await fixture({room:'101',hotel:'Hotel'}),requestedAt=new Date(Date.now()-10000);
  await db.bookingAmendment.createMany({data:Array.from({length:137},()=>({bookingId:row.id,bookingVersion:row.version,status:'REJECTED',proposedFields:{roomNumber:'102',notes:'PRIVATE_ACTIVITY_NOTE'},requestedById:partner.id,requestedByName:partner.name,requestReason:'Persisted amendment request',requestedAt,decidedAt:new Date(requestedAt.getTime()+1000),decidedById:admin.id,decisionReason:'Persisted amendment rejection'}))});
  if(mode==='partner')await signIn(page.request,partner);const panel=await openActivity(page,row,mode);
  const seen=[];while(true){await expect(panel.locator('[data-activity-id]').first()).toBeVisible();seen.push(...await panel.locator('[data-activity-id]').evaluateAll(nodes=>nodes.map(node=>node.dataset.activityId)));const nav=panel.getByRole('navigation',{name:'History pages',exact:true}).first(),next=nav.getByRole('button',{name:'Next',exact:true});if(!await next.count()||await next.isDisabled())break;const first=await panel.locator('[data-activity-id]').first().getAttribute('data-activity-id');await next.click();await expect.poll(async()=>await panel.locator('[data-activity-id]').first().getAttribute('data-activity-id').catch(()=>null)).not.toBe(first);}
  expect(seen.length).toBe(276);expect(new Set(seen).size).toBe(276);if(mode==='partner')await expect(panel).not.toContainText('PRIVATE_ACTIVITY_NOTE');else await expect(panel).toContainText('PRIVATE_ACTIVITY_NOTE');
  const amSummary = panel.locator('summary').filter({hasText:'Amendment request history'}); if (await amSummary.count() > 0) { await amSummary.click(); const details=panel.locator('details').filter({has:page.locator('summary').filter({hasText:'Amendment request history'})});let amendments=0;
  while(true){await expect(details.locator('article').first()).toBeVisible();amendments+=await details.locator('article').count();const next=details.getByRole('button',{name:'Next',exact:true});if(!await next.count()||await next.isDisabled())break;const first=await details.locator('article').first().getAttribute('data-amendment-id');await next.click();await expect.poll(async()=>await details.locator('article').first().getAttribute('data-amendment-id').catch(()=>null)).not.toBe(first);}expect(amendments).toBe(137); }
});
for(const malformed of [false,true]) test(`activity ${malformed?'malformed nested data':'outage'} stays an error and recovers without a write`,async({page})=>{
  const row=await fixture();const endpoint=`/api/platform/bookings/submitted/${row.id}/activity`;
  await page.route(`**${endpoint}?*`,route=>route.fulfill({status:malformed?200:503,contentType:'application/json',body:malformed?JSON.stringify({data:{items:[{id:'bad',bookingId:row.id,occurredAt:new Date().toISOString(),summary:'Bad event',source:'BOOKING',type:'BOOKING_CREATED',actor:{id:null,name:null,role:null,kind:'UNKNOWN'},before:null,after:{roomNumber:{secret:{}}},reason:null,detailsAvailable:true}],nextCursor:null}}):'{"message":"Activity outage"}'}));
  const before=await db.booking.findUniqueOrThrow({where:{id:row.id}}),panel=await openActivity(page,row);await expect(panel.getByRole('alert')).toBeVisible();await expect(panel.getByText('No activity recorded.',{exact:true})).toHaveCount(0);
  await page.unroute(`**${endpoint}?*`);await panel.getByRole('button',{name:'Retry',exact:true}).first().click();await expect(panel.locator('[data-activity-id]').first()).toBeVisible();expect((await db.booking.findUniqueOrThrow({where:{id:row.id}})).version).toBe(before.version);
});
test('new APIs enforce role boundaries and exact Global Header Search still opens the authorized Booking',async({page})=>{
  const row=await fixture();await db.booking.update({where:{id:row.id},data:{officialReference:'FP-2888-54321'}});
  await db.booking.createMany({data:Array.from({length:12},(_,i)=>({partnerCompanyId:company.id,productId:product.id,officialReference:`FP-2888-54321${i}`,approvalStatus:'CONFIRMED',createdByUserId:partner.id,updatedByUserId:partner.id}))});
  await page.goto('/bookings');await page.getByRole('button',{name:'Open search',exact:true}).click();const search=page.getByRole('dialog').filter({has:page.getByRole('textbox',{name:/Search/})});await search.getByRole('textbox').fill('FP-2888-54321');
  await expect(search.getByRole('button').filter({hasText:'FP-2888-54321'}).first()).toContainText('FP-2888-54321');await search.getByRole('button').filter({hasText:'FP-2888-54321'}).first().click();await expect(page).toHaveURL(new RegExp(row.id));
  const context=await playwrightRequest.newContext({baseURL:'http://localhost:3007'});try{expect((await context.get('/api/platform/bookings/readiness')).status()).toBe(401);await signIn(context,partner);expect((await context.get('/api/platform/bookings/readiness')).status()).toBe(403);await signIn(context,outsider);expect((await context.get(`/api/partner/bookings/submitted/${row.id}/activity`)).status()).toBe(404);}finally{await context.dispose();}
});
for(const pagePath of ['/partners','/products','/pickups',`/statements`])test(`${pagePath} malformed operational reads show a scoped retry`,async({page})=>{
  const endpoints={'/partners':'/api/platform/partners','/products':'/api/platform/catalog/products','/pickups':'/api/platform/bookings/pickup-desk','/statements':'/api/platform/statements'};const endpoint=endpoints[pagePath];
  await page.route(`**${endpoint}?*`,route=>route.fulfill({status:200,contentType:'application/json',body:'{"data":{}}'}));
  await page.goto(`${pagePath}${pagePath==='/statements'?`?partnerId=${company.id}`:''}`);await expect(page.getByRole('alert').first()).toBeVisible();await expect(page.getByRole('button',{name:/Retry (Partners|Tours|pickup list|statement data)/}).first()).toBeVisible();
});
test('pickup save survives a failed refresh and retry never repeats the committed write',async({page})=>{
  const row=await fixture({room:'101',hotel:'Hotel'}), endpoint=`/api/platform/bookings/submitted/${row.id}/pickup-assignment`;let writes=0,failRefresh=false;
  await page.route(`**${endpoint}`,async route=>{if(route.request().method()==='PUT'){writes++;const response=await route.fetch();if(response.ok())failRefresh=true;await route.fulfill({response});}else if(failRefresh)await route.fulfill({status:503,contentType:'application/json',body:'{"message":"Refresh outage"}'});else await route.continue();});
  await page.goto(`/pickups?bookingId=${row.id}`);await expect(page.getByRole('button',{name:'Save Pickup Assignment',exact:true})).toBeVisible();
  await page.getByLabel('Pickup Time on Service Date',{exact:true}).fill('09:00');await page.getByLabel('Audit Reason for Assignment / Correction',{exact:true}).fill('Assign pickup with a refresh outage');await page.getByRole('button',{name:'Save Pickup Assignment',exact:true}).click();
  await expect(page.locator('main').getByRole('alert')).toContainText('Pickup assignment saved. Refresh failed');expect(writes).toBe(1);await expect(page.getByRole('button',{name:'Save Pickup Assignment',exact:true})).toHaveCount(0);
  expect((await db.booking.findUniqueOrThrow({where:{id:row.id}})).pickupLocalTime).toBe('09:00');failRefresh=false;await page.getByRole('button',{name:'Retry pickup details',exact:true}).click();await expect(page.getByLabel('Pickup Time on Service Date',{exact:true})).toHaveValue('09:00');expect(writes).toBe(1);
});
test('pickup selection from a deep link ignores a late response for the previous Booking',async({page})=>{
  const first=await fixture({room:'101',hotel:'First hotel'}),second=await fixture({room:'202',hotel:'Second hotel'});let release;
  const delayed=new Promise(resolve=>{release=resolve;});
  await page.route(`**/api/platform/bookings/submitted/${first.id}/pickup-assignment`,async route=>{const response=await route.fetch();await delayed;await route.fulfill({response}).catch(()=>{});});
  await page.goto(`/pickups?bookingId=${first.id}`);await page.getByRole('button').filter({hasText:second.officialReference}).click();await expect(page.getByLabel('Pickup Time on Service Date',{exact:true})).toBeVisible();await expect(page.locator('main')).toContainText('Second hotel');release();await expect(page.getByLabel('Pickup Time on Service Date',{exact:true})).toBeVisible();await expect(page.locator('form').filter({has:page.getByLabel('Pickup Time on Service Date',{exact:true})})).toContainText('Second hotel');await expect(page.locator('form').filter({has:page.getByLabel('Pickup Time on Service Date',{exact:true})})).not.toContainText('First hotel');
});
test('statement preparation survives refresh failure and the scoped retry does not prepare twice',async({page})=>{
  let writes=0,failRefresh=false;await page.goto(`/statements?partnerId=${company.id}`);await expect(page.getByRole('button',{name:'+ Prepare Statement',exact:true})).toBeVisible();
  await page.route('**/api/platform/statements',async route=>{if(route.request().method()!=='POST')return route.continue();writes++;const response=await route.fetch();if(response.ok())failRefresh=true;await route.fulfill({response});});
  await page.route('**/api/platform/statements?*',async route=>{if(failRefresh)await route.fulfill({status:503,contentType:'application/json',body:'{"message":"Statement refresh outage"}'});else await route.continue();});
  await page.getByRole('button',{name:'+ Prepare Statement',exact:true}).click();const dialog=page.getByRole('dialog');await dialog.getByRole('button',{name:'Previous Full Month',exact:true}).click();await dialog.getByLabel('Currency Code',{exact:true}).fill('USD');await dialog.getByRole('button',{name:'Prepare Statement',exact:true}).click();
  await expect(page.locator('main').getByRole('alert')).toContainText('Statement change saved. Refresh failed');expect(writes).toBe(1);await expect(dialog).toHaveCount(0);expect(await db.partnerStatement.count({where:{partnerCompanyId:company.id}})).toBe(1);
  failRefresh=false;await page.getByRole('button',{name:'Retry statement data',exact:true}).click();await expect(page.locator('main').getByRole('alert')).toHaveCount(0);expect(writes).toBe(1);
});
test('malformed statement mutation response requires a read retry and cannot repeat preparation',async({page})=>{
  const scope=await db.partnerCompany.create({data:{legalName:`Malformed ${tag}`,status:'ACTIVE'}});let writes=0;
  await page.goto(`/statements?partnerId=${scope.id}`);await page.getByRole('button',{name:'+ Prepare Statement',exact:true}).click();
  await page.route('**/api/platform/statements',async route=>{if(route.request().method()!=='POST')return route.continue();writes++;const response=await route.fetch();expect(response.ok(),await response.text()).toBe(true);await route.fulfill({status:200,contentType:'application/json',body:'{"data":{}}'});});
  const dialog=page.getByRole('dialog');await dialog.getByRole('button',{name:'Previous Full Month',exact:true}).click();await dialog.getByLabel('Currency Code',{exact:true}).fill('USD');await dialog.getByRole('button',{name:'Prepare Statement',exact:true}).click();
  await expect(page.locator('main').getByRole('alert')).toContainText('The update response could not be verified');await expect(dialog).toHaveCount(0);expect(writes).toBe(1);expect(await db.partnerStatement.count({where:{partnerCompanyId:scope.id}})).toBe(1);
  await page.getByRole('button',{name:'Retry statement data',exact:true}).click();await expect(page.locator('main').getByRole('alert')).toHaveCount(0);expect(writes).toBe(1);
});
for(const mode of ['platform','partner'])for(const locale of ['en','ar','pl','de'])for(const theme of ['light','dark'])test(`${mode} ${locale} ${theme}: real localization, measured responsive bounds and WCAG contrast`,async({page},info)=>{
  test.setTimeout(120000);const row=await fixture({room:'101',hotel:'Hotel'});
  const meta=await data(await page.request.get(`/api/localization/metadata?locale=${locale}`)),catalog=await data(await page.request.get(`/api/localization/catalog?locale=${locale}&version=${meta.catalogVersion}`)),copy=delivery4Defaults(locale);
  if(locale!=='en')for(const source of ['Booking readiness','Apply filters','Clear filters','Booking','Readiness',"Ready for the tour time slot",'Ready with waiver',"Not ready for the tour time slot",'Previous','Next','History pages','Booking created'])expect(catalog.messages[uiMessageId(source)],`${locale} runtime copy: ${source}`).toBe(copy[source]);
  await page.context().addCookies([{name:'fp_locale',value:locale,url:'http://localhost:3007'},{name:'fp_dir',value:locale==='ar'?'rtl':'ltr',url:'http://localhost:3007'}]);await page.addInitScript(theme=>localStorage.setItem('fourth-piramida-theme',theme),theme);
  const paths=mode==='platform'?['/bookings','/partners','/settings','/pickups','/products',`/statements?partnerId=${company.id}`]:['/partner','/partner/products','/partner/statements'];
  // Each root page is an independent viewport check. Fast resize-prefetch traffic
  // must not consume the next page's shared fixture sign-in budget. Enforcement
  // remains enabled; this existing helper refuses non-test database schemas.
  const bounds=[];await page.setViewportSize({width:320,height:900});for(const path of paths){await resetAuthRateLimits(db);await page.goto(path);await expect(page.locator('main:visible')).toHaveCount(1);await expect(page.locator('main:visible')).toBeVisible();await expect(page.locator('html')).toHaveAttribute('dir',locale==='ar'?'rtl':'ltr');await expect(page.locator('html')).toHaveClass(new RegExp(`\\b${theme}\\b`));
    for(const width of [320,375,430,768,1440]){await page.setViewportSize({width,height:900});await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth-window.innerWidth),{message:`Page bounds: ${path}, ${width}px, ${locale}, ${theme}`}).toBeLessThanOrEqual(1);bounds.push({path,width,overflow:await page.evaluate(()=>document.documentElement.scrollWidth-window.innerWidth)});

    }}
  await resetAuthRateLimits(db);const panel=await openActivity(page,row,mode);await expect(panel.locator('[data-activity-id]').first()).toBeVisible();await expect(panel.getByText(copy['Booking created']||'Booking created',{exact:true})).toBeVisible();for(const width of [320,375,430,768,1440]){await page.setViewportSize({width,height:900});await expect.poll(()=>page.getByRole('dialog').evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);bounds.push({path:'Booking activity dialog',width,overflow:await page.getByRole('dialog').evaluate(el=>el.scrollWidth-el.clientWidth)});}
  const a11y=await new AxeBuilder({page}).include('[role=dialog]').withTags(['wcag2a','wcag2aa']).analyze();expect(a11y.violations.filter(item=>['serious','critical'].includes(item.impact))).toEqual([]);
  await page.getByRole('dialog').getByRole('button',{name:catalog.messages[uiMessageId('Close dialog')]||'Close dialog',exact:true}).click();await expect(page.getByRole('dialog')).toHaveCount(0);await page.keyboard.press('Tab');await expect.poll(()=>page.evaluate(()=>document.activeElement!==document.body)).toBe(true);

  await page.screenshot({path:info.outputPath(`${mode}-${locale}-${theme}.png`),fullPage:true});await info.attach('measured-responsive-bounds',{body:JSON.stringify(bounds,null,2),contentType:'application/json'});
});
