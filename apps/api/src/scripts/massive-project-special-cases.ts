import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { database as db } from "../database.js";
import { BookingExceptionService } from "../modules/bookings/booking-exception-workflow.service.js";
import { BookingStatusCorrectionService } from "../modules/bookings/booking-status-correction.service.js";
import { ChatService, chatAccess } from "../modules/chat/chat.service.js";
import { createChatAttachmentStorage, createFinanceReceiptStorage } from "../modules/bookings/booking-document-storage.js";
import { FinanceReceiptService } from "../modules/finance/finance-receipt.service.js";
import { demoPdf } from "./partner-workspace-seed.js";
import { withShowcaseFinanceFixture } from "./showcase-finance-fixture.js";
import { sealData } from "../sealed-data.js";

export async function seedSpecialCases(dir: string) {
  const admin = await db.user.findUniqueOrThrow({ where: { email: "test@gmail.com" } });
  const users = await db.user.findMany({ where: { role: "PARTNER_ADMIN" }, orderBy: { email: "asc" } });
  const file = path.join(dir, "special-progress.json"), done: Record<string, boolean> = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
  const save = (key: string) => { done[key] = true; fs.writeFileSync(file, JSON.stringify(done)); };
  const exceptions = new BookingExceptionService(), corrections = new BookingStatusCorrectionService();
  const cases: Record<string, unknown>[] = [];
  if (!done["pricing-and-identity"]) {
    const products = await db.product.findMany({ where: { code: { startsWith: "SHOWCASE_" }, status: "PUBLISHED" }, include: { optionGroups: { include: { choices: { include: { basePrices: true } } } } }, orderBy: { code: "asc" }, take: 48 });
    await withShowcaseFinanceFixture(async tx => {
      for (const [index,p] of products.entries()) {
        if (index < 12) {
          await tx.product.update({ where: { id: p.id }, data: { passengerNameMode: "REQUIRED", nationalityMode: "REQUIRED", birthDateMode: "REQUIRED", identityNumberMode: index % 2 ? "OPTIONAL" : "REQUIRED", identityExpiryMode: index % 2 ? "OPTIONAL" : "REQUIRED" } });
          await tx.productDocumentRequirement.create({ data: { productId: p.id, code: "DEMO_PASSENGER_ID", title: "Fictional passenger identity document", scope: "PASSENGER", adultRequirement: "REQUIRED", childRequirement: "REQUIRED", infantRequirement: "NOT_REQUIRED", allowedMimeTypes: ["application/pdf", "image/png", "image/jpeg"], maxSizeBytes: 5 * 1024 * 1024 } });
        }
        for (const user of users) await tx.partnerProductPriceOverride.create({ data: { partnerCompanyId: user.partnerCompanyId!, productId: p.id, chargeUnit: "ADULT", amount: (30 + index * 2).toFixed(2), effectiveFrom: new Date("2026-11-09T00:00:00Z"), createdByUserId: admin.id } });
        if (index < 12) for (const choice of p.optionGroups.flatMap(g=>g.choices).filter(c=>c.extraPricingUnit==="PER_PASSENGER")) {
          const pricingAt = new Date();
          await tx.productOptionBasePrice.updateMany({ where: { choiceId: choice.id, effectiveTo: null }, data: { effectiveTo: pricingAt } });
          await tx.productOptionChoice.update({ where: { id: choice.id }, data: { eligibleAdults: true, eligibleChildren: true, eligibleInfants: true } });
          for (const [unit,amount] of [["ADULT","15.00"],["CHILD","8.00"],["INFANT","0.00"]] as const) await tx.productOptionBasePrice.create({ data: { choiceId: choice.id, unit, amount, effectiveFrom: pricingAt, createdByUserId: admin.id } });
        }
      }
      for (const user of users) for (let i=0;i<6;i++) {
        const status=["APPROVED","REJECTED","CANCELLED","APPROVED","REJECTED","PENDING"][i]! as "APPROVED"|"REJECTED"|"CANCELLED"|"PENDING";
        const current=i===1||i===2||i===3?"EUR":"USD", requested=i===0?"EUR":i===3?"USD":i===4?"PLN":"GBP", at=new Date(Date.UTC(2026,4+i,1,9));
        await tx.partnerCurrencyChangeRequest.create({ data: { partnerCompanyId:user.partnerCompanyId!,currentCurrency:current,requestedCurrency:requested,status,partnerNotes:"Fictional settlement-currency history and review example.",requestedByUserId:user.id,createdAt:at,...(status!=="PENDING"?{reviewedByUserId:admin.id,reviewedAt:at,adminNotes:"Fictional request reviewed in the demonstration timeline."}:{}),...(status==="APPROVED"?{effectiveDate:at,appliedAt:at}:{}) } });
      }
    });
    save("pricing-and-identity");
  }
  for (const user of users) {
    const pid = user.partnerCompanyId!;
    for (let i = 0; i < 6; i++) {
      const key = `restoration:${pid}:${i}`; if (done[key]) continue;
      let booking = await db.booking.findFirstOrThrow({ where: { partnerCompanyId: pid, officialReference: { startsWith: "UP-" }, approvalStatus: "CONFIRMED", exceptionStatus: "NONE", serviceStartsAt: { gt: new Date(Date.now() + 3 * 86400000) }, exceptionCases: { none: {} } }, orderBy: { serviceStartsAt: "asc" } });
      await exceptions.request(booking.id, null, "CANCELLATION", admin.id, "Fictional free cancellation before demonstrating guest restoration.", undefined, new Date(), undefined, undefined, undefined, undefined, undefined, booking.version);
      booking = await db.booking.findUniqueOrThrow({ where: { id: booking.id } });
      const context = await corrections.context(booking.id, pid, user.id);
      const restorations = context.cases.map(c => ({ caseId: c.id, travelerKeys: i === 4 ? c.travelers.slice(0, 1).map(g => g.key) : c.travelers.map(g => g.key) }));
      const input = { operation: "RESTORE_GUESTS" as const, targetStatus: "CONFIRMED" as const, expectedVersion: booking.version, restorations };
      if (i === 4 || i === 5) {
        const preview = await corrections.preview(booking.id, null, admin.id, input);
        if (!preview.canCommit) throw Error(preview.blockers.join(" "));
        await corrections.correct(booking.id, admin.id, { ...input, requestId: randomUUID(), reason: "Fictional owner approved guest restoration after reviewing the frozen terms.", previewToken: preview.previewToken });
      } else {
        const preview = await corrections.preview(booking.id, pid, user.id, input);
        if (!preview.canCommit) throw Error(preview.blockers.join(" "));
        const request = await corrections.request(booking.id, pid, user.id, { ...input, requestId: randomUUID(), reason: "Fictional Partner requests reinstatement of cancelled guests.", previewToken: preview.previewToken });
        if (i === 1) await corrections.decide(booking.id, request.id, admin.id, "REJECT", request.version, "Fictional restoration declined after checking the guest request.");
        if (i === 2) await corrections.withdraw(booking.id, request.id, pid, user.id, request.version);
        if (i === 3) {
          const ownerPreview = await corrections.preview(booking.id, null, admin.id, input);
          await corrections.decide(booking.id, request.id, admin.id, "APPROVE", request.version, "Fictional restoration approved with the reviewed guest selection.", { ...input, requestId: randomUUID(), reason: "Fictional restoration approved with the reviewed guest selection.", previewToken: ownerPreview.previewToken });
        }
      }
      cases.push({ partner: user.email, bookingId: booking.id, reference: booking.officialReference, case: ["RESTORATION_PENDING", "RESTORATION_REJECTED", "RESTORATION_WITHDRAWN", "RESTORATION_APPROVED", "PARTIAL_GUEST_RESTORATION", "OWNER_FULL_RESTORATION"][i] }); save(key);
    }
    const chat = new ChatService(createChatAttachmentStorage()), access = await chatAccess(user.id, true), conversation = await db.chatConversation.findUniqueOrThrow({ where: { partnerCompanyId: pid } });
    if (!done[`chat-files:${pid}`]) {
      for (let i = 0; i < 6; i++) await chat.send(access, conversation.id, randomUUID(), `Fictional evidence attachment ${i + 1}.`, { fileName: `demo-travel-evidence-${i + 1}.pdf`, mimeType: "application/pdf", bytes: demoPdf(`FICTIONAL CHAT EVIDENCE ${user.name} ${i + 1}`) });
      save(`chat-files:${pid}`);
    }
    if (!done[`legacy-proofs:${pid}`]) {
      const receipts = new FinanceReceiptService(createFinanceReceiptStorage());
      for (let i = 0; i < 6; i++) {
        const receipt = await receipts.uploadTransfer({ partnerCompanyId: pid, actorId: user.id, fileName: `imported-demo-proof-${i + 1}.pdf`, declaredMimeType: "application/pdf", bytes: demoPdf(`FICTIONAL IMPORTED PAYMENT PROOF ${user.id} ${i + 1}`) });
        await db.partnerPaymentRequest.create({ data: { partnerCompanyId: pid, requestId: randomUUID(), amount: (80 + i * 10).toFixed(2), currencyCode: "USD", methodCode: "DEMO_CASH", paymentDate: new Date("2026-10-28T10:00:00Z"), reference: `DEMO-IMPORTED-${user.id.slice(-6)}-${i + 1}`, note: "FICTIONAL HISTORICAL IMPORT: legacy proof awaiting Wallet verification. New Finance proof submission remains retired.", receiptId: receipt.id, submittedByUserId: user.id, createdAt: new Date("2026-10-28T10:00:00Z") } });
      }
      save(`legacy-proofs:${pid}`);
    }
  }
  if (!done["email-history"]) {
    const at = new Date(), expired = new Date(at.getTime() - 86400000);
    await db.outboundMail.createMany({ data: Array.from({ length: 2000 }, (_, i) => {
      const created = new Date(Date.UTC(2026, 1 + i % 10, 1 + i % (i % 10 === 9 ? 8 : 27), 10)), sent = i % 4 < 2;
      const payload = { to: `fictional.demo.${i}@example.test`, subject: `FICTIONAL DEMO ${["booking confirmation", "statement notice", "payment review", "document reminder"][i % 4]} ${i + 1}`, body: "Fictional email history imported for the local meeting demonstration. This message was never delivered and must not be sent.", classification: "OPERATIONAL", businessCategory: ["BOOKING", "FINANCE", "FINANCE", "BOOKING"][i % 4], badge: "DEMO" };
      return { envelope: sealData(JSON.stringify(payload), "mail-outbox"), status: sent ? "SENT" : i % 4 === 2 ? "EXPIRED" : "FAILED", classification: "OPERATIONAL", attempts: sent ? 1 : 3, expiresAt: expired, nextAttemptAt: expired, sentAt: sent ? created : null, createdAt: created, lastError: sent ? null : "FictionalDemoHistoryOnly" };
    }) });
    save("email-history");
  }
  if (!done["fx-history"]) {
    await db.liveFxObservation.createMany({ data: Array.from({ length: 1128 }, (_, i) => {
      const currency = ["EUR", "GBP", "EGP", "PLN"][i % 4]!, base = [0.92, 0.78, 50, 4][i % 4]!, at = new Date(Date.UTC(2026, 1, 1 + Math.floor(i / 4), 9));
      return { baseCurrencyCode: "USD", quoteCurrencyCode: currency, unitsPerBase: (base * (1 + (Math.floor(i / 4) % 15 - 7) / 1000)).toFixed(8), provider: "MANUAL_OVERRIDE", source: "FICTIONAL demonstration rate — not a live market quote", rateTimestamp: at, fetchedAt: at, nextUpdateAt: new Date(at.getTime() + 86400000), overrideReason: "Fictional FX history for settings and conversion review.", actorId: admin.id };
    }), skipDuplicates: true });
    save("fx-history");
  }
  if (!done["legacy-no-shows"]) {
    // Existing UI retains historical NO_SHOW support. New non-attendance uses the current cancellation workflow.
    await withShowcaseFinanceFixture(async tx => {
      for (const user of users) {
        const rows = await tx.booking.findMany({ where: { partnerCompanyId: user.partnerCompanyId!, officialReference: { startsWith: "DM-202611" }, exceptionStatus: "NONE", customerCollections: { none: {} } }, include: { commercialSnapshot: true }, take: 6 });
        for (const [index, b] of rows.entries()) {
          const snapshot = b.commercialSnapshot!, caseId = randomUUID(), id = randomUUID(), charge = snapshot.settlementAmount.toFixed(2), starts = new Date("2026-11-09T07:00:00Z"), ends = new Date("2026-11-09T10:00:00Z");
          const value = JSON.parse(JSON.stringify(b)); delete value.commercialSnapshot;
          const reference = `NS-${user.id.slice(-6)}-${index + 1}`;
          Object.assign(value, { id, officialReference: reference, partnerReference: `DEMO-LEGACY-${reference}`, serviceDate: new Date("2026-11-09"), serviceStartsAt: starts, serviceEndsAt: ends, operationalCompletedAt: null, financialPostedAt: ends, exceptionStatus: "NO_SHOW", completionStatus: "NOT_READY", adultCount: 0, childCount: 0, infantCount: 0, passengers: [], cancelledEntitlementAmount: charge, createdAt: new Date("2026-11-08T10:00:00Z"), updatedAt: ends, notes: "Fictional imported legacy no-show; current non-attendance uses cancellation.", documentClosedAt: ends });
          if (value.selectedOptionPassengerQuantities === null) delete value.selectedOptionPassengerQuantities;
          await tx.booking.create({ data: value });
          const detail = JSON.parse(JSON.stringify(snapshot.details));
          detail.serviceTiming = { serviceStartsAt: starts.toISOString(), serviceEndsAt: ends.toISOString(), durationMinutes: 180, timeZone: "Africa/Cairo" }; detail.fixture = "FICTIONAL_IMPORTED_LEGACY_NO_SHOW";
          await tx.bookingCommercialSnapshot.create({ data: { ...JSON.parse(JSON.stringify(snapshot)), bookingId: id, details: detail } });
          await tx.bookingExceptionCase.create({ data: { id: caseId, bookingId: id, kind: "NO_SHOW", status: "APPLIED", requestNote: "Fictional imported legacy no-show record; new non-attendance uses cancellation.", proposedAmount: charge, finalAmount: charge, currencyCode: snapshot.settlementCurrencyCode, policySnapshot: { version: 1, kind: "NO_SHOW", confirmedB2bEntitlement: charge, counts: { adultCount: b.adultCount, childCount: b.childCount, infantCount: b.infantCount }, selectedRule: { kind: "NO_SHOW", minimumHoursBeforeService: 0, chargeKind: "FULL", chargeValue: "0.00" }, importedLegacy: true }, affectedAdultCount: b.adultCount, affectedChildCount: b.childCount, affectedInfantCount: b.infantCount, affectedEntitlementAmount: charge, requestedById: admin.id, requestedAt: starts, decidedById: admin.id, decidedAt: ends, decisionReason: "Fictional historical import with preserved full-entitlement no-show charge." } });
          await tx.capacityReservation.create({ data: { bookingId: id, productId: b.productId!, serviceDate: new Date("2026-11-09"), departureLocalTime: b.departureLocalTime, capacityMode: "UNLIMITED", units: b.adultCount + b.childCount + b.infantCount, status: "RELEASED" } });
          await tx.capacityReservationEvent.create({ data: { bookingId: id, status: "RELEASED", actorId: admin.id, reason: "Fictional imported legacy no-show", createdAt: ends } });
          await tx.bookingLifecycleEvent.create({ data: { bookingId: id, fromStatus: "DRAFT", toStatus: "CONFIRMED", actorId: admin.id, reason: "Fictional historical no-show import", createdAt: new Date("2026-11-08T10:00:00Z") } });
          await tx.ledgerEntry.create({ data: { partnerCompanyId: user.partnerCompanyId!, bookingId: id, currencyCode: snapshot.settlementCurrencyCode, signedAmount: charge, type: "NO_SHOW_CHARGE", sourceEntityType: "BOOKING_EXCEPTION", sourceEntityId: caseId, origin: "SYSTEM", createdByUserId: admin.id, postedAt: ends, createdAt: ends, idempotencyKey: `massive-legacy:${id}`, memo: "Fictional imported legacy no-show charge" } });
          cases.push({ partner: user.email, bookingId: id, reference, case: "HISTORICAL_LEGACY_NO_SHOW" });
        }
      }
    });
    save("legacy-no-shows");
  }
  fs.writeFileSync(path.join(dir, "special-case-map.json"), JSON.stringify(cases, null, 2));
  return { restorations: await db.bookingRestorationRequest.groupBy({ by: ["status"], _count: true }), statusCorrections: await db.bookingStatusCorrection.count(), emails: await db.outboundMail.count(), historicalNoShows: await db.booking.count({ where: { exceptionStatus: "NO_SHOW" } }) };
}
