import { AsyncLocalStorage } from "node:async_hooks";
import type { AccessContext } from "@fourth-piramida/access";

export const requestAccess = new AsyncLocalStorage<AccessContext>();
export function bookingVisibility(access = requestAccess.getStore()): Record<string, unknown> {
  if (!access || access.owner) return {};
  return { ...(access.partnerCompanyId ? { partnerCompanyId: access.partnerCompanyId } : {}),
    ...(access.bookingScope === "ASSIGNED" ? { staffAssignments: { some: { userId: access.userId } } } : {}) };
}
const bookingChildren = new Set(["BookingStatusCorrection", "BookingRestorationRequest", "BookingCancellationRevision", "BookingDocument", "BookingAmendment", "BookingCommercialRevision", "BookingCommercialSnapshot", "BookingLifecycleEvent", "BookingRequirementWaiver", "BookingReadinessWork", "BookingOperationalNotification", "BookingCustomerCollection", "BookingCollectionConfirmationRequest", "BookingFinancialReview", "BookingExceptionCase", "BookingPickupAssignmentEvent", "BookingAdminCorrectionEvent", "BookingWalletFunding", "BookingStaffAssignment"]);
/** Defense in depth: relation predicates remain attached before paging/counting and inside transactions. */
export function scopeQuery(model: string | undefined, operation: string, input: unknown): unknown {
  const access = requestAccess.getStore();
  if (!access || access.owner || !model || !/^(find|count|aggregate|groupBy|update|delete)/.test(operation)) return input;
  const args = (input ?? {}) as Record<string, unknown>;
  let predicate: Record<string, unknown> | undefined;
  const visibility = bookingVisibility(access);
  if (model === "Booking") predicate = visibility;
  else if (model === "ChatConversation" && access.partnerCompanyId) predicate = { partnerCompanyId: access.partnerCompanyId };
  else if (model === "ChatMessage" && access.partnerCompanyId) predicate = { conversation: { partnerCompanyId: access.partnerCompanyId } };
  else if (model === "ChatAttachment" && access.partnerCompanyId) predicate = { message: { conversation: { partnerCompanyId: access.partnerCompanyId } } };
  else if (model === "ChatReaction" && access.partnerCompanyId) predicate = { message: { conversation: { partnerCompanyId: access.partnerCompanyId } } };
  else if (model === "ChatReadState" && access.partnerCompanyId) predicate = { conversation: { partnerCompanyId: access.partnerCompanyId } };
  else if (model === "BookingRestorationRequestEvent") predicate = { request: { booking: visibility } };
  else if (bookingChildren.has(model)) predicate = { booking: visibility };
  else if (model === "BusinessMessage") {
    if (access.bookingScope === "ASSIGNED") predicate = { OR: [{ booking: visibility }, { dispute: { booking: visibility } }] };
  } else if (model === "DisputeEvent" || model === "DisputeAttachment") {
    if (access.bookingScope === "ASSIGNED") predicate = { dispute: { booking: visibility } };
  } else if (model === "Dispute" || model === "FinanceReceipt" || model === "LedgerEntry" || model === "PartnerMoneyTransfer") {
    predicate = { ...(access.partnerCompanyId ? { partnerCompanyId: access.partnerCompanyId } : {}), ...(access.bookingScope === "ASSIGNED" ? { booking: visibility } : {}) };
  } else if (model === "Notification") {
    predicate = { recipientUserId: access.userId, requiredPermission: { in: [...access.permissions] },
      ...(access.bookingScope === "ASSIGNED" ? { booking: visibility } : {}) };
  }
  if (!predicate || !Object.keys(predicate).length) return input;
  const where = (args["where"] ?? {}) as Record<string, unknown>;
  return { ...args, where: { ...where, AND: [...(Array.isArray(where["AND"]) ? where["AND"] : where["AND"] ? [where["AND"]] : []), predicate] } };
}
