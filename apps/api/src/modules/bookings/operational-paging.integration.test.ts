import { cleanupOwnedUsers } from "../../test-support/owned-user-cleanup.js";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

const testUrl = process.env["TEST_DATABASE_URL"];
const schema = testUrl ? new URL(testUrl).searchParams.get("schema") : null;
const isolated = Boolean(schema && /^fp_test_[a-z0-9_]+$/.test(schema));

test("cursor lists reach older records, search the full scope, and export the complete pickup manifest",
  { skip: !isolated }, async () => {
    if (!testUrl || !schema) throw new Error("An isolated TEST_DATABASE_URL is required.");
    process.env["DATABASE_URL"] = testUrl;
    const { database } = await import("../../database.js");
    const { BookingLifecycleService } = await import("./booking-lifecycle.service.js");
    const { BookingDraftService } = await import("./booking-draft.service.js");
    const { PrismaBookingDraftRepository } = await import("./prisma-booking-draft.repository.js");
    const { BookingPickupAssignmentService } = await import("./booking-pickup-assignment.service.js");
    const { PrismaPartnerCatalogRepository } = await import("../catalog/prisma-partner-catalog.repository.js");
    const { BusinessMessageService } = await import("../finance/business-message.service.js");
    const { NotificationService } = await import("../notifications/notification.service.js");
    const { ledgerPage } = await import("../finance/finance-history.js");
    const { PartnerMoneyTransferService } = await import("../finance/partner-money-transfer.service.js");
    const { bookingAllocationLookup } = await import("./booking-allocation-lookup.js");
    const suffix = randomUUID().replaceAll("-", "").slice(0, 12);
    const partners: string[] = [];
    let userId: string | undefined;
    let categoryId: string | undefined;
    const methodCode = `PAGE_${suffix.toUpperCase()}`;
    try {
      for (const name of ["Paging", "Other"]) partners.push((await database.partnerCompany.create({
        data: { legalName: `${name} ${suffix}`, status: "ACTIVE" } })).id);
      const partnerId = partners[0]!;
      userId = (await database.user.create({ data: { name: "Paging actor", role: "PLATFORM_ADMIN",
        email: `paging-${suffix}@example.invalid`, emailVerified: true } })).id;
      categoryId = (await database.productCategory.create({ data: { code: `PAGE_${suffix.toUpperCase()}`, name: "Paging" } })).id;
      const productIds = Array.from({ length: 105 }, () => randomUUID());
      await database.product.createMany({ data: productIds.map((id, index) => ({ id, categoryId: categoryId!,
        code: `PAGE_${suffix.toUpperCase()}_${index}`, name: `Paging ${suffix} ${String(index).padStart(3, "0")}`,
        serviceLocation: "Cairo", bookingUnit: "PER_GROUP" as const, status: "PUBLISHED" as const })) });
      const ids = Array.from({ length: 205 }, () => randomUUID());
      const draftIds = Array.from({ length: 205 }, () => randomUUID());
      const date = new Date("2099-01-01T00:00:00Z");
      await database.booking.createMany({ data: ids.map((id, index) => ({ id, partnerCompanyId: partnerId,
        productId: productIds[104]!, officialReference: `PAGE-${suffix}-${index}`, serviceDate: date,
        submittedAt: new Date(Date.UTC(2026, 0, 1, 0, 0, index)), leadGuestName: index === 0 ? `Oldest ${suffix}` : "Guest",
        approvalStatus: "CONFIRMED" as const,
        pickupHotelName: index === 0 ? "=UNTRUSTED()" : "Hilton Cairo",
        createdByUserId: userId!, updatedByUserId: userId! })) });
      await database.booking.createMany({ data: draftIds.map((id, index) => ({ id, partnerCompanyId: partnerId,
        productId: productIds[104]!, leadGuestName: index === 0 ? `Draft oldest ${suffix}` : "Guest",
        approvalStatus: index === 0 ? "CHANGES_REQUESTED" as const : "DRAFT" as const,
        updatedAt: new Date(Date.UTC(2026, 0, 1, 0, 0, index)), createdByUserId: userId!, updatedByUserId: userId! })) });
      await database.booking.create({ data: { partnerCompanyId: partners[1]!, leadGuestName: `Oldest ${suffix}`,
        approvalStatus: "SUBMITTED", createdByUserId: userId, updatedByUserId: userId } });
      const lifecycle = new BookingLifecycleService();
      const first = await lifecycle.cursorPage(partnerId, null, 100);
      const second = await lifecycle.cursorPage(partnerId, first.nextCursor, 100);
      const last = await lifecycle.cursorPage(partnerId, second.nextCursor, 100);
      assert.equal(first.total, 205);
      assert.equal(new Set([...first.items, ...second.items, ...last.items].map((row) => row.id)).size, 205);
      assert.equal(last.nextCursor, null);
      const matching = await lifecycle.cursorPage(partnerId, null, 50, false, { search: `Oldest ${suffix}` });
      assert.deepEqual(matching.items.map((row) => row.id), [ids[0]]);
      assert.equal((await lifecycle.cursorPage(partnerId, null, 50, false, { status: "DRAFTS" })).total, 0);
      const drafts = new BookingDraftService(new PrismaBookingDraftRepository());
      assert.deepEqual((await drafts.cursorPage(partnerId, null, 50, { status: "CHANGES_REQUESTED" })).items
        .map((row) => row.id), [draftIds[0]]);
      const summary = await lifecycle.summary(partnerId);
      assert.equal(summary.total, 410);
      assert.equal(summary.confirmed, 205);
      assert.equal(summary.draftCount, 204);
      assert.equal(summary.changesRequested, 1);
      await database.bookingCommercialSnapshot.createMany({ data: ids.map((bookingId) => ({ bookingId,
        baseUsdAmount: "100.00", addonUsdAmount: "0.00", discountUsdAmount: "0.00", finalUsdAmount: "100.00",
        settlementCurrencyCode: "USD", settlementAmount: "100.00", unitsPerUsd: "1.00000000",
        details: { test: true }, confirmedByUserId: userId! })) });
      const allocated = new Set<string>();
      let allocationCursor: string | null = null;
      do { const page = await bookingAllocationLookup(partnerId, "USD", allocationCursor, "", null);
        page.items.forEach((row) => allocated.add(row.id)); allocationCursor = page.nextCursor;
      } while (allocationCursor);
      assert.equal(allocated.size, 205);
      assert.deepEqual((await bookingAllocationLookup(partnerId, "USD", null, `Oldest ${suffix}`, null)).items
        .map((row) => row.id), [ids[0]]);
      assert.equal((await bookingAllocationLookup(partnerId, "EUR", null, "", ids[0]!)).selected, null);
      assert.equal((await bookingAllocationLookup(partners[1]!, "USD", null, "", ids[0]!)).selected, null);
      const pickup = new BookingPickupAssignmentService();
      assert.equal((await pickup.deskPage(null, 50, { search: `Oldest ${suffix}` })).total, 1);
      let manifest = "";
      for await (const chunk of pickup.manifest({ search: suffix })) manifest += chunk;
      assert.equal(manifest.trim().split("\r\n").length, 206);
      assert.ok(manifest.includes('"\'=UNTRUSTED()"'));
      const catalog = new PrismaPartnerCatalogRepository();
      const catalogFirst = await catalog.listPublished("en", partnerId, { pageSize: 100, search: suffix });
      const catalogLast = await catalog.listPublished("en", partnerId,
        { pageSize: 100, search: suffix, cursor: catalogFirst.at(-1)!.id });
      assert.equal(catalogFirst.length + catalogLast.length, 105);
      assert.ok(catalogLast.some((row) => row.id === productIds[104]));
      await database.businessMessage.createMany({ data: Array.from({ length: 205 }, (_, index) => ({
        bookingId: ids[0]!, body: `Message ${index}`, visibility: "SHARED" as const,
        createdByUserId: userId!, createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, index)) })) });
      await database.businessMessage.create({ data: { bookingId: ids[0]!, body: "Secret",
        visibility: "INTERNAL", createdByUserId: userId } });
      const messages = new BusinessMessageService();
      const target = { bookingId: ids[0]!, statementId: null };
      const seen = new Set<string>();
      let cursor: string | null = null;
      do {
        const page = await messages.page(target, partnerId, cursor, 50);
        assert.ok(page.items.every((row) => row.visibility === "SHARED"));
        page.items.forEach((row) => seen.add(row.id));
        cursor = page.nextCursor;
      } while (cursor);
      assert.equal(seen.size, 205);
      await assert.rejects(messages.page(target, partners[1]!, null, 50));
      await database.notification.createMany({ data: Array.from({ length: 205 }, (_, index) => ({
        recipientUserId: userId!, category: "FINANCE", title: `Notice ${index}`, body: `Paging ${suffix}`,
        deepLink: "/finance", sourceEntityType: "PAGING_TEST", sourceEntityId: randomUUID(),
        createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, index)) })) });
      const notifications = await new NotificationService().list(userId, { archived: false, unreadOnly: false,
        category: null, limit: 50, search: suffix });
      assert.equal(notifications.total, 205);
      assert.equal(notifications.rows.length, 50);
      const transferIds = Array.from({ length: 205 }, () => randomUUID());
      await database.paymentMethod.create({ data: { code: methodCode, name: "Paging cash",
        forCustomerCollection: true, forPartnerPayment: true, createdByUserId: userId } });
      await database.partnerMoneyTransfer.createMany({ data: transferIds.map((id, index) => ({ id,
        partnerCompanyId: partnerId, kind: "PAYMENT" as const, amount: "1.00", currencyCode: "USD",
        methodCode, occurredAt: new Date(Date.UTC(2026, 0, 1, 0, 0, index)),
        reference: `Transfer ${index}`, recordedByUserId: userId! })) });
      await database.ledgerEntry.createMany({ data: transferIds.map((id, index) => ({
        partnerCompanyId: partnerId, signedAmount: "-1.00", currencyCode: "USD", type: "PARTNER_PAYMENT" as const,
        origin: "PLATFORM_ADMIN" as const, sourceEntityType: "PARTNER_MONEY_TRANSFER", sourceEntityId: id,
        idempotencyKey: `paging:${suffix}:${index}`, postedAt: new Date(Date.UTC(2026, 0, 1, 0, 0, index)) })) });
      const original = await database.ledgerEntry.findUniqueOrThrow({ where: { idempotencyKey: `paging:${suffix}:0` } });
      await database.ledgerEntry.create({ data: { partnerCompanyId: partnerId, signedAmount: "1.00", currencyCode: "USD",
        type: "REVERSAL", origin: "PLATFORM_ADMIN", sourceEntityType: "PARTNER_MONEY_TRANSFER", sourceEntityId: transferIds[0]!,
        reversalOfId: original.id, idempotencyKey: `paging:${suffix}:reverse`, memo: "Reversal" } });
      const transfers = new PartnerMoneyTransferService();
      const currentPeriodTransfers = await transfers.page(partnerId, null, 50);
      assert.equal(currentPeriodTransfers.total, 0);
      const filteredTransfer = await transfers.page(partnerId, null, 50, { search: "Transfer 0", period: "ALL" });
      assert.equal(filteredTransfer.total, 1);
      assert.equal(filteredTransfer.items[0]?.isReversed, true);
      const oldLedger = await ledgerPage(partnerId, null, 50, { search: original.id, period: "ALL" });
      assert.equal(oldLedger.items[0]?.isReversed, true);
      const ledgerFirst = await ledgerPage(partnerId, null, 100, { period: "ALL" });
      const ledgerSecond = await ledgerPage(partnerId, ledgerFirst.nextCursor, 100, { period: "ALL" });
      const ledgerLast = await ledgerPage(partnerId, ledgerSecond.nextCursor, 100, { period: "ALL" });
      assert.equal(new Set([...ledgerFirst.items, ...ledgerSecond.items, ...ledgerLast.items].map((row) => row.id)).size, 206);
    } finally {
      if (partners.length) {
        await database.$executeRawUnsafe(`ALTER TABLE "${schema}"."booking_commercial_snapshots" DISABLE TRIGGER "booking_financial_snapshot_no_update_delete"`);
        try { await database.bookingCommercialSnapshot.deleteMany({ where: { booking: { partnerCompanyId: { in: partners } } } }); }
        finally { await database.$executeRawUnsafe(`ALTER TABLE "${schema}"."booking_commercial_snapshots" ENABLE TRIGGER "booking_financial_snapshot_no_update_delete"`); }
        await database.$executeRawUnsafe(`ALTER TABLE "${schema}"."ledger_entries" DISABLE TRIGGER "ledger_entries_immutable_guard"`);
        try { await database.ledgerEntry.deleteMany({ where: { partnerCompanyId: { in: partners } } }); }
        finally { await database.$executeRawUnsafe(`ALTER TABLE "${schema}"."ledger_entries" ENABLE TRIGGER "ledger_entries_immutable_guard"`); }
        await database.$executeRawUnsafe(`ALTER TABLE "${schema}"."partner_money_transfers" DISABLE TRIGGER "partner_money_transfers_immutable_guard"`);
        try { await database.partnerMoneyTransfer.deleteMany({ where: { partnerCompanyId: { in: partners } } }); }
        finally { await database.$executeRawUnsafe(`ALTER TABLE "${schema}"."partner_money_transfers" ENABLE TRIGGER "partner_money_transfers_immutable_guard"`); }
        await database.$executeRawUnsafe(`ALTER TABLE "${schema}"."business_messages" DISABLE TRIGGER "business_messages_immutable_guard"`);
        try { await database.businessMessage.deleteMany({ where: { booking: { partnerCompanyId: { in: partners } } } }); }
        finally { await database.$executeRawUnsafe(`ALTER TABLE "${schema}"."business_messages" ENABLE TRIGGER "business_messages_immutable_guard"`); }
        await database.booking.deleteMany({ where: { partnerCompanyId: { in: partners } } });
      }
      if (categoryId) { await database.product.deleteMany({ where: { categoryId } });
        await database.productCategory.delete({ where: { id: categoryId } }); }
      await database.paymentMethod.deleteMany({ where: { code: methodCode } });
      if (userId) await cleanupOwnedUsers(database, "delete", { where: { id: userId } });
      await database.partnerCompany.deleteMany({ where: { id: { in: partners } } });
      await database.$disconnect();
    }
  });
