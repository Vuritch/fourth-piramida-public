import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import {createRequire} from 'node:module';
import {chromium} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
const root=process.cwd(),requireApi=createRequire(path.join(root,'apps/api/package.json'));
const {build}=createRequire(requireApi.resolve('tsx'))('esbuild');
const directory=fs.mkdtempSync(path.join(os.tmpdir(),'fp-readiness-controls-'));
let browser,server;
try{
 await build({entryPoints:[path.join(root,'scripts/readiness-controls-fixture.tsx')],outfile:path.join(directory,'fixture.js'),bundle:true,platform:'browser',format:'iife',jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'},nodePaths:[path.join(root,'apps/web/node_modules'),path.join(root,'node_modules')],plugins:[{name:'audit-alias',setup(b){
  b.onResolve({filter:/^@\//},args=>{const source=path.join(root,'apps/web',args.path.slice(2));return {path:[source,source+'.tsx',source+'.ts'].find(p=>fs.existsSync(p))};});
  b.onResolve({filter:/^next\/(navigation|link)$/},args=>({path:args.path,namespace:'mock'}));
  b.onLoad({filter:/.*/,namespace:'mock'},args=>({contents:args.path.endsWith('navigation')?'export const usePathname=()=>"/bookings",useRouter=()=>({refresh(){}});':'import {createElement} from "react";export default function Link({children,...props}){return createElement("a",props,children)}',loader:'js',resolveDir:path.join(root,'apps/web')}));
 }}]});
 const webRequire=createRequire(path.join(root,'apps/web/package.json'));
 const postcss=createRequire(webRequire.resolve('@tailwindcss/postcss'))('postcss');
 const css=(await postcss([webRequire('@tailwindcss/postcss')({base:path.join(root,'apps/web')})]).process(fs.readFileSync(path.join(root,'apps/web/app/globals.css'),'utf8'),{from:path.join(root,'apps/web/app/globals.css')})).css;
 server=http.createServer((req,res)=>{const name=new URL(req.url,'http://fixture.invalid').pathname;res.setHeader('content-type',name==='/fixture.js'?'text/javascript':name==='/fixture.css'?'text/css':'text/html');res.end(name==='/fixture.js'?fs.readFileSync(path.join(directory,'fixture.js')):name==='/fixture.css'?css:'<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>Booking requirements</title><link rel="stylesheet" href="/fixture.css"><style>body{font-family:system-ui}main{max-width:850px;margin:24px auto;padding:16px}</style></head><body><main id="root"></main><script src="/fixture.js"></script></body></html>');});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const base=`http://127.0.0.1:${server.address().port}`;
 browser=await chromium.launch({headless:true});
 const checks=[];
 for(const scenario of ['ready','documents','retry','pending','completed','staff','closed','legacy','partner-view','partner-edit','partner-docs','partner-edit&fail=1']){
  const page=await browser.newPage();page.setDefaultTimeout(5000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(base+'/?case='+scenario);await page.waitForFunction(()=>document.querySelector('[data-testid=booking-requirements]')||window.audit.requests.length>0);
  await page.getByText('Loading booking requirements…',{exact:true}).waitFor({state:'detached'});
  if(scenario==='ready') { await page.waitForTimeout(100); assert.equal(await page.getByText("Ready for the tour time slot",{exact:true}).count(),0); }
  if(scenario==='documents'){
   await page.getByRole('button',{name:'Admin waivers',exact:true}).click();
   await page.getByRole('textbox',{name:'Waiver reason',exact:true}).fill("Admin explicitly approves this missing document for this tour time slot");
   await page.getByRole('button',{name:'Waive requirement',exact:true}).click();
   await page.getByTestId('booking-requirements').waitFor({state:'detached'});
   assert.equal(await page.evaluate(()=>window.audit.requests.filter(r=>r.method==='POST'&&r.url.endsWith('/waive')).length),1);
  }
  if(scenario==='retry'||scenario==='pending'||scenario==='partner-edit'||scenario==='partner-docs'){
   await page.getByTestId('booking-requirements').getByText('Passport',{exact:true}).waitFor();
   assert.equal(await page.getByRole('button',{name:'Retry verification',exact:true}).count(),0);
   assert.equal(await page.evaluate(()=>window.audit.requests.filter(r=>r.method==='POST').length),0);
  }
  if(scenario==='partner-edit&fail=1'){
   await page.getByRole('alert').waitFor();
   assert.equal(await page.getByText("Ready for the tour time slot",{exact:true}).count(),0);
   await page.evaluate(()=>{window.audit.failRead=false;});
   await page.getByRole('button',{name:'Try again',exact:true}).click();
   await page.getByRole('alert').waitFor({state:'detached'});
   await page.getByTestId('booking-requirements').getByText('Passport',{exact:true}).waitFor();
   assert.equal(await page.evaluate(()=>window.audit.requests.filter(r=>r.method==='POST').length),0);
  }
  if(scenario==='completed'){
   assert.equal(await page.getByText('Completed · details still missing',{exact:true}).count(),1);
   assert.equal(await page.getByText('1 item missing',{exact:true}).count(),1);
   assert.equal(await page.getByRole('button',{name:'View Documents',exact:true}).count(),1);
   assert.equal(await page.getByRole('button',{name:'Admin waivers',exact:true}).count(),0);
  }
  if(scenario==='staff'||scenario==='partner-view'){
   assert.equal(await page.getByRole('button',{name:'Admin waivers',exact:true}).count(),0);
   assert.equal(await page.getByRole('button',{name:'Retry verification',exact:true}).count(),0);
   assert.equal(await page.getByRole('button',{name:'Add hotel',exact:true}).count(),0);
  }
  if(scenario==='closed'){
   assert.equal(await page.getByRole('button',{name:'Add hotel',exact:true}).count(),0);
   assert.equal(await page.evaluate(()=>window.audit.hotelClicks),0);
  }
  if(scenario==='legacy'){
   assert.equal(await page.getByText("Ready for the tour time slot",{exact:true}).count(),0);
   assert.equal(await page.getByText('Requirements need Admin review',{exact:true}).count(),1);
  }
  assert.deepEqual(errors,[]);checks.push(scenario);await page.close();
 }
 for(const locale of ['en','ar'])for(const width of [390,1280]){
  const context=await browser.newContext({viewport:{width,height:900}}),page=await context.newPage();await page.emulateMedia({reducedMotion:'reduce'});
  await page.goto(base+'/?case=multiple&locale='+locale);
  await page.getByTestId('booking-requirements').getByText('Passport',{exact:true}).waitFor();
  if(locale==='ar')await page.evaluate(()=>document.documentElement.classList.add('dark'));
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
  assert.equal(await page.getByTestId('booking-requirements').locator('li').count(),3);
  assert.equal(await page.getByRole('button',{name:'Retry verification',exact:true}).count(),0);
  const accessibility=await new AxeBuilder({page}).include('#root').withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze();
  assert.deepEqual(accessibility.violations.map(item=>({id:item.id,impact:item.impact,nodes:item.nodes.map(node=>node.failureSummary)})),[]);
  const visual=path.join(root,'artifacts/booking-requirements-ux-2026-10-27');fs.mkdirSync(visual,{recursive:true});
  await page.screenshot({path:path.join(visual,`requirements-${locale}-${width}.png`),fullPage:true});
  if(locale==='en'){
   await page.getByRole('button',{name:'Add hotel',exact:true}).click();await page.getByRole('button',{name:'Add room',exact:true}).click();await page.getByRole('button',{name:'View Documents',exact:true}).click();
   assert.equal(await page.evaluate(()=>window.audit.hotelClicks),1);assert.equal(await page.evaluate(()=>window.audit.roomClicks),1);assert.equal(await page.evaluate(()=>window.audit.documentClicks),1);
  }
  checks.push(`visual-${locale}-${width}`);await context.close();
 }
 console.log(JSON.stringify({checks:checks.length,passed:checks}));
}finally{
 await browser?.close();if(server)await new Promise(resolve=>server.close(resolve));
 if(path.dirname(directory)===os.tmpdir()&&path.basename(directory).startsWith('fp-readiness-controls-'))fs.rmSync(directory,{recursive:true});
}
