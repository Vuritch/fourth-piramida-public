import {useState} from "react";
import {createRoot} from "react-dom/client";
import {BookingStatusCorrectionDialog} from "@/components/booking-status-correction-dialog";
import {ApprovalQueueWorkspace} from "@/components/approval-queue-workspace";
import {BookingRestorationReviewPanel} from "@/components/booking-restoration-review-panel";
import {AccessProvider,Can} from "@/components/access-provider";
import {LocalizationProvider} from "@/components/localization-provider";
import {ToastProvider} from "@/components/ui/toast";
import {bookingDetailsDefaults,uiMessageId} from "@fourth-piramida/localization";
import type {AccessContext} from "@fourth-piramida/access";
const query=new URLSearchParams(location.search),mode=query.has("partner")?"partner":"platform",locale=query.get("locale")??"en",direction=locale==="ar"?"RTL" as const:"LTR" as const;
document.documentElement.lang=locale;document.documentElement.dir=direction.toLowerCase();document.documentElement.classList.toggle("dark",query.has("dark"));
const bootstrap={locale,defaultLocale:"en",direction,languages:[{code:locale,name:locale,nativeName:locale,direction,isDefault:true}],messages:Object.fromEntries(Object.entries(bookingDetailsDefaults(locale)).map(([source,value])=>[uiMessageId(source),value])),templates:[]};
const access:AccessContext={userId:"user-1",owner:mode==="platform"&&!query.has("staff"),applicationRole:mode==="platform"?query.has("staff")?"PLATFORM_STAFF":"PLATFORM_ADMIN":"PARTNER_ADMIN",workspace:mode==="platform"?"PLATFORM":"PARTNER",partnerCompanyId:mode==="partner"?"partner-1":null,role:null,permissions:["bookings.view","bookings.cancel"],bookingScope:"ALL",accessExpiresAt:null,suspended:false,expired:false,mustChangePassword:false,emailVerified:true,mfaRequired:false};
const id="00000000-0000-4000-8000-000000000001",caseId="00000000-0000-4000-8000-000000000002",requestId="00000000-0000-4000-8000-000000000003";
const requests:any[] = query.has("approval")?[{id:requestId,status:"PENDING",version:0,reason:"Partner asks to restore the cancelled guests.",expiresAt:"2099-10-10T06:00:00Z",decisionReason:null,selection:{restorations:[{caseId,travelerKeys:["a1","a2","c1"]}]},events:[]}]:[];
const currentStatus = query.has("completed") ? "COMPLETED" : "CANCELLED";
const candidateTargets = query.has("past") ? ["COMPLETED", "CANCELLED"] : ["CONFIRMED", "CANCELLED"];
const context={bookingId:id,bookingVersion:2,currentStatus,officialReference:"FP-2099-RESTORE",serviceDate:query.has("past")?"2000-10-10":"2099-10-10",serviceStartsAt:query.has("past")?"2000-10-10T06:00:00Z":"2099-10-10T06:00:00Z",serviceEndsAt:query.has("past")?"2000-10-10T08:00:00Z":"2099-10-10T08:00:00Z",canCorrectStatus:access.owner,canRequestRestoration:mode==="partner"&&!query.has("past"),allowedStatusTargets:candidateTargets.filter(s=>s!==currentStatus),currencyCode:"USD",cases:query.has("completed")?[]:[{id:caseId,full:true,remainingEntitlement:"250.00",remainingFee:"50.00",travelers:[{key:"a1",age:"adultCount",name:"Alice"},{key:"a2",age:"adultCount",name:"Bob"},{key:"c1",age:"childCount",name:"Child"}]}],requests,corrections:[] as any[]};
const state={context,requests:[] as any[],failContext:false,failPreview:false,failSave:0,failRefresh:false,failQueue:query.has("failQueue"),malformed:false,hold:"",held:[] as (()=>void)[],writes:0,missingDocs:query.has("documents"),extras:query.has("extras")};Object.assign(window,{correctionState:state});
const json=(data:unknown,status=200)=>new Response(JSON.stringify(status<300?{data}:{message:data}),{status,headers:{"content-type":"application/json"}});
window.fetch=async(input,init={})=>{
 const url=new URL(String(input),location.origin),path=url.pathname,method=init.method??"GET",body=init.body?JSON.parse(String(init.body)):null;state.requests.push({path,method,body,query:Object.fromEntries(url.searchParams)});
 if(state.hold&&path.endsWith(state.hold))await new Promise<void>(resolve=>state.held.push(resolve));
 if(path.includes("localization"))return json(bootstrap);if(path==="/api/access-context")return json(access);
 if(path.endsWith("/status-context"))return state.failContext?json("Context failed",503):json(state.context);
 if(path.endsWith("/status-preview")){
  if(state.failPreview)return json("Preview failed",503);
  const selected=(body.restorations??[]).flatMap((r:any)=>r.travelerKeys),count={adultCount:selected.filter((k:string)=>k.startsWith("a")).length,childCount:selected.includes("c1")?1:0,infantCount:0},amount=count.adultCount*100+count.childCount*50;
  const requiredWaivers=state.missingDocs?["document:passport:booking"]:[],blockers=requiredWaivers.filter(k=>!body.waiverKeys?.includes(k)).map(()=>"Upload or explicitly waive every missing required document before restoring a departed booking.");
  const extraOptions=state.extras?[{id:"lunch",caseId,label:"Lunch",min:{adultCount:0,childCount:0,infantCount:0},max:count,quantities:{adultCount:0,childCount:0,infantCount:0}}]:[];
  if(state.extras&&!body.restorations?.[0]?.extraQuantities?.lunch)blockers.push("Choose the extra-service quantities to restore for the selected guests.");
  const preview={bookingId:id,bookingVersion:state.context.bookingVersion,previewToken:"signed-review-token-valid",fromStatus:state.context.currentStatus,targetStatus:body.targetStatus,currentCounts:{adultCount:0,childCount:0,infantCount:0},restoredCounts:count,afterCounts:count,restoredEntitlement:amount.toFixed(2),reversedCancellationFee:(amount*.2).toFixed(2),resultingTourAmount:amount.toFixed(2),cancellationFee:body.targetStatus==="CANCELLED"?"125.00":"0.00",currencyCode:"USD",blockers,canCommit:!blockers.length,extraOptions,missing:state.missingDocs?[{key:requiredWaivers[0],kind:"DOCUMENT",title:"Passport"}]:[],requiredWaivers,capacity:{required:selected.length,remaining:10},wallet:null,settlementReviewRequired:query.has("past"),balanceAdjustment:(amount*.8).toFixed(2)};
  return json(state.malformed?{}:preview);
 }
 if(path.endsWith("/restoration-requests")&&method==="GET"){
  if(state.failQueue)return json("Restoration queue temporarily unavailable.",503);
  const item=(request:string,bookingId:string,officialReference:string)=>({id:request,bookingId,reason:"Partner requests restoration.",booking:{id:bookingId,officialReference,serviceDate:context.serviceDate,departureLocalTime:"09:00",product:{name:"Luxor Sunset Sail"},partnerCompany:{legalName:"Partner One",displayName:null}}});
  const first=item(requestId,id,"FP-RESTORE-FIRST"),later=item("00000000-0000-4000-8000-000000000004","00000000-0000-4000-8000-000000000005","FP-RESTORE-LATER");
  if(url.searchParams.has("search")||url.searchParams.has("requestId"))return json({items:[later],nextCursor:null,totalCount:1});
  return json({items:[url.searchParams.has("cursor")?later:first],nextCursor:url.searchParams.has("cursor")?null:first.id,totalCount:2});
 }
 if(path.endsWith("/bookings/submitted"))return json({items:[],nextCursor:null,total:0});
 if(path.includes("/bookings/submitted/")&&method==="GET")return json("No booking detail in this queue fixture.",404);
 if(path.endsWith("/lookup"))return json({items:[],nextCursor:null});
 if(method==="POST"){
  state.writes++;if(state.failSave)return json(state.failSave===409?"The booking changed. Reload before correcting it.":"Write failed",state.failSave);
  if(path.endsWith("/restoration-requests")){const created={id:requestId,status:"PENDING",version:0,reason:body.reason,expiresAt:context.serviceStartsAt,decisionReason:null,selection:{restorations:body.restorations},events:[]};state.context.requests.push(created);state.context.canRequestRestoration=false;return json(created);}
  if(path.endsWith("/withdraw")||path.endsWith("/decision")&&body.decision==="REJECT"){const status=path.endsWith("/withdraw")?"WITHDRAWN":"REJECTED";Object.assign(state.context.requests[0]!,{status,decisionReason:body.reason??"Partner withdrew the request."});return json({id:requestId,status});}
  const command=body.command??body;if(command.expectedVersion!==state.context.bookingVersion)return json("The booking changed. Reload before correcting it.",409);
  state.context.bookingVersion++;state.context.currentStatus=command.targetStatus;
  const selected=(command.restorations??[]).flatMap((r:any)=>r.travelerKeys);state.context.cases=state.context.cases.map(c=>({...c,travelers:c.travelers.filter(g=>!selected.includes(g.key))})).filter(c=>c.travelers.length);
  const saved={id:crypto.randomUUID(),operation:command.operation,targetStatus:command.targetStatus,reason:command.reason,before:{status:"CANCELLED"},after:{}};state.context.corrections.push(saved);
  if(body.command)Object.assign(state.context.requests[0]!,{status:"APPROVED",decisionReason:body.reason});return json(state.malformed?{}:saved);
 }
 return json([]);
};
function Fixture(){const[open,setOpen]=useState(query.has("forceOpen"));if(query.get("view")==="queue")return <ApprovalQueueWorkspace/>;if(query.get("view")==="review")return <BookingRestorationReviewPanel bookingId={id} restorationRequestId={query.get("request")??requestId} onChanged={async()=>{}}/>;return <><h1 className="mb-4 text-xl font-bold">Booking status corrections</h1>{mode==="platform"?<Can ownerOnly><button className="rounded-xl border p-3" onClick={()=>setOpen(true)}>Change booking status</button></Can>:<button className="rounded-xl border p-3" onClick={()=>setOpen(true)}>Request guest restoration</button>}{open&&<BookingStatusCorrectionDialog bookingId={id} mode={mode} {...(query.has("approval")?{restorationRequestId:requestId}:{})} onClose={()=>setOpen(false)} onChanged={async()=>{if(state.failRefresh)throw new Error("Refresh failed");}}/>}</>;}
createRoot(document.getElementById("root")!).render(<LocalizationProvider initialLocale={locale} initialDirection={direction} initialBootstrap={bootstrap}><AccessProvider initialAccess={access}><ToastProvider><Fixture/></ToastProvider></AccessProvider></LocalizationProvider>);
