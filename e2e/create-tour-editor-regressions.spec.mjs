import { seedCreateTourRegression } from './create-tour-editor-fixtures.mjs';
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { createPrismaClient } from '../packages/database/dist/client.js';
import { selectOption, resetAuthRateLimits } from './test-fixtures.mjs';
let fx;
test.beforeAll(async()=>{fx=await seedCreateTourRegression(db);});
const db=createPrismaClient(process.env.TEST_DATABASE_URL);
const origin={origin:'http://localhost:3007'};

function record(name,data){writeFileSync(test.info().outputPath(name.replaceAll(/[^a-z0-9-]/gi,'-')+'.json'),JSON.stringify(data,null,2));}
async function login(page,user=fx.admin){const r=await page.request.post('/api/auth/sign-in/email',{headers:origin,data:{email:user.email,password:'Create-tour-audit-isolated-2026!'}});expect(r.ok(),await r.text()).toBe(true);}
async function readyTour(){return db.product.create({data:{code:'AUDIT_'+randomUUID().slice(0,8).toUpperCase(),name:'Audit Current Tour',categoryId:fx.category.id,serviceLocation:'Cairo, Egypt',bookingUnit:'PER_PERSON',durationMinutes:180,bookingCutoffMinutes:120,guestLanguageCodes:['en','ar'],
 translations:{create:fx.languages.map(l=>({locale:l.code,name:'Audit Current Tour',shortDescription:'Complete audit tour content',highlights:['Pyramids visit'],included:['Hotel transfer'],notIncluded:['Lunch'],pickupInformation:'Meet in the hotel lobby.',cancellationCopy:'See cancellation rules.'}))},
 ageBands:{create:[{code:'INFANT',minAgeYears:0,maxAgeYears:2},{code:'CHILD',minAgeYears:3,maxAgeYears:11},{code:'ADULT',minAgeYears:12,maxAgeYears:null}]},
 media:{create:{role:'COVER',sourceUrl:'http://localhost:3007/audit-cover.svg',mimeType:'image/svg+xml',altText:'Audit tour cover'}},
 basePrices:{create:[['ADULT','100'],['CHILD','50'],['INFANT','0']].map(([chargeUnit,amount])=>({chargeUnit,amount,createdByUserId:fx.admin.id}))},
 availabilityPolicy:{create:{serviceMode:'DATE_ONLY',timeZone:'Africa/Cairo',localStartTime:'09:00',capacityMode:'UNLIMITED'}},
 operatingSeasons:{create:{startDate:new Date('2026-01-01'),endDate:new Date('2030-01-01'),weekdays:[0,1,2,3,4,5,6]}}
}});}
async function open(page,id){await page.goto('/products?productId='+id);await expect(page.getByRole('dialog')).toBeVisible();await expect(page.locator('#basics-name')).toBeVisible();}
const tab=(page,name)=>page.getByRole('dialog').getByRole('tab',{name,exact:true});
const save=page=>page.getByRole('dialog').locator('[data-slot="dialog-footer"]').getByRole('button',{name:'Save changes',exact:true});
async function shot(page,name){await page.screenshot({path:test.info().outputPath(name+'.png'),animations:'disabled'});}
async function visibleControls(page){return page.getByRole('dialog').evaluate(el=>({text:el.innerText,buttons:[...el.querySelectorAll('button')].filter(b=>b.getClientRects().length).map(b=>({text:b.innerText,label:b.getAttribute('aria-label'),disabled:b.disabled})),fields:[...el.querySelectorAll('input,textarea,select')].filter(b=>b.getClientRects().length).map(b=>({tag:b.tagName,id:b.id,name:b.name,type:b.type,value:b.value,required:b.required,min:b.min,max:b.max,label:b.labels?.[0]?.innerText}))}));}
test.beforeEach(async({page})=>{page.setDefaultTimeout(7000);await resetAuthRateLimits(db);await page.route('**/audit-cover.svg',r=>r.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="800" height="500"><path fill="#e2ce9f" d="M0 0h800v500H0z"/><path fill="#7c7156" d="m100 400 200-300 200 300z"/></svg>'}));await login(page);});
test.afterAll(async()=>{await db.$disconnect();});

test("the create tour backdrop closes a clean form and guards unsaved changes", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await open(page, "new");
  const editor = page.getByRole("dialog", { name: "Create new tour" });
  await expect(editor.locator("#basics-category")).toHaveAttribute("data-value", /.+/);
  await page.mouse.click(4, 360);
  await expect(editor).toBeHidden();
  await expect(page.getByRole("dialog", { name: "Close this form?" })).toHaveCount(0);

  await page.getByRole("button", { name: "New Product" }).click();
  await editor.locator("#basics-name").fill("Unsaved mobile tour");
  await page.mouse.click(4, 360);
  const confirmation = page.getByRole("dialog", { name: "Close this form?" });
  await confirmation.getByRole("button", { name: "Keep editing" }).click();
  await expect(page.locator('[data-slot="dialog-overlay"]')).toHaveCount(1);
  await expect(editor.locator("#basics-name")).toHaveValue("Unsaved mobile tour");
  await page.mouse.click(4, 360);
  await confirmation.getByRole("button", { name: "Close form" }).click();
  await expect(editor).toBeHidden();
});

test('Create: required, numeric bounds, whitespace, duplicate code, server retry and actual creation',async({page})=>{
 await open(page,'new');
 const create=page.getByRole('button',{name:'Create draft & continue',exact:true});
 await create.click();expect(await page.locator('#basics-name').evaluate(e=>e.validity.valueMissing)).toBe(true);
 await page.locator('#basics-name').fill('Audit creation '+randomUUID().slice(0,8));
 await selectOption(page.locator('#basics-category'),fx.category.id);
 for(const [id,value] of [['basics-duration','0'],['basics-duration','169'],['basics-cutoff','-1'],['basics-cutoff','169']]){await page.locator('#'+id).fill(value);await create.click();expect(await page.locator('#'+id).evaluate(e=>e.validity.valid),id+' '+value).toBe(false);await page.locator('#'+id).fill(id==='basics-duration'?'3':'2');}
 await page.locator('#basics-location').fill(' ');await create.click();await expect(page.getByRole('dialog').getByRole('alert')).toContainText('Please enter a service location');
 await page.locator('#basics-location').fill('Cairo');
 await page.locator('summary').filter({hasText:'Advanced: Custom tour code'}).click();
 await page.locator('#basics-code').fill(fx.ready.code);
 const duplicate=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/api/platform/catalog/products');await create.click();expect((await duplicate).status()).toBe(409);
 await expect(page.getByRole('dialog').getByRole('alert')).toContainText('already exists');
 const code='AUDIT_CREATE_'+randomUUID().slice(0,8).toUpperCase();await page.locator('#basics-code').fill(code);
 await page.route('**/api/platform/catalog/products',r=>r.request().method()==='POST'?r.fulfill({status:503,json:{message:'Temporary creation failure'}}):r.continue());
 await create.click();await expect(page.getByRole('dialog').getByRole('alert')).toContainText('Temporary creation failure');await expect(page.locator('#basics-code')).toHaveValue(code);
 await page.unroute('**/api/platform/catalog/products');
 let releaseCreate;
 const heldCreate = new Promise(resolve => { releaseCreate = resolve; });
 await page.route("**/api/platform/catalog/products", async route => {
   if (route.request().method() === "POST") await heldCreate;
   await route.continue();
 });
 const response=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/api/platform/catalog/products');
 try {
   await create.click();
   await expect(page.getByRole("button", { name: "Close dialog", exact: true })).toBeDisabled();
   await page.mouse.click(4, page.viewportSize().height / 2);
   await expect(page.getByRole("dialog", { name: "Create new tour" })).toBeVisible();
   await expect(page.getByRole("dialog", { name: "Close this form?" })).toHaveCount(0);
 } finally {
   releaseCreate();
 }
 expect((await response).status()).toBe(201);
 await expect(tab(page,'Pricing & add-ons')).toBeVisible();expect(await db.product.count({where:{code}})).toBe(1);record('create-complete',{code,text:await page.getByRole('dialog').innerText()});
});

test('Inventory every current tab, subtab and basic accordion, desktop and mobile accessibility',async({page})=>{
 const tour=await readyTour();await open(page,tour.id);
 const screens=[['Details & media',null],['Pricing & add-ons','Base & partner rates'],['Pricing & add-ons','Extra services (Add-ons)'],['Pricing & add-ons','Custom options & choices'],["Schedule & tour time slots",null],['Policies & access','Age & cancellation'],['Policies & access','Guides & languages'],['Policies & access','Partner access'],['Policies & access','Document requirements'],['Policies & access','Booking tags'],['Review & publish',null]];
 for(const [name,sub] of screens){await tab(page,name).click();if(sub)await tab(page,sub).click();await page.waitForTimeout(500);record('controls-'+(sub??name),await visibleControls(page));}
 for(const [width,height] of [[1440,1000],[390,844],[320,760]]){await page.setViewportSize({width,height});await tab(page,'Details & media').click();for(const section of ['Tour basics','Photos & gallery','Story & descriptions']){const b=page.getByRole('dialog').getByRole('button',{name:new RegExp(section)});if(await b.getAttribute('aria-expanded')!=='true')await b.click();await page.waitForTimeout(350);const metrics=await page.getByRole('dialog').evaluate(e=>({width:e.clientWidth,scroll:e.scrollWidth,document:document.documentElement.scrollWidth,viewport:innerWidth}));record('layout-'+width+'-'+section,{metrics});expect.soft(metrics.scroll).toBeLessThanOrEqual(metrics.width);if(width===390)await shot(page,'admin-'+section.replaceAll(/[^a-z]/gi,'-')+'-mobile');}}
 await page.setViewportSize({width:1440,height:1000});const result=await new AxeBuilder({page}).include('[role="dialog"]').withTags(['wcag2a','wcag2aa']).analyze();record('admin-axe',{violations:result.violations.map(v=>({id:v.id,impact:v.impact,description:v.description,nodes:v.nodes.map(n=>n.target)}))});expect.soft(result.violations.filter(v=>['critical','serious'].includes(v.impact))).toEqual([]);
});

test('Basic edit: invalid numeric values must show useful field errors',async({page})=>{
 const tour=await readyTour();await open(page,tour.id);const cutoff=page.locator('#basics-cutoff');
 await cutoff.fill('-1');await save(page).click();
 await expect(cutoff).toBeFocused();
 await expect(cutoff).toHaveAttribute('aria-invalid','true');
 await expect(cutoff).toHaveAccessibleDescription('Booking cutoff must be between 0 and 168 hours.');
 record('edit-negative-cutoff',{text:await page.getByRole('dialog').innerText(),focused:await page.evaluate(()=>document.activeElement?.id)});
 expect((await db.product.findUnique({where:{id:tour.id}})).bookingCutoffMinutes).toBe(120);
 await expect(page.getByRole('dialog').getByRole('alert')).toContainText('Booking cutoff must be between 0 and 168 hours.');
 await cutoff.fill('1.25');await save(page).click();
 await expect.poll(async()=>(await db.product.findUniqueOrThrow({where:{id:tour.id}})).bookingCutoffMinutes).toBe(75);
 await expect(cutoff).not.toHaveAttribute('aria-invalid','true');
});

test('Details: basics and content changed together must both persist and agree after reopen',async({page})=>{
 const tour=await readyTour();await open(page,tour.id);await page.locator('#basics-name').fill('Audit Basics Renamed');
 await page.getByRole('button',{name:/Story & descriptions/}).click();
 const content=page.locator('#product-content-form');await expect(content).toBeVisible();
 await content.locator('textarea').first().fill('Changed summary and basic name together.');await expect(content.locator('textarea').first()).toHaveValue('Changed summary and basic name together.');await save(page).click();await page.waitForTimeout(900);
 const saved=await db.product.findUniqueOrThrow({where:{id:tour.id},include:{translations:true}});record('basics-content-single-save',{savedName:saved.name,sourceName:saved.translations.find(t=>t.locale==='en')?.name,summary:saved.translations.find(t=>t.locale==='en')?.shortDescription});
 expect.soft(saved.name).toBe('Audit Basics Renamed');expect.soft(saved.translations.find(t=>t.locale==='en')?.shortDescription).toBe('Changed summary and basic name together.');
});

test('Unsaved content in language A must survive switching to language B and back',async({page})=>{
 const tour=await readyTour();await open(page,tour.id);await page.getByRole('button',{name:/Story & descriptions/}).click();const content=page.locator('#product-content-form');await expect(content).toBeVisible();
 await content.locator('textarea').first().fill('Unsaved English summary retained');
 const languageButtons=page.locator('#details-content button').filter({hasText:/\(ar\)/});await languageButtons.first().click();await page.waitForTimeout(250);
 await page.locator('#details-content button').filter({hasText:/\(en\)/}).first().click();await page.waitForTimeout(250);
 record('content-language-switch',{summary:await content.locator('textarea').first().inputValue(),alerts:await page.getByRole('alert').allTextContents()});
 expect.soft(await content.locator('textarea').first().inputValue()).toBe('Unsaved English summary retained');
});

test('Pricing: partial server failure preserves entered amounts and retry succeeds',async({page})=>{
 const tour=await readyTour();await open(page,tour.id);await tab(page,'Pricing & add-ons').click();const form=page.locator('#product-pricing-form');await expect(form).toBeVisible();
 record('price-inputs',await visibleControls(page));await form.locator('[name="amount_ADULT"]').fill('125');await form.locator('[name="amount_CHILD"]').fill('65');
 await page.route('**/api/platform/catalog/pricing/base',r=>r.request().postDataJSON().chargeUnit==='CHILD'?r.fulfill({status:503,json:{message:'Child price temporarily unavailable'}}):r.continue());
 await save(page).click();await expect(page.getByRole('dialog').getByRole('alert')).toContainText('Child price temporarily unavailable');
 record('partial-price-failure',{values:await form.locator('input').evaluateAll(es=>es.map(e=>({name:e.name,value:e.value}))),prices:await db.productBasePrice.findMany({where:{productId:tour.id,effectiveTo:null},select:{chargeUnit:true,amount:true}})});
 expect(await form.locator('[name="amount_CHILD"]').inputValue()).toBe('65');await page.unroute('**/api/platform/catalog/pricing/base');await save(page).click();await expect.poll(async()=>(await db.productBasePrice.findFirstOrThrow({where:{productId:tour.id,chargeUnit:'CHILD',effectiveTo:null}})).amount.toString()).toBe('65');
});

test('Options: global Save must not silently drop an open new option group',async({page})=>{
 const tour=await readyTour();await open(page,tour.id);await tab(page,'Pricing & add-ons').click();await tab(page,'Custom options & choices').click();await page.getByRole('button',{name:'Add option group',exact:true}).click();
 const form=page.locator('#pricing-options form').first();await expect(form).toBeVisible();record('open-option-group',await visibleControls(page));await form.locator('input').first().fill('Unsaved meal choice');await expect(form.locator('input').first()).toHaveValue('Unsaved meal choice');await save(page).click();await page.waitForTimeout(600);record('global-save-open-option',{groups:await db.productOptionGroup.findMany({where:{productId:tour.id},select:{label:true}}),text:await page.getByRole('dialog').innerText()});
 expect.soft(await db.productOptionGroup.count({where:{productId:tour.id,label:'Unsaved meal choice'}})).toBe(1);
});

test('Failed publication retry and published/unpublished partner visibility',async({page,browser})=>{
 const tour=await readyTour();await open(page,tour.id);await tab(page,'Review & publish').click();await expect(page.getByRole('button',{name:'Publish tour',exact:true})).toBeVisible();
 await page.route('**/api/platform/catalog/products/'+tour.id+'/status',r=>r.fulfill({status:503,json:{message:'Publication temporarily unavailable'}}));await page.getByRole('button',{name:'Publish tour',exact:true}).click();await expect(page.getByRole('alert').filter({hasText:'Publication temporarily unavailable'})).toBeVisible();expect((await db.product.findUniqueOrThrow({where:{id:tour.id}})).status).toBe('DRAFT');
 await page.unroute('**/api/platform/catalog/products/'+tour.id+'/status');await page.getByRole('button',{name:'Publish tour',exact:true}).click();await expect.poll(async()=>(await db.product.findUniqueOrThrow({where:{id:tour.id}})).status).toBe('PUBLISHED');
 const ctx=await browser.newContext({baseURL:'http://localhost:3007'});const partner=await ctx.newPage();await login(partner,fx.partner);const catalog=async()=>{const r=await partner.request.get('/api/partner/catalog?paged=1&search='+tour.code);return(await r.json()).data.items};expect((await catalog()).some(t=>t.id===tour.id)).toBe(true);
 await page.getByRole('button',{name:'Unpublish Tour',exact:true}).click();await expect.poll(async()=>(await db.product.findUniqueOrThrow({where:{id:tour.id}})).status).toBe('UNPUBLISHED');expect((await catalog()).some(t=>t.id===tour.id)).toBe(false);await ctx.close();
});

test('Permissions: partner cannot create, edit, price or publish an admin tour',async({page,browser})=>{
 const tour=await readyTour();const ctx=await browser.newContext({baseURL:'http://localhost:3007'});const partner=await ctx.newPage();await login(partner,fx.partner);
 for(const [path,method,data]of [['/api/platform/catalog/products','POST',{code:'ILLEGAL',name:'Illegal',categoryId:fx.category.id,serviceLocation:'Cairo',bookingUnit:'PER_PERSON'}],['/api/platform/catalog/products/'+tour.id,'PATCH',{name:'Illegal'}],['/api/platform/catalog/pricing/base','POST',{productId:tour.id,chargeUnit:'ADULT',amount:'1'}],['/api/platform/catalog/products/'+tour.id+'/status','POST',{status:'PUBLISHED'}]]){const r=await partner.request.fetch(path,{method,headers:origin,data});record('role-denied-'+method+'-'+path,{status:r.status(),body:await r.json()});expect(r.status()).toBe(403);}
 expect((await db.product.findUniqueOrThrow({where:{id:tour.id}})).name).toBe(tour.name);await ctx.close();
});

test('Category: a hyphenated name must generate a valid category code',async({page})=>{
 await open(page,'new');
 for(const name of ['Audit-City-'+randomUUID().slice(0,8),'رحلات القاهرة '+randomUUID().slice(0,8)]){
  await page.getByRole('button',{name:'New category',exact:true}).click();await page.locator('#new-cat-name').fill(name);
  const response=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/api/platform/catalog/categories');await page.getByRole('button',{name:'Create category',exact:true}).click();const result=await response;expect(result.status(),await result.text()).toBe(201);
  const category=(await result.json()).data;expect(category.code).toMatch(/^[A-Z][A-Z0-9_]*$/);await expect(page.locator('#basics-category')).toHaveAttribute('data-value',category.id);record('generated-category',{name,code:category.code});
 }
});

test('Concurrent basic editors must not silently revert another administrators save',async({page,context})=>{
 const tour=await readyTour();await open(page,tour.id);const other=await context.newPage();await open(other,tour.id);await page.locator('#basics-name').fill('First editor new name');const first=page.waitForResponse(r=>r.request().method()==='PATCH'&&new URL(r.url()).pathname.endsWith(tour.id));await save(page).click();expect((await first).ok()).toBe(true);await expect.poll(async()=>(await db.product.findUniqueOrThrow({where:{id:tour.id}})).name).toBe('First editor new name');await other.locator('#basics-location').fill('Luxor, Egypt');const second=other.waitForResponse(r=>r.request().method()==='PATCH'&&new URL(r.url()).pathname.endsWith(tour.id));await save(other).click();await second;const saved=await db.product.findUniqueOrThrow({where:{id:tour.id}});record('concurrent-basics',{name:saved.name,location:saved.serviceLocation,alerts:await other.getByRole('alert').allTextContents()});expect.soft(saved.name).toBe('First editor new name');await other.close();
});

test("the edit tour backdrop, Escape and Close protect unsaved basics", async ({ page }) => {
  const tour = await readyTour();
  const confirmation = page.getByRole("dialog", { name: "Close this form?" });
  const clickBackdrop = () => page.mouse.click(4, page.viewportSize().height / 2);
  await open(page, tour.id);
  await clickBackdrop();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await open(page, tour.id);
  const name = page.locator("#basics-name");
  await name.fill("Unsaved close guard name");
  await page.keyboard.press("Escape");
  await expect(confirmation).toBeVisible();
  await confirmation.getByRole("button", { name: "Keep editing" }).click();
  await expect(page.locator('[data-slot="dialog-overlay"]')).toHaveCount(1);
  await expect(name).toHaveValue("Unsaved close guard name");

  await clickBackdrop();
  await expect(confirmation).toBeVisible();
  await confirmation.getByRole("button", { name: "Keep editing" }).click();
  await expect(page.locator('[data-slot="dialog-overlay"]')).toHaveCount(1);
  await expect(name).toHaveValue("Unsaved close guard name");

  await page.getByRole("button", { name: "Close dialog", exact: true }).click();
  await confirmation.getByRole("button", { name: "Close form", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect((await db.product.findUniqueOrThrow({ where: { id: tour.id } })).name).toBe(tour.name);
});

test('Sweep: template, requirement toggle, option rename, activation and delete confirmations',async({page})=>{
 const tour=await readyTour();await open(page,tour.id);await tab(page,'Pricing & add-ons').click();await tab(page,'Custom options & choices').click();await page.getByRole('button',{name:'Use template',exact:true}).first().click();await expect.poll(async()=>await db.productOptionChoice.count({where:{group:{productId:tour.id}}})).toBe(4);const group=await db.productOptionGroup.findFirstOrThrow({where:{productId:tour.id}});await page.getByRole('button',{name:'Make optional',exact:true}).click();await expect.poll(async()=>(await db.productOptionGroup.findUniqueOrThrow({where:{id:group.id}})).isRequired).toBe(false);await page.getByRole('button',{name:'Make required',exact:true}).click();await page.getByRole('button',{name:'Rename choice',exact:true}).first().click();const rename=page.locator('#pricing-options form').filter({has:page.getByRole('button',{name:'Save',exact:true})});await rename.locator('input').fill('Renamed meal');await rename.getByRole('button',{name:'Save',exact:true}).click();await expect.poll(async()=>await db.productOptionChoice.count({where:{groupId:group.id,label:'Renamed meal'}})).toBe(1);await page.getByRole('button',{name:'Deactivate',exact:true}).first().click();await expect.poll(async()=>(await db.productOptionGroup.findUniqueOrThrow({where:{id:group.id}})).isActive).toBe(false);await page.getByRole('button',{name:'Activate',exact:true}).first().click();await page.getByRole('button',{name:'Delete choice',exact:true}).first().click();await page.getByRole('alertdialog').getByRole('button',{name:'Delete choice',exact:true}).click();await expect.poll(async()=>await db.productOptionChoice.count({where:{groupId:group.id}})).toBe(3);await page.getByRole('button',{name:'Delete option group',exact:true}).click();await page.getByRole('alertdialog').getByRole('button',{name:'Delete group',exact:true}).click();await expect.poll(async()=>await db.productOptionGroup.count({where:{id:group.id}})).toBe(0);
});

test('Sweep: tags create, edit, partner visibility, deactivate and delete',async({page,browser})=>{
 const tour=await readyTour();await open(page,tour.id);await tab(page,'Policies & access').click();await tab(page,'Booking tags').click();await page.getByRole('button',{name:'Create Tag',exact:true}).click();const label=page.locator('#policies-tags input[placeholder*="Vegetarian"]');await label.fill('Audit Tag '+tour.code);await label.fill('Audit Tag '+tour.code);await page.getByRole('button',{name:'Save tag',exact:true}).click();await expect.poll(async()=>await db.bookingTag.count({where:{label:'Audit Tag '+tour.code}})).toBe(1);const tag=await db.bookingTag.findFirstOrThrow({where:{label:'Audit Tag '+tour.code}});await page.getByRole('textbox',{name:'Search tags',exact:true}).fill(tour.code);await expect(page.locator('#policies-tags button[title="Edit tag"]')).toHaveCount(1);await page.locator('#policies-tags button[title="Edit tag"]').first().click();await label.fill('Audit edited '+tour.code);await page.getByRole('button',{name:'Update tag',exact:true}).click();await expect.poll(async()=>(await db.bookingTag.findUniqueOrThrow({where:{id:tag.id}})).label).toBe('Audit edited '+tour.code);const ctx=await browser.newContext({baseURL:'http://localhost:3007'});const p=await ctx.newPage();await login(p,fx.partner);const tags=await p.request.get('/api/partner/booking-tags');expect(JSON.stringify((await tags.json()).data)).toContain('Audit edited '+tour.code);await page.locator('#policies-tags button[title="Edit tag"]').first().click();await page.locator('#tag-is-active').uncheck();await page.getByRole('button',{name:'Update tag',exact:true}).click();await expect.poll(async()=>(await db.bookingTag.findUniqueOrThrow({where:{id:tag.id}})).isActive).toBe(false);await page.getByRole('button',{name:'Delete tag',exact:true}).click();await page.getByRole('alertdialog').getByRole('button',{name:'Delete tag',exact:true}).click();await expect.poll(async()=>await db.bookingTag.count({where:{id:tag.id}})).toBe(0);await ctx.close();
});

test('Sweep: media delete and cover removal confirmations, publish blocker and keyboard tabs',async({page})=>{
 const tour=await readyTour();await db.productMedia.create({data:{productId:tour.id,role:'GALLERY',sourceUrl:'http://localhost:3007/audit-cover.svg',mimeType:'image/svg+xml',altText:'Delete gallery audit'}});await open(page,tour.id);await page.getByRole('button',{name:/Photos & gallery/}).click();await page.locator('#details-media button[title="Delete photo"]').click();await page.getByRole('alertdialog').getByRole('button',{name:'Delete photo',exact:true}).click();await expect.poll(async()=>await db.productMedia.count({where:{productId:tour.id,role:'GALLERY'}})).toBe(0);await page.getByRole('button',{name:'Remove cover',exact:true}).click();await page.getByRole('alertdialog').getByRole('button',{name:'Remove cover',exact:true}).click();await expect.poll(async()=>await db.productMedia.count({where:{productId:tour.id,role:'COVER'}})).toBe(0);await tab(page,'Details & media').press('End');await expect(tab(page,'Review & publish')).toBeFocused();await expect(page.getByRole('button',{name:'Publish tour',exact:true})).toHaveCount(0);await page.getByRole('button',{name:'Fix now',exact:true}).click();await expect(tab(page,'Details & media')).toHaveAttribute('aria-selected','true');await expect(page.locator('#details-media')).toBeVisible();await tab(page,'Details & media').press('ArrowRight');await expect(tab(page,'Pricing & add-ons')).toBeFocused();
});

test('Sweep: partner price override Save, effective price and Use default fallback',async({page})=>{
 const tour=await readyTour();await open(page,tour.id);await tab(page,'Pricing & add-ons').click();await expect(page.locator('#product-pricing-form')).toBeVisible();await page.locator('#pricing-rates summary').filter({hasText:'Partner-specific prices'}).click();await selectOption(page.locator('#pricing-partner'),fx.company.id);await expect(page.locator('#override-ADULT')).toBeVisible();await page.locator('#override-ADULT').fill('72.50');await page.locator('#override-ADULT').fill('72.50');await save(page).click();await expect.poll(async()=>await db.partnerProductPriceOverride.count({where:{productId:tour.id,partnerCompanyId:fx.company.id,effectiveTo:null}})).toBe(1);await expect(page.locator('#pricing-rates')).toContainText('72.50');await page.getByRole('button',{name:'Use default',exact:true}).click();await expect.poll(async()=>await db.partnerProductPriceOverride.count({where:{productId:tour.id,partnerCompanyId:fx.company.id,effectiveTo:null}})).toBe(0);record('partner-override-ui',{text:await page.locator('#pricing-rates').innerText()});
});

test('Documents and age policies round trip through real admin and partner endpoints',async({page,browser})=>{
 const tour=await readyTour();const requirements=[{code:'PASSPORT',title:'Passport scan',scope:'PASSENGER',isRequired:true,adultRequirement:'REQUIRED',childRequirement:'OPTIONAL',infantRequirement:'NOT_REQUIRED',allowMultiple:false,allowedMimeTypes:['application/pdf'],maxSizeBytes:1024000,visibility:'PARTNER_AND_PLATFORM',isActive:true,sortOrder:0},{code:'INTERNAL',title:'Internal record',scope:'BOOKING',isRequired:false,adultRequirement:'NOT_REQUIRED',childRequirement:'NOT_REQUIRED',infantRequirement:'NOT_REQUIRED',allowMultiple:false,allowedMimeTypes:['application/pdf'],maxSizeBytes:1024000,visibility:'PLATFORM_ONLY',isActive:true,sortOrder:1}];const r=await page.request.put('/api/platform/catalog/products/'+tour.id+'/document-requirements',{headers:origin,data:requirements});expect(r.ok(),await r.text()).toBe(true);await db.product.update({where:{id:tour.id},data:{status:'PUBLISHED'}});
 const ctx=await browser.newContext({baseURL:'http://localhost:3007'});const partner=await ctx.newPage();await login(partner,fx.partner);
 const docs=await partner.request.get('/api/partner/bookings/products/'+tour.id+'/document-requirements');expect(docs.ok(),await docs.text()).toBe(true);const body=(await docs.json()).data;record('partner-document-visibility',{body});expect(body.map(r=>r.code)).toEqual(['PASSPORT']);expect(body[0].adultRequirement).toBe('REQUIRED');expect(body[0].childRequirement).toBe('OPTIONAL');expect(body[0].infantRequirement).toBe('NOT_REQUIRED');
 const ages=await partner.request.get('/api/partner/bookings/products/'+tour.id+'/age-bands');expect(ages.ok()).toBe(true);expect((await ages.json()).data.map(r=>r.code).sort()).toEqual(['ADULT','CHILD','INFANT']);await ctx.close();
});

test('Extended: schedule conflict retry must retain another admins extra date',async({page})=>{
 const tour=await readyTour();await db.product.update({where:{id:tour.id},data:{status:'PUBLISHED'}});await open(page,tour.id);await tab(page,"Schedule & tour time slots").click();await expect(page.locator('#product-availability-form')).toBeVisible();
 await page.getByLabel('Season end date (optional)',{exact:false}).fill('2029-12-31');await page.getByLabel('Season end date (optional)',{exact:false}).blur();
 const path='/api/platform/catalog/products/'+tour.id+'/availability';const current=(await(await page.request.get(path)).json()).data;const {policy,seasons,departureRules,departureExceptions}=current;const changed={policy,seasons,departureRules,departureExceptions,dateOverrides:[...current.dateOverrides,{serviceDate:'2027-06-20',state:'BLOCKED',capacityLimit:null,reason:'Other administrator closed this date'}]};const first=await page.request.put(path,{headers:origin,data:{...changed,expectedUpdatedAt:current.updatedAt,reason:'Other administrator closes a date'}});expect(first.ok(),await first.text()).toBe(true);
 const conflict=page.waitForResponse(r=>r.request().method()==='PUT'&&new URL(r.url()).pathname===path);await save(page).click();expect((await conflict).status()).toBe(409);await page.waitForTimeout(700);
 const retry=page.waitForResponse(r=>r.request().method()==='PUT'&&new URL(r.url()).pathname===path);await save(page).click();const r=await retry;const after=(await(await page.request.get(path)).json()).data;record('schedule-conflict-retry',{status:r.status(),dateOverrides:after.dateOverrides});expect.soft(after.dateOverrides.some(d=>d.serviceDate==='2027-06-20'&&d.state==='BLOCKED')).toBe(true);
});

test('Extended: local option buttons create a required group and included choice for partner',async({page,browser})=>{
 const tour=await readyTour();await open(page,tour.id);await tab(page,'Pricing & add-ons').click();await tab(page,'Custom options & choices').click();await page.waitForTimeout(600);await page.getByRole('button',{name:'Add option group',exact:true}).click();await page.locator('#pricing-options input[name=label]').pressSequentially('Meals',{delay:80});record('first-option-input',{typed:'Meals',actual:await page.locator('#pricing-options input[name=label]').inputValue()});expect.soft(await page.locator('#pricing-options input[name=label]').inputValue()).toBe('Meals');await page.locator('#pricing-options input[name=label]').fill('Meal choice');await page.getByRole('button',{name:'Create option group',exact:true}).click();await expect(page.getByRole('button',{name:'Add choice',exact:true})).toBeVisible();await page.getByRole('button',{name:'Add choice',exact:true}).click();await page.locator('#pricing-options input[name=label]').fill('Vegetarian meal');await page.getByRole('button',{name:'Create choice',exact:true}).click();await expect.poll(async()=>await db.productOptionChoice.count({where:{group:{productId:tour.id},label:'Vegetarian meal',isIncluded:true}})).toBe(1);
 await db.product.update({where:{id:tour.id},data:{status:'PUBLISHED'}});const ctx=await browser.newContext({baseURL:'http://localhost:3007'});const p=await ctx.newPage();await login(p,fx.partner);const r=await p.request.get('/api/partner/bookings/products/'+tour.id+'/options');expect(r.ok(),await r.text()).toBe(true);const body=(await r.json()).data;record('local-options-partner',{body});expect(JSON.stringify(body)).toContain('Vegetarian meal');await ctx.close();
});

test('Extended: age bands save through footer and become partner passenger ranges',async({page,browser})=>{
 const tour=await readyTour();await open(page,tour.id);await tab(page,'Policies & access').click();await page.getByLabel('Infant maximum age (years)',{exact:true}).fill('3');await page.getByLabel('Child maximum age (years)',{exact:true}).fill('12');await save(page).click();await expect.poll(async()=>(await db.productAgeBand.findUniqueOrThrow({where:{productId_code:{productId:tour.id,code:'ADULT'}}})).minAgeYears).toBe(13);await db.product.update({where:{id:tour.id},data:{status:'PUBLISHED'}});const ctx=await browser.newContext({baseURL:'http://localhost:3007'});const p=await ctx.newPage();await login(p,fx.partner);const r=await p.request.get('/api/partner/bookings/products/'+tour.id+'/age-bands');record('edited-age-ranges-partner',{body:await r.json()});expect(r.ok()).toBe(true);await ctx.close();
});

test('Extended: document add, save, deactivate and reactivate use real APIs',async({page})=>{
 const tour=await readyTour();await open(page,tour.id);await tab(page,'Policies & access').click();await tab(page,'Document requirements').click();await page.getByRole('button',{name:'Add document rule',exact:true}).click();const form=page.locator('#product-document-requirements-form');await form.getByRole('textbox').nth(0).fill('PASSPORT');await form.getByRole('textbox').nth(1).fill('Passport scan');await save(page).click();await expect.poll(async()=>await db.productDocumentRequirement.count({where:{productId:tour.id,isActive:true}})).toBe(1);await page.getByRole('button',{name:'Deactivate',exact:true}).click();await save(page).click();await expect.poll(async()=>await db.productDocumentRequirement.count({where:{productId:tour.id,isActive:true}})).toBe(0);await page.getByLabel('Show inactive',{exact:false}).check();await page.getByRole('button',{name:'Activate',exact:true}).click();await save(page).click();await expect.poll(async()=>await db.productDocumentRequirement.count({where:{productId:tour.id,isActive:true}})).toBe(1);record('document-ui-lifecycle',{text:await form.innerText()});
});

test('Extended: cover replacement, gallery upload and set as cover use real APIs',async({page})=>{
 const req=createRequire(new URL('../apps/api/package.json',import.meta.url));const sharp=(await import(pathToFileURL(req.resolve('sharp')).href)).default;const buffer=await sharp({create:{width:128,height:80,channels:3,background:'blue'}}).png().toBuffer();const tour=await readyTour();await open(page,tour.id);await page.getByRole('button',{name:/Photos & gallery/}).click();await page.getByRole('button',{name:'Replace photo',exact:true}).click();await page.locator('#product-cover-media-form input[type=file]').setInputFiles({name:'audit-cover.png',mimeType:'image/png',buffer});await expect(page.getByRole('button',{name:'Save cover photo',exact:true})).toBeEnabled();await page.getByRole('button',{name:'Save cover photo',exact:true}).click();await expect.poll(async()=>(await db.productMedia.findFirst({where:{productId:tour.id,role:'COVER'}}))?.sourceUrl).toMatch(/fp_.*\.webp/);

 await page.getByRole('button',{name:'Add photo',exact:true}).click();
 let releaseUpload;
 const uploadGate = new Promise(resolve => { releaseUpload=resolve; });
 await page.route('**/api/platform/catalog/media/upload', async route => {
  const response=await route.fetch(); await uploadGate; await route.fulfill({response});
 });
 try {
  await page.locator('#product-add-gallery-form input[type=file]').setInputFiles({name:'audit-gallery.png',mimeType:'image/png',buffer});
  const caption=page.locator('#product-add-gallery-form').getByRole('textbox').first();
  await caption.fill('Audit gallery caption');
  await expect(page.getByRole('button',{name:'Add to gallery',exact:true})).toBeDisabled();
  await expect(page.locator('#product-tab-0')).toBeDisabled();
  releaseUpload(); await expect(page.getByRole('button',{name:'Add to gallery',exact:true})).toBeEnabled();
  await expect(caption).toHaveValue('Audit gallery caption');
  await page.getByRole('button',{name:'Add to gallery',exact:true}).click();
 } finally { releaseUpload(); }
 await expect.poll(()=>db.productMedia.count({where:{productId:tour.id,role:'GALLERY'}})).toBe(1);
 await page.getByRole('button',{name:'Set as cover',exact:true}).click();
 await expect.poll(async()=>(await db.productMedia.findFirstOrThrow({where:{productId:tour.id,role:'COVER'}})).altText).toBe('Audit gallery caption');
 record('media-ui-lifecycle',{items:await db.productMedia.findMany({where:{productId:tour.id}})});
});

test('Category loading recovery and expired-session creation retain entered details',async({page})=>{
 await page.route('**/api/platform/catalog/categories',r=>r.fulfill({status:503,json:{message:'Categories temporarily unavailable'}}));await page.goto('/products?productId=new');await expect(page.getByRole('dialog').getByRole('alert')).toBeVisible();await expect(page.getByRole('button',{name:'Create draft & continue',exact:true})).toBeDisabled();await page.unroute('**/api/platform/catalog/categories');await page.getByRole('button',{name:'Retry',exact:true}).click();await expect(page.getByRole('button',{name:'Create draft & continue',exact:true})).toBeEnabled();await page.locator('#basics-name').fill('Keep my session expiry draft');await page.route('**/api/platform/catalog/products',r=>r.request().method()==='POST'?r.fulfill({status:401,json:{message:'Authentication is required.',requestId:'audit-expired-session'}}):r.continue());await page.getByRole('button',{name:'Create draft & continue',exact:true}).click();await expect(page.locator('#basics-name')).toHaveValue('Keep my session expiry draft');await expect(page).toHaveURL(/\/products/);record('expired-create-session',{alerts:await page.getByRole('alert').allTextContents()});expect((await page.getByRole('alert').allTextContents()).join(' ')).toMatch(/session.*expired|sign in|Authentication/i);
});

test('Extended: blank cutoff must remain blank after reopening and unrelated save',async({page})=>{
 const tour=await readyTour();await open(page,tour.id);await page.locator('#basics-cutoff').fill('');const write=page.waitForResponse(r=>r.request().method()==='PATCH'&&new URL(r.url()).pathname.endsWith(tour.id));await save(page).click();expect((await write).ok()).toBe(true);expect((await db.product.findUniqueOrThrow({where:{id:tour.id}})).bookingCutoffMinutes).toBe(null);await open(page,tour.id);record('null-cutoff-reopen',{shown:await page.locator('#basics-cutoff').inputValue()});expect.soft(await page.locator('#basics-cutoff').inputValue()).toBe('');await page.locator('#basics-location').fill('Luxor, Egypt');const rewrite=page.waitForResponse(r=>r.request().method()==='PATCH'&&new URL(r.url()).pathname.endsWith(tour.id));await save(page).click();await rewrite;const saved=await db.product.findUniqueOrThrow({where:{id:tour.id}});record('null-cutoff-unrelated-save',{cutoff:saved.bookingCutoffMinutes});expect.soft(saved.bookingCutoffMinutes).toBe(null);
});

test('Extended: partner can submit a new tour at its contracted rate with clear guest validation',async({page,browser})=>{
 const tour=await readyTour();await db.partnerProductPriceOverride.create({data:{productId:tour.id,partnerCompanyId:fx.company.id,chargeUnit:'ADULT',amount:'75.50',createdByUserId:fx.admin.id}});await db.product.update({where:{id:tour.id},data:{status:'PUBLISHED'}});const ctx=await browser.newContext({baseURL:'http://localhost:3007'});const p=await ctx.newPage();p.setDefaultTimeout(9000);await login(p,fx.partner);await p.goto('/partner/products');await p.getByRole('textbox',{name:'Search tours',exact:true}).fill(tour.code);const card=p.locator('[data-slot=card]').filter({has:p.getByRole('heading',{name:tour.name,exact:true})});await expect(card).toHaveCount(1);await expect(card).toContainText('75.50');await card.getByRole('button',{name:'Book Experience',exact:true}).click();await p.locator('#service-date').fill(new Date(Date.now()+15*86400000).toISOString().slice(0,10));await p.locator('#service-date').blur();await p.getByRole('button',{name:'Continue to guest details',exact:true}).click();await p.getByRole('button',{name:'Book now',exact:true}).click();await expect(p.getByRole('alert')).toContainText('lead guest');await expect(p.locator('#lead-name')).toBeFocused();await p.locator('#lead-name').fill('Audit Contract Traveler');await p.getByRole('textbox',{name:'WhatsApp number',exact:true}).fill('123456789');await expect(p.locator('#lead-name')).toHaveValue('Audit Contract Traveler');await p.locator('#pickup-hotel').fill('Audit Contract Hotel');const submitted=p.waitForResponse(r=>r.request().method()==='POST'&&/\/drafts\/.+\/submit$/.test(new URL(r.url()).pathname));await p.getByRole('button',{name:'Book now',exact:true}).click();const r=await submitted;record('partner-end-to-end-submit',{status:r.status(),body:await r.json(),text:await p.getByRole('dialog').innerText().catch(()=>p.locator('main').innerText())});expect(r.ok(),await r.text()).toBe(true);const booking=await db.booking.findFirstOrThrow({where:{productId:tour.id,partnerCompanyId:fx.company.id}});expect(booking.approvalStatus).toBe('SUBMITTED');await ctx.close();
});

test('Language drafts save together and a partial failure retains the remaining language for retry', async ({page}) => {
 const tour=await readyTour(); await open(page,tour.id); await page.getByRole('button',{name:/Story & descriptions/}).click();
 const form=page.locator('#product-content-form'); await expect(form).toBeVisible();
 await form.locator('textarea').first().fill('English summary in one save');
 await page.locator('#details-content button').filter({hasText:/\(ar\)/}).first().click();
 await form.locator('textarea').first().fill('ملخص عربي محفوظ دون فقدان');
 await page.route('**/translations/ar', route => route.request().method()==='PUT' ? route.fulfill({status:503,json:{message:'Arabic content temporarily unavailable. Please retry.'}}) : route.continue());
 await save(page).click(); await expect(page.getByRole('alert').filter({hasText:'Arabic content temporarily unavailable'}).first()).toBeVisible();
 await expect(form.locator('textarea').first()).toHaveValue('ملخص عربي محفوظ دون فقدان');
 expect((await db.productTranslation.findUniqueOrThrow({where:{productId_locale:{productId:tour.id,locale:'en'}}})).shortDescription).toBe('English summary in one save');
 await page.unroute('**/translations/ar'); await save(page).click();
 await expect.poll(async()=>(await db.productTranslation.findUniqueOrThrow({where:{productId_locale:{productId:tour.id,locale:'ar'}}})).shortDescription).toBe('ملخص عربي محفوظ دون فقدان');
 await tab(page,'Pricing & add-ons').click(); await expect(tab(page,'Pricing & add-ons')).toHaveAttribute('aria-selected','true');
});

test('Failed option footer save keeps its complete draft and succeeds on retry', async ({page}) => {
 const tour=await readyTour(); await open(page,tour.id); await tab(page,'Pricing & add-ons').click(); await tab(page,'Custom options & choices').click();
 await page.getByRole('button',{name:'Add option group',exact:true}).click(); const form=page.locator('#pricing-options form').first();
 await form.locator('[name=label]').fill('Meal preference');
 await page.route('**/options', route=>route.request().method()==='POST'?route.fulfill({status:503,json:{message:'Options temporarily unavailable. Please retry.'}}):route.continue());
 await save(page).click(); await expect(page.getByRole('alert').filter({hasText:'Options temporarily unavailable'}).first()).toBeVisible();
 await expect(form.locator('[name=label]')).toHaveValue('Meal preference'); expect(await db.productOptionGroup.count({where:{productId:tour.id}})).toBe(0);
 await page.unroute('**/options'); await save(page).click(); await expect.poll(()=>db.productOptionGroup.count({where:{productId:tour.id,label:'Meal preference'}})).toBe(1);
 await tab(page,"Schedule & tour time slots").click(); await expect(tab(page,"Schedule & tour time slots")).toHaveAttribute('aria-selected','true');
});

test('A story conflict cannot be bypassed by retry, and explicit language reload recovers', async ({page,context}) => {
 const tour=await readyTour(); await open(page,tour.id); await page.getByRole('button',{name:/Story & descriptions/}).click();
 const other=await context.newPage(); await open(other,tour.id); await other.getByRole('button',{name:/Story & descriptions/}).click();
 const first=page.locator('#product-content-form textarea').first(), stale=other.locator('#product-content-form textarea').first();
 await first.fill('Latest administrator story'); await stale.fill('Old administrator story'); await save(page).click();
 await expect.poll(async()=>(await db.productTranslation.findUniqueOrThrow({where:{productId_locale:{productId:tour.id,locale:'en'}}})).shortDescription).toBe('Latest administrator story');
 for(let attempt=0;attempt<2;attempt++) {
  const response=other.waitForResponse(r=>r.request().method()==='PUT'&&r.url().includes('/translations/en')); await save(other).click(); expect((await response).status()).toBe(409); await expect(stale).toHaveValue('Old administrator story');
  await expect(save(other)).toBeEnabled();
 }
 await other.getByRole('button',{name:'Load latest language content',exact:true}).click(); await other.getByRole('alertdialog').getByRole('button',{name:'Load latest language content',exact:true}).click();
 await expect(stale).toHaveValue('Latest administrator story'); await stale.fill('Reviewed and merged story'); await save(other).click();
 await expect.poll(async()=>(await db.productTranslation.findUniqueOrThrow({where:{productId_locale:{productId:tour.id,locale:'en'}}})).shortDescription).toBe('Reviewed and merged story'); await other.close();
});

test('Readiness and document success describe the checks and actual enforcement', async ({page}) => {
 const tour=await readyTour(); await open(page,tour.id); await tab(page,'Review & publish').click();
 await expect(page.getByRole('dialog')).toContainText('Required publication checks passed'); await expect(page.getByRole('dialog')).not.toContainText('100%');
 await expect(page.getByRole('button',{name:'Review partner access',exact:false})).toBeVisible();
 await tab(page,'Policies & access').click(); await tab(page,'Document requirements').click(); await page.getByRole('button',{name:'Add document rule',exact:true}).click();
 const form=page.locator('#product-document-requirements-form'); await form.getByRole('textbox').nth(0).fill('PASSPORT'); await form.getByRole('textbox').nth(1).fill('Passport copy'); await save(page).click();
 await expect(page.getByText(/Document requirements saved\. Confirmed bookings use these requirements/).first()).toBeVisible(); await expect(page.getByText(/Missing files trigger a warning 12 hours before departure/).first()).toBeVisible();
});

test('Partner add-on prices save from the footer and retain values after a server failure', async ({page}) => {
 const tour=await readyTour();
 const response=await page.request.post('/api/platform/catalog/products/'+tour.id+'/extra-services',{headers:origin,data:{label:'Hotel transfer',pricingUnit:'PER_BOOKING',amount:'30.00',isActive:true,partnerSelectable:true,eligibleAdults:true,eligibleChildren:true,eligibleInfants:false,minQuantity:1,maxQuantity:10,sortOrder:0}});
 expect(response.ok(),await response.text()).toBe(true); const service=(await response.json()).data;
 await open(page,tour.id); await tab(page,'Pricing & add-ons').click(); await tab(page,'Extra services (Add-ons)').click();
 await page.locator('[data-testid=extra-service-partner-prices] summary').first().click();
 await selectOption(page.getByRole('combobox',{name:'Partner for extra-service pricing',exact:true}),fx.company.id);
 await selectOption(page.getByRole('combobox',{name:'Extra service for Partner pricing',exact:true}),service.id);
 const amount=page.getByRole('textbox',{name:'Partner USD unit price',exact:true}); await expect(amount).toBeEnabled(); await amount.fill('22.50');
 const path='/api/platform/catalog/products/'+tour.id+'/extra-services/'+service.id+'/partner-prices/'+fx.company.id;
 await page.route('**'+path,route=>route.fulfill({status:503,json:{message:'Partner price temporarily unavailable'}}));
 await save(page).click(); await expect(page.getByRole('alert').filter({hasText:'Partner price temporarily unavailable'}).first()).toBeVisible(); await expect(amount).toHaveValue('22.50');
 await page.unroute('**'+path); const saved=page.waitForResponse(r=>new URL(r.url()).pathname===path&&r.request().method()==='PUT'); await save(page).click(); expect((await saved).ok()).toBe(true);
 await expect.poll(async()=>{const history=await page.request.get('/api/platform/catalog/products/'+tour.id+'/options/choices/'+service.id+'/history?partnerCompanyId='+fx.company.id);return (await history.json()).data.partnerPrices.find(p=>!p.effectiveTo)?.amount;}).toBe('22.50');
});

test('Arabic option titles generate valid codes and invalid API values identify their fields', async ({page}) => {
 const tour=await readyTour(); await open(page,tour.id); await tab(page,'Pricing & add-ons').click(); await tab(page,'Custom options & choices').click();
 await page.getByRole('button',{name:'Add option group',exact:true}).click(); await page.locator('#pricing-options input[name=label]').fill('اختيار الوجبة'); await save(page).click();
 await expect.poll(()=>db.productOptionGroup.count({where:{productId:tour.id,label:'اختيار الوجبة'}})).toBe(1);
 await page.getByRole('button',{name:'Add choice',exact:true}).click(); await page.locator('#pricing-options input[name=label]').fill('وجبة نباتية'); await save(page).click();
 await expect.poll(()=>db.productOptionChoice.count({where:{group:{productId:tour.id},label:'وجبة نباتية'}})).toBe(1);
 for(const [path,method,data,expected] of [
  ['/api/platform/catalog/products/'+tour.id,'PATCH',{bookingCutoffMinutes:-1},/Booking cutoff.*0.*168 hours/],
  ['/api/platform/catalog/pricing/base','POST',{productId:tour.id,chargeUnit:'ADULT',amount:'-2'},/USD price.*2 decimal/],
  ['/api/platform/catalog/products/'+tour.id+'/document-requirements','PUT',[{code:'bad-code',title:'x'}],/Code|Document title/],
 ]) {
  const response=await page.request.fetch(path,{method,headers:origin,data}); expect(response.status()).toBe(400); const body=await response.json(); expect(body.message).toMatch(expected); expect(body.issues.length).toBeGreaterThan(0);
 }
});
