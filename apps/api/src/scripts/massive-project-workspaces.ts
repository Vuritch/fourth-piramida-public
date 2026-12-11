import fs from "node:fs";
import path from "node:path";
import { randomUUID, createHash } from "node:crypto";
import { database as db } from "../database.js";
import { withShowcaseFinanceFixture } from "./showcase-finance-fixture.js";
import { PartnerStatementService } from "../modules/finance/partner-statement.service.js";
import { DisputeService } from "../modules/finance/dispute.service.js";
import { createDisputeAttachmentStorage } from "../modules/bookings/booking-document-storage.js";
import { demoPdf } from "./partner-workspace-seed.js";
import { normalizePermissions, permissionCatalog } from "@fourth-piramida/access";

const hash = (v: unknown) => createHash("sha256").update(JSON.stringify(v)).digest("hex");
const days = (d: Date, count: number) => new Date(d.getTime() + count * 86400000);
export async function seedMassiveWorkspaces(dir: string) {
  const admin = await db.user.findUniqueOrThrow({ where: { email: "test@gmail.com" } });
  const users = await db.user.findMany({ where: { role: "PARTNER_ADMIN" }, orderBy: { email: "asc" } });
  const partners = await db.partnerCompany.findMany({ orderBy: { legalName: "asc" } });
  const products = await db.product.findMany({ orderBy: { code: "asc" } });
  const now = new Date();
  const states = ["PENDING", "ACCEPTED", "EXPIRED", "REVOKED"];
  if (!await db.administrativeAuditEvent.findFirst({ where: { action: "MASSIVE_CONTENT_COMPLETED" } })) {
    await withShowcaseFinanceFixture(async tx => {
      for (let i = 0; i < 18; i++) {
        const group = await tx.partnerGroup.create({ data: { name: `${["European", "Gulf", "Egyptian", "Premium", "High Volume", "Seasonal"][i % 6]} Demo Group ${i + 1}`, description: "Fictional partner grouping and catalogue-access demonstration.", isArchived: i % 7 === 6 } });
        await tx.partnerGroupMembership.createMany({ data: partners.filter((_, j) => j % 6 === i % 6).map(p => ({ groupId: group.id, partnerCompanyId: p.id })) });
        const p = products[i + 60]!;
        const schedule = await tx.productAccessSchedule.create({ data: { productId: p.id, effect: i % 3 ? "ALLOW" : "DENY", scheduleType: "EVERY_DAY", startDate: new Date("2026-11-10"), endDate: new Date("2027-01-31") } });
        await tx.productAccessRule.create({ data: { productId: p.id, effect: schedule.effect, target: "GROUP", groupId: group.id, scheduleId: schedule.id, startDate: schedule.startDate, endDate: schedule.endDate } });
      }
      for (let i = 0; i < 40; i++) {
        const product = products[i + 60]!;
        await tx.promotion.create({ data: { code: `DEMO${String(i + 1).padStart(3, "0")}`, name: `${["Early booking", "Family holiday", "Winter explorer", "Partner loyalty", "Group travel"][i % 5]} demonstration ${i + 1}`, discountKind: i % 2 ? "FIXED" : "PERCENTAGE", discountValue: i % 2 ? "15.00" : "10.00", isEnabled: i % 4 !== 0, validFrom: i % 4 === 1 ? new Date("2026-02-01") : i % 4 === 2 ? days(now, 7) : days(now, -30), validTo: i % 4 === 1 ? days(now, -1) : days(now, 60), usageLimit: 500, partnerUsageLimit: 40, minPassengerCount: i % 3 === 0 ? 4 : null, earlyBookingMinDays: i % 5 === 0 ? 7 : null, createdByUserId: admin.id, products: { create: { productId: product.id } } } });
      }
      const permissionSets = [["bookings.view", "bookings.edit", "tours.view"], ["finance.view", "finance.export", "wallet.view"], ["bookings.view", "bookings.approve", "pickups.edit"], ["tours.view", "tours.edit", "tours.pricing"]];
      for (let i = 0; i < 20; i++) {
        const partner = i < 8 ? null : users[(i - 8) % users.length]!.partnerCompanyId;
        const workspace = partner ? "PARTNER" : "PLATFORM", bookingScope = i % 4 === 2 ? "ASSIGNED" : "ALL";
        const keys = permissionSets[i % 4]!.filter(key => permissionCatalog.some(p => p.key === key && p.workspaces.includes(workspace)));
        const role = await tx.accessRole.create({ data: { workspace, partnerCompanyId: partner, name: `Demo ${["Operations", "Finance", "Assigned bookings", "Catalogue"][i % 4]} ${i + 1}`, description: "Fictional role; no extra user login is provisioned by this role fixture.", permissions: normalizePermissions(keys, workspace, bookingScope), bookingScope, archivedAt: i % 9 === 8 ? now : null } });
        for (let j = 0; j < 4; j++) await tx.staffInvitation.create({ data: { email: `demo.staff.${i}.${j}@example.test`, name: `Fictional Team Member ${i + 1}-${j + 1}`, workspace: role.workspace, partnerCompanyId: partner, accessRoleId: role.id, tokenHash: hash(randomUUID()), status: states[j]!, expiresAt: days(now, j === 2 ? -3 : 14), createdByUserId: admin.id, ...(j === 1 ? { acceptedAt: days(now, -1) } : {}) } });
      }
      await tx.bookingTag.createMany({ data: Array.from({ length: 24 }, (_, i) => ({ label: `${["VIP", "Family", "Group", "Airport", "Accessibility", "Urgent", "German", "Arabic"][i % 8]} Demo ${i + 1}`, isActive: i % 7 !== 6 })) });
      for (let i = 0; i < 45; i++) {
        const p = products[i + 80]!;
        await tx.productDateOverride.create({ data: { productId: p.id, serviceDate: days(new Date("2026-11-10"), i % 30), state: i % 3 === 0 ? "BLOCKED" : i % 3 === 1 ? "ON_REQUEST" : "OPEN", capacityLimit: i % 3 === 2 ? 4 : null, reason: "Fictional date override for availability controls." } });
        if (i % 5 === 0) await tx.productAvailabilityPolicy.update({ where: { productId: p.id }, data: { onRequestDefault: true } });
        if (i % 7 === 0) await tx.productAvailabilityPolicy.update({ where: { productId: p.id }, data: { isSuspended: true } });
      }
      for (const [pi, user] of users.entries()) {
        const conversation = await tx.chatConversation.create({ data: { partnerCompanyId: user.partnerCompanyId!, sequence: 2200, updatedAt: now } });
        const messages = Array.from({ length: 2200 }, (_, i) => ({ id: randomUUID(), conversationId: conversation.id, sequence: i + 1, senderId: i % 2 ? admin.id : user.id, senderSide: i % 2 ? "PLATFORM" : "PARTNER", requestId: randomUUID(), requestHash: hash([pi, i]), body: `${["Pickup coordination", "Guest room details", "Monthly account reconciliation", "Tour availability", "Document review", "Cancellation and guest restoration", "Wallet deposit verification", "Statement clarification"][i % 8]} — fictional conversation ${pi + 1}, message ${i + 1}. ${i % 3 ? "Please review the linked demonstration records before the tour." : "تمت مراجعة تفاصيل الحجز التجريبي، يرجى تأكيد الاستلام."}`, createdAt: new Date(Date.UTC(2026, 1 + i % 10, 1 + i % 27, 8 + i % 10, i % 60)) }));
        await tx.chatMessage.createMany({ data: messages });
        await tx.chatReadState.createMany({ data: [{ conversationId: conversation.id, userId: admin.id, sequence: 2150, side: "PLATFORM" }, { conversationId: conversation.id, userId: user.id, sequence: 2100, side: "PARTNER" }] });
      }
      for (const partner of partners.filter(p => p.status === "ACTIVE" && !users.some(u => u.partnerCompanyId === p.id))) {
        const conversation = await tx.chatConversation.create({ data: { partnerCompanyId: partner.id, sequence: 120, updatedAt: now } });
        await tx.chatMessage.createMany({ data: Array.from({ length: 120 }, (_, i) => ({ conversationId: conversation.id, sequence: i + 1, senderId: admin.id, senderSide: "PLATFORM", requestId: randomUUID(), requestHash: hash([partner.id, i]), body: `Fictional operations message ${i + 1}: catalogue access, upcoming tours and monthly settlement information for ${partner.displayName}.`, createdAt: days(now, -(120 - i)) })) });
      }
      const actorUsers = [admin, ...users];
      for (const user of actorUsers) {
        const bookings = await tx.booking.findMany({ where: { ...(user.partnerCompanyId ? { partnerCompanyId: user.partnerCompanyId } : {}), officialReference: { not: null } }, select: { id: true, officialReference: true, partnerCompanyId: true }, take: 2500, orderBy: { createdAt: "desc" } });
        await tx.notification.createMany({ data: bookings.map((b, i) => ({ id: randomUUID(), recipientUserId: user.id, category: ["BOOKING", "FINANCE", "DOCUMENT", "WALLET"][i % 4]!, priority: i % 10 ? "NORMAL" : "HIGH", requiredPermission: "OWNER", bookingId: b.id, title: `${["Booking ready for review", "Monthly finance activity", "Guest documents updated", "Wallet transaction recorded"][i % 4]} · ${b.officialReference}`, body: "Fictional demonstration notification. Open the related booking to inspect its workflow and financial history.", deepLink: `${user.partnerCompanyId ? "/partner/bookings" : "/bookings"}?bookingId=${b.id}`, sourceEntityType: "BOOKING", sourceEntityId: b.id, createdAt: days(now, -(i % 280)), readAt: i % 3 === 0 ? now : null, archivedAt: i % 17 === 0 ? now : null })), skipDuplicates: true });
      }
      const events = await tx.bookingLifecycleEvent.findMany({ take: 7000, orderBy: { createdAt: "desc" } });
      await tx.administrativeAuditEvent.createMany({ data: events.map(e => ({ actorId: e.actorId, category: "BOOKINGS", entityType: "BOOKING", entityId: e.bookingId, action: `DEMO_IMPORTED_${e.toStatus}`, detail: JSON.stringify({ fictional: true, reason: e.reason, from: e.fromStatus, to: e.toStatus }), createdAt: e.createdAt })) });
    });
    await db.administrativeAuditEvent.create({ data: { actorId: admin.id, category: "SEED", entityType: "LOCAL_DEMO_DATASET", entityId: randomUUID(), action: "MASSIVE_CONTENT_COMPLETED", detail: "Catalogue controls, group access, promotions, role/invitation scenarios, chat, notifications and imported booking audit events." } });
  }
  const statementProgress = path.join(dir, "statements-progress.json");
  const done: Record<string, boolean> = fs.existsSync(statementProgress) ? JSON.parse(fs.readFileSync(statementProgress, "utf8")) : {};
  const statements = new PartnerStatementService();
  const active = partners.filter(p => p.status === "ACTIVE");
  for (const partner of active) {
    const user = users.find(u => u.partnerCompanyId === partner.id);
    for (let mi = 0; mi < 10; mi++) {
      const month = `2026-${String(mi + 2).padStart(2, "0")}`;
      // Statements retain their existing completed-UTC-period contract; Finance filters use Cairo.
      const period = { from: new Date(Date.UTC(2026, mi + 1, 1)), to: mi === 9 ? new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())) : new Date(Date.UTC(2026, mi + 2, 1)) };
      for (const currency of user ? ["USD", "EUR", "GBP", "EGP", "PLN"] : ["USD"]) {
        const key = `${partner.id}:${month}:${currency}`;
        if (done[key]) continue;
        let statement = await db.partnerStatement.findFirst({ where: { partnerCompanyId: partner.id, currencyCode: currency, periodStart: period.from!, status: { not: "VOIDED" } } });
        if (!statement) statement = await statements.prepare({ partnerCompanyId: partner.id, currencyCode: currency, periodStart: period.from!, periodEnd: period.to!, actorId: admin.id }) as any;
        if (mi < 9 && statement!.status === "PREPARED") {
          await statements.transition(statement!.id, null, "ISSUE", admin.id, null);
          if (user && mi % 4 === 0) await statements.transition(statement!.id, partner.id, "ACCEPT", user.id, null);
          else if (user && mi % 4 === 2) {
            await statements.transition(statement!.id, partner.id, "DISPUTE", user.id, "Fictional statement query about guest-collection allocation.");
            if (mi === 6) await statements.transition(statement!.id, null, "RESOLVE", admin.id, "Fictional statement query resolved after checking the booking evidence.");
          }
        }
        done[key] = true; fs.writeFileSync(statementProgress, JSON.stringify(done));
      }
    }
    console.log(JSON.stringify({ event: "massive_statements_partner", partner: partner.displayName }));
  }
  const disputeProgress = path.join(dir, "disputes-progress.json");
  const disputeDone: Record<string, boolean> = fs.existsSync(disputeProgress) ? JSON.parse(fs.readFileSync(disputeProgress, "utf8")) : {};
  const disputes = new DisputeService(createDisputeAttachmentStorage());
  for (const user of users) {
    const targets = await db.booking.findMany({ where: { partnerCompanyId: user.partnerCompanyId!, partnerReference: { startsWith: "DEMO-" }, completionStatus: "COMPLETED" }, orderBy: { serviceDate: "desc" }, take: 80 });
    for (const [i, target] of targets.entries()) {
      if (disputeDone[target.id]) continue;
      const subject = `${["Collection allocation", "Cancellation fee explanation", "Guest count clarification", "Optional extra charge", "Monthly reconciliation"][i % 5]} · Demo ${i + 1}`;
      const dispute = await db.dispute.findFirst({ where: { targetId: target.id, subject } }) ?? await disputes.open({ targetType: "BOOKING", targetId: target.id, subject, reason: "FICTIONAL DEMONSTRATION: please review the booking's frozen commercial terms and explain the financial allocation.", actorId: user.id, scopePartnerCompanyId: user.partnerCompanyId! });
      if (i % 8 === 0 && dispute.status === "OPEN" && !await db.disputeAttachment.count({ where: { disputeId: dispute.id } })) await disputes.uploadAttachment({ disputeId: dispute.id, scopePartnerCompanyId: user.partnerCompanyId!, visibility: "SHARED", fileName: `fictional-case-${i + 1}.pdf`, declaredMimeType: "application/pdf", bytes: demoPdf(`FICTIONAL CASE EVIDENCE ${target.officialReference}`), actorId: user.id });
      if (dispute.status === "OPEN") {
        if (i % 5 === 1) await disputes.transition(dispute.id, null, "REVIEW", admin.id, "Fictional case assigned for financial and operational review.");
        if (i % 5 === 2) await disputes.transition(dispute.id, null, "REQUEST_PARTNER", admin.id, "Please provide the fictional receipt or booking details for this case.");
        if (i % 5 === 3) await disputes.transition(dispute.id, null, "RESOLVE", admin.id, "Fictional case resolved: the original price and collection records reconcile.");
        if (i % 5 === 4) await disputes.transition(dispute.id, null, "REJECT", admin.id, "Fictional case rejected after checking the agreed commercial snapshot.");
      }
      await db.businessMessage.create({ data: { disputeId: dispute.id, visibility: "SHARED", body: "Fictional discussion: the guest details and original collection evidence are available for review.", createdByUserId: user.id } });
      disputeDone[target.id] = true; fs.writeFileSync(disputeProgress, JSON.stringify(disputeDone));
    }
  }
  return { statements: await db.partnerStatement.count(), disputes: await db.dispute.count(), chatMessages: await db.chatMessage.count(), notifications: await db.notification.count(), auditEvents: await db.administrativeAuditEvent.count(), groups: await db.partnerGroup.count(), promotions: await db.promotion.count(), roles: await db.accessRole.count() };
}
