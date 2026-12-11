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
 directory=fs.mkdtempSync(path.join(os.tmpdir(),'fp-team-access-'));
 await build({entryPoints:[path.join(root,'scripts/team-access-fixture.tsx')],outfile:path.join(directory,'fixture.js'),bundle:true,banner:{js:'var process = { env: { NODE_ENV: "production" } };'},platform:'browser',format:'iife',jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'},nodePaths:[path.join(root,'apps/web/node_modules'),path.join(root,'node_modules')],plugins:[{name:'fixture',setup(builder){
  builder.onResolve({filter:/^@\//},args=>{const source=path.join(root,'apps/web',args.path.slice(2));return {path:[source,source+'.ts',source+'.tsx'].find(p=>fs.existsSync(p))};});
  builder.onResolve({filter:/^next\/(navigation|link)$/},args=>({path:args.path,namespace:'fixture'}));
  builder.onLoad({filter:/.*/,namespace:'fixture'},args=>({contents:args.path==='next/navigation'?'export const useRouter=()=>({refresh(){},push(){},replace(){},prefetch(){}}),usePathname=()=>location.pathname,useSearchParams=()=>new URLSearchParams(location.search);':'import {createElement} from "react";export default function Link({children,href,prefetch,...props}){return createElement("a",{...props,href},children);}',loader:'js',resolveDir:path.join(root,'apps/web')}));
 }}]});
 const postcss=createRequire(webRequire.resolve('@tailwindcss/postcss'))('postcss');
 const css=(await postcss([webRequire('@tailwindcss/postcss')({base:path.join(root,'apps/web')})]).process(fs.readFileSync(path.join(root,'apps/web/app/globals.css'),'utf8'),{from:path.join(root,'apps/web/app/globals.css')})).css;
 server=http.createServer((req,res)=>{const url=new URL(req.url,'http://fixture.invalid');if(url.pathname==='/api/notifications/stream'){res.writeHead(200,{'content-type':'text/event-stream','cache-control':'no-store'});res.end(': fixture\n\n');return;}res.setHeader('content-type',url.pathname==='/fixture.js'?'text/javascript':url.pathname==='/fixture.css'?'text/css':'text/html');res.end(url.pathname==='/fixture.js'?fs.readFileSync(path.join(directory,'fixture.js')):url.pathname==='/fixture.css'?css:'<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>Team access regression fixture</title><link rel="stylesheet" href="/fixture.css"><style>body{font-family:system-ui}#root{padding:20px;max-width:1280px;margin:auto}</style></head><body><main id="root"></main><script src="/fixture.js"></script></body></html>');});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));base=`http://127.0.0.1:${server.address().port}`;
 browser=await chromium.launch({headless:true});
});
beforeEach(async()=>{context=await browser.newContext({viewport:{width:1280,height:960},timezoneId:'Africa/Cairo'});page=await context.newPage();page.setDefaultTimeout(7000);errors=[];page.on('pageerror',error=>errors.push(error.message));page.on('console',msg=>{if(msg.type()==='error')console.error('BROWSER:',msg.text());});});
afterEach(async()=>{await context?.close();assert.deepEqual(errors,[]);});
after(async()=>{await browser?.close();if(server)await new Promise(resolve=>server.close(resolve));if(directory&&path.dirname(directory)===os.tmpdir()&&path.basename(directory).startsWith('fp-team-access-'))fs.rmSync(directory,{recursive:true});});

async function open(query='',pathname='/partner/team'){await page.goto(base+pathname+'?'+query);if(!query.includes('staff=1'))await page.getByRole('heading',{name:/Users & Roles/}).waitFor();}
async function choose(label,option){await page.getByRole('combobox',{name:label,exact:true}).click();await page.getByRole('option',{name:option,exact:true}).click();}
test('preset chips in the add-user dialog prepare and select a role',async()=>{
 for(const label of ['Booking User','Finance User','Tours User','Read-only User']){await open();await page.getByRole('button',{name:'Add user',exact:true}).click();const dialog=page.getByRole('dialog');await dialog.getByRole('heading',{name:'Add staff account'}).waitFor();await dialog.getByRole('button',{name:label,exact:true}).click();await dialog.getByRole('combobox',{name:'Role',exact:true}).filter({hasText:label}).waitFor();assert.match(await dialog.getByRole('combobox',{name:'Role',exact:true}).innerText(),new RegExp(label));await dialog.getByRole('button',{name:'Cancel',exact:true}).click();}
});
test('temporary-password creation converts Cairo expiry and keeps passwords out of role updates',async()=>{
 await open();await page.getByRole('button',{name:'Add user',exact:true}).click();const dialog=page.getByRole('dialog');await dialog.getByLabel('Full name',{exact:true}).fill('Finance teammate');await dialog.getByLabel('Email address',{exact:true}).fill('finance@example.invalid');await choose('Role','Reservations team');await dialog.getByText('Temporary password',{exact:true}).click();await dialog.getByLabel('Temporary password',{exact:true}).fill('Fictional-temporary-password-2026!');await dialog.getByLabel('Access expires',{exact:true}).fill('2099-12-01T10:15');await dialog.getByRole('button',{name:'Create account',exact:true}).click();await page.getByText('Account created. The user must verify their email and change their temporary password.').waitFor();const request=await page.evaluate(()=>window.teamFixture.requests.find(r=>r.method==='POST'&&r.path.endsWith('/users')));assert.equal(request.body.accessExpiresAt,'2099-12-01T08:15:00.000Z');assert.equal(request.body.accessRoleId,'33333333-3333-4333-8333-333333333333');
});
test('the first preset role survives typing while it is being created',async()=>{
 await open('emptyRoles=1&presetDelay=300');
 await page.getByRole('button',{name:'Add user',exact:true}).click();const dialog=page.getByRole('dialog');
 await dialog.getByRole('button',{name:'Booking User',exact:true}).click();
 await dialog.getByLabel('Full name',{exact:true}).fill('Fast booking teammate');
 await dialog.getByLabel('Email address',{exact:true}).fill('fast-booking@example.invalid');
 await dialog.getByText('Temporary password',{exact:true}).click();
 await dialog.getByLabel('Temporary password',{exact:true}).fill('Fictional-temporary-password-2026!');
 await dialog.getByLabel('Access expires',{exact:true}).fill('2099-12-01T10:15');
 await dialog.getByRole('combobox',{name:'Role',exact:true}).filter({hasText:'Booking User'}).waitFor();
 await dialog.getByRole('button',{name:'Create account',exact:true}).click();
 await page.getByText('Account created. The user must verify their email and change their temporary password.').waitFor();
 const request=await page.evaluate(()=>window.teamFixture.requests.find(r=>r.method==='POST'&&r.path.endsWith('/users')));
 assert.equal(request.body.name,'Fast booking teammate');assert.ok(request.body.accessRoleId);
});
test('creating a user with email invitation posts to staff-invitations',async()=>{
 await open();await page.getByRole('button',{name:'Add user',exact:true}).click();const dialog=page.getByRole('dialog');await dialog.getByRole('heading',{name:'Add staff account',exact:true}).waitFor();assert.equal(await dialog.getByRole('radio').count(),2);await dialog.getByLabel('Full name',{exact:true}).fill('Invited teammate');await dialog.getByLabel('Email address',{exact:true}).fill('invited@example.invalid');await choose('Role','Reservations team');await dialog.getByRole('button',{name:'Send invitation',exact:true}).click();await page.getByText('Invitation created. Share the invitation link with the user.').waitFor();const request=await page.evaluate(()=>window.teamFixture.requests.find(r=>r.method==='POST'&&r.path.endsWith('/staff-invitations')));assert.equal(request.body.email,'invited@example.invalid');assert.equal(request.body.accessRoleId,'33333333-3333-4333-8333-333333333333');
});
test('permission dependencies, assigned scope and impact are reviewable before saving',async()=>{
 await open();await page.getByRole('tab',{name:'Roles',exact:true}).click();await page.getByRole('button',{name:'Edit',exact:true}).first().click();const dialog=page.getByRole('dialog');await dialog.getByText('Assigned bookings only',{exact:true}).click();const finance=dialog.locator('fieldset').filter({has:page.locator('legend',{hasText:'Financial ledger'})});await finance.getByRole('checkbox',{name:'View',exact:false}).first().isDisabled().then(value=>assert.equal(value,true));await dialog.getByRole('group',{name:'Bookings',exact:true}).getByRole('checkbox',{name:/^Export/}).click();await dialog.getByRole('button',{name:'Review changes',exact:true}).click();await dialog.getByText('Affected users',{exact:true}).waitFor();await dialog.getByText('Permissions added',{exact:true}).waitFor();await dialog.getByText('Bookings: Export',{exact:true}).waitFor();assert.match(await dialog.innerText(),/Assigned|ASSIGNED/);await dialog.getByRole('button',{name:'Save role',exact:true}).click();await page.getByText('Role saved. Affected staff will sign in again with their updated access.').waitFor();
});
test('role previews are read-only and account edits retain drafts after a failed save',async()=>{
 await open();await page.getByRole('tab',{name:'Roles',exact:true}).click();await page.getByRole('button',{name:'More actions for Reservations team',exact:true}).click();await page.getByRole('menuitem',{name:'Preview access',exact:true}).click();const preview=page.getByRole('dialog');assert.equal(await preview.getByRole('checkbox').first().isDisabled(),true);await preview.getByRole('button',{name:'Close preview',exact:true}).click();await page.getByRole('tab',{name:'Users',exact:true}).click();await page.getByRole('button',{name:'Edit',exact:true}).first().click();const dialog=page.getByRole('dialog');await dialog.getByLabel('Full name',{exact:true}).fill('Retained staff name');await page.evaluate(()=>window.teamFixture.failSave=true);await dialog.getByRole('button',{name:'Save account',exact:true}).click();await page.getByText('Save temporarily unavailable.',{exact:true}).waitFor();assert.equal(await dialog.getByRole('alert').count(),0);assert.equal(await dialog.getByLabel('Full name',{exact:true}).inputValue(),'Retained staff name');await page.evaluate(()=>window.teamFixture.failSave=false);await dialog.getByRole('button',{name:'Save account',exact:true}).click();await page.getByText('Staff account updated. Existing sessions were signed out.').waitFor();
});
test('platform owners select a partner without creating another company',async()=>{
 await open('mode=platform','/team');await page.getByRole('button',{name:'Manage workspace',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:/Cairo Agency/}).click();await page.getByRole('button',{name:'Add user',exact:true}).waitFor();await page.waitForFunction(()=>window.teamFixture.requests.some(r=>r.path.includes('/users?partnerCompanyId=')));assert.equal(await page.evaluate(()=>window.teamFixture.requests.some(r=>r.method==='POST'&&r.path==='/api/platform/partners')),false);
});
test('staff navigation hides team and finance, and a direct team URL explains owner access',async()=>{
 await open('staff=1','/partner/bookings');await page.getByRole('navigation',{name:'Partner workspace navigation'}).first().waitFor();assert.equal(await page.getByRole('link',{name:'Users & Roles',exact:true}).count(),0);assert.equal(await page.getByRole('link',{name:'Financial Ledger',exact:true}).count(),0);await open('staff=1','/partner/team');await page.getByRole('heading',{name:'Access is limited'}).waitFor();assert.match(await page.getByRole('alert').innerText(),/Workspace owner/);
});
test('team tabs support keyboard navigation',async()=>{
 await open();const users=page.getByRole('tab',{name:'Users',exact:true});await users.focus();await page.keyboard.press('ArrowRight');await assert.equal(await page.getByRole('tab',{name:'Roles',exact:true}).getAttribute('aria-selected'),'true');await page.keyboard.press('Home');assert.equal(await users.getAttribute('aria-selected'),'true');
});
test('desktop and mobile RTL dark layouts remain accessible without page overflow',async()=>{
 for(const [width,query]of [[1280,''],[390,'rtl=1&dark=1']]){await page.setViewportSize({width,height:950});await open(query);await page.getByRole('button',{name:/Add user/}).waitFor();assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);const results=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa']).disableRules(['color-contrast']).analyze();assert.deepEqual(results.violations.map(v=>({id:v.id,nodes:v.nodes.map(n=>n.target)})),[]);fs.mkdirSync(path.join(root,'output/staff-access'),{recursive:true});await page.screenshot({path:path.join(root,'output/staff-access',width===1280?'team-desktop.png':'team-mobile-rtl.png'),fullPage:true});}
});
