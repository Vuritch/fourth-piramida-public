import {test,expect} from '@playwright/test';
import {createPrismaClient} from '../packages/database/dist/client.js';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {randomUUID} from 'node:crypto';
import {writeFile} from 'node:fs/promises';
import AxeBuilder from '@axe-core/playwright';
const db=createPrismaClient(process.env.TEST_DATABASE_URL),requireApi=createRequire(new URL('../apps/api/package.json',import.meta.url));
const {hashPassword}=await import(pathToFileURL(requireApi.resolve('better-auth/crypto')).href),password='Fictional-audit-browser-password-2026!',evidence=process.env.CHAT_TEST_EVIDENCE;
test.afterAll(()=>db.$disconnect());
test.beforeEach(async()=>{
 if(!/^fp_test_chat_browser_/.test(new URL(process.env.TEST_DATABASE_URL).searchParams.get('schema')??''))throw new Error('Owned browser fixture required');
 await db.authRateLimit.deleteMany({});
});
test('read-only members cannot mutate chat and full-history search opens old messages',async({browser})=>{
 const company=await db.partnerCompany.create({data:{legalName:'History search partner',status:'ACTIVE'}}),admin=await user('History admin','PLATFORM_ADMIN');
 const role=await db.accessRole.create({data:{name:'History reader',workspace:'PARTNER',partnerCompanyId:company.id,permissions:['chat.view'],bookingScope:'ALL'}}),reader=await user('History reader','PARTNER_STAFF',company.id,role.id);
 const conv=await db.chatConversation.create({data:{partnerCompanyId:company.id,sequence:70}}),messages=Array.from({length:70},(_,i)=>({conversationId:conv.id,sequence:i+1,senderId:admin.id,senderSide:'PLATFORM',requestId:randomUUID(),requestHash:'0'.repeat(64),body:i===0?'Unique archived pickup instruction':`Recent history ${i}`}));await db.chatMessage.createMany({data:messages});
 const context=await browser.newContext(),page=await context.newPage();try{
  await login(context,reader);await page.goto(`/partner/chat?conversationId=${conv.id}`);const history=panel(page).getByRole('region',{name:'Conversation',exact:true});await expect(history.locator('article')).toHaveCount(50);
  await history.locator('article').first().getByRole('button',{name:'Message options'}).focus();await page.keyboard.press('Enter');await expect(panel(page).locator('[data-context-delete]')).toHaveCount(0);await expect(panel(page).locator('[data-context-reply]')).toHaveCount(0);await expect(panel(page).locator('[data-reaction-toolbar]')).toHaveCount(0);await page.keyboard.press('Escape');
  await panel(page).getByRole('button',{name:'Search in conversation',exact:true}).click();await panel(page).getByRole('textbox',{name:'Search in conversation',exact:true}).fill('Unique archived pickup');const results=panel(page).getByRole('region',{name:'Message search results'});await expect(results.getByRole('button',{name:/Unique archived pickup instruction/})).toBeVisible();await results.getByRole('button',{name:/Unique archived pickup instruction/}).click();await expect(history.getByText('Unique archived pickup instruction',{exact:true})).toBeVisible();
  const axe=await new AxeBuilder({page}).include('[data-chat-panel]').analyze();expect(axe.violations).toEqual([]);
  expect((await context.request.get('/api/partner/bookings/monthly-export?period=ALL')).status()).toBe(403);
 }finally{await context.close();}
});
async function user(name,role,companyId,accessRoleId){const u=await db.user.create({data:{name,email:randomUUID()+'@example.invalid',role,emailVerified:true,preferredLanguageCode:'en',...(companyId?{partnerCompanyId:companyId}:{}),...(accessRoleId?{accessRoleId}:{})}});await db.account.create({data:{userId:u.id,accountId:u.id,providerId:'credential',password:await hashPassword(password)}});return u;}
async function login(context,u){const res=await context.request.post('http://localhost:4113/api/auth/sign-in/email',{headers:{origin:'http://localhost:3113'},data:{email:u.email,password}});expect(res.ok()).toBeTruthy();}
const panel=page=>page.locator('[data-chat-panel]');
test('statement focus refresh preserves the bounded current ledger page',async({browser})=>{
 const admin=await user('Audit statement admin','PLATFORM_ADMIN'),company=await db.partnerCompany.create({data:{legalName:'Audit statement company',status:'ACTIVE'}});
 await db.settlementCurrency.upsert({where:{code:'USD'},update:{},create:{code:'USD',displayName:'USD',isEnabled:true}});
 await db.ledgerEntry.createMany({data:Array.from({length:130},(_,i)=>({partnerCompanyId:company.id,currencyCode:'USD',signedAmount:'1.00',type:'MANUAL_ADJUSTMENT',origin:'PLATFORM_ADMIN',createdByUserId:admin.id,sourceEntityType:'AUDIT_BROWSER',sourceEntityId:randomUUID(),idempotencyKey:randomUUID(),memo:'Audit row '+i,postedAt:new Date('2026-10-15')}))});
 const context=await browser.newContext(),page=await context.newPage();try{
  await login(context,admin);const res=await context.request.post('/api/platform/statements',{headers:{origin:'http://localhost:3113'},data:{partnerCompanyId:company.id,currencyCode:'USD',periodStart:'2026-10-01',periodEnd:'2026-11-01'}});expect(res.ok()).toBeTruthy();const statement=(await res.json()).data;
  expect((await context.request.post(`/api/platform/statements/${statement.id}/actions/ISSUE`,{headers:{origin:'http://localhost:3113'},data:{note:null}})).ok()).toBeTruthy();
  const isPagedStatement = response => {
   const url = new URL(response.url());
   return url.pathname === `/api/platform/statements/${statement.id}` &&
    url.searchParams.get('pagedLines') === '1' && url.searchParams.get('view') === 'OTHER' && response.ok();
  };
  await page.goto(`/statements?statementId=${statement.id}`);
  const main = page.getByRole('main');
  await expect(main.getByRole('button',{name:'Adjustments',exact:true})).toBeVisible();
  const [initial] = await Promise.all([
   page.waitForResponse(isPagedStatement),
   main.getByRole('button',{name:'Adjustments',exact:true}).click(),
  ]);
  const [refreshed] = await Promise.all([
   page.waitForResponse(isPagedStatement),
   page.evaluate(() => window.dispatchEvent(new Event('focus'))),
  ]);
  const before = (await initial.json()).data;
  const after = (await refreshed.json()).data;
  expect(before.lines).toHaveLength(25);
  expect(after.lines).toEqual(before.lines);
  expect(after.linePage).toMatchObject({total:130,nextPage:2});
  await main.getByRole('link',{name:'Ledger',exact:true}).click();
  await expect(page).toHaveURL(new RegExp(`/finance\\?partnerId=${company.id}`));
  await page.screenshot({path:evidence+'/statement-focus-ledger.png',fullPage:true});
  console.log(JSON.stringify({finding:'statement-focus-pagination',beforeRows:before.lines.length,afterRows:after.lines.length}));
  const csv=await context.request.get(`/api/platform/finance/partners/${company.id}/monthly-export?period=MONTH&month=2026-10`);expect(csv.ok()).toBeTruthy();expect(((await csv.text()).match(/Audit row /g)??[]).length).toBe(130);
  const empty=await context.request.get(`/api/platform/finance/partners/${company.id}/monthly-export?period=MONTH&month=2026-09`);expect(empty.ok()).toBeTruthy();expect(await empty.text()).not.toContain('Audit row ');
 }finally{await context.close();}
});
test('a failed delete cannot replace a newly selected company conversation',async({browser})=>{
 const admin=await user('Audit switching admin','PLATFORM_ADMIN');const context=await browser.newContext(),page=await context.newPage();let unblock;
 try{
  await login(context,admin);const conversations=[];
  for(const name of ['Audit company A','Audit company B']){
   const company=await db.partnerCompany.create({data:{legalName:name,status:'ACTIVE'}});
   const started=await context.request.post('/api/platform/chat/conversations',{headers:{origin:'http://localhost:3113'},data:{partnerCompanyId:company.id}});expect(started.ok()).toBeTruthy();const conv=(await started.json()).data;
   const sent=await context.request.post(`/api/platform/chat/conversations/${conv.id}/messages`,{headers:{origin:'http://localhost:3113'},data:{requestId:randomUUID(),body:name+' private content'}});expect(sent.ok()).toBeTruthy();conversations.push({company,conv,msg:(await sent.json()).data});
  }
  const [first,second]=conversations;await page.goto(`/chat?conversationId=${first.conv.id}`);const history=panel(page).getByRole('region',{name:'Conversation',exact:true});await expect(history.getByText(first.msg.body,{exact:true})).toBeVisible();
  const gate=new Promise(resolve=>{unblock=resolve});let interceptedResolve;const intercepted=new Promise(resolve=>{interceptedResolve=resolve});
  await page.route(`**/chat/conversations/${first.conv.id}/messages/${first.msg.id}`,async route=>{interceptedResolve();await gate;await route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:'AUDIT_OUTAGE',message:'Fictional delete failure'})});});
  const article=history.locator('article').filter({hasText:first.msg.body});await article.locator('.group\\/bubble').hover();await article.locator('[data-delete-button]').click();await panel(page).locator('[data-confirm-delete-button]').click();await intercepted;
  await panel(page).getByRole('button',{name:new RegExp(second.company.legalName)}).click();await expect(history.getByText(second.msg.body,{exact:true})).toBeVisible();unblock();
  await expect(history.getByText(first.msg.body,{exact:true})).toHaveCount(0);await expect(history.getByText(second.msg.body,{exact:true})).toBeVisible();
  await page.screenshot({path:evidence+'/delete-rollback-wrong-company.png'});console.log(JSON.stringify({finding:'delete-ui-rollback-company',selectedCompany:'B',visibleMessagesCompany:'B'}));
  const axe=await new AxeBuilder({page}).include('[data-chat-panel]').analyze();await writeFile(evidence+'/chat-accessibility.json',JSON.stringify(axe.violations,null,2));
  await page.setViewportSize({width:390,height:844});await page.evaluate(()=>{document.documentElement.dir='rtl';document.documentElement.classList.add('dark')});await page.screenshot({path:evidence+'/chat-mobile-rtl-dark.png'});
 }finally{unblock?.();await context.close();}
});
test('reactions and attachment replies persist while remote deletions reconcile',async({browser})=>{
 const company=await db.partnerCompany.create({data:{legalName:'Audit live chat company',status:'ACTIVE'}}),admin=await user('Audit live admin','PLATFORM_ADMIN'),partner=await user('Audit live partner','PARTNER_ADMIN',company.id);
 const ac=await browser.newContext(),pc=await browser.newContext(),a=await ac.newPage(),p=await pc.newPage();
 try{
  await login(ac,admin);await login(pc,partner);await a.goto('/notifications');await p.goto('/partner/notifications');
  const start=await ac.request.post('/api/platform/chat/conversations',{headers:{origin:'http://localhost:3113'},data:{partnerCompanyId:company.id}});expect(start.ok()).toBeTruthy();const conv=(await start.json()).data;
  const sent=await ac.request.post(`/api/platform/chat/conversations/${conv.id}/messages`,{headers:{origin:'http://localhost:3113'},data:{requestId:randomUUID(),body:'Audit original message'}});expect(sent.ok()).toBeTruthy();const msg=(await sent.json()).data;
  await a.goto(`/chat?conversationId=${conv.id}`);await p.goto(`/partner/chat?conversationId=${conv.id}`);await expect(panel(a).getByRole('region',{name:'Conversation',exact:true}).getByText('Audit original message',{exact:true})).toBeVisible();await expect(panel(p).getByText('Audit original message',{exact:true})).toBeVisible();
  const article=panel(p).locator('article').filter({hasText:'Audit original message'});await article.locator('.group\\/bubble').hover();await article.locator('[data-reaction-key="thumbs-up"]').click();await expect(article.locator('[data-reaction-badge]')).toHaveCount(1);await expect(panel(a).locator('[data-reaction-badge]')).toHaveCount(1);
  await p.reload();await expect(panel(p).getByText('Audit original message',{exact:true})).toBeVisible();await expect(panel(p).locator('[data-reaction-badge]')).toHaveCount(1);
  const upload=await pc.request.post(`/api/partner/chat/conversations/${conv.id}/attachments`,{headers:{origin:'http://localhost:3113','content-type':'application/pdf','x-upload-request-id':randomUUID(),'x-file-name':'audit-reply.pdf','x-reply-to-id':msg.id},data:Buffer.from('%PDF-1.7\nFictional attachment reply')});expect(upload.ok()).toBeTruthy();const reply=(await upload.json()).data;const saved=await db.chatMessage.findUniqueOrThrow({where:{id:reply.id}});expect(saved.replyToId).toBe(msg.id);
  expect((await ac.request.delete(`/api/platform/chat/conversations/${conv.id}/messages/${msg.id}`,{headers:{origin:'http://localhost:3113'}})).ok()).toBeTruthy();await expect.poll(()=>db.chatMessage.count({where:{id:msg.id,deletedAt:null}})).toBe(0);await p.waitForTimeout(2000);await p.evaluate(()=>window.dispatchEvent(new Event('focus')));await p.waitForTimeout(1200);await expect(panel(p).getByText('Audit original message',{exact:true})).toHaveCount(0);await expect(panel(p).locator(`[data-message-id="${msg.id}"]`)).toContainText(/deleted/i);
  await p.screenshot({path:evidence+'/deleted-message-still-visible.png'});console.log(JSON.stringify({finding:'chat-reactions-replies-delete',reactionVisibleToOtherBrowser:true,reactionSurvivesReload:true,attachmentReplyToId:saved.replyToId,deletedMessageVisibleAfterFocus:false}));
 }finally{await ac.close();await pc.close();}
});
