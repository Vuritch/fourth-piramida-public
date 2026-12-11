import type { WalletTx } from "../wallet/wallet-core.js";
import { notifyBookingEvent } from "./booking-notifications.js";
/** Caller already holds the booking/partner finance lock. */
export async function expireRestorationRequestsInTransaction(tx:WalletTx,bookingId:string,at:Date){
 const rows=await tx.bookingRestorationRequest.findMany({where:{bookingId,status:"PENDING",expiresAt:{lte:at}}});
 for(const row of rows){
  const changed=await tx.bookingRestorationRequest.updateMany({where:{id:row.id,status:"PENDING",version:row.version},data:{status:"EXPIRED",decidedAt:at,decisionReason:"Restoration request expired when the tour time slot started.",version:{increment:1}}});
  if(!changed.count)continue;
  const event=await tx.bookingRestorationRequestEvent.create({data:{bookingId,restorationRequestId:row.id,status:"EXPIRED",reason:"Restoration request expired when the tour time slot started."}});
  const booking=await tx.booking.findUniqueOrThrow({where:{id:bookingId}});
  await notifyBookingEvent(tx,booking,event.id,"Booking restoration expired","BOTH","The restoration request expired when the tour time slot started. Admin may initiate a separate correction.",false,"BOOKING",{platform:`/approvals?tab=RESTORATIONS&bookingId=${bookingId}&restorationRequestId=${row.id}`,partner:`/partner/bookings?restorationBookingId=${bookingId}`});
 }
}
