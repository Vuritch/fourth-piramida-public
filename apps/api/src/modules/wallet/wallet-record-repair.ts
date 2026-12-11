import { cents, event, fail, json, reason, walletTransaction } from "./wallet-core.js";

/** Repairs verified legacy metadata/projections, never immutable postings or cash. */
export async function repairWalletRecord(kind: string, recordId: string, partnerId: string, actorId: string, note: string) {
  reason(note);
  return walletTransaction(partnerId, async tx => {
    const actor=await tx.user.findFirst({where:{id:actorId,role:"PLATFORM_ADMIN",suspendedAt:null}});
    if(!actor)fail("FORBIDDEN","An active Platform Admin must own this repair.",403);
    if(kind==="TOP_UP_OPERATION_MISMATCH") {
      const t=await tx.walletTopUpRequest.findFirst({where:{id:recordId,partnerCompanyId:partnerId,status:"APPROVED"}});
      const op=t?.decisionOperationId?await tx.financialOperation.findUnique({where:{id:t.decisionOperationId},include:{postings:true}}):null;
      if(!t||!op||op.partnerCompanyId!==partnerId||op.action!=="TOP_UP_APPROVED"||op.sourceId!==partnerId||!t.creditedUsd)fail("REPAIR_REQUIRES_REVIEW","This operation is not the known legacy top-up link defect.");
      const credited=op.postings.filter(p=>p.account==="WALLET"&&p.currencyCode==="USD").reduce((sum,p)=>sum+cents(p.signedAmount),0n);
      if(credited!==cents(t.creditedUsd)||await tx.walletTopUpRequest.count({where:{decisionOperationId:op.id}})!==1)fail("REPAIR_REQUIRES_REVIEW","The top-up amount or operation ownership needs financial investigation.");
      const old=await tx.walletEvent.findFirst({where:{partnerCompanyId:partnerId,sourceId:recordId,action:"TOP_UP_OPERATION_LINK_CORRECTED",details:{path:["operationId"],equals:op.id}}});
      if(old)return {changed:false,eventId:old.id};
      const correction=await event(tx,partnerId,"WALLET_TOP_UP",recordId,"TOP_UP_OPERATION_LINK_CORRECTED",actorId,note,{operationId:op.id,originalSourceId:op.sourceId,correctedSourceId:t.id,creditedUsd:t.creditedUsd.toFixed(2)});
      return {changed:true,eventId:correction.id};
    }
    if(kind==="BOOKING_SETTLEMENT_MISMATCH") {
      const f=await tx.bookingWalletFunding.findFirst({where:{bookingId:recordId,partnerCompanyId:partnerId},include:{booking:{select:{financialPostedAt:true}}}});
      if(!f)fail("NOT_FOUND","Booking funding not found.",404);
      if(f.capturedUsd.isZero()&&f.refundedUsd.isZero()&&f.appliedUsd.isZero()&&f.appliedSettlementAmount.isZero())return {changed:false};
      const [postings,ledger,holds]=await Promise.all([tx.financialPosting.count({where:{bookingId:recordId}}),tx.ledgerEntry.count({where:{bookingId:recordId}}),tx.walletReservation.count({where:{partnerCompanyId:partnerId,sourceId:recordId,status:"ACTIVE"}})]);
      if(f.source!=="WALLET"||f.booking.financialPostedAt||postings||ledger||holds)fail("REPAIR_REQUIRES_REVIEW","Existing financial evidence or reservations require a separately reviewed compensation.");
      const before=json({capturedUsd:f.capturedUsd,refundedUsd:f.refundedUsd,appliedUsd:f.appliedUsd,appliedSettlementAmount:f.appliedSettlementAmount});
      await tx.bookingWalletFunding.update({where:{bookingId:recordId},data:{capturedUsd:"0.00",refundedUsd:"0.00",appliedUsd:"0.00",appliedSettlementAmount:"0.00",version:{increment:1}}});
      await tx.bookingFinancialReview.upsert({where:{bookingId:recordId},create:{bookingId:recordId,reasonCodes:["WALLET_FUNDING_EVIDENCE_REQUIRED"],note},update:{status:"PENDING",reasonCodes:{push:"WALLET_FUNDING_EVIDENCE_REQUIRED"},note,resolvedAt:null,resolvedByUserId:null}});
      const correction=await event(tx,partnerId,"BOOKING",recordId,"UNSUPPORTED_FUNDING_PROJECTION_CORRECTED",actorId,note,{before,after:{capturedUsd:"0.00",refundedUsd:"0.00",appliedUsd:"0.00",appliedSettlementAmount:"0.00"},financialReviewRequired:true});
      return {changed:true,eventId:correction.id};
    }
    return fail("REPAIR_REQUIRES_REVIEW","This finding needs an identified financial correction, not a metadata repair.");
  });
}
