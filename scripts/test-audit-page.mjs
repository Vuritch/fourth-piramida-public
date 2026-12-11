import assert from 'node:assert/strict';
import {before,after,beforeEach,afterEach,test} from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {chromium} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const webRequire=createRequire(path.join(root,'apps/web/package.json'));
const {build}=createRequire(fs.realpathSync(createRequire(path.join(root,'apps/api/package.json')).resolve('tsx')))('esbuild');
let browser,server,directory,base,page,context,errors;
before(async()=>{
 directory=fs.mkdtempSync(path.join(os.tmpdir(),'fp-audit-page-'));
 await build({entryPoints:[path.join(root,'scripts/audit-page-fixture.tsx')],outfile:path.join(directory,'fixture.js'),bundle:true,platform:'browser',format:'iife',jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'},nodePaths:[path.join(root,'apps/web/node_modules'),path.join(root,'node_modules')],plugins:[{name:'fixture',setup(builder){
  builder.onResolve({filter:/^@\//},args=>{const source=path.join(root,'apps/web',args.path.slice(2));return {path:[source,source+'.ts',source+'.tsx'].find(p=>fs.existsSync(p))};});
  builder.onResolve({filter:/^next\/(navigation|link)$/},args=>({path:args.path,namespace:'fixture'}));
  builder.onLoad({filter:/.*/,namespace:'fixture'},args=>({contents:args.path==='next/navigation'?'export const useRouter=()=>({refresh(){},push(){},replace(){}}),usePathname=()=>location.pathname;':'import {createElement} from "react";export default function Link({children,href,prefetch,...props}){return createElement("a",{...props,href},children);}',loader:'js',resolveDir:path.join(root,'apps/web')}));
 }}]});
 const postcss=createRequire(webRequire.resolve('@tailwindcss/postcss'))('postcss');
 const css=(await postcss([webRequire('@tailwindcss/postcss')({base:path.join(root,'apps/web')})]).process(fs.readFileSync(path.join(root,'apps/web/app/globals.css'),'utf8'),{from:path.join(root,'apps/web/app/globals.css')})).css;
 server=http.createServer((req,res)=>{const url=new URL(req.url,'http://fixture.invalid');res.setHeader('content-type',url.pathname==='/fixture.js'?'text/javascript':url.pathname==='/fixture.css'?'text/css':'text/html');res.end(url.pathname==='/fixture.js'?fs.readFileSync(path.join(directory,'fixture.js')):url.pathname==='/fixture.css'?css:'<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>Audit page regression fixture</title><link rel="stylesheet" href="/fixture.css"><style>body{font-family:system-ui}#root{padding:20px;max-width:1280px;margin:auto}</style></head><body><main id="root"></main><script src="/fixture.js"></script></body></html>');});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));base=`http://127.0.0.1:${server.address().port}`;
 browser=await chromium.launch({headless:true});
});
beforeEach(async()=>{context=await browser.newContext({viewport:{width:1280,height:960},timezoneId:'Africa/Cairo'});page=await context.newPage();page.setDefaultTimeout(7000);errors=[];page.on('pageerror',error=>errors.push(error.message));});
afterEach(async()=>{await context?.close();assert.deepEqual(errors,[]);});
after(async()=>{await browser?.close();if(server)await new Promise(resolve=>server.close(resolve));if(directory&&path.dirname(directory)===os.tmpdir()&&path.basename(directory).startsWith('fp-audit-page-'))fs.rmSync(directory,{recursive:true});});
async function open(query=''){await page.goto(base+'/audit?'+query);await page.locator('[data-audit-event]').waitFor();}
async function patch(data){await page.evaluate(data=>Object.assign(window.auditFixture,data),data);}

test('timeline previews only changed fields and inspector keeps all recorded changes',async()=>{
 await open();const row=page.locator('[data-audit-event]');assert.match(await row.innerText(),/Amendment requested/);assert.doesNotMatch(await row.innerText(),/Room number|AMENDMENT_REQUESTED|PARTNER_ADMIN/);
 assert.match(await row.innerText(),/1 more changes/);await row.getByRole('button',{name:'View details'}).click();
 const dialog=page.getByRole('dialog');assert.match(await dialog.innerText(),/Children/);assert.doesNotMatch(await dialog.innerText(),/Room number/);assert.match(await dialog.innerText(),/not applied by this request/);
});
test('whole-range totals are authoritative and timezone labels match the formatter',async()=>{
 await open();assert.match(await page.locator('main').innerText(),/Recorded events\s+200/);assert.match(await page.locator('main').innerText(),/Bookings and operations\s+190/);
 assert.match(await page.locator('[data-audit-event] time').innerText(),/11:00/);await page.getByRole('combobox',{name:'Event timezone'}).click();await page.getByRole('option',{name:'UTC',exact:true}).click();assert.match(await page.locator('[data-audit-event] time').innerText(),/8:00/);
});
test("language-only guide schedules explain the recorded language, days, tour time slot and unlimited term",async()=>{
 await open();await page.evaluate(()=>{const e=window.auditFixture.reply.items[0];Object.assign(e,{category:'CATALOG',action:'GUIDE_SCHEDULE_APPLIED',outcome:'RECORDED',before:null,after:null,context:{languageCode:'en',weekdays:[0],departureTimes:['09:00'],unlimited:true},detailsAvailable:false});});
 await page.evaluate(()=>window.dispatchEvent(new CustomEvent('audit:refresh')));await page.getByText('Guide language schedule added',{exact:true}).waitFor();const row=page.locator('[data-audit-event]');assert.match(await row.innerText(),/Guide language: English/);assert.match(await row.innerText(),/Sunday/);assert.match(await row.innerText(),/09:00/);assert.match(await row.innerText(),/No end date/);
});
test('unavailable user identity is not presented as a system actor',async()=>{
 await open();await page.evaluate(()=>Object.assign(window.auditFixture.reply.items[0],{actorName:null,actorKind:'USER',actorIdentityRecorded:false}));await page.evaluate(()=>window.dispatchEvent(new CustomEvent('audit:refresh')));await page.getByText('Actor unavailable',{exact:true}).waitFor();assert.doesNotMatch(await page.locator('[data-audit-event]').innerText(),/System activity/);
});
test('typing preserves actual event DOM nodes and makes no history requests',async()=>{
 await open();await page.evaluate(()=>{window.savedAuditRow=document.querySelector('[data-audit-event]');window.savedAuditRequests=window.auditFixture.requests.filter(x=>x.includes('/audit/events')).length;});
 await page.locator('#audit-search').pressSequentially('booking guest tour',{delay:8});
 assert.equal(await page.evaluate(()=>window.savedAuditRow!==null&&window.savedAuditRow===document.querySelector('[data-audit-event]')),true);
 assert.equal(await page.evaluate(()=>window.auditFixture.requests.filter(x=>x.includes('/audit/events')).length-window.savedAuditRequests),0);
});
test('applied URL booking filters, whitespace search, category and outcome survive requests',async()=>{
 await open('bookingId=55555555-5555-4555-8555-555555555555');assert.ok(await page.evaluate(()=>window.auditFixture.requests.some(x=>x.includes('bookingId=55555555'))));
 await page.locator('#audit-search').fill('   ');await page.locator('select[name=category]').selectOption('CAPACITY');await page.locator('select[name=outcome]').selectOption('WITHDRAWN');await page.getByRole('button',{name:'Apply filters',exact:true}).click();await page.waitForFunction(()=>window.auditFixture.requests.some(x=>x.includes('category=CAPACITY')));
 const url=new URL(page.url());assert.equal(url.searchParams.get('actor'),null);assert.equal(url.searchParams.get('outcome'),'WITHDRAWN');
});
test('malformed successes and network failures show retry while retaining a marked previous snapshot',async()=>{
 await open();await patch({malformed:true});await page.evaluate(()=>window.dispatchEvent(new CustomEvent('audit:refresh')));await page.getByRole('alert').waitFor();assert.match(await page.getByRole('alert').innerText(),/invalid data|previous history snapshot/);assert.equal(await page.locator('[data-audit-event]').count(),1);
 await patch({malformed:false,fail:true});await page.getByRole('button',{name:'Retry',exact:true}).click();await page.getByText('Audit temporarily unavailable.',{exact:true}).waitFor();assert.match(await page.getByRole('alert').innerText(),/temporarily unavailable/);
 await patch({fail:false});await page.getByRole('button',{name:'Retry',exact:true}).click();await page.getByRole('alert').waitFor({state:'hidden'});
});
test('cursor paging reuses the snapshot and failed paging does not mislabel retained rows',async()=>{
 await open();await page.getByRole('button',{name:'Next',exact:true}).click();await page.waitForFunction(()=>window.auditFixture.requests.some(x=>x.includes('cursor=next-snapshot')));await page.getByText('Page 2',{exact:true}).waitFor();
 await patch({fail:true});await page.getByRole('button',{name:'Next',exact:true}).click();await page.getByRole('alert').waitFor();assert.equal(await page.getByText('Page 2',{exact:true}).count(),1);assert.equal(await page.getByRole('button',{name:'Next',exact:true}).isDisabled(),true);
});
test('export downloads CSV and failed exports remain visible without navigation',async()=>{
 await open();const download=page.waitForEvent('download');await page.getByRole('button',{name:'Export CSV'}).click();assert.match((await download).suggestedFilename(),/audit-events-/);
 const original=page.url();await patch({exportFail:true});await page.getByRole('button',{name:'Export CSV'}).click();await page.getByRole('alert').waitFor();assert.match(await page.getByRole('alert').innerText(),/Export temporarily unavailable/);assert.equal(page.url(),original);
});
test('keyboard inspection, Escape and failed clipboard feedback are accessible',async()=>{
 await open();const button=page.locator('[data-audit-event]').getByRole('button',{name:'View details'});await button.focus();await page.keyboard.press('Enter');await page.getByRole('dialog').waitFor();await page.getByText('Technical references',{exact:true}).click();
 await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async()=>{throw Error('Clipboard denied');}}}));await page.getByRole('button',{name:'Copy event ID',exact:true}).click();await page.getByText('Copy failed. Select and copy the reference manually.',{exact:true}).waitFor();
 await page.keyboard.press('Escape');await page.getByRole('dialog').waitFor({state:'hidden'});await page.waitForFunction(()=>document.activeElement?.textContent?.includes('View details'));assert.equal(await button.evaluate(el=>el===document.activeElement),true);
});
for(const variant of ['light','dark','rtl'])test(`${variant} mobile wrapping, translated codes and axe checks`,async()=>{
 await page.setViewportSize({width:390,height:844});await open(variant==='rtl'?'rtl=1':variant==='dark'?'dark=1':'');
 await page.locator('[data-audit-event] button').click();await page.getByRole('dialog').waitFor();await page.getByRole('dialog').locator('summary').last().click();
 const overflow=await page.getByRole('dialog').evaluate(el=>el.scrollWidth>el.clientWidth+2);assert.equal(overflow,false);
 if(variant==='rtl'){assert.equal(await page.locator('html').getAttribute('dir'),'rtl');assert.match(await page.getByRole('dialog').innerText(),/عربي/);assert.doesNotMatch(await page.getByRole('dialog').locator('p').first().innerText(),/PARTNER_ADMIN/);}
 const axe=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa']).analyze();assert.deepEqual(axe.violations.map(v=>({id:v.id,nodes:v.nodes.map(n=>n.target)})),[]);
 if(process.env.AUDIT_TEST_ARTIFACTS){await page.screenshot({path:path.join(process.env.AUDIT_TEST_ARTIFACTS,`audit-${variant}-mobile.png`),fullPage:true});}
});
