import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { database as db } from "../database.js";
import { BookingAmendmentService } from "../modules/bookings/booking-amendment.service.js";
import { BookingExceptionService } from "../modules/bookings/booking-exception-workflow.service.js";
import { CollectionConfirmationService } from "../modules/finance/collection-confirmation.service.js";
import { FinanceReceiptService } from "../modules/finance/finance-receipt.service.js";
import { createFinanceReceiptStorage } from "../modules/bookings/booking-document-storage.js";
import { demoPdf } from "./partner-workspace-seed.js";

export async function seedAdvancedBookingCases(dir: string) {
  const admin=await db.user.findUniqueOrThrow({where:{email:"test@gmail.com"}}), users=await db.user.findMany({where:{role:"PARTNER_ADMIN"}});
  const file=path.join(dir,"advanced-booking-progress.json"),done:Record<string,boolean>=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,"utf8")):{};
  const save=(key:string)=>{done[key]=true;fs.writeFileSync(file,JSON.stringify(done));};
  const amendments=new BookingAmendmentService(),exceptions=new BookingExceptionService(),collections=new CollectionConfirmationService(),receipts=new FinanceReceiptService(createFinanceReceiptStorage());
  for(const user of users){
    for(let i=0;i<6;i++){
      const key=`amendment:${user.id}:${i}`;if(done[key])continue;
      const b=await db.booking.findFirstOrThrow({where:{partnerCompanyId:user.partnerCompanyId!,officialReference:{startsWith:"UP-"},approvalStatus:"CONFIRMED",exceptionStatus:"NONE",childCount:0,infantCount:0,pickupHotelName:{not:null},roomNumber:{not:null},serviceStartsAt:{gt:new Date(Date.now()+5*86400000)},product:{guideLanguageMode:"NONE",availabilityPolicy:{serviceMode:"SCHEDULED"}},amendments:{none:{}},exceptionCases:{none:{}}},orderBy:{serviceStartsAt:"asc"}});
      let request=await amendments.request(b.id,user.partnerCompanyId!,b.version,{adultCount:b.adultCount+1},user.id,"Fictional passenger increase to inspect pricing, capacity and frozen revision history.");
      if(i===4){const current=await db.booking.findUniqueOrThrow({where:{id:b.id}}),fields={adultCount:b.adultCount+2},preview=await amendments.preview(b.id,user.partnerCompanyId!,current.version,fields);request=await amendments.revise(b.id,request.id,user.partnerCompanyId!,current.version,fields,user.id,"Fictional revised guest count before the amendment decision.",preview.previewToken);}
      if(i===1||i===2||i===4){const impact=await amendments.impact(b.id,request.id);await amendments.decide(b.id,request.id,admin.id,i!==2,"Fictional reviewed price-changing amendment decision.",impact.previewToken);}
      if(i===3){const current=await db.booking.findUniqueOrThrow({where:{id:b.id}});await amendments.withdrawRequest(b.id,request.id,user.partnerCompanyId!,current.version,user.id);}
      if(i===5){const current=await db.booking.findUniqueOrThrow({where:{id:b.id}});await exceptions.request(b.id,null,"CANCELLATION",admin.id,"Fictional cancellation supersedes the pending amendment.",undefined,new Date(),undefined,undefined,undefined,undefined,undefined,current.version);}
      save(key);
    }
    for(let i=0;i<12;i++){
      const key=`collection:${user.id}:${i}`;if(done[key])continue;
      const b=await db.booking.findFirstOrThrow({where:{partnerCompanyId:user.partnerCompanyId!,officialReference:{startsWith:"UP-"},approvalStatus:"CONFIRMED",exceptionStatus:"NONE",customerCurrencyCode:"USD",serviceStartsAt:{gt:new Date(Date.now()+3*86400000)},collectionConfirmationRequests:{none:{}},amendments:{none:{}}},orderBy:{serviceStartsAt:"asc"}});
      const receipt=await receipts.uploadCollection({bookingId:b.id,scopePartnerCompanyId:null,collector:"FOURTH_PIRAMIDA",actorId:admin.id,fileName:`fictional-collection-${user.id.slice(-6)}-${i+1}.pdf`,declaredMimeType:"application/pdf",bytes:demoPdf(`FICTIONAL COLLECTION CONFIRMATION ${user.id} ${i+1}`)});
      const pending=await collections.create({bookingId:b.id,requestId:randomUUID(),collector:"FOURTH_PIRAMIDA",kind:"PAYMENT",amount:"20.00",currencyCode:"USD",methodCode:"DEMO_CASH",occurredAt:new Date(),reference:`DEMO-CONFIRM-${user.id.slice(-6)}-${i+1}`,note:"Fictional guest deposit awaiting the Partner's confirmation.",actorId:admin.id,receiptId:receipt.id});
      if(i%3===1)await collections.approve(b.id,pending.request.id,user.partnerCompanyId!,user.id);
      if(i%3===2)await collections.cancel(b.id,pending.request.id,admin.id);
      save(key);
    }
  }
  return {amendments:await db.bookingAmendment.groupBy({by:["status"],_count:true}),commercialRevisions:await db.bookingCommercialRevision.count(),collectionConfirmations:await db.bookingCollectionConfirmationRequest.groupBy({by:["status"],_count:true}),collectionConversions:await db.bookingCustomerCollectionConversion.count()};
}
