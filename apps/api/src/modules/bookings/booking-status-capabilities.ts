import { requestAccess } from "../../access-context.js";
export function bookingStatusCapabilities(booking: { approvalStatus: string; exceptionStatus: string; completionStatus: string; cancelledEntitlementAmount: unknown;
  serviceStartsAt: Date | null; serviceEndsAt: Date | null; hasCancelledGuests?: boolean; restorationRequests?: { id: string; status: string; expiresAt: Date; reason?: string | null; createdAt?: Date }[] }, scope: string | null, now=new Date()) {
 const access=requestAccess.getStore(), owner=scope===null&&access?.owner===true&&access.applicationRole==="PLATFORM_ADMIN";
 const pending=booking.restorationRequests?.find(row=>row.status==="PENDING"&&row.expiresAt>now)??null;
 const confirmed=booking.approvalStatus==="CONFIRMED"&&Boolean(booking.serviceStartsAt&&booking.serviceEndsAt);
 return {canCorrectStatus:owner&&confirmed,allowedStatusTargets:owner&&confirmed?(now>=booking.serviceEndsAt!?["COMPLETED","CANCELLED"]:["CONFIRMED","CANCELLED"]):[],
  canRequestRestoration:Boolean(scope&&confirmed&&booking.serviceStartsAt!>now&&!pending&&(["CANCELLED","NO_SHOW"].includes(booking.exceptionStatus)||booking.hasCancelledGuests===true||Number(booking.cancelledEntitlementAmount)>0)),
  restorationRequestClosesAt:booking.serviceStartsAt,pendingRestorationRequest:pending,hasPendingRestoration:Boolean(pending)};
}
