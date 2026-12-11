import { Router } from "express";
import { hasPermission, type AccessContext } from "@fourth-piramida/access";
import { requireRole } from "../../authorization.js";
import { database } from "../../database.js";
import { countApprovalQueue } from "../bookings/booking-lifecycle.service.js";
import { NotificationService } from "../notifications/notification.service.js";
import { walletInstalled } from "../wallet/wallet-core.js";

const notifications = new NotificationService();

export function navigationSummaryRoutes(mode: "platform" | "partner") {
  const router = Router();
  router.get("/", requireRole(mode === "platform" ? "PLATFORM_ADMIN" : "PARTNER_ADMIN"), async (_request, response, next) => {
    try {
      const access = response.locals["accessContext"] as AccessContext | undefined;
      if (!access || (access.workspace === "PLATFORM") !== (mode === "platform")) {
        response.status(403).json({ error: "FORBIDDEN", message: "You do not have access to this resource." });
        return;
      }
      const partner = access.partnerCompanyId;
      const permittedDisputes = hasPermission(access, "disputes.view") && (mode === "platform" || Boolean(partner &&
        await database.partnerCompany.findFirst({ where: { id: partner, status: "ACTIVE" }, select: { id: true } })));
      const permittedWallet = mode === "platform" && access.bookingScope === "ALL" && hasPermission(access, "wallet.view") && await walletInstalled();
      const [unread, approvals, disputes, topUps, payouts] = await Promise.all([
        notifications.unreadCount(access.userId),
        mode === "platform" && hasPermission(access, "bookings.view") ? countApprovalQueue(access.owner) : 0,
        permittedDisputes ? database.dispute.count({ where: {
          ...(mode === "partner" && partner ? { partnerCompanyId: partner } : {}),
          status: { in: ["OPEN", "UNDER_REVIEW", "WAITING_FOR_PARTNER"] },
        } }) : 0,
        permittedWallet ? database.walletTopUpRequest.count({ where: { status: "PENDING_REVIEW" } }) : 0,
        permittedWallet ? database.walletPayoutRequest.count({ where: { status: {
          in: ["PENDING_REVIEW", "APPROVED", "AWAITING_PARTNER_CONFIRMATION", "PROCESSING", "RECONCILIATION_REQUIRED"],
        } } }) : 0,
      ]);
      response.setHeader("cache-control", "private, no-store");
      response.json({ data: { notifications: unread, approvals, disputes, topUps, payouts } });
    } catch (error) { next(error); }
  });
  return router;
}
