import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { appendFileSync, writeFileSync, readFileSync } from 'node:fs';
import { createPrismaClient } from '../packages/database/dist/client.js';
import { resetAuthRateLimits } from './test-fixtures.mjs';
const db=createPrismaClient(process.env.TEST_DATABASE_URL), req=createRequire(new URL('../apps/api/package.json',import.meta.url));
const {hashPassword}=await import(pathToFileURL(req.resolve('better-auth/crypto')).href);
const evidence=process.env.FINANCE_TEST_EVIDENCE,password='Fictional-three-page-audit-password-2026!';
let admin, staff, viewer, partner, a,b,s,c,statement,prepared,lineCase,booking,adjustment;
const observe=(id,value)=>{console.log(JSON.stringify({id,value}));appendFileSync(evidence+'/browser-findings.jsonl',JSON.stringify({id,value})+'\n');};
test.beforeAll(async()=>{
  for(const [code,name,direction] of [['en','English','LTR'],['ar','Arabic','RTL']])await db.platformLanguage.upsert({where:{code},update:{isEnabled:true},create:{code,name,nativeName:name,direction,isEnabled:true}});
  const hash=await hashPassword(password),tag=randomUUID().slice(0,8);
  async function user(role,company=null,accessRoleId=null){const u=await db.user.create({data:{name:'Fictional audit user',email:`${randomUUID()}@example.invalid`,emailVerified:true,role,partnerCompanyId:company,accessRoleId,preferredLanguageCode:'en'}});await db.account.create({data:{userId:u.id,accountId:u.id,providerId:'credential',password:hash}});return u;}
  admin=await user('PLATFORM_ADMIN');
  const agency=name=>db.partnerCompany.create({data:{legalName:name,status:'ACTIVE'}});
  a=await agency('Audit Browser Agency A');b=await agency('Audit Browser Agency B');s=await agency('Audit Browser Statement Agency');c=await agency('Audit Browser Credit Agency');partner=await user('PARTNER_ADMIN',s.id);
  const role=await db.accessRole.create({data:{workspace:'PLATFORM',name:'Audit statement operator '+tag,bookingScope:'ALL',permissions:['statements.view','statements.prepare','statements.issue','statements.resolve']}});
  staff=await user('PLATFORM_STAFF',null,role.id);
  const viewRole=await db.accessRole.create({data:{workspace:'PLATFORM',name:'Audit statements only '+tag,bookingScope:'ALL',permissions:['statements.view','disputes.view']}});
  viewer=await user('PLATFORM_STAFF',null,viewRole.id);
  const now=new Date(),today=new Date(now.toISOString().slice(0,10)+'T00:00:00Z'),yesterday=new Date(today.getTime()-86400000);
  async function entry(company,amount,date=now,bookingId=null,type='MANUAL_ADJUSTMENT'){return db.ledgerEntry.create({data:{partnerCompanyId:company.id,currencyCode:'USD',signedAmount:amount,type,sourceEntityType:'BROWSER_AUDIT',sourceEntityId:randomUUID(),createdByUserId:admin.id,origin:'PLATFORM_ADMIN',idempotencyKey:randomUUID(),postedAt:date,bookingId,memo:type==='BOOKING_B2B_CHARGE'?'Tour charge with a guest collection note':'Fictional audit ledger movement'}});}
  adjustment=await entry(a,'100.00');await entry(b,'27.00');await entry(c,'-50.00');await db.partnerWallet.create({data:{partnerCompanyId:c.id}});
  await db.paymentMethod.create({data:{code:'AUDIT_BROWSER_'+tag.toUpperCase(),name:'Fictional audit bank method',isActive:true,forCustomerCollection:true,forPartnerPayment:true,forPartnerPayout:true,requiresReference:false,requiresReceipt:false,createdByUserId:admin.id}});
  booking=await db.booking.create({data:{partnerCompanyId:s.id,approvalStatus:'CONFIRMED',leadGuestName:'Fictional statement guest',adultCount:2,expectedFpCollectionAmount:'80.00',declaredPartnerCollectionAmount:'0.00',createdByUserId:partner.id,updatedByUserId:partner.id}});
  const lines=[await entry(s,'100.00',new Date(yesterday.getTime()+3600000),booking.id,'BOOKING_B2B_CHARGE'),await entry(s,'-20.00',new Date(yesterday.getTime()+7200000),booking.id)];
  statement=await db.partnerStatement.create({data:{partnerCompanyId:s.id,currencyCode:'USD',periodStart:yesterday,periodEnd:today,openingBalance:'0.00',closingBalance:'80.00',preparedByUserId:admin.id,bookingSnapshots:{[booking.id]:{id:booking.id,leadGuestName:booking.leadGuestName,adultCount:2,childCount:0,infantCount:0,expectedFpCollectionAmount:'80.00',actualCollectionAmount:'0.00',actualFpCollectionAmount:'0.00',actualPartnerCollectionAmount:'0.00',product:null}},lines:{create:lines.map(l=>({ledgerEntryId:l.id,signedAmount:l.signedAmount,type:l.type,bookingId:l.bookingId,postedAt:l.postedAt,memo:l.memo}))},events:{create:{actorId:admin.id,action:'PREPARED'}}}});
  await db.partnerStatement.update({where:{id:statement.id},data:{status:'AWAITING_PARTNER_REVIEW',issuedAt:new Date()}});
  const old=new Date(today.getTime()-4*86400000),older=await entry(b,'7.00',new Date(old.getTime()+3600000));
  prepared=await db.partnerStatement.create({data:{partnerCompanyId:b.id,currencyCode:'USD',periodStart:old,periodEnd:new Date(old.getTime()+86400000),openingBalance:'0.00',closingBalance:'7.00',preparedByUserId:admin.id,lines:{create:{ledgerEntryId:older.id,signedAmount:older.signedAmount,type:older.type,postedAt:older.postedAt,memo:older.memo}}}});
  await db.partnerCompany.createMany({data:Array.from({length:60},(_,i)=>({legalName:`AAA lookup fixture ${i}`,status:'ACTIVE'}))});
  await db.partnerCompany.createMany({data:[{legalName:'ZZZ suspended lookup one',status:'SUSPENDED'},{legalName:'ZZZ suspended lookup two',status:'SUSPENDED'}]});
  const line=await db.partnerStatementLine.findFirstOrThrow({where:{statementId:statement.id}});
  lineCase=await db.dispute.create({data:{partnerCompanyId:s.id,targetType:'STATEMENT_LINE',targetId:line.id,subject:'Fictional statement line case',reason:'Review the fictional statement line evidence',openedByUserId:admin.id,events:{create:{action:'OPEN',toStatus:'OPEN',actorId:admin.id}}}});
});
test.beforeEach(async()=>resetAuthRateLimits(db));test.afterAll(async()=>db.$disconnect());
async function login(page,u){await page.goto('/login');await page.getByLabel('Email address',{exact:false}).fill(u.email);await page.getByLabel('Password',{exact:true}).fill(password);await page.getByRole('button',{name:'Sign in to Workspace',exact:true}).click();await expect(page).not.toHaveURL(/\/login$/);}
const main=page=>page.getByRole('main');
const movementTable=page=>main(page).locator('table:visible').filter({has:page.getByRole('columnheader',{name:'Guest Collections',exact:true})});
async function selectValue(page,control,id){
  await control.click();
  await page.getByRole('option').and(page.locator(`[data-value="${id}"]`)).click();
  await expect(control).toHaveAttribute('data-value',id);
}
test('Finance reports actual ledger debt and shows an unavailable state on read failure',async({page})=>{
  await login(page,admin);await page.goto('/finance');
  await expect(main(page).getByRole('heading',{level:1,name:'Financial Ledger',exact:true})).toHaveCount(1);
  const heading=main(page).getByText('Total Unpaid Commercial Balances',{exact:true});
  await expect(heading).toBeVisible();
  await expect(main(page).getByText('All Settled',{exact:true})).toHaveCount(0);
  const overview=(await (await page.request.get('/api/platform/finance/overview')).json()).data;
  expect(overview.debtors.some(d=>d.partnerId===a.id)).toBe(true);
  const usd=overview.currencies.find(row=>row.currencyCode==='USD');expect(Number(usd.receivable)).toBeGreaterThan(0);
  const displayed='$'+Number(usd.receivable).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
  await expect(main(page).getByText(displayed,{exact:true})).toBeVisible();
  await page.route('**/api/platform/finance/overview',r=>r.fulfill({status:503,contentType:'application/json',body:JSON.stringify({message:'Temporary overview outage'})}));
  await page.reload();await expect(main(page).getByText('Balance unavailable',{exact:true}).first()).toBeVisible();
  await expect(main(page).getByText('No net Finance debt',{exact:true})).toHaveCount(0);
  await page.unroute('**/api/platform/finance/overview');await page.reload();await expect(main(page).getByText(displayed,{exact:true})).toBeVisible();
});
test('Finance filters use supported categories and count actual charges',async({page})=>{
  await login(page,admin);await page.goto(`/finance?partnerId=${s.id}&tab=ledger`);
  for(const [kind,type]of[['CHARGE','BOOKING_B2B_CHARGE'],['ADJUSTMENT','MANUAL_ADJUSTMENT']]){
    const response=await page.request.get(`/api/platform/finance/partners/${s.id}/ledger?paged=1&limit=25&kind=${kind}`);expect(response.status()).toBe(200);
    const {data}=await response.json(),rows=Array.isArray(data)?data:data.items;expect(rows).toHaveLength(1);expect(rows[0].type).toBe(type);
  }
  const activity=main(page).locator('#all-activity-desk'),rows=activity.locator('tbody tr:visible');
  await expect(rows.filter({hasText:'Tour Wholesale Charge'})).toBeVisible();
  await expect(rows.filter({hasText:'Manual Account Credit'})).toBeVisible();
  await activity.getByRole('button',{name:'Charges',exact:true}).click();
  await expect(rows).toHaveCount(1);await expect(rows).toContainText('Tour Wholesale Charge');await expect(rows).toContainText('100.00');await expect(rows).not.toContainText('Manual Account Credit');
  await activity.getByRole('button',{name:'Adjustments',exact:true}).click();
  await expect(rows).toHaveCount(1);await expect(rows).toContainText('Manual Account Credit');await expect(rows).toContainText('20.00');await expect(rows).not.toContainText('Tour Wholesale Charge');
});
test('Finance activity can load entries beyond the first server page',async({page})=>{
  const agency=await db.partnerCompany.create({data:{legalName:'Fictional paged Finance agency',status:'ACTIVE'}});
  const now=Date.now();
  await db.ledgerEntry.createMany({data:Array.from({length:27},(_,index)=>({
    partnerCompanyId:agency.id,currencyCode:'USD',signedAmount:'1.00',type:'MANUAL_ADJUSTMENT',
    sourceEntityType:'BROWSER_AUDIT',sourceEntityId:randomUUID(),createdByUserId:admin.id,origin:'PLATFORM_ADMIN',
    idempotencyKey:randomUUID(),postedAt:new Date(now-index),memo:index===26?'Earliest paged Finance record':`Recent paged Finance record ${index}`,
  }))});
  await login(page,admin);
  await page.goto(`/finance?partnerId=${agency.id}&tab=ledger`);
  const activity=main(page).locator('#all-activity-desk');
  await expect(activity.getByText('Recent paged Finance record 0',{exact:true})).toBeVisible();
  const older=activity.getByRole('button',{name:'Load older activity',exact:true});
  const response=page.waitForResponse(r=>r.url().includes(`/finance/partners/${agency.id}/ledger?`)&&new URL(r.url()).searchParams.has('cursor'));
  await older.click();
  expect((await response).status()).toBe(200);
  await expect(older).toHaveCount(0);
  const next=activity.getByRole('button',{name:'Next',exact:true});
  await next.click();
  await next.click();
  await expect(activity.getByText('Earliest paged Finance record',{exact:true})).toBeVisible();
});
test('failed agency switches clear balances and disable balance-dependent actions',async({page})=>{
  await login(page,admin);await page.goto(`/finance?partnerId=${a.id}`);await expect(main(page).getByText('100.00',{exact:true}).first()).toBeVisible();
  await page.route(`**/finance/partners/${b.id}/balances`,r=>r.fulfill({status:503,contentType:'application/json',body:JSON.stringify({message:'Fictional agency balance outage'})}));
  await page.evaluate(id=>{const u=new URL(location.href);u.searchParams.set('partnerId',id);history.pushState(null,'',u.href);},b.id);
  await expect(main(page).getByRole('heading',{name:b.legalName,exact:true})).toBeVisible();
  await expect(main(page).getByRole('alert')).toContainText('Fictional agency balance outage');
  await expect(main(page).getByText('100.00',{exact:true})).toHaveCount(0);
  await expect(main(page).getByRole('button',{name:'Record Money Transfer',exact:true})).toBeDisabled();
});
test('Finance credit is separated from eligibility and payouts route to Wallet',async({page})=>{
  await login(page,admin);await page.goto(`/finance?partnerId=${c.id}`);
  const credit=main(page).getByText('Finance credits are separate from outstanding debt',{exact:true});
  await expect(credit).toBeVisible();
  await expect(credit.locator('..')).toContainText('50.00');
  await expect(credit.locator('..')).toContainText('Eligible to transfer');
  await main(page).getByRole('button',{name:'Record Money Transfer',exact:true}).click();const dialog=page.getByRole('dialog');
  await expect(dialog.getByText('Incoming Partner Settlement',{exact:false})).toBeVisible();
  await expect(dialog.getByRole('button',{name:/Post Payout/})).toHaveCount(0);
  await dialog.getByRole('link',{name:'Open Wallet withdrawals',exact:true}).click();await expect(page).toHaveURL(new RegExp(`/wallets\\?partnerId=${c.id}`));
});
test('Statements use real receipts, unique bookings and signed CSV movements',async({page})=>{
  await login(page,admin);await page.goto(`/statements?statementId=${statement.id}`);
  const table=movementTable(page);
  await expect(table).toBeVisible();await expect(table.locator('tbody tr')).toHaveCount(1);await expect(table.locator('tfoot')).toContainText('2 Pax');
  await expect(main(page).getByText('160.00 USD',{exact:true})).toHaveCount(0);
  const headers=await table.getByRole('columnheader').allTextContents(),cashColumn=headers.findIndex(text=>text.trim()==='Guest Collections');expect(cashColumn).toBeGreaterThanOrEqual(0);
  await expect(table.locator('tbody tr').getByRole('cell').nth(cashColumn)).toHaveText('—');
  const totals=table.locator('tfoot');
  await expect(totals).toContainText('Period Activity:');
  await expect(totals).toContainText('+80.00 USD');
  await expect(totals).toContainText('-20.00 USD');
  const downloading=page.waitForEvent('download');await main(page).getByRole('button',{name:'Export Excel / CSV',exact:true}).click();const download=await downloading;await download.saveAs(evidence+'/statement-fixed.csv');
  const csv=readFileSync(evidence+'/statement-fixed.csv','utf8');expect(csv).toContain('Movement Type');expect(csv).toContain('"-20.00"');expect(csv).not.toContain('Guest Cash Collected (USD)');expect(csv).not.toContain('"Tour Cost"');
  await page.screenshot({path:evidence+'/statement-summary.png',fullPage:true});
});
test('statement extras and guest refunds preserve the frozen charge and movement signs',async({page})=>{
  const agency=await db.partnerCompany.create({data:{legalName:'Frozen statement display regression',status:'ACTIVE'}});
  const savedBooking=await db.booking.create({data:{partnerCompanyId:agency.id,approvalStatus:'CONFIRMED',adultCount:2,createdByUserId:admin.id,updatedByUserId:admin.id}});
  const now=new Date(),end=new Date(now.getTime()+86400000);
  const lines=[];
  for(const [type,signedAmount]of[['BOOKING_B2B_CHARGE','100.00'],['COLLECTION_RECONCILIATION','30.00']])lines.push(await db.ledgerEntry.create({data:{partnerCompanyId:agency.id,bookingId:savedBooking.id,currencyCode:'USD',type,signedAmount,sourceEntityType:'BROWSER_AUDIT',sourceEntityId:randomUUID(),createdByUserId:admin.id,origin:'PLATFORM_ADMIN',idempotencyKey:randomUUID(),postedAt:now}}));
  const saved=await db.partnerStatement.create({data:{partnerCompanyId:agency.id,currencyCode:'USD',periodStart:now,periodEnd:end,openingBalance:'0.00',closingBalance:'130.00',preparedByUserId:admin.id,
    bookingSnapshots:{[savedBooking.id]:{id:savedBooking.id,adultCount:2,childCount:0,infantCount:0,actualCollectionAmount:'-30.00',costCurrencyCode:'USD',tourCost:'80.00',extraCost:'20.00',product:{name:'Frozen tour with an extra'}}},
    lines:{create:lines.map(line=>({ledgerEntryId:line.id,signedAmount:line.signedAmount,type:line.type,bookingId:savedBooking.id,postedAt:now}))}}});
  await login(page,admin);await page.goto(`/statements?statementId=${saved.id}`);
  const table=movementTable(page),row=table.locator('tbody tr');await expect(row).toHaveCount(1);
  const headers=(await table.getByRole('columnheader').allTextContents()).map(text=>text.trim());
  for(const [name,value]of[['Tour Cost','80.00'],['Extras & Add-ons','20.00'],['Guest Collections','+30.00'],['Net Total','130.00']])await expect(row.getByRole('cell').nth(headers.indexOf(name))).toContainText(value);
  await expect(table.locator('tfoot tr').first()).toContainText('+30.00');
});

test('completed UTC statement presets prepare successfully',async({page})=>{
  await login(page,admin);await page.goto(`/statements?partnerId=${a.id}`);await main(page).getByRole('button',{name:'Prepare Statement',exact:true}).click();const dialog=page.getByRole('dialog');
  const preset=dialog.getByRole('button',{name:'Month to Date',exact:true});
  if(new Date().getUTCDate()===1){await expect(preset).toBeDisabled();return;}
  const today=new Date().toISOString().slice(0,10), yesterday=new Date(Date.parse(today)-86400000).toISOString().slice(0,10);
  await preset.click();await expect(dialog.getByLabel('Period End Date',{exact:true})).toHaveValue(yesterday.split('-').reverse().join('-'));
  const response=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/platform/statements'&&r.request().method()==='POST');
  await dialog.getByRole('button',{name:'Prepare Statement',exact:true}).click();
  const preparedResponse=await response;
  expect(preparedResponse.status()).toBe(201);
  expect(preparedResponse.request().postDataJSON().periodEnd).toBe(today);
});
test('statement staff can prepare and issue without a Partner response capability',async({page})=>{
  await login(page,staff);await page.goto(`/statements?statementId=${prepared.id}`);
  await main(page).getByRole('button',{name:'Issue for Partner Review',exact:true}).first().click();const dialog=page.getByRole('dialog');await expect(dialog.getByRole('button',{name:'Issue Statement',exact:true})).toBeVisible();
  const issued=page.waitForResponse(r=>r.url().endsWith(`/statements/${prepared.id}/actions/ISSUE`));await dialog.getByRole('button',{name:'Issue Statement',exact:true}).click();expect((await issued).status()).toBe(200);
  await page.goto(`/statements?partnerId=${a.id}`);await main(page).getByRole('button',{name:'Prepare Statement',exact:true}).click();await expect(page.getByRole('dialog').getByRole('button',{name:'Prepare Statement',exact:true})).toBeVisible();
});
test('Statement and Dispute staff can look up agencies and filters apply before paging',async({page})=>{
  await login(page,viewer);const lookup=await page.request.get('/api/platform/partners/lookup?paged=1&limit=1&status=SUSPENDED&search=ZZZ%20suspended%20lookup');expect(lookup.status()).toBe(200);const result=(await lookup.json()).data;expect(result.total).toBeGreaterThanOrEqual(2);expect(result.items).toHaveLength(1);expect(result.items[0].status).toBe('SUSPENDED');
  await page.goto(`/statements?partnerId=${s.id}`);await expect(main(page).getByText(s.legalName,{exact:true}).first()).toBeVisible();
});
test('Finance adjustment entry points respect finance.adjust',async({page})=>{
  const role=await db.accessRole.create({data:{workspace:'PLATFORM',name:'Adjustment operator '+randomUUID().slice(0,8),permissions:['finance.view','finance.adjust'],bookingScope:'ALL'}});
  const u=await db.user.create({data:{name:'Adjustment operator',email:`${randomUUID()}@example.invalid`,emailVerified:true,preferredLanguageCode:'en',role:'PLATFORM_STAFF',accessRoleId:role.id}});await db.account.create({data:{userId:u.id,accountId:u.id,providerId:'credential',password:await hashPassword(password)}});
  await login(page,u);await page.goto(`/finance?partnerId=${a.id}`);const adjust=main(page).getByRole('button',{name:'Manual Adjustment',exact:true});await expect(adjust).toHaveCount(1);await expect(adjust).toBeEnabled();
  await expect(main(page).getByRole('button',{name:'Record Money Transfer',exact:true})).toHaveCount(0);
  await adjust.click();await expect(page.getByRole('dialog').getByRole('heading',{name:'Post Manual Adjustment',exact:true})).toBeVisible();
});
test('statement-line case inspection opens the parent statement',async({page})=>{
  await login(page,admin);await page.goto(`/disputes?id=${lineCase.id}`);
  await expect(main(page).getByRole('heading',{level:1,name:'Disputes',exact:true})).toHaveCount(1);
  const link=main(page).getByRole('link',{name:'Inspect target record',exact:true});await expect(link).toHaveAttribute('href',new RegExp(`statementId=${statement.id}`));await link.click();await expect(page).toHaveURL(new RegExp(`/statements\\?statementId=${statement.id}`));
});
test('case creation searches readable targets and resolves linked agency context',async({page})=>{
  await login(page,admin);await page.goto(`/disputes?targetType=BOOKING&targetId=${booking.id}`);const dialog=page.getByRole('dialog');await expect(dialog).toBeVisible();await expect(dialog.getByRole('combobox',{name:'Case agency',exact:true})).toHaveAttribute('data-value',s.id);
  await expect(dialog.getByRole('combobox',{name:'Target record',exact:true})).toHaveAttribute('data-value',booking.id);await expect(dialog.getByText('Target Record UUID',{exact:true})).toHaveCount(0);
  await dialog.getByPlaceholder('e.g. Overcharged excursion transfer fee on BK-2026-0089').fill('Fictional booking case');await dialog.getByPlaceholder('Describe the contractual or financial discrepancy with specific figures and dates...').fill('Please review this fictional booking charge');
  const opened=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/platform/disputes'&&r.request().method()==='POST');await dialog.getByRole('button',{name:'Open Dispute',exact:true}).click();expect((await opened).status()).toBe(201);
});
test('uncertain attachment upload retries keep one evidence record through the web proxy',async({page})=>{
  await login(page,admin);await page.goto(`/disputes?id=${lineCase.id}`);await main(page).getByRole('button',{name:/Supporting Documents/}).click();await main(page).locator('input[type="file"]').setInputFiles({name:'fictional-retry-proof.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.7 retry evidence')});
  let count=0;await page.route(`**/disputes/${lineCase.id}/attachments`,async r=>{if(r.request().method()!=='POST')return r.continue();count++;if(count===1){const saved=await r.fetch();expect(saved.status()).toBe(201);await r.abort('failed');}else await r.continue();});
  const upload=main(page).getByRole('button',{name:'Upload Evidence',exact:true});await upload.click();await expect.poll(()=>db.disputeAttachment.count({where:{disputeId:lineCase.id}})).toBe(1);await expect(upload).toBeEnabled();await upload.click();await expect(upload).toBeDisabled();expect(await db.disputeAttachment.count({where:{disputeId:lineCase.id}})).toBe(1);
});
test('Admin can assign a case and link an authorized existing correction',async({page})=>{
  await login(page,admin);await page.goto(`/disputes?id=${lineCase.id}`);await main(page).getByRole('button',{name:'Assign Team Member',exact:true}).click();
  const note=main(page).getByLabel('Reason for case update',{exact:true});
  await note.fill('Assign this fictional investigation to Admin');
  await selectValue(page,main(page).getByRole('combobox',{name:'Assigned Admin',exact:true}),admin.id);
  const assigned=page.waitForResponse(r=>r.url().endsWith(`/disputes/${lineCase.id}/actions`)&&r.request().method()==='POST');await main(page).getByRole('button',{name:'Save assignment',exact:true}).click();expect((await assigned).status()).toBe(200);
  expect((await db.dispute.findUniqueOrThrow({where:{id:lineCase.id}})).assignedToUserId).toBe(admin.id);
  await page.reload();
  await main(page).getByRole('button',{name:'Assign Team Member',exact:true}).click();
  await note.fill('Link the authorized fictional credit correction');
  await main(page).getByRole('button',{name:'Link financial correction',exact:true}).click();
  const correction=await db.ledgerEntry.findFirstOrThrow({where:{partnerCompanyId:s.id,type:'MANUAL_ADJUSTMENT'}});
  await selectValue(page,main(page).getByRole('combobox',{name:'Financial correction',exact:true}),correction.id);
  const linked=page.waitForResponse(r=>r.url().endsWith(`/disputes/${lineCase.id}/actions`)&&r.request().method()==='POST');await main(page).getByRole('button',{name:'Link financial correction',exact:true}).click();expect((await linked).status()).toBe(200);await expect(main(page).getByRole('link',{name:'Inspect linked correction',exact:true})).toBeVisible();
});
test('authenticated statement PDF remains downloadable',async({page,baseURL})=>{
  await login(page,admin);const preparedPdf=await page.request.post(`/api/platform/statements/${statement.id}/pdf-download`,{headers:{origin:new URL(baseURL).origin},data:{locale:'en'}});expect(preparedPdf.status()).toBe(201);const result=await preparedPdf.json();const pdf=await page.request.get(result.data.downloadUrl);expect(pdf.status()).toBe(200);expect((await pdf.body()).subarray(0,5).toString()).toBe('%PDF-');
});
test('Partner acceptance acknowledges a statement without paying debt or closing cases',async({page})=>{
  await login(page,partner);await page.goto(`/partner/statements?statementId=${statement.id}`);await main(page).getByRole('button',{name:'Accept Statement',exact:true}).first().click();await page.getByRole('dialog').getByRole('button',{name:'Accept & Close',exact:true}).click();await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect.poll(async()=>(await db.partnerStatement.findUniqueOrThrow({where:{id:statement.id}})).status).toBe('CLOSED');expect((await db.ledgerEntry.aggregate({where:{partnerCompanyId:s.id,currencyCode:'USD'},_sum:{signedAmount:true}}))._sum.signedAmount.toFixed(2)).toBe('80.00');expect((await db.dispute.findUniqueOrThrow({where:{id:lineCase.id}})).status).toBe('OPEN');
  await expect(main(page).getByText('Settled & audited statements',{exact:true})).toHaveCount(0);
  await page.goto('/partner/finance');await expect(main(page).getByText('Top Up Wallet & Settle →',{exact:true})).toHaveCount(0);
  await expect(main(page).getByText('Outstanding Finance for selected period',{exact:true})).toBeVisible();
  await expect(main(page).getByText('80.00',{exact:true}).first()).toBeVisible();
});
test('English and Arabic workspaces contain scrolling at 320px',async({page,baseURL})=>{
  await login(page,admin);
  const results=[];
  for(const locale of ['en','ar']){await db.user.update({where:{id:admin.id},data:{preferredLanguageCode:locale}});await page.context().addCookies([{name:'fp_locale',value:locale,url:baseURL}]);
    for(const [name,url]of [['finance',`/finance?partnerId=${a.id}`],['statements',`/statements?statementId=${statement.id}`],['disputes',`/disputes?id=${lineCase.id}`]]){
      await page.setViewportSize({width:320,height:900});await page.goto(url);await expect(main(page)).toBeVisible();await page.waitForTimeout(400);
      if(locale==='ar')await expect(page.locator('html')).toHaveAttribute('dir','rtl');
      const size=await page.evaluate(()=>({width:innerWidth,document:document.documentElement.scrollWidth}));observe('responsive',{page:name,locale,...size});results.push({page:name,locale,...size});await page.screenshot({path:`${evidence}/${name}-${locale}-320.png`,fullPage:true});
    }
  }
  expect(results.filter(r=>r.document>r.width+1)).toEqual([]);
});
test('mobile dialogs retain values and show save errors, and dark directories stay contained',async({page})=>{
  await db.user.update({where:{id:admin.id},data:{preferredLanguageCode:'en'}});await login(page,admin);await page.setViewportSize({width:320,height:900});
  await page.goto(`/finance?partnerId=${a.id}`);await main(page).getByRole('button',{name:'Record Money Transfer',exact:true}).click();
  await expect(page.getByRole('dialog')).toBeVisible();await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(321);await expect(page.getByRole('dialog')).toBeVisible();await page.keyboard.press('Escape');
  await page.goto(`/statements?partnerId=${a.id}`);await main(page).getByRole('button',{name:'Prepare Statement',exact:true}).click();const dialog=page.getByRole('dialog');
  const start=await dialog.getByLabel('Period Start Date',{exact:true}).inputValue();
  await page.route('**/api/platform/statements',r=>r.request().method()==='POST'?r.fulfill({status:409,contentType:'application/json',body:JSON.stringify({message:'Fictional statement save failed; values must remain'})}):r.continue());
  await dialog.getByRole('button',{name:'Prepare Statement',exact:true}).click();
  await expect(page.getByText(/Fictional statement save failed/)).toHaveCount(1);
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  await expect(dialog.getByLabel('Period Start Date',{exact:true})).toHaveValue(start);expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(321);
  await page.keyboard.press('Escape');await page.evaluate(()=>localStorage.setItem('fourth-piramida-theme','dark'));await page.goto('/finance');await expect(page.locator('html')).toHaveClass(/dark/);await expect(main(page).getByText('Total Unpaid Commercial Balances',{exact:true})).toBeVisible();await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(321);await page.screenshot({path:evidence+'/finance-dark-320.png',fullPage:true});
});
test('case message links open the conversation and refocus older messages after loading latest',async({page})=>{
  const messages=Array.from({length:111},(_,i)=>({id:randomUUID(),disputeId:lineCase.id,createdByUserId:admin.id,visibility:'SHARED',body:i===0?'Old linked case message':`Later case message ${i}`,createdAt:new Date(Date.now()-86400000+i*1000)}));
  await db.businessMessage.createMany({data:messages});await db.user.update({where:{id:admin.id},data:{preferredLanguageCode:'en'}});await login(page,admin);
  await page.goto(`/disputes?id=${lineCase.id}&messageId=${messages[0].id}`);await expect(main(page).getByText('Old linked case message',{exact:true})).toBeVisible();
  await main(page).getByRole('button',{name:'Viewing a linked message. Load latest conversation',exact:true}).click();await expect(main(page).getByText('Later case message 110',{exact:true})).toBeVisible();await expect(main(page).getByText('Old linked case message',{exact:true})).toHaveCount(0);
  await page.evaluate(id=>{const u=new URL(location.href);u.searchParams.set('messageId',id);history.pushState(null,'',u.href);},messages[1].id);await expect(main(page).getByText('Later case message 1',{exact:true})).toBeVisible();
});
