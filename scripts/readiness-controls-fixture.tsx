import { createRoot } from 'react-dom/client';
import { BookingRequirementsPanel } from '@/components/booking-requirements-panel';
import { AccessProvider } from '@/components/access-provider';
import { LocalizationProvider } from '@/components/localization-provider';
import { bookingDetailsDefaults, delivery4Defaults, readinessDefaults, uiMessageId } from '@fourth-piramida/localization';

const scenario = new URLSearchParams(location.search).get('case') ?? '';
const document = {key:'document:00000000-0000-4000-8000-000000000001:booking',kind:'DOCUMENT',title:'Passport',code:'PASS',passengerOrdinal:null};
const hotel = {key:'hotel-name',kind:'HOTEL_NAME',title:'Hotel name',code:null,passengerOrdinal:null};
const room = {key:'room-number',kind:'ROOM_NUMBER',title:'Room number',code:null,passengerOrdinal:null};
const completed = scenario === 'completed';
const partner = scenario.startsWith('partner');
const value = {
  status:scenario==='ready'||scenario==='legacy'?'READY':'NOT_READY', persistedStatus:'NOT_READY',
  missing:scenario==='multiple'?[hotel,room,{...document,key:'passport:0',passengerOrdinal:0,passengerSlotLabel:'Adult 1'},{...document,key:'passport:1',passengerOrdinal:1,passengerSlotLabel:'Adult 2'}]:scenario==='ready'||scenario==='legacy'?[]:scenario==='staff'||scenario==='closed'?[hotel]:[document],
  waivers:[], deadline:'2030-10-09T09:00:00Z',departure:'2030-10-10T09:00:00Z',
  canEdit:!completed&&scenario!=='closed',completed,policySource:scenario==='legacy'?'LEGACY_FALLBACK':'FROZEN',
  freshness:{status:scenario==='pending'?'PENDING':scenario==='retry'||partner?'ATTENTION':'CURRENT',inputRevision:1,evaluatedRevision:1,evaluatedAt:'2030-10-08T09:00:00Z',nextAttemptAt:null,attempts:scenario==='retry'?1:0,errorCode:scenario==='retry'?'FROZEN_REQUIREMENTS_INVALID':null},
};
Object.assign(window,{audit:{requests:[],hotelClicks:0,roomClicks:0,documentClicks:0,failRead:new URLSearchParams(location.search).has('fail')}});
window.fetch=async(input,init)=>{
  const url=String(input),method=init?.method??'GET';
  (window as any).audit.requests.push({url,method});
  if(method==='GET' && (window as any).audit.failRead) return Response.json({message:'Requirements temporarily unavailable'},{status:503});
  if(method==='POST' && url.endsWith('/waive')) { value.missing=[]; value.status='READY_WITH_WAIVER'; return Response.json({data:{id:'waiver'}}); }
  if(method==='POST' && url.endsWith('/retry')) {
    if(new URLSearchParams(location.search).has('fail')) return Response.json({message:'Verification temporarily unavailable'},{status:503});
    value.freshness.status='CURRENT';
  }
  return Response.json({data:value});
};
const panel=<BookingRequirementsPanel base={partner?'/api/partner/bookings':'/api/platform/bookings'} bookingId='00000000-0000-4000-8000-000000000002'
  onOpenDocuments={()=>{(window as any).audit.documentClicks++;}} onEditRoom={()=>{(window as any).audit.roomClicks++;}} onEditHotel={()=>{(window as any).audit.hotelClicks++;}} />;
const access={userId:'staff',applicationRole:partner?'PARTNER_STAFF':'PLATFORM_STAFF',workspace:partner?'PARTNER':'PLATFORM',partnerCompanyId:partner?'company':null,owner:false,
  role:{id:'role',name:'Read only',version:1},permissions:scenario==='partner-edit'?['bookings.view','bookings.edit']:scenario==='partner-docs'?['bookings.view','bookings.documents']:['bookings.view'],bookingScope:'ALL',accessExpiresAt:null,
  suspended:false,expired:false,mustChangePassword:false,emailVerified:true,mfaRequired:false} as const;
const locale=new URLSearchParams(location.search).get('locale')==='ar'?'ar':'en';
const bootstrap={locale,defaultLocale:'en',direction:locale==='ar'?'RTL' as const:'LTR' as const,languages:[{code:locale,name:locale,nativeName:locale,direction:locale==='ar'?'RTL' as const:'LTR' as const,isDefault:true}],templates:[],messages:Object.fromEntries(Object.entries({...delivery4Defaults(locale),...readinessDefaults(locale),...bookingDetailsDefaults(locale)}).map(([source,translation])=>[uiMessageId(source),translation]))};
window.document.documentElement.dir=locale==='ar'?'rtl':'ltr';
window.document.documentElement.lang=locale;
createRoot(window.document.getElementById('root')!).render(<LocalizationProvider initialLocale={locale} initialDirection={bootstrap.direction} initialBootstrap={bootstrap}>{scenario==='staff'||partner?<AccessProvider initialAccess={access}>{panel}</AccessProvider>:panel}</LocalizationProvider>);
