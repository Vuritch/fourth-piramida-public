import assert from 'node:assert/strict';
import {before,after,beforeEach,afterEach,test} from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
const root=path.resolve(import.meta.dirname,'..'),require=createRequire(root+'/package.json'),webRequire=createRequire(root+'/apps/web/package.json');
const {chromium,expect}=require('@playwright/test'),{default:AxeBuilder}=await import(pathToFileURL(require.resolve('@axe-core/playwright')).href);
const {build}=createRequire(createRequire(root+'/apps/api/package.json').resolve('tsx'))('esbuild');
let directory,server,browser,base,page,errors,context;
before(async()=>{
  directory=fs.mkdtempSync(path.join(os.tmpdir(),'fp-settings-tests-'));
  await build({entryPoints:[root+'/apps/web/lib/recovery-locale.test.ts'],outfile:directory+'/recovery-tests.mjs',bundle:true,platform:'node',format:'esm'});
  await build({entryPoints:[root+'/scripts/settings-localization-fixture.tsx'],outfile:directory+'/fixture.js',bundle:true,platform:'browser',format:'iife',jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'},nodePaths:[root+'/apps/web/node_modules',root+'/node_modules'],plugins:[{name:'workspace-alias',setup(builder){
    builder.onResolve({filter:/^@\/lib\/auth-client$/},()=>({path:'auth',namespace:'fixture'}));
    builder.onResolve({filter:/^@\//},args=>{const source=path.join(root,'apps/web',args.path.slice(2));return {path:[source,source+'.tsx',source+'.ts'].find(candidate=>fs.existsSync(candidate))};});
    builder.onResolve({filter:/^next\/(navigation|link|dynamic|image)$/},args=>({path:args.path.split('/')[1],namespace:'fixture'}));
    builder.onLoad({filter:/.*/,namespace:'fixture'},args=>({contents:args.path==='auth'
      ? 'import {useState,useEffect} from "react";const current={id:"current-session",token:"fixture-current",createdAt:new Date(),updatedAt:new Date(),userAgent:"Chrome/120"};let sessionListeners=[];export const authClient={useSession(){const [active,setActive]=useState(()=>Boolean(window.audit?.twoFactorActive));useEffect(()=>{const listener=()=>setActive(Boolean(window.audit?.twoFactorActive));sessionListeners.push(listener);return ()=>{sessionListeners=sessionListeners.filter(l=>l!==listener);};},[]);return {data:{session:current,user:{twoFactorEnabled:active}},isPending:false};},listSessions:async()=>({data:[current,{...current,id:"other-session",token:"fixture-other",userAgent:"Firefox/120"}]}),revokeSession:async({token})=>{window.audit.revoked.push(token);return {data:{status:true}}},twoFactor:{enable:async()=>({error:{message:window.audit.authError}}),verifyTotp:async()=>({error:{message:window.audit.authError}}),disable:async({password})=>{if(window.audit?.disableError)return {error:{message:window.audit.disableError}};if(window.audit)window.audit.twoFactorActive=false;return {data:{status:true}};}},getSession:async()=>{sessionListeners.forEach(l=>l());return {};},changePassword:async()=>({})};'
      : args.path==='navigation'?'const router={refresh(){},push(){},replace(){},prefetch(){}};export const useRouter=()=>router,useSearchParams=()=>new URLSearchParams(location.search),usePathname=()=>location.pathname;'
      : args.path==='dynamic'?'import {lazy,Suspense,createElement} from "react";export default function dynamic(load){const C=lazy(async()=>{const value=await load();return {default:value.default??value}});return props=>createElement(Suspense,{fallback:null},createElement(C,props));}'
      : args.path==='image'?'import {createElement} from "react";export const getImageProps=props=>({props});export default function Image({fill,priority,unoptimized,...props}){return createElement("img",props);}'
      : 'import {createElement} from "react";export default function Link({children,href,prefetch,...props}){return createElement("a",{...props,href},children);}',loader:'js',resolveDir:root+'/apps/web'}));
    builder.onLoad({filter:/\.css$/},()=>({contents:'',loader:'css'}));
  }}]});
  const tailwind=webRequire('@tailwindcss/postcss'),postcss=createRequire(webRequire.resolve('@tailwindcss/postcss'))('postcss');
  const css=(await postcss([tailwind({base:root+'/apps/web'})]).process(fs.readFileSync(root+'/apps/web/app/globals.css','utf8'),{from:root+'/apps/web/app/globals.css'})).css;
  server=http.createServer((request,response)=>{response.setHeader('content-type',request.url==='/fixture.js'?'text/javascript':request.url==='/fixture.css'?'text/css':'text/html');response.end(request.url==='/fixture.js'?fs.readFileSync(directory+'/fixture.js'):request.url==='/fixture.css'?css:'<!doctype html><html lang="fr-FR"><head><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/fixture.css"><style>body{font-family:system-ui,sans-serif}#root{padding:24px;max-width:1280px;margin:auto}</style></head><body><div id="root"></div><script src="/fixture.js"></script></body></html>');});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));base=`http://127.0.0.1:${server.address().port}`;browser=await chromium.launch({headless:true});
});
beforeEach(async()=>{context=await browser.newContext({viewport:{width:1440,height:1000}});page=await context.newPage();page.setDefaultTimeout(10000);errors=[];page.on('pageerror',error=>errors.push(error.message));});
afterEach(async()=>{await context?.close();assert.deepEqual(errors,[]);});
after(async()=>{await browser?.close();if(server)await new Promise(resolve=>server.close(resolve));if(directory&&path.dirname(directory)===os.tmpdir()&&path.basename(directory).startsWith('fp-settings-tests-'))fs.rmSync(directory,{recursive:true});});
const text=source=>'⟦'+source+'⟧';
async function open(scenario='languages',tab=''){await page.goto(base+'/?case='+scenario+(tab?'&tab='+tab:''));}
async function patch(values){await page.evaluate(values=>Object.assign(window.audit,values),values);}
const translations=()=>page.getByRole('textbox',{name:/Translation for/});
const saves=()=>page.getByRole('button',{name:text('Save'),exact:true});
async function changeCatalogPage(direction){
  const source=page.locator('[data-localization-source]').first();
  const previousSource=await source.textContent();
  assert.ok(previousSource,'The current catalog page must be rendered before navigation');
  await page.getByRole('button',{name:text(direction),exact:true}).click();
  await expect(source).not.toHaveText(previousSource);
  await expect(translations().first()).toBeEnabled();
}
test('emergency cache regressions support arbitrary language tags and corrupt or unavailable storage',()=>{
  const environment={...process.env};delete environment.NODE_TEST_CONTEXT;
  const result=spawnSync(process.execPath,['--test','--test-reporter=spec',directory+'/recovery-tests.mjs'],{encoding:'utf8',env:environment});assert.equal(result.status,0,(result.stdout??'')+(result.stderr??''));assert.match(result.stdout,/pass 2/);
});
test('saving one row preserves another draft across reload, paging and language selection',async()=>{
  await open();await translations().first().fill('First draft {value0}');await translations().nth(1).fill('Second unsaved translation');await saves().first().click();await expect(saves().first()).toBeDisabled();await expect(translations().nth(1)).toHaveValue('Second unsaved translation');
  await changeCatalogPage('Next');await changeCatalogPage('Previous');await expect(translations().nth(1)).toHaveValue('Second unsaved translation');
  await page.locator('[data-language-code="en"]').click();await translations().first().waitFor();await page.locator('[data-language-code="fr-FR"]').click();await expect(translations().nth(1)).toHaveValue('Second unsaved translation');
});
test('failed saves retain drafts and retry saves exactly the retained value',async()=>{
  await open();await translations().nth(1).fill('Retained retry translation');await patch({failSave:true});await saves().nth(1).click();await expect(page.getByRole('alert')).toBeVisible();await expect(translations().nth(1)).toHaveValue('Retained retry translation');await patch({failSave:false});await saves().nth(1).click();await expect(saves().nth(1)).toBeDisabled();await expect(translations().nth(1)).toHaveValue('Retained retry translation');
});
test('bulk save saves edits from different pages and clears only saved drafts',async()=>{
  await open();await translations().nth(1).fill('Page one draft');await changeCatalogPage('Next');
  const pageTwoSource=await page.locator('[data-localization-source]').first().textContent();
  // An unchanged effective query must not reset page two after the search debounce settles.
  await page.getByPlaceholder(text('Search strings...'),{exact:true}).fill(' ');
  await page.evaluate(()=>new Promise(resolve=>window.setTimeout(resolve,300)));
  await expect(page.locator('[data-localization-source]').first()).toHaveText(pageTwoSource);
  await translations().first().fill('Page two draft');await expect(page.locator('[data-unsaved="true"]')).toContainText('2');await page.getByRole('button',{name:text('Save changes'),exact:true}).click();await expect(page.locator('[data-unsaved="true"]')).toHaveCount(0);
  const request=await page.evaluate(()=>window.audit.requests.find(row=>row.path.endsWith('/import')));assert.equal(Object.keys(request.body.messages).length,2);assert.deepEqual(Object.values(request.body.messages).map(item=>item.translation).sort(),['Page one draft','Page two draft']);
});
test('updated bootstrap immediately changes provider output and caches emergency copy',async()=>{
  await open();await page.evaluate(()=>window.replaceBootstrap());await expect(page.locator('[data-provider-probe]')).toHaveText('Updated live translation');const cache=await page.evaluate(()=>JSON.parse(localStorage.getItem('fp-recovery-v1:fr-FR')));assert.equal(cache.direction,'LTR');assert.ok(Object.values(cache.messages).includes(text('Try again')));
});
test('all installed two-factor errors have actual catalog translations',async()=>{
  await open('two-factor');await page.getByLabel(text('Current password')).fill('fixture-password');
  const {TWO_FACTOR_ERROR_CODES}=await import(pathToFileURL(webRequire.resolve('better-auth/plugins/two-factor')).href);
  for(const value of Object.values(TWO_FACTOR_ERROR_CODES)){const message=typeof value==='string'?value:value.message;await patch({authError:message});await page.getByRole('button',{name:text('Set up authenticator')}).click();await expect(page.getByRole('alert')).toHaveText(text(message));}
});
test('active two-factor can be removed with password confirmation',async()=>{
  await open('two-factor&twoFactorActive=1');
  await expect(page.getByRole('heading',{name:text('Two-Factor Protection Enabled')})).toBeVisible();
  await page.getByRole('button',{name:text('Remove Two-Factor')}).click();
  const dialog=page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await dialog.getByLabel(text('Confirm your password')).fill('fixture-password');
  await dialog.getByRole('button',{name:text('Remove Two-Factor')}).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('button',{name:text('Set up authenticator')})).toBeVisible();
  await expect(page.getByRole('status')).toContainText(text('Two-factor authentication has been removed.'));
});
test('failed Partner preferences are disabled and recover through explicit retry',async()=>{
  await open('partner','notifications');await expect(page.getByRole('button',{name:text('Active'),exact:true})).toHaveCount(4);await page.getByRole('tab',{name:text('Agency Profile')}).click();await patch({failPrefs:true});await page.getByRole('tab',{name:text('Dispatch Alerts')}).click();await expect(page.getByRole('alert')).toBeVisible();for(const button of await page.getByRole('button',{name:text('Active'),exact:true}).all())await expect(button).toBeDisabled();await patch({failPrefs:false});await page.getByRole('button',{name:text('Retry'),exact:true}).click();await expect(page.getByRole('alert')).toHaveCount(0);for(const button of await page.getByRole('button',{name:text('Active'),exact:true}).all())await expect(button).toBeEnabled();
});
test('empty successful preference responses are errors for both roles and recover without guessing defaults',async()=>{
  await page.goto(base+'/?case=partner&tab=notifications&invalidPrefs=1');await expect(page.getByRole('alert')).toBeVisible();for(const button of await page.getByRole('button',{name:text('Active'),exact:true}).all())await expect(button).toBeDisabled();await patch({invalidPrefs:false});await page.getByRole('button',{name:text('Retry'),exact:true}).click();await expect(page.getByRole('alert')).toHaveCount(0);
  await page.goto(base+'/?case=admin&tab=notifications&invalidPrefs=1');await expect(page.getByRole('alert')).toBeVisible();const toggles=page.getByRole('button',{name:/Toggle notifications for/});await expect(toggles).toHaveCount(0);await patch({invalidPrefs:false});await page.getByRole('button',{name:text('Try again'),exact:true}).click();await expect(page.getByRole('alert')).toHaveCount(0);await expect(toggles).toHaveCount(9);for(const toggle of await toggles.all())await expect(toggle).toHaveAttribute('aria-pressed','true');
});
test('settings tabs survive reload; Partner exposes security, devices and language preference',async()=>{
  await open('partner');await page.getByRole('tab',{name:text('Account Security')}).click();assert.equal(new URL(page.url()).searchParams.get('tab'),'security');await page.reload();await expect(page.getByRole('heading',{name:text('Two-factor authentication')})).toBeVisible();await expect(page.getByRole('heading',{name:text('Signed-in devices')})).toBeVisible();page.on('dialog',dialog=>dialog.accept());await page.getByRole('button',{name:text('Sign out device')}).click();const confirmModal=page.getByRole('alertdialog');if(await confirmModal.waitFor({timeout:1500}).then(()=>true,()=>false)){await confirmModal.getByRole('button',{name:text('Sign out device')}).click();}assert.deepEqual(await page.evaluate(()=>window.audit.revoked),['fixture-other']);await expect(page.getByText(text('This device'),{exact:true})).toBeVisible();await page.getByRole('tab',{name:text('Preferences & Time')}).click();await expect(page.getByRole('heading',{name:text('Interface language')})).toBeVisible();
});
test('Partner profile preserves controlled settlement currency and accessible change-request controls',async()=>{
  await open('partner');await page.getByRole('button',{name:/Edit Profile/}).click();await expect(page.getByRole('dialog').locator('[name=preferredSettlementCurrency]')).toHaveCount(0);await expect(page.getByRole('dialog').getByRole('button',{name:text('Request Currency Change'),exact:true})).toBeVisible();await expect(page.getByRole('dialog')).toContainText('USD');const results=await new AxeBuilder({page}).include('[role="dialog"]').withRules(['button-name','label']).analyze();assert.deepEqual(results.violations,[]);await page.setViewportSize({width:390,height:844});await expect(page.getByRole('dialog')).toBeVisible();
});
test('failed company loading disables edits and retry fetches the authoritative profile',async()=>{
  await page.goto(base+'/?case=partner&failCompany=1');await expect(page.getByRole('alert')).toBeVisible();await expect(page.getByRole('button',{name:/Edit Profile/})).toBeDisabled();await patch({failCompany:false});await page.getByRole('button',{name:text('Retry'),exact:true}).click();await expect(page.getByRole('alert')).toHaveCount(0);await expect(page.getByRole('button',{name:/Edit Profile/})).toBeEnabled();
});
test('failed profile saves preserve inputs, send the expected version and retry safely',async()=>{
  await open('partner');await page.getByRole('button',{name:/Edit Profile/}).click();const field=page.getByLabel(text('City of Operation'));await field.fill('Retained city');await patch({failProfile:true});await page.getByRole('button',{name:text('Save Changes'),exact:true}).click();await expect(field).toBeDisabled();await expect(page.getByRole('dialog').getByRole('alert')).toBeVisible();await expect(field).toHaveValue('Retained city');await expect(field).toBeEnabled();const request=await page.evaluate(()=>window.audit.requests.find(row=>row.path==='/api/partner/me'&&row.method==='PATCH'));assert.equal(request.body.expectedUpdatedAt,'2026-10-11T00:00:00Z');await patch({failProfile:false});await page.getByRole('button',{name:text('Save Changes'),exact:true}).click();await expect(page.getByRole('dialog')).toHaveCount(0);await expect(page.getByText('Retained city, Egypt',{exact:true})).toBeVisible();
});
test('a concurrent translation edit retains the draft and requires review of the latest saved value',async()=>{
  await open();await translations().nth(1).fill('My protected draft');await patch({otherEdit:'Other Admin saved value'});await saves().nth(1).click();await expect(page.getByRole('alert')).toBeVisible();await expect(translations().nth(1)).toHaveValue('My protected draft');await page.getByRole('button',{name:text('Retry'),exact:true}).click();await expect(page.getByText('Other Admin saved value',{exact:true})).toBeVisible();await page.getByRole('button',{name:text('Review current value and keep my draft'),exact:true}).click();await saves().nth(1).click();await expect(saves().nth(1)).toBeDisabled();await expect(translations().nth(1)).toHaveValue('My protected draft');const requests=await page.evaluate(()=>window.audit.requests.filter(row=>row.path.includes('/translations/')));assert.equal(requests.at(-1).body.expectedValue,'Other Admin saved value');
});
test('malformed JSON displays a translated actionable error without a parser stack',async()=>{
  await open();await page.locator('input[type="file"]').setInputFiles({name:'broken.json',mimeType:'application/json',buffer:Buffer.from('{broken JSON')});await expect(page.getByRole('alert')).toContainText(text('This JSON file could not be read. Check its format and download a fresh template if needed.'));
});
test('unsaved translations block section and link navigation until explicitly discarded',async()=>{
  await open('admin','account');await page.getByRole('tab',{name:text('Languages & Content')}).click();await translations().nth(1).fill('Protected navigation draft');
  let questions=0;page.on('dialog',dialog=>{questions++;dialog.dismiss();});
  await page.getByRole('tab',{name:text('Profile & Account')}).click();await expect(translations().nth(1)).toHaveValue('Protected navigation draft');
  await page.locator('[data-leave-link]').click();await expect(translations().nth(1)).toHaveValue('Protected navigation draft');
  await page.evaluate(()=>history.back());await expect(page).toHaveURL(/tab=localization/);await expect(translations().nth(1)).toHaveValue('Protected navigation draft');assert.equal(questions,3);
});
test('translation history creates a reviewable draft and failed imports remain retryable',async()=>{
  await open();await page.getByRole('button',{name:text('Translation history'),exact:true}).nth(1).click();await page.getByRole('button',{name:text('Use this value as draft'),exact:true}).click();await expect(translations().nth(1)).toHaveValue('Historical translation');await page.getByRole('button',{name:text('Discard changes'),exact:true}).click();
  const pack={format:'fourth-piramida-localization-v2',locale:'fr-FR',messages:{'ui.fixture':{source:'Source fixture',translation:'Translated fixture',expectedValue:null}},products:{'01995c4a-3e81-7000-8000-000000000001':{source:{name:'Source tour'},translation:{name:'Tour français'}}},categories:{'01995c4a-3e81-7000-8000-000000000002':{source:{name:'Source category'},translation:{name:'Catégorie française'}}}};
  await page.locator('input[type="file"]').setInputFiles({name:'complete.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(pack))});await page.getByText(text('Review import preview'),{exact:true}).click();await expect(page.getByText('Tour français',{exact:true})).toBeVisible();await patch({failSave:true});await page.getByRole('button',{name:text('Import JSON'),exact:true}).click();await expect(page.getByRole('alert')).toBeVisible();await expect(page.getByRole('button',{name:text('Import JSON'),exact:true})).toBeEnabled();await patch({failSave:false});await page.getByRole('button',{name:text('Import JSON'),exact:true}).click();await expect(page.getByRole('button',{name:text('Import JSON'),exact:true})).toHaveCount(0);assert.ok((await page.evaluate(()=>window.audit.requests)).some(row=>row.path.endsWith('/package')&&row.method==='POST'));
});
test('a failed language preference keeps the current locale and displays an actionable error',async()=>{
  await open('partner','preferences');await patch({failLocale:true});await page.getByRole('button',{name:/Select language, currently/}).click();await page.getByRole('option',{name:/English/}).click();await expect(page.getByRole('alert')).toBeVisible();assert.equal(await page.evaluate(()=>document.documentElement.lang),'fr-FR');await patch({failLocale:false});await page.getByRole('option',{name:/English/}).click();await expect(page.locator('html')).toHaveAttribute('lang','en');
});
test('required-field validation uses app language and clears after valid input',async()=>{
  await open('validation');const field=page.getByRole('textbox',{name:'Required field',exact:true});await page.getByRole('button',{name:'Submit',exact:true}).click();assert.equal(await field.evaluate(input=>input.validationMessage),text('Please fill out this field.'));await field.fill('Valid value');assert.equal(await field.evaluate(input=>input.checkValidity()),true);
});
test('native textarea and select validation translate while external business validation is preserved',async()=>{
  await open('validation');await page.getByRole('button',{name:'Submit native',exact:true}).click();const area=page.getByRole('textbox',{name:'Native note'}),select=page.getByRole('combobox',{name:'Native choice'});assert.equal(await area.evaluate(field=>field.validationMessage),text('Please fill out this field.'));assert.equal(await select.evaluate(field=>field.validationMessage),text('Please fill out this field.'));await area.fill('Ready note');await select.selectOption('yes');assert.equal(await area.evaluate(field=>field.checkValidity()),true);assert.equal(await select.evaluate(field=>field.checkValidity()),true);
  await area.evaluate(field=>{field.value='';field.checkValidity();field.setCustomValidity('External business requirement');field.checkValidity();});assert.equal(await area.evaluate(field=>field.validationMessage),'External business requirement');await area.fill('New value');assert.equal(await area.evaluate(field=>field.validationMessage),'External business requirement');
});
test('language editor has named controls and no source-ID contrast violations',async()=>{
  await open();await translations().first().waitFor();const result=await new AxeBuilder({page}).withRules(['button-name','label','color-contrast']).analyze();assert.deepEqual(result.violations,[]);
});
test('setting platform default updates default without overwriting Admin personal preference or current session',async()=>{
  await open();await patch({failLocale:true});await page.locator('[data-language-code="en"]').click();
  await page.getByRole('button',{name:text('Set Default'),exact:true}).click();
  await expect(page.getByRole('status')).toContainText(text('Language settings updated.'));
  await expect(page.getByRole('alert')).toHaveCount(0);
  assert.equal(await page.evaluate(()=>document.documentElement.lang),'fr-FR');
  const requests=await page.evaluate(()=>window.audit.requests);
  assert.ok(requests.some(row=>row.path==='/api/platform/languages/en'&&row.method==='PATCH'&&row.body?.isDefault===true));
  assert.equal(requests.some(row=>row.path==='/api/localization/preference'),false);
});
