import {createRoot} from 'react-dom/client';
import {AuditCenterWorkspace} from '@/components/audit-center-workspace';
import {LocalizationProvider} from '@/components/localization-provider';
import {uiMessageId} from '@fourth-piramida/localization';
import {uiCatalog} from '@fourth-piramida/localization/catalog';
import type {AuditEvent,AuditResult} from '@/lib/audit-display';

const params=new URLSearchParams(location.search),rtl=params.get('rtl')==='1',locale=rtl?'ar':'en';
const event:AuditEvent={id:'11111111-1111-4111-8111-111111111111',eventKey:'amendment_request:1:AMENDMENT_REQUESTED',source:'amendment_request',occurredAt:'2026-10-11T08:00:00Z',category:'BOOKING',entityType:'BOOKING_AMENDMENT',entityId:'22222222-2222-4222-8222-222222222222',action:'AMENDMENT_REQUESTED',outcome:'REQUESTED',actorId:'33333333-3333-4333-8333-333333333333',actorName:'Demo Partner',actorEmail:'demo@example.invalid',actorRole:'PARTNER_ADMIN',actorKind:'USER',actorIdentityRecorded:true,partnerCompanyId:'44444444-4444-4444-8444-444444444444',partnerName:'Demo agency',bookingId:'55555555-5555-4555-8555-555555555555',bookingReference:'FP-2026-TEST',productId:'66666666-6666-4666-8666-666666666666',productName:'Demo tour',before:{adultCount:2,roomNumber:'123',pickupHotelName:'Old hotel',childCount:1},after:{adultCount:4,roomNumber:'123',pickupHotelName:'New hotel',childCount:2},reason:'Guests requested more travelers.',context:{source:'PARTNER',note:'x'.repeat(1400)},requestId:'77777777-7777-4777-8777-777777777777',detailsAvailable:true,valueLabels:{}};
const reply:AuditResult={items:[event],total:200,stats:{BOOKING:190,FINANCE:10},page:1,pageSize:50,nextCursor:'next-snapshot',asOf:'2026-10-11T08:30:00Z'};
const state={requests:[] as string[],fail:false,malformed:false,exportFail:false,delay:0,reply};
Object.assign(window,{auditFixture:state});
window.fetch=async(input)=>{const url=new URL(String(input),location.origin);if(url.origin!==location.origin)throw Error('External fixture requests blocked.');state.requests.push(url.pathname+url.search);if(state.delay)await new Promise(r=>setTimeout(r,state.delay));const json=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json'}});
 if(url.pathname.endsWith('/audit/events')){if(url.searchParams.get('format')==='csv')return state.exportFail?json({message:'Export temporarily unavailable.'},503):new Response('event_id,before,after\r\nfixture,2,4\r\n',{headers:{'content-type':'text/csv'}});
  if(state.fail)return json({message:'Audit temporarily unavailable.'},503);const data=structuredClone(state.reply);data.page=Number(url.searchParams.get('page')??1);if(state.malformed)data.items[0]!.occurredAt='bad timestamp';return json({data});}
 if(url.pathname.includes('/lookup'))return json({data:{items:[],nextCursor:null}});
 return json({data:[]});
};
const messages=rtl?Object.fromEntries(uiCatalog.map(item=>[uiMessageId(item.source),'عربي '+item.source])):{};
document.documentElement.lang=locale;document.documentElement.dir=rtl?'rtl':'ltr';if(params.get('dark')==='1')document.documentElement.classList.add('dark');
createRoot(document.getElementById('root')!).render(<LocalizationProvider initialLocale={locale} initialDirection={rtl?'RTL':'LTR'} initialBootstrap={{locale,defaultLocale:'en',direction:rtl?'RTL':'LTR',messages,templates:[],languages:[{code:locale,name:locale,nativeName:locale,direction:rtl?'RTL':'LTR',isDefault:true}]}}><AuditCenterWorkspace/></LocalizationProvider>);
