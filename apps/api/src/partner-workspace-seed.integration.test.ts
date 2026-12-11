import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

const url = process.env["TEST_DATABASE_URL"];
const isolated = Boolean(url && /^fp_test_[a-z0-9_]+$/.test(new URL(url).searchParams.get("schema") ?? ""));

test("Partner workspace fixtures cover workflows, reconcile finances, download files, and preserve edits on rerun", { skip: !isolated }, async () => {
  if (!url) throw new Error("An isolated test database is required.");
  process.env["DATABASE_URL"] = url;
  process.env["ALLOW_PARTNER_WORKSPACE_SEED"] = "true";
  const { database } = await import("./database.js");
  const { seedPartnerWorkspace } = await import("./scripts/partner-workspace-seed.js");
  const { BookingDocumentService } = await import("./modules/bookings/booking-document.service.js");
  const { FinanceReceiptService } = await import("./modules/finance/finance-receipt.service.js");
  const { createBookingDocumentStorage, createFinanceReceiptStorage, createDisputeAttachmentStorage } = await import("./modules/bookings/booking-document-storage.js");
  const { DisputeService } = await import("./modules/finance/dispute.service.js");
  const { ProductExceptionRuleService } = await import("./modules/bookings/product-exception-rule.service.js");
  const suffix = randomUUID();
  try {
    const admin = await database.user.create({ data: { name: "Workspace fixture platform", email: `platform-${suffix}@example.invalid`, role: "PLATFORM_ADMIN", emailVerified: true } });
    const partner = await database.partnerCompany.create({ data: { legalName: "Workspace fixture", status: "ACTIVE" } });
    const email = `workspace-${suffix}@example.invalid`;
    const user = await database.user.create({ data: { name: "Workspace fixture Partner", email, role: "PARTNER_ADMIN", emailVerified: true, partnerCompanyId: partner.id } });
    const foreignCurrencies = await database.settlementCurrency.count({ where: { code: { in: ["EUR", "GBP"] }, isEnabled: true } });
    const original = await database.booking.create({ data: { partnerCompanyId: partner.id, notes: "Existing user record", createdByUserId: user.id, updatedByUserId: user.id } });
    const first = await seedPartnerWorkspace(email);
    assert.equal(first.bookings.length, 28 + foreignCurrencies);
    assert.equal(first.statements.length, 4);
    assert.equal(first.disputes.length, 5);
    assert.deepEqual(new Set(first.statements.map((statement) => statement.status)), new Set(["CLOSED", "DISPUTED", "RESOLVED", "AWAITING_PARTNER_REVIEW"]));
    assert.deepEqual(new Set(first.bookings.map((booking) => booking.approvalStatus)), new Set(["DRAFT", "SUBMITTED", "CHANGES_REQUESTED", "RESUBMITTED", "REJECTED", "CONFIRMED"]));
    assert(first.bookings.some((booking) => booking.completionStatus === "READY_TO_COMPLETE"));
    assert(!first.bookings.some((booking) => booking.exceptionStatus === "NO_SHOW"));
    assert.equal(first.bookings.find((booking) => booking.partnerReference?.endsWith("-NO-SHOW"))?.exceptionStatus, "CANCELLED");
    assert(first.bookings.some((booking) => booking.exceptionStatus === "CANCELLED"));
    for (const statement of await database.partnerStatement.findMany({ where: { partnerCompanyId: partner.id }, include: { lines: true } })) {
      const sum = statement.lines.reduce((total, line) => total + BigInt(line.signedAmount.mul(100).toFixed(0)), 0n);
      assert.equal(BigInt(statement.openingBalance.mul(100).toFixed(0)) + sum, BigInt(statement.closingBalance.mul(100).toFixed(0)));
      assert(statement.lines.length > 0);
    }
    for (const [key, balance] of [["PARTNER-OWES-100", "100.00"], ["SPLIT-COLLECTION", "40.00"], ["PARTIAL-PAYMENT", "40.00"],
      ["FP-OWES-40", "-40.00"], ["PARTIAL-PAYOUT", "-15.00"], ["NEUTRAL-SETTLEMENT", "0.00"], ["PAID-IN-FULL", "0.00"]]) {
      const booking = first.bookings.find((row) => row.partnerReference?.endsWith(`-${key}`));
      assert(booking);
      const ledger = await database.ledgerEntry.aggregate({ where: { bookingId: booking.id }, _sum: { signedAmount: true } });
      assert.equal(ledger._sum.signedAmount?.toFixed(2), balance);
    }
    const voucher = await database.bookingDocument.findFirstOrThrow({ where: { booking: { partnerCompanyId: partner.id } } });
    const voucherBytes = (await new BookingDocumentService(createBookingDocumentStorage()).download(voucher.bookingId, voucher.id, partner.id)).bytes;
    assert(voucherBytes.toString().includes("startxref"));
    const collection = await database.bookingCustomerCollection.findFirstOrThrow({ where: { booking: { partnerCompanyId: partner.id }, receiptStorageKey: { not: null } } });
    assert((await new FinanceReceiptService(createFinanceReceiptStorage()).downloadCollection(collection.bookingId, collection.id, null)).bytes.toString().startsWith("%PDF-1.4"));
    const collectionBooking=await database.booking.findUniqueOrThrow({where:{id:collection.bookingId}});
    if(collectionBooking.businessRulesVersion>=2)await assert.rejects(new FinanceReceiptService(createFinanceReceiptStorage()).downloadCollection(collection.bookingId,collection.id,partner.id),/not found/);
    const refund = await database.bookingCustomerCollection.findFirstOrThrow({ where: { booking: { partnerCompanyId: partner.id }, kind: "REFUND" } });
    const reversal = await database.bookingCustomerCollection.findUniqueOrThrow({ where: { reversalOfId: refund.id } });
    assert.equal(reversal.signedAmount.toFixed(2), refund.signedAmount.negated().toFixed(2));
    await assert.rejects(database.bookingCustomerCollection.create({ data: { bookingId: collection.bookingId,
      collector: "FOURTH_PIRAMIDA", kind: "REVERSAL", signedAmount: "-1.00", currencyCode: "USD", methodCode: collection.methodCode,
      occurredAt: new Date(), reversalOfId: collection.id, recordedByUserId: user.id } }), /exactly negate the original/);
    const attachment = await database.disputeAttachment.findFirstOrThrow({ where: { dispute: { partnerCompanyId: partner.id } } });
    assert((await new DisputeService(createDisputeAttachmentStorage()).downloadAttachment(attachment.disputeId, attachment.id, partner.id)).bytes.toString().includes("FICTIONAL DEMO DATA"));
    const counts = async () => ({ bookings: await database.booking.count({ where: { partnerCompanyId: partner.id } }),
      ledger: await database.ledgerEntry.count({ where: { partnerCompanyId: partner.id } }), statements: await database.partnerStatement.count({ where: { partnerCompanyId: partner.id } }),
      notifications: await database.notification.count({ where: { recipientUserId: user.id } }), disputes: await database.dispute.count({ where: { partnerCompanyId: partner.id } }) });
    const before = await counts();
    const practiceDraft = first.bookings.find((booking) => booking.approvalStatus === "DRAFT")!;
    await database.booking.update({ where: { id: practiceDraft.id }, data: { notes: "Partner edited this demo" } });
    const notice = await database.notification.findFirstOrThrow({ where: { recipientUserId: user.id, readAt: null } });
    const readAt = new Date();
    await database.notification.update({ where: { id: notice.id }, data: { readAt } });
    const legacyProductId = first.products[0]!.id;
    const customizedProductId = first.products[1]!.id;
    const oldRules = [
      { kind: "CANCELLATION", minimumHoursBeforeService: 48, chargeKind: "NONE", chargeValue: "0.00" },
      { kind: "CANCELLATION", minimumHoursBeforeService: 0, chargeKind: "PERCENTAGE", chargeValue: "50.00" },
      { kind: "NO_SHOW", minimumHoursBeforeService: 0, chargeKind: "FULL", chargeValue: "0.00" },
    ] as const;
    const ruleService = new ProductExceptionRuleService();
    await assert.rejects(ruleService.replace(legacyProductId, oldRules, admin.id), /Use cancellation rules for non-attendance/);
    const cancellationRules = oldRules.filter((rule) => rule.kind === "CANCELLATION");
    await ruleService.replace(legacyProductId, cancellationRules, admin.id);
    await ruleService.replace(customizedProductId, cancellationRules.map((rule) => ({ ...rule, adultFeeUsd: "7.00" })), admin.id);
    await database.productTranslation.updateMany({ where: { productId: legacyProductId }, data: {
      pickupInformation: "Choose hotel pickup, meeting point, or a custom location.",
      cancellationCopy: "Demo policy: free cancellation at least 48 hours before service; otherwise 50%. No-show: full charge.",
      highlights: ["Try the eight-step booking flow", "Inspect the confirmed B2B price", "Explore pickup and passenger details"],
    } });
    await database.productTranslation.updateMany({ where: { productId: customizedProductId }, data: {
      pickupInformation: "Custom pickup instructions", cancellationCopy: "Custom cancellation policy", highlights: ["Custom highlights"],
    } });
    const frozenSnapshots = await database.bookingCommercialSnapshot.findMany({
      where: { booking: { partnerCompanyId: partner.id } }, orderBy: { bookingId: "asc" },
    });
    await seedPartnerWorkspace(email);
    const repairedRules = await ruleService.list(legacyProductId);
    assert(repairedRules.some((rule) => rule.kind === "CANCELLATION" && rule.minimumHoursBeforeService === 24));
    assert(!repairedRules.some((rule) => rule.minimumHoursBeforeService === 48));
    const customRules = await ruleService.list(customizedProductId);
    assert(customRules.some((rule) => rule.kind === "CANCELLATION" && rule.minimumHoursBeforeService === 48));
    assert(customRules.every((rule) => rule.adultFeeUsd?.toFixed(2) === "7.00"));
    const repairedText = await database.productTranslation.findFirstOrThrow({ where: { productId: legacyProductId } });
    assert.equal(repairedText.pickupInformation, "Hotel pickup. Enter the hotel name and add the room number when available.");
    assert(repairedText.cancellationCopy?.includes("including exactly 24 hours"));
    assert.deepEqual(repairedText.highlights, ["Book your selected tour", "Review your partner price", "Add pickup and traveler details"]);
    const customText = await database.productTranslation.findFirstOrThrow({ where: { productId: customizedProductId } });
    assert.equal(customText.pickupInformation, "Custom pickup instructions");
    assert.equal(customText.cancellationCopy, "Custom cancellation policy");
    assert.deepEqual(customText.highlights, ["Custom highlights"]);
    assert.deepEqual(await database.bookingCommercialSnapshot.findMany({
      where: { booking: { partnerCompanyId: partner.id } }, orderBy: { bookingId: "asc" },
    }), frozenSnapshots);
    assert.equal(await database.productAvailabilityPolicy.count({ where: {
      productId: { in: first.products.map((product) => product.id) }, capacityMode: "UNLIMITED", defaultCapacity: null,
    } }), 3);
    assert.deepEqual(await counts(), before);
    assert.equal((await database.booking.findUniqueOrThrow({ where: { id: practiceDraft.id } })).notes, "Partner edited this demo");
    assert.equal((await database.notification.findUniqueOrThrow({ where: { id: notice.id } })).readAt?.getTime(), readAt.getTime());
    assert.deepEqual(await database.booking.findUniqueOrThrow({ where: { id: original.id } }), original);
    const ledgerTotal = await database.ledgerEntry.aggregate({ where: { partnerCompanyId: partner.id }, _sum: { signedAmount: true } });
    const projectionTotal = await database.ledgerDailyTotal.aggregate({ where: { partnerCompanyId: partner.id }, _sum: { signedAmount: true } });
    assert.equal(ledgerTotal._sum.signedAmount?.toFixed(2), projectionTotal._sum.signedAmount?.toFixed(2));
  } finally { await database.$disconnect(); }
});
