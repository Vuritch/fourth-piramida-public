import {test,expect} from '@playwright/test';
import fs from 'node:fs';
import {randomUUID} from 'node:crypto';
import {createPrismaClient} from '../packages/database/dist/client.js';
const fixturePath='artifacts/live-scale-audit-2026-10-26/world.json';
const enabled=!!process.env.TEST_DATABASE_URL&&new URL(process.env.TEST_DATABASE_URL).searchParams.get('schema')==='fp_test_scale_audit_20261026'&&fs.existsSync(fixturePath);
const w=enabled?JSON.parse(fs.readFileSync(fixturePath,'utf8')):null;
const db=enabled?createPrismaClient(process.env.TEST_DATABASE_URL):null,origin={origin:'http://localhost:3007'};
test.skip(!enabled,'Requires the isolated live-scale audit schema and synthetic fixtures.');
async function login(request,user){await db.authRateLimit.deleteMany();const r=await request.post('/api/auth/sign-in/email',{headers:origin,data:{email:user.email,password:w.password}});expect(r.status(),await r.text()).toBe(200);}
async function booking(){return db.booking.create({data:{partnerCompanyId:w.companies[0].id,productId:w.products[0].id,officialReference:'FP-LIVE-AUDIT-'+randomUUID().slice(0,8),approvalStatus:'SUBMITTED',businessRulesVersion:2,adultCount:2,serviceDate:new Date(w.date),leadGuestName:'Deep linked live audit guest',leadGuestPhone:'+201000000000',pickupHotelName:'Hotel',roomNumber:'101',settlementCurrencyCode:'USD',createdByUserId:w.partner.id,updatedByUserId:w.partner.id,capacityReservation:{create:{productId:w.products[0].id,serviceDate:new Date(w.date),capacityMode:'UNLIMITED',units:2,status:'HELD'}}}});}
test.afterAll(async()=>db?.$disconnect());
for(const mode of ['platform','partner'])test(`deep-linked ${mode} booking header and actions follow a remote confirmation outside the current page`,async({page,browser},info)=>{
 const row=await booking();await db.booking.update({where:{id:row.id},data:{createdAt:new Date(Date.now()-3600000)}});
 await db.booking.createMany({data:Array.from({length:35},(_,i)=>({partnerCompanyId:w.companies[0].id,productId:w.products[0].id,officialReference:'FP-PAGE-'+randomUUID().slice(0,8),approvalStatus:'SUBMITTED',serviceDate:new Date(w.date),adultCount:1,leadGuestName:'Page filler '+i,createdByUserId:w.partner.id,updatedByUserId:w.partner.id}))});
 await login(page.request,mode==='platform'?w.admin:w.partner);await page.goto(`${mode==='platform'?'':'/partner'}/bookings?bookingId=${row.id}`);
 const dialog=page.getByRole('dialog').filter({hasText:row.officialReference});await expect(dialog).toBeVisible();
 const header=dialog.locator('[data-slot="dialog-header"]').first();await expect(header).toContainText('Submitted');
 const admin=await browser.newContext({baseURL:'http://localhost:3007'});
 try{await login(admin.request,w.admin);const r=await admin.request.post(`/api/platform/bookings/submitted/${row.id}/confirm`,{headers:origin,data:{expectedVersion:row.version}});expect(r.status(),await r.text()).toBe(200);
 await expect.poll(async()=>{const r=await page.request.get(`/api/${mode}/bookings/submitted/${row.id}`);return r.ok()?(await r.json()).data.approvalStatus:null;}).toBe('CONFIRMED');
 await page.waitForTimeout(2200);
 await info.attach('remote-header-state',{body:JSON.stringify({bookingId:row.id,header:await header.innerText(),dialog:await dialog.innerText()}),contentType:'application/json'});
 await page.screenshot({path:info.outputPath('remote-confirmation.png'),fullPage:true});
 await expect(header).toContainText('Confirmed',{timeout:5000});
 if(mode==='platform')await expect(dialog.getByRole('link',{name:'Review & approve',exact:true})).toHaveCount(0);
 }finally{await admin.close();}
});
for(const reason of ['suspension','expiry'])for(const established of [false,true])test(`${reason} blocks reads and protects the open view with ${established?'established':'starting'} streaming`,async({page},info)=>{
 const row=await booking();await db.bookingStaffAssignment.create({data:{bookingId:row.id,userId:w.assigned.id,assignedByUserId:w.partner.id}});
 await page.addInitScript(()=>{window.auditStreamEvents=[];const Native=window.EventSource;window.EventSource=class extends Native{constructor(...args){super(...args);for(const type of ['sync','access-revoked','unavailable'])this.addEventListener(type,()=>window.auditStreamEvents.push(type));}};});
 await login(page.request,w.assigned);await page.goto(`/partner/bookings?bookingId=${row.id}`);await expect(page.getByRole('dialog').filter({hasText:row.officialReference})).toBeVisible();
 if(established)await expect.poll(()=>page.evaluate(()=>window.auditStreamEvents.filter(e=>e==='sync').length)).toBeGreaterThan(0);
 await db.user.update({where:{id:w.assigned.id},data:reason==='suspension'?{suspendedAt:new Date()}:{accessExpiresAt:new Date(Date.now()-1000)}});
 try{await expect.poll(async()=>(await page.request.get(`/api/partner/bookings/submitted/${row.id}`)).status()).toBe(403);
 await expect(page.getByRole('heading',{name:reason==='suspension'?'Account suspended':'Staff access expired',exact:true})).toBeVisible({timeout:20000});
 }finally{await info.attach('revoked-ui',{body:JSON.stringify({body:await page.locator('body').innerText(),stream:await page.evaluate(()=>window.auditStreamEvents)}),contentType:'application/json'});await db.user.update({where:{id:w.assigned.id},data:{suspendedAt:null,accessExpiresAt:null}});}
});
test('stream outage still lets the open Partner page catch up through polling',async({page,browser},info)=>{
 const row=await booking();await page.route('**/api/notifications/stream*',r=>r.fulfill({status:503,contentType:'application/json',body:'{"message":"Audit stream unavailable"}'}));
 await login(page.request,w.partner);await page.goto('/partner/bookings');const tableRow=page.locator(`[data-booking-id="${row.id}"]`);await expect(tableRow).toBeVisible();
 const admin=await browser.newContext({baseURL:'http://localhost:3007'});try{await login(admin.request,w.admin);const started=Date.now(),r=await admin.request.post(`/api/platform/bookings/submitted/${row.id}/confirm`,{headers:origin,data:{expectedVersion:row.version}});expect(r.status(),await r.text()).toBe(200);await expect(tableRow.getByText('Confirmed',{exact:true})).toBeVisible({timeout:75000});await info.attach('fallback-delay',{body:JSON.stringify({ms:Date.now()-started}),contentType:'application/json'});}finally{await admin.close();}
});
test('remote pickup instructions update without erasing a Partner hotel draft',async({page,browser})=>{
 const row=await booking(),admin=await browser.newContext({baseURL:'http://localhost:3007'});
 try{await login(admin.request,w.admin);const r=await admin.request.post(`/api/platform/bookings/submitted/${row.id}/confirm`,{headers:origin,data:{expectedVersion:row.version}});expect(r.status(),await r.text()).toBe(200);const current=await db.booking.findUniqueOrThrow({where:{id:row.id}});
 await login(page.request,w.partner);await page.goto(`/partner/bookings?bookingId=${row.id}`);const detail=page.getByRole('dialog').filter({hasText:row.officialReference});await expect(detail).toBeVisible();await detail.getByRole('button',{name:'Quick Edit Hotel & Room',exact:true}).click();await detail.getByLabel('Hotel name',{exact:true}).fill('Unsaved Partner hotel draft');
 const assignment=await admin.request.put(`/api/platform/bookings/submitted/${row.id}/pickup-assignment`,{headers:origin,data:{expectedVersion:current.version,pickupLocalTime:'08:30',pickupPartnerNote:'Meet in the main lobby at 08:20.',pickupInternalNote:'PRIVATE SCALE AUDIT',reason:'Modern live pickup audit'}});expect(assignment.status(),await assignment.text()).toBe(200);
 await expect(detail.locator('[data-pickup-guest-instructions]')).toContainText('Meet in the main lobby',{timeout:15000});await expect(detail.getByLabel('Hotel name',{exact:true})).toHaveValue('Unsaved Partner hotel draft');await expect(detail).not.toContainText('PRIVATE SCALE AUDIT');
 }finally{await admin.close();}
});
test('choosing the room field is respected while delayed pickup autofocus finishes',async({page},info)=>{
 const row=await booking();await login(page.request,w.admin);const reply=await page.request.post(`/api/platform/bookings/submitted/${row.id}/confirm`,{headers:origin,data:{expectedVersion:row.version}});expect(reply.status(),await reply.text()).toBe(200);
 await page.goto(`/bookings?bookingId=${row.id}`);const detail=page.getByRole('dialog').filter({hasText:row.officialReference});await expect(detail).toBeVisible();
 // Keep the user's room selection ahead of the delayed focus, regardless of machine speed.
 await page.clock.install();await page.clock.pauseAt(new Date(Date.now()+100));
 await detail.getByRole('button',{name:'Quick Edit Hotel & Room',exact:true}).evaluate(button=>button.click());const room=detail.getByLabel('Room number',{exact:true});await room.focus();
 const before=await page.evaluate(()=>document.activeElement?.id);await expect(room).toBeFocused();await page.clock.runFor(200);const after=await page.evaluate(()=>document.activeElement?.id);
 await info.attach('delayed-focus',{body:JSON.stringify({before,after}),contentType:'application/json'});
 await expect(room).toBeFocused();
});
