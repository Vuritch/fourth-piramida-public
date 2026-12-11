import { useState } from "react";
import { createRoot } from "react-dom/client";
import { BookingCancellationPanel } from "@/components/booking-cancellation-panel";
import { LocalizationProvider } from "@/components/localization-provider";
import { ConfirmationProvider } from "@/components/confirmation-provider";
import { ToastProvider } from "@/components/ui/toast";
import { AccessProvider } from "@/components/access-provider";
import type { AccessContext } from "@fourth-piramida/access";
import { DialogRoot, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogBody, DialogFooter } from "@/components/ui/dialog";
const scenario = new URLSearchParams(location.search).get("case") ?? "fee-edit";
const pendingScenario = ["pending-partial","partner-pending"].includes(scenario), partnerMode = ["large","partner-pending"].includes(scenario);
const closed = ["fee-edit","save-refresh","busy-close","malformed","race"].includes(scenario), partial = pendingScenario || scenario === "completed-partial";
const access: AccessContext = {
  userId: "user-1",
  owner: !partnerMode,
  applicationRole: partnerMode ? "PARTNER_ADMIN" : "PLATFORM_ADMIN",
  workspace: partnerMode ? "PARTNER" : "PLATFORM",
  partnerCompanyId: partnerMode ? "partner-1" : null,
  role: null,
  permissions: ["bookings.view", "bookings.cancel", "bookings.exceptions"],
  bookingScope: "ALL",
  accessExpiresAt: null,
  suspended: false,
  expired: false,
  mustChangePassword: false,
  emailVerified: true,
  mfaRequired: false,
};
const state = { requests:[] as {path:string;method:string;body:any}[], saved:false, failRefresh:scenario==="save-refresh", malformed:scenario==="malformed", hold:false,
  postStarted:false, pendingResolvers:[] as (()=>void)[], lateReviews:0,
  booking:{id:"booking-1",version:1,approvalStatus:"CONFIRMED",exceptionStatus:closed?"CANCELLED":"NONE",completionStatus:scenario==="completed-partial"?"COMPLETED":"NOT_READY",
    adultCount:scenario==="large"?101:partial?3:1,childCount:0,infantCount:0,passengers:[],serviceStartsAt:new Date(Date.now()+6*3600000).toISOString(),serviceEndsAt:new Date(Date.now()+9*3600000).toISOString()},
  cases:closed||partial?[{id:"case-1",status:pendingScenario?"PENDING":"APPLIED",finalAmount:pendingScenario?null:"50.00",proposedAmount:"50.00",affectedEntitlementAmount:"200.00",
    affectedAdultCount:1,affectedChildCount:0,affectedInfantCount:0,currencyCode:"USD",requestNote:"Guest requested cancellation.",decisionReason:"Original cancellation reason.",requestedAt:new Date().toISOString(),automatic:false,
    policySnapshot:{confirmedB2bEntitlement:"200.00",counts:{adultCount:1,childCount:0,infantCount:0}}}]:[], revisions:[] as any[],
};
Object.assign(window,{cancellationState:state});
const response=(data:any,status=200)=>new Response(JSON.stringify(status===200?{data}:data),{status,headers:{"content-type":"application/json"}});
window.fetch=async(input,init={})=>{
  const url=new URL(String(input),location.origin),path=url.pathname,method=init.method??"GET",body=init.body?JSON.parse(String(init.body)):null;
  if(url.origin!==location.origin)throw Error("External fixture requests are blocked.");
  state.requests.push({path,method,body});
  if(path==="/api/access-context")return response(access);
  if(state.saved&&state.failRefresh&&method==="GET")return response({message:"Refresh temporarily unavailable."},503);
  if(path.endsWith("/cancellation-review")){
    if(state.malformed)return response({});
    if(scenario==="race"&&body.fee.value==="80"){state.lateReviews++;await new Promise(resolve=>setTimeout(resolve,700));}
    const units=scenario==="fx"?2:1,currencyCode=scenario==="fx"?"EUR":"USD",counts=body.mode==="REQUEST"?{adultCount:body.selection.travelerOrdinals.length,childCount:0,infantCount:0}:{adultCount:1,childCount:0,infantCount:0};
    const fee=body.fee,amount=Number(fee.value??0),entitlement=200,policyFee=50;
    const final=fee.mode==="POLICY"?policyFee:fee.mode==="FREE"?0:fee.mode==="FULL"?entitlement:fee.mode==="PERCENTAGE"?entitlement*amount/100:fee.mode==="FIXED"?counts.adultCount*amount:fee.mode==="AGE_FEES"?Number(fee.adultFeeUsd??0)*counts.adultCount*units:fee.mode==="REDUCTION"?policyFee-amount:amount;
    return response({bookingId:"booking-1",bookingVersion:state.booking.version,caseId:body.caseId??null,currencyCode,unitsPerUsd:units.toFixed(8),counts,entitlement:"200.00",policyFee:"50.00",finalFee:final.toFixed(2),valueReleased:(entitlement-final).toFixed(2),retainedConsumedAmount:"0.00",previousFee:body.mode==="REVISE"?state.cases[0]?.finalAmount:null,reviewToken:"reviewed-"+btoa(JSON.stringify(body)),expiresAt:new Date(Date.now()+300000).toISOString()});
  }
  if(path.endsWith("/exception-preview")||path.endsWith("/cancellation-preview"))return response({proposedCharge:"50.00",confirmedB2bEntitlement:"200.00",currencyCode:scenario==="fx"?"EUR":"USD",automaticallyFree:false,bookingVersion:state.booking.version,counts:{adultCount:state.booking.adultCount,childCount:0,infantCount:0},extraServiceCancellations:{}});
  if(method==="POST"&&path.endsWith("/cancellation-revisions")){
    if(state.hold){state.postStarted=true;await new Promise<void>(resolve=>state.pendingResolvers.push(resolve));}
    state.saved=true;state.booking.version++;const before={cancellation:{...state.cases[0]}};state.cases[0]!.finalAmount=body.fee.value;
    state.cases[0]!.decisionReason=body.reason;const data={id:body.requestId,caseId:body.caseId,action:"FEE_EDIT",before,after:{cancellation:{...state.cases[0]}},reason:body.reason,actor:{name:"Admin"},createdAt:new Date().toISOString()};state.revisions.push(data);return response(data);
  }
  if(method==="POST"&&path.endsWith("/cancellation-withdraw")){
    const item=state.cases.find(row=>row.status==="PENDING");
    if(body.caseId!==item?.id||body.expectedVersion!==state.booking.version)return response({message:"This cancellation request changed. Reload and review the current request before withdrawing it."},409);
    item.status="REJECTED";return response(item);
  }
  if(method==="GET"&&path.endsWith("/submitted/booking-1"))return response(state.booking);
  if(method==="GET"&&path.endsWith("/exception-history"))return response(state.cases);
  if(method==="GET"&&path.endsWith("/cancellation-revisions"))return response(state.revisions);
  return response([]);
};
const bootstrap={locale:"en",defaultLocale:"en",direction:"LTR" as const,languages:[{code:"en",name:"English",nativeName:"English",direction:"LTR" as const,isDefault:true}],messages:{},templates:[]};
function Fixture(){
  const [open,setOpen]=useState(true),[interaction,setInteraction]=useState({busy:false,dirty:false});
  const panel=<BookingCancellationPanel base={`/api/${partnerMode?"partner":"platform"}/bookings`} bookingId="booking-1" mode={partnerMode?"partner":"platform"} onInteractionChange={setInteraction}/>;
  if(scenario!=="busy-close")return panel;
  return <DialogRoot open={open} onOpenChange={value=>{if(!interaction.busy)setOpen(value);}}><DialogContent showClose={!interaction.busy} onEscapeKeyDown={event=>{if(interaction.busy)event.preventDefault();}}><DialogHeader><DialogTitle>Cancellation</DialogTitle><DialogDescription>Review cancellation fees.</DialogDescription></DialogHeader><DialogBody>{panel}</DialogBody><DialogFooter><button disabled={interaction.busy} onClick={()=>setOpen(false)}>Close</button></DialogFooter></DialogContent></DialogRoot>;
}
createRoot(document.getElementById("root")!).render(<LocalizationProvider initialLocale="en" initialDirection="LTR" initialBootstrap={bootstrap}><AccessProvider initialAccess={access}><ToastProvider><ConfirmationProvider><Fixture/></ConfirmationProvider></ToastProvider></AccessProvider></LocalizationProvider>);
