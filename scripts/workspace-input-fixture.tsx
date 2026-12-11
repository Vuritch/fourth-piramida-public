import { BookingDialog } from '@/components/booking-dialog';
import { BookingTable } from '@/components/booking-table';
import { ProductTable } from '@/components/product-table';
import { ApprovalQueueWorkspace } from '@/components/approval-queue-workspace';
import { FinanceWorkspace } from '@/components/finance-workspace';
import { ConfirmationProvider } from '@/components/confirmation-provider';
import { DialogRoot } from '@/components/ui/dialog';
const config = new URLSearchParams(location.search), scenario = config.get('case') ?? 'booking', count = Number(config.get('count') ?? 8), mode = config.get('mode') === 'partner' ? 'partner' : 'platform';
const bootstrap = { languages: [{ code:'en', name:'English', nativeName:'English', direction:'LTR', isDefault:true }] };
const product={id:'product-1',name:'Fixture tour',code:'AUDIT',status:'PUBLISHED',bookingUnit:'PER_PERSON',categoryId:'category-1',category:{id:'category-1',name:'Tours',code:'TOURS',isActive:true,sortOrder:0},durationMinutes:240,serviceLocation:'Cairo',location:'Cairo',requiresHotel:false,requiresRoom:false,updatedAt:'2026-10-10T00:00:00Z',createdAt:'2026-10-10T00:00:00Z',bookingCutoffMinutes:0};
const currencies=[{code:'USD',displayName:'US Dollar',unitsPerUsd:'1.00000000'}];
const quote={quoteToken:'a'.repeat(64),lines:[{kind:'BASE',code:'adult',label:'Adults',quantity:2,amountUsd:'90.00',totalUsd:'180.00',source:'GLOBAL_BASE'}],baseUsdAmount:'180.00',addonUsdAmount:'0.00',discountUsdAmount:'0.00',finalUsdAmount:'180.00',settlementCurrencyCode:'USD',settlementAmount:'180.00',fx:{unitsPerUsd:'1.00000000'},promotion:null};
const booking={id:'booking-1',version:1,approvalStatus:'CONFIRMED',completionStatus:'NOT_COMPLETED',exceptionStatus:'NONE',serviceStartsAt:'2099-10-10T06:00:00Z',serviceEndsAt:'2099-10-10T10:00:00Z',productId:'product-1',productName:'Fixture tour',partnerCompanyId:'partner-1',serviceDate:'2099-10-10',departureLocalTime:'09:00',guestLanguageCode:'en',adultCount:count,childCount:0,infantCount:0,leadGuestName:'Fixture guest',leadGuestPhone:'+201000000000',leadGuestEmail:null,pickupHotelName:'Fixture hotel',roomNumber:'100',notes:'',partnerReference:'AUDIT',customerCollectionMode:'PARTNER',customerCurrencyCode:'USD',expectedFpCollectionAmount:null,selectedOptionChoiceIds:[],selectedOptionQuantities:{},passengers:Array.from({length:count},(_,ordinal)=>({ordinal,name:'Guest '+ordinal})),tagIds:[],customTags:[],commercialSnapshot:{settlementAmount:'180.00',settlementCurrencyCode:'USD'}};
const schedule={state:'OPEN',serviceMode:'SCHEDULED',capacityMode:'UNLIMITED',capacityState:'AVAILABLE',reasons:[],remaining:null,departures:[{localTime:'09:00',state:'OPEN',capacityState:'AVAILABLE',remaining:null}]};
const documentRule = { id:'document-rule', code:'PASSPORT', title:'Passport', scope:'BOOKING', isRequired:true, adultRequirement:'REQUIRED', childRequirement:'REQUIRED', infantRequirement:'NOT_REQUIRED', allowMultiple:false, allowedMimeTypes:['application/pdf'], maxSizeBytes:1048576, visibility:'PARTNER_AND_PLATFORM', isActive:true };
const fixtureDocuments: any[] = []; let documentDraftVersion = 1;
function responseData(url:URL,init:any){const p=url.pathname;
 if(p.endsWith('/booking-dates')) {
   const serviceFrom=url.searchParams.get('serviceFrom')!,serviceTo=url.searchParams.get('serviceTo')!;
   const first=new Date(serviceFrom+'T00:00:00Z'),last=new Date(serviceTo+'T00:00:00Z');
   return {serviceFrom,serviceTo,timeZone:'Africa/Cairo',days:Array.from({length:Math.round((last.getTime()-first.getTime())/86400000)+1},(_,index)=>({date:new Date(first.getTime()+index*86400000).toISOString().slice(0,10),bookable:true,reason:''}))};
 }
 if(config.has('documents') && p.endsWith('/document-requirements'))return [documentRule];
 if(config.has('documents') && p.endsWith('/documents'))return fixtureDocuments;
 if(config.has('documents') && p.endsWith('/document-check'))return {missingRequired:fixtureDocuments.length ? [] : [{code:'PASSPORT',title:'Passport',passengerOrdinal:null}]};
 if(p.endsWith('/quote-preview'))return quote;
 if(p.endsWith('/submitted/booking-1'))return booking;
 if(p.endsWith('/drafts/draft-1'))return {...booking,id:'draft-1',approvalStatus:'DRAFT',updatedAt:'2026-10-10T00:00:00Z',settlementCurrencyCode:'USD',promotionCode:null,requestedCapacityUnits:1};
 if(p.endsWith('/guest-languages'))return {guideLanguageMode:'REQUIRED',defaultDeparture:'09:00',languages:['en','ar','de','pl'],assignments:['en','ar','de','pl'].map(languageCode=>({languageCode,departureLocalTime:'09:00'}))};
 if(p.endsWith('/passenger-fields'))return {passengerNameMode:'OPTIONAL',nationalityMode:'DISABLED',birthDateMode:'DISABLED',identityNumberMode:'DISABLED',identityExpiryMode:'DISABLED'};
 if(p.endsWith('/age-bands'))return [{code:'ADULT',minAgeYears:12,maxAgeYears:null},{code:'CHILD',minAgeYears:3,maxAgeYears:11},{code:'INFANT',minAgeYears:0,maxAgeYears:2}];
 if(p.endsWith('/settlement-currencies'))return currencies;
 if(p.endsWith('/availability/window') || p.endsWith('/window'))return schedule;
 if(p.endsWith('/catalog/categories'))return Array.from({length:scenario==='product-new'?count:5},(_,i)=>({id:'category-'+(i+1),name:'Category '+i,isActive:true}));
 if(p.endsWith('/products/lookup'))return url.searchParams.has('paged')?{items:[product],selected:product,total:1,nextCursor:null}:[product];
 if(p==='/api/partner/catalog/lookup')return url.searchParams.has('paged')||url.searchParams.get('selectedOnly')==='1'?{items:[product],selected:product,total:1,nextCursor:null}:[product];
 if(p.endsWith('/bookings/list')){const rows=Array.from({length:count},(_,i)=>({...booking,id:'booking-'+i,officialReference:'FP-2099-'+i,readinessStatus:'READY',readinessFreshness:{status:'CURRENT'},missingRequirements:[],financeStatus:'UNPOSTED',financialPostedAt:null,pickupLocalTime:'08:00',exceptionCase:null,submittedAt:'2026-10-10T00:00:00Z'}));return {drafts:[],submitted:rows,order:rows.map(r=>r.id),products:[product],partners:[{id:'partner-1',legalName:'Fixture Partner',displayName:null}],total:count,nextCursor:null};}
 if(p.endsWith('/bookings/summary'))return {total:count,confirmed:count,review:0,changesRequested:0,draftCount:0,completed:0,noShow:0,cancelled:0};
 if(p==='/api/platform/bookings/submitted')return {items:Array.from({length:count},(_,i)=>({...booking,id:'booking-'+i,officialReference:'FP-2099-'+i,approvalStatus:'SUBMITTED',product,partnerCompany:{id:'partner-1',legalName:'Fixture Partner',displayName:null},submittedAt:'2026-10-10T00:00:00Z'})),total:count,nextCursor:null};
 if(p==='/api/platform/overview')return {pendingApprovals:count,urgentApprovals:0,revisedApprovals:0,reviewingApprovals:0,newApprovals:count};
 if(p.endsWith('/partner-balances')||p.endsWith('/balances'))return [{currencyCode:'USD',signedBalance:'1000.00',displayAmount:'1000.00',direction:'PARTNER_OWES_FP'}];
 if(p.endsWith('/monthly-summary'))return {currentMonth:'2026-11',current:{amountUsd:'1000.00',currencies:[{currencyCode:'USD',amount:'1000.00',amountUsd:'1000.00'}]},overdueUsd:'0.00',overdue:[]};
 if(p.endsWith('/partner-transfers')||p.endsWith('/transfers'))return {items:Array.from({length:count},(_,i)=>({id:'transfer-'+i,kind:'PAYMENT',amount:'100.00',currencyCode:'USD',methodCode:'BANK',bookingId:null,occurredAt:'2026-10-10T00:00:00Z',reference:'AUDIT-'+i,note:'Fixture transfer',receiptStorageKey:null,isReversed:false})),nextCursor:null,total:count,byKind:{PAYMENT:count}};
 if(p.endsWith('/partner-ledger')||p.endsWith('/ledger'))return {items:Array.from({length:count},(_,i)=>({id:'ledger-'+i,signedAmount:'100.00',currencyCode:'USD',type:'BOOKING_ENTITLEMENT',postedAt:'2026-10-10T00:00:00Z',bookingId:null,sourceEntityId:'source-'+i,reversalOfId:null,isReversed:false,memo:'Fixture entry'})),nextCursor:null,total:count,byType:{BOOKING_ENTITLEMENT:count}};
 if(p.endsWith('/financial-reviews'))return {items:[],total:0,nextCursor:null};
 if(p.endsWith('/payment-methods'))return [{code:'BANK',name:'Bank Transfer',isActive:true,forPartnerPayment:true,forPartnerPayout:true,requiresReference:false,requiresReceipt:false}];
 if(p.endsWith('/partners/lookup'))return {items:Array.from({length:count},(_,i)=>({id:'partner-'+(i+1),legalName:'Fixture Partner '+i,displayName:null,status:'ACTIVE'})),selected:null,total:count,nextCursor:null};
 if(p.endsWith('/catalog/products'))return {items:Array.from({length:count},(_,i)=>({...product,id:'product-'+i,name:'Fixture tour '+i,categoryName:'Tours',coverImageUrl:null})),nextCursor:null,total:count,stats:{total:count,published:count,draft:0}};
 if(p.endsWith('/activity'))return {items:[],nextCursor:null,total:0};
 if(p.endsWith('/audit'))return {items:[],nextCursor:null};
 return [];
}

type TestWindow = Window & { workspaceRequests: {path:string; body:unknown; method:string}[]; bookingPatch:Record<string,unknown>; failWorkspaceRead:boolean; failOverviewRead:boolean; transientReadFailures:number; holdQueueRead:boolean; queueReadResolvers:(() => void)[]; attemptedDraft:unknown };
const state = window as unknown as TestWindow;
export function installWorkspaceInputFetch() {
 state.workspaceRequests = []; state.bookingPatch = {}; state.failWorkspaceRead = config.get('failRead') === '1'; state.failOverviewRead = config.get('failStats') === '1'; state.transientReadFailures = 0; state.holdQueueRead = false; state.queueReadResolvers = [];
 window.fetch = async (input, init = {}) => {
   const url = new URL(String(input), location.origin);
   if (url.origin !== location.origin) throw new Error('External fixture requests blocked.');
   const body = init.body && !(init.body instanceof Blob) ? JSON.parse(String(init.body)) : null;
   state.workspaceRequests.push({path:url.pathname + url.search, body, method:init.method ?? 'GET'});
   if(config.has('documents') && (init.method ?? 'GET') !== 'GET') {
    let data: any;
    if(url.pathname.endsWith('/documents')) {
      data={id:'uploaded-document',passengerOrdinal:null,originalFileName:'passport.pdf',mimeType:'application/pdf',byteSize:100,
        requirement:{code:'PASSPORT',title:'Passport'},reviewStatus:'APPROVED',reviewVersion:0,reviewedAt:null,reviewedBy:null,reviewReason:null,removalRequestedAt:null}; fixtureDocuments.push(data);
    } else if(url.pathname.endsWith('/drafts/draft-1')) data={...booking,id:'draft-1',approvalStatus:'DRAFT',version:++documentDraftVersion,updatedAt:new Date().toISOString()};
    else if(url.pathname.endsWith('/submit')) data={...booking,id:'draft-1',approvalStatus:'SUBMITTED',version:++documentDraftVersion,officialReference:'FP-2099-999'};
    if(data)return new Response(JSON.stringify({data}),{headers:{'content-type':'application/json'}});
   }
   if (state.holdQueueRead && url.pathname === '/api/platform/bookings/submitted') await new Promise<void>(resolve => state.queueReadResolvers.push(resolve));
   if ((init.method ?? 'GET') !== 'GET' && !/preview$/.test(url.pathname)) {
     state.attemptedDraft = body;
     return new Response(JSON.stringify({message:'Fixture write intentionally blocked.'}),{status:409, headers:{'content-type':'application/json'}});
   }
   if (state.failOverviewRead && url.pathname === '/api/platform/overview') return Response.json({message:'Dashboard temporarily unavailable'},{status:503,headers:{'x-request-id':'overview-read-123'}});
   if (/bookings\/(list|summary|submitted)$/.test(url.pathname) && (state.failWorkspaceRead || state.transientReadFailures > 0 && state.transientReadFailures-- > 0)) return new Response(JSON.stringify({message:'Fixture read failure.'}),{status:503, headers:{'content-type':'application/json','x-request-id':'booking-read-123'}});
   let data = responseData(url, init);
   if (url.pathname.endsWith('/bookings/list')) data = {...data, submitted:data.submitted.map((row: {id:string}) => ({...row, completionStatus:'READY_TO_COMPLETE', ...(row.id === 'booking-0' ? state.bookingPatch : {})}))};
   return new Response(JSON.stringify({data}),{headers:{'content-type':'application/json'}});
 };
}
export function WorkspaceInputFixture() {
 return <ConfirmationProvider>{scenario === 'booking' ? <DialogRoot open><BookingDialog mode={mode} initialDraftId='draft-1' onExit={()=>{}} /></DialogRoot> :
 scenario === 'bookings-list' ? <>
   <BookingTable mode={mode} onNewReservation={()=>{}} onEditDraft={()=>{}} />
   <button type="button" aria-label="Refresh bookings" onClick={() => window.dispatchEvent(new CustomEvent("bookings:refresh"))} style={{ position: "fixed", bottom: 0, right: 0, width: "2px", height: "2px", opacity: 0.01, zIndex: 99999 }}>Refresh bookings</button>
 </> :
 scenario === 'products' ? <ProductTable onConfigureProduct={()=>{}} onCreateProduct={()=>{}} /> :
 scenario === 'approvals' ? <ApprovalQueueWorkspace /> : <FinanceWorkspace mode={mode} />}</ConfirmationProvider>;
}
