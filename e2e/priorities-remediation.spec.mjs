import {test,expect} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {createPrismaClient} from '../packages/database/dist/client.js';
import {assertOwnedTestSchema} from '../scripts/test-schema.mjs';
import {resetAuthRateLimits} from './test-fixtures.mjs';
const db=createPrismaClient(process.env.TEST_DATABASE_URL),users=new Map(),password='isolated-priority-browser-password';
test.beforeAll(async()=>{
 await assertOwnedTestSchema(process.env.TEST_DATABASE_URL);
 const require=createRequire(new URL('../apps/api/package.json',import.meta.url)),{hashPassword}=await import(pathToFileURL(require.resolve('better-auth/crypto')).href),hash=await hashPassword(password);
 await db.platformLanguage.upsert({where:{code:'en'},create:{code:'en',name:'English',nativeName:'English',isEnabled:true,isDefault:true,isSource:true},update:{isEnabled:true}});
 await db.platformLanguage.upsert({where:{code:'ar'},create:{code:'ar',name:'Arabic',nativeName:'العربية',direction:'RTL',isEnabled:true},update:{isEnabled:true,direction:'RTL'}});
 const company=await db.partnerCompany.create({data:{legalName:`Priority browser ${randomUUID()}`,status:'ACTIVE'}});
 for(const role of ['PLATFORM_ADMIN','PLATFORM_STAFF','PARTNER_ADMIN','PARTNER_STAFF']){
  const partner=role.startsWith('PARTNER');
  const accessRole=role.endsWith('STAFF')?await db.accessRole.create({data:{workspace:partner?'PARTNER':'PLATFORM',partnerCompanyId:partner?company.id:null,name:`Browser ${randomUUID()}`,bookingScope:partner?'ASSIGNED':'ALL',permissions:['bookings.view','tours.view','readiness.view','approvals.view']}}):null;
  const user=await db.user.create({data:{name:`Priority ${role}`,email:`${randomUUID()}@example.invalid`,emailVerified:true,role,partnerCompanyId:partner?company.id:null,accessRoleId:accessRole?.id??null}});
  await db.account.create({data:{providerId:'credential',accountId:user.id,userId:user.id,password:hash}});users.set(role,user);
 }
 const booking=await db.booking.create({data:{partnerCompanyId:company.id,approvalStatus:'SUBMITTED',adultCount:1,leadGuestName:'Browser regression guest',createdByUserId:users.get('PARTNER_ADMIN').id,updatedByUserId:users.get('PLATFORM_ADMIN').id}});
 await db.bookingStaffAssignment.create({data:{bookingId:booking.id,userId:users.get('PARTNER_STAFF').id,assignedByUserId:users.get('PARTNER_ADMIN').id}});
});
test.beforeEach(()=>resetAuthRateLimits(db));test.afterAll(()=>db.$disconnect());
for(const role of ['PLATFORM_ADMIN','PLATFORM_STAFF','PARTNER_ADMIN','PARTNER_STAFF'])test(`${role} tabs align in both directions and navigation passes contrast`,async({page,context})=>{
 const actor=users.get(role),response=await page.request.post('/api/auth/sign-in/email',{headers:{origin:'http://localhost:3007'},data:{email:actor.email,password}});expect(response.status()).toBe(200);
 for(const width of [320,1280])for(const direction of ['ltr','rtl']){
  await context.addCookies([{name:'fp_locale',value:direction==='rtl'?'ar':'en',url:'http://localhost:3007'},{name:'fp_dir',value:direction,url:'http://localhost:3007'}]);
  await page.setViewportSize({width,height:900});await page.goto(role.startsWith('PLATFORM')?'/bookings':'/partner/bookings');
  await expect(page.locator('html')).toHaveAttribute('dir',direction);
  await expect(page.locator('[data-tab-id][aria-pressed="true"]').first()).toBeVisible();
  const measure=()=>page.evaluate(()=>{
   const tab=document.querySelector('[data-tab-id][aria-pressed="true"]'),glider=[...tab.parentElement.children].find(el=>el.style.transform?.includes('translate3d'));
   if(!glider)return 1000;const t=tab.getBoundingClientRect(),g=glider.getBoundingClientRect();return Math.max(Math.abs(t.left-g.left),Math.abs(t.right-g.right));
  });
  await expect.poll(measure).toBeLessThan(2);
  const other=page.locator('[data-tab-id][aria-pressed="false"]').first();
  if(await other.count()){await other.click();await expect.poll(measure).toBeLessThan(2);}
  if(width===1280){
   for(const dark of [false,true]){
    await page.evaluate(dark=>document.documentElement.classList.toggle('dark',dark),dark);
    const result=await new AxeBuilder({page}).include('aside nav').withRules(['color-contrast']).analyze();
    expect(result.violations.map(v=>({id:v.id,nodes:v.nodes.map(n=>n.target)}))).toEqual([]);
   }
  }
 }
});
