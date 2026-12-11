import {createRoot} from 'react-dom/client';
import {useState} from 'react';
import {PlatformSettingsWorkspace} from '@/components/platform-settings-workspace';
import {PartnerSettingsWorkspace} from '@/components/partner-settings-workspace';
import {LanguageManagement} from '@/components/language-management';
import {TwoFactorSettings} from '@/components/two-factor-settings';
import {LocalizationProvider,T} from '@/components/localization-provider';
import {Input} from '@/components/ui/input';
import {ToastProvider} from '@/components/ui/toast';
import {ConfirmationProvider} from '@/components/confirmation-provider';
import {uiCatalog} from '../packages/localization/src/catalog';
import {uiMessageId} from '@fourth-piramida/localization';

const scenario=new URLSearchParams(location.search).get('case'),locale='fr-FR';
const languages=[{code:locale,name:'Test French',nativeName:'Français',direction:'LTR' as const,isEnabled:true,isDefault:true,isSource:false,requireBusinessContent:true},
  {code:'en',name:'English',nativeName:'English',direction:'LTR' as const,isEnabled:true,isDefault:false,isSource:true,requireBusinessContent:true}];
const initial={locale,defaultLocale:locale,direction:'LTR' as const,catalogVersion:'1-aabbccddeeff0011',languages,messages:Object.fromEntries(uiCatalog.map(entry=>[entry.id,'⟦'+entry.source+'⟧'])),templates:[]};
const entries=uiCatalog.slice(0,80).map(entry=>({id:entry.id,source:entry.source,translation:'Original translation: '+entry.source,expectedValue:'Original translation: '+entry.source,businessManaged:false}));
initial.messages[uiMessageId('US Dollar')]='⟦US Dollar⟧';
const company={id:'fixture-company',legalName:'Fixture Agency',displayName:'Fixture Agency',country:'Egypt',city:'Cairo',businessType:'Tour Operator / Wholesaler',website:null,contactName:'Fixture Contact',contactEmail:'fixture@example.invalid',contactPhone:'+201000000000',preferredSettlementCurrency:'USD',estimatedMonthlyVolume:null,applicationNotes:null,status:'ACTIVE',createdAt:'2026-10-11T00:00:00Z',updatedAt:'2026-10-11T00:00:00Z'};
const audit={requests:[] as {path:string;method:string;body:unknown}[],failPrefs:false,invalidPrefs:new URLSearchParams(location.search).get('invalidPrefs')==='1',failCompany:new URLSearchParams(location.search).get('failCompany')==='1',failSave:false,failProfile:false,failLocale:false,otherEdit:'',authError:'Invalid code',revoked:[] as string[],twoFactorActive:new URLSearchParams(location.search).get('twoFactorActive')==='1'};
Object.assign(window,{audit});
window.fetch=async(input,init={})=>{
  const url=new URL(String(input),location.origin),method=init.method??'GET',body=init.body?JSON.parse(String(init.body)):null;
  if(url.origin!==location.origin)throw new Error('External requests are disabled in this fixture');
  audit.requests.push({path:url.pathname,method,body});
  const reply=(data:unknown,status=200)=>new Response(JSON.stringify(status===200?{data}:data),{status,headers:{'content-type':'application/json'}});
  if(url.pathname==='/api/platform/languages')return reply(languages);
  if(/^\/api\/platform\/languages\/[^/]+$/.test(url.pathname)&&method==='PATCH'){
    const code=decodeURIComponent(url.pathname.split('/').at(-1)!);
    if(body?.isDefault===true)languages.forEach(item=>{item.isDefault=item.code===code;if(item.code===code)item.isEnabled=true;});
    if(body?.isEnabled!==undefined){const target=languages.find(item=>item.code===code);if(target)target.isEnabled=Boolean(body.isEnabled);}
    return reply(languages.find(item=>item.code===code));
  }
  if(url.pathname.endsWith('/history'))return reply([{id:'revision-1',newValue:'Historical translation',previousValue:null,createdAt:'2026-10-11T00:00:00Z'}]);
  if(url.pathname.endsWith('/catalog')&&url.pathname.includes('/platform/')){const language=languages.find(row=>url.pathname.includes('/'+row.code+'/'))??languages[0],page=Number(url.searchParams.get('page')??1);return reply({language,total:80,translated:80,completenessPercent:100,identicalToSource:0,businessCoverage:{totalProducts:0,totalCategories:0,missingProducts:0,missingCategories:0,complete:true},matchingTotal:80,page,pageSize:40,entries:entries.slice((page-1)*40,page*40)});}
  if(url.pathname.includes('/translations/')){
    if(audit.failSave)return reply({message:'Unable to save translation.'},503);
    const entry=entries.find(entry=>entry.id===url.pathname.split('/').at(-1));
    if(entry&&audit.otherEdit){entry.translation=audit.otherEdit;entry.expectedValue=audit.otherEdit;audit.otherEdit='';}
    if(entry&&body.expectedValue!==entry.expectedValue)return reply({message:'A translation changed since you downloaded or edited it. Reload the current values and review your changes.'},409);
    if(entry){entry.translation=body.value;entry.expectedValue=body.value;}return reply({changed:true});
  }
  if(url.pathname.endsWith('/import')){if(audit.failSave)return reply({message:'Unable to save translations.'},503);for(const [id,item] of Object.entries(body.messages) as [string,{translation:string}][]){const entry=entries.find(row=>row.id===id);if(entry){entry.translation=item.translation;entry.expectedValue=item.translation;}}return reply({imported:Object.keys(body.messages).length});}
  if(url.pathname.endsWith('/package')&&method==='POST'){if(audit.failSave)return reply({message:'Unable to import translations.'},503);return reply({imported:Object.keys(body.messages).length,importedContent:2});}
  if(url.pathname==='/api/partner/me'&&method==='PATCH'){await new Promise(resolve=>setTimeout(resolve,200));if(audit.failProfile)return reply({message:'Unable to update agency profile.'},503);Object.assign(company,body);return reply(company);}
  if(url.pathname==='/api/partner/me')return audit.failCompany?reply({message:'Unable to load agency company details.'},503):reply(company);
  if(url.pathname==='/api/partner/me/settlement-currencies')return reply([{code:'USD',displayName:'US Dollar',isEnabled:true},{code:'EUR',displayName:'Euro',isEnabled:true}]);
  if(url.pathname==='/api/notifications/preferences'||url.pathname==='/api/notifications/email-preferences')return audit.failPrefs?reply({message:'Notification preferences could not be loaded.'},503):reply(audit.invalidPrefs?[]:['BOOKING','PICKUP','STATEMENT','FINANCE','WALLET','EXCEPTION','HOTEL','MESSAGE','DISPUTE',...(url.pathname.endsWith('/email-preferences')?[]:['CHAT'])].map(category=>({category,enabled:true})));
  if(url.pathname.startsWith('/api/notifications/preferences/')||url.pathname.startsWith('/api/notifications/email-preferences/'))return reply({category:url.pathname.split('/').at(-1),enabled:body.enabled});
  if(url.pathname==='/api/localization/metadata')return reply({...initial,locale:url.searchParams.get('locale')??locale});
  if(url.pathname==='/api/localization/catalog')return reply({messages:initial.messages,templates:[]});
  if(url.pathname==='/api/localization/preference')return audit.failLocale?reply({message:'Your language preference could not be saved. Please try again.'},503):reply({locale:body.locale});
  if(url.pathname==='/api/platform/finance/payment-methods')return reply([]);
  if(url.pathname==='/api/platform/finance/live-fx')return reply({provider:'fixture',maxAgeHours:24,overrideHours:24,currencies:[]});
  if(url.pathname==='/api/platform/operations')return reply({environment:'test',nodeVersion:'24.21.0',databaseVersion:'16',checkedAt:'2026-10-11T00:00:00Z',jobs:[],platformMfaRequired:false,privateStorageConfigured:false,encryptionConfigured:false});
  if(url.pathname==='/api/platform/mail-delivery')return reply({items:[],nextCursor:null});
  if(url.pathname.endsWith('/booking-timing-review'))return reply([]);
  if(url.pathname.endsWith('/payment-terms'))return reply({policy:{mode:'POST_COMPLETION'},bookings:[]});
  return reply([]);
};
function Fixture(){
  const [bootstrap,setBootstrap]=useState(initial),[value,setValue]=useState('');
  Object.assign(window,{replaceBootstrap:()=>setBootstrap({...initial,catalogVersion:'2-aabbccddeeff0011',messages:{...initial.messages,[uiMessageId('Save')]:'Updated live translation'}})});
  return <LocalizationProvider initialLocale={locale} initialDirection='LTR' initialBootstrap={bootstrap}><ToastProvider><ConfirmationProvider>
    {scenario==='admin'?<PlatformSettingsWorkspace user={{name:'Fixture Admin',email:'fixture@example.invalid',role:'PLATFORM_ADMIN'}}/>:scenario==='partner'?<PartnerSettingsWorkspace/>:scenario==='two-factor'?<TwoFactorSettings/>:scenario==='validation'?<form><label>Required field<Input aria-label='Required field' value={value} onChange={event=>setValue(event.target.value)} required minLength={4}/></label><button type='submit'>Submit</button></form>:<LanguageManagement/>}
    <p data-provider-probe><T source='Save'/></p>
    {scenario==='validation'&&<form><label>Native note<textarea required aria-label='Native note'/></label><label>Native choice<select required defaultValue='' aria-label='Native choice'><option value=''>Choose</option><option value='yes'>Yes</option></select></label><button type='submit'>Submit native</button></form>}
    <a href='/another-page' data-leave-link>Leave fixture</a>
  </ConfirmationProvider></ToastProvider></LocalizationProvider>;
}
createRoot(document.getElementById('root')!).render(<Fixture/>);
