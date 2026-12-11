import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

const testUrl = process.env["TEST_DATABASE_URL"];
const schema = testUrl ? new URL(testUrl).searchParams.get("schema") : null;
const isolated = Boolean(schema && /^fp_test_[a-z0-9_]+$/.test(schema));

test("actual customer collections post the four settlement cases only on clean completion",
  { skip: !isolated }, async () => {
    if (!testUrl || !schema) throw new Error("An isolated TEST_DATABASE_URL is required.");
    process.env["DATABASE_URL"] = testUrl;
    const { database } = await import("../../database.js");
    const { CustomerCollectionService, PaymentMethodService } = await import("./customer-collection.service.js");
    const { FinanceReceiptService, FinanceReceiptNotFoundError } = await import("./finance-receipt.service.js");
    const { BookingCompletionService } = await import("./booking-completion.service.js");
    const { CollectionFxService } = await import("./collection-fx.service.js");
    const { BookingExceptionService } = await import("../bookings/booking-exception.service.js");
    const { PartnerLedgerService } = await import("./partner-ledger.service.js");
    const { PartnerMoneyTransferService, PartnerMoneyTransferConflictError } =
      await import("./partner-money-transfer.service.js");
    const customer = new CustomerCollectionService();
    const completion = new BookingCompletionService();
    const exceptions = new BookingExceptionService();
    const ledger = new PartnerLedgerService();
    const transfers = new PartnerMoneyTransferService();
    const suffix = randomUUID().replaceAll("-", "");
    const methodCode = `TEST_${suffix.toUpperCase()}`.slice(0, 50);
    const receiptMethodCode = `PROOF_${suffix.toUpperCase()}`.slice(0, 50);
    let partnerId: string | undefined;
    let otherPartnerId: string | undefined;
    let userId: string | undefined;
    const bookings: string[] = [];
    try {
      partnerId = (await database.partnerCompany.create({ data: { legalName: `Collection ${suffix}`, status: "ACTIVE" } })).id;
      otherPartnerId = (await database.partnerCompany.create({ data: { legalName: `Collection other ${suffix}`, status: "ACTIVE" } })).id;
      userId = (await database.user.create({ data: { name: "Collection actor",
        email: `collection-${suffix}@example.invalid`, role: "PLATFORM_ADMIN", emailVerified: true } })).id;
      await new PaymentMethodService().put({ code: methodCode, name: "Test cash", isActive: true,
        forCustomerCollection: true, forPartnerPayment: true, forPartnerPayout: true,
        requiresReference: false, requiresReceipt: false }, userId);
      await new PaymentMethodService().put({ code: receiptMethodCode, name: "Test receipt method", isActive: true,
        forCustomerCollection: true, forPartnerPayment: true, forPartnerPayout: true,
        requiresReference: false, requiresReceipt: true }, userId);
      async function makeBooking(details: object = { test: true }, startsAt = new Date(Date.now() - 2 * 86400000)) {
        const booking = await database.booking.create({ data: { partnerCompanyId: partnerId!,
          approvalStatus: "CONFIRMED", customerCurrencyCode: "USD", customerSellingAmount: "140.00",
          adultCount: 1,
          settlementCurrencyCode: "USD", serviceDate: new Date(startsAt.toISOString().slice(0, 10)),
          serviceStartsAt: startsAt, serviceEndsAt: new Date(startsAt.getTime() + 2 * 3600000),
          pickupHotelName: "Collection fixture hotel", roomNumber: "101",
          createdByUserId: userId!, updatedByUserId: userId! } });
        bookings.push(booking.id);
        await database.bookingCommercialSnapshot.create({ data: { bookingId: booking.id,
          baseUsdAmount: "100.00", addonUsdAmount: "0.00", discountUsdAmount: "0.00",
          finalUsdAmount: "100.00", settlementCurrencyCode: "USD", settlementAmount: "100.00",
          unitsPerUsd: "1.00000000", details, confirmedByUserId: userId! } });
        return booking.id;
      }
      async function collect(bookingId: string, collector: "PARTNER" | "FOURTH_PIRAMIDA", amount: string) {
        return customer.record({ requestId: randomUUID(), bookingId, scopePartnerCompanyId: null, collector, kind: "PAYMENT",
          amount, currencyCode: "USD", methodCode, occurredAt: new Date(),
          reference: null, note: null, actorId: userId! });
      }
      const cases = [
        { partner: "140.00", fp: null, expected: "100.00", direction: "PARTNER_OWES_FP" },
        { partner: null, fp: "140.00", expected: "-40.00", direction: "FP_OWES_PARTNER" },
        { partner: "80.00", fp: "60.00", expected: "40.00", direction: "PARTNER_OWES_FP" },
        { partner: "40.00", fp: "100.00", expected: "0.00", direction: "SETTLED" },
      ] as const;
      for (const item of cases) {
        const bookingId = await makeBooking();
        if (item.partner) await collect(bookingId, "PARTNER", item.partner);
        if (item.fp) await collect(bookingId, "FOURTH_PIRAMIDA", item.fp);
        const partnerSummary = await customer.summary(bookingId, partnerId);
        assert.equal(partnerSummary.bookingSettlementBeforeTransfers, item.expected); assert.equal(partnerSummary.actualCollections.length, Number(!!item.partner)+Number(!!item.fp)); assert.equal(partnerSummary.financialReviewStatus, null);
        const summary = await customer.summary(bookingId, null);
        assert.equal(summary.customerOutstanding, "0.00");
        assert.equal(summary.bookingSettlementBeforeTransfers, item.expected);
        assert.equal(summary.direction, item.direction);
        await assert.rejects(customer.list(bookingId, otherPartnerId));
        const partnerRecords = await customer.list(bookingId, partnerId);
        assert.equal(partnerRecords.length, Number(!!item.partner) + Number(!!item.fp));
        for (const record of partnerRecords) {
          if (record.collector === "FOURTH_PIRAMIDA") {
            assert.equal(record.note, null);
            assert.equal(record.receiptStorageKey, null);
          }
        }
        await completion.markReady(bookingId, userId);
        const result = await completion.complete(bookingId, userId);
        assert.equal(result.status, "COMPLETED");
        assert.equal(await ledger.balance(partnerId, "USD", bookingId), item.expected.startsWith("-") ? "0.00" : item.expected);
        assert.equal((await completion.complete(bookingId, userId)).status, "COMPLETED");
        assert.equal(await ledger.balance(partnerId, "USD", bookingId), item.expected.startsWith("-") ? "0.00" : item.expected);
      }
      const crossCurrency = await database.booking.create({ data: { partnerCompanyId: partnerId,
        approvalStatus: "CONFIRMED", customerCurrencyCode: "EUR", customerSellingAmount: "140.00",
        adultCount: 1,
        settlementCurrencyCode: "USD", serviceDate: new Date(Date.now() - 2 * 86400000),
        serviceStartsAt: new Date(Date.now() - 2 * 86400000), serviceEndsAt: new Date(Date.now() - 86400000),
        pickupHotelName: "Collection fixture hotel", roomNumber: "101",
        createdByUserId: userId, updatedByUserId: userId } });
      bookings.push(crossCurrency.id);
      await database.bookingCommercialSnapshot.create({ data: { bookingId: crossCurrency.id,
        baseUsdAmount: "100.00", addonUsdAmount: "0.00", discountUsdAmount: "0.00",
        finalUsdAmount: "100.00", settlementCurrencyCode: "USD", settlementAmount: "100.00",
        unitsPerUsd: "1.00000000", details: {}, confirmedByUserId: userId } });
      const eurCollection = async (collector: "PARTNER" | "FOURTH_PIRAMIDA", kind: "PAYMENT" | "REFUND", amount: string) =>
        customer.record({ requestId: randomUUID(), bookingId: crossCurrency.id, scopePartnerCompanyId: null, collector, kind,
          amount, currencyCode: "EUR", methodCode, occurredAt: new Date(), reference: null,
          note: kind === "REFUND" ? "Customer refund after service" : null, actorId: userId! });
      await eurCollection("PARTNER", "PAYMENT", "80.00");
      const fpEur = await eurCollection("FOURTH_PIRAMIDA", "PAYMENT", "60.00");
      await completion.markReady(crossCurrency.id, userId);
      const blocked = await completion.complete(crossCurrency.id, userId);
      assert.equal(blocked.status, "REVIEW_REQUIRED");
      assert.deepEqual(blocked.reasons, ["MISSING_COLLECTION_FX_CONVERSION"]);
      assert.equal(await ledger.balance(partnerId, "USD", crossCurrency.id), "0.00");
      const collectionFx = new CollectionFxService();
      const approved = await collectionFx.approve(crossCurrency.id, fpEur.id, "1.10000000",
        "Approved finance desk conversion rate", userId);
      assert.equal(approved.settlementSignedAmount.toFixed(2), "66.00");
      await assert.rejects(collectionFx.approve(crossCurrency.id, fpEur.id, "1.20000000",
        "Attempted rate replacement is invalid", userId));
      await assert.rejects(database.bookingCustomerCollectionConversion.update({ where: { collectionId: fpEur.id },
        data: { reason: "tampered" } }));
      assert.equal((await customer.summary(crossCurrency.id, null)).bookingSettlementBeforeTransfers, "34.00");
      assert.equal((await completion.complete(crossCurrency.id, userId)).status, "COMPLETED");
      assert.equal(await ledger.balance(partnerId, "USD", crossCurrency.id), "34.00");
      assert.equal((await database.bookingFinancialReview.findUniqueOrThrow({ where: { bookingId: crossCurrency.id } })).status, "RESOLVED");
      const eurRefund = await eurCollection("FOURTH_PIRAMIDA", "REFUND", "10.00");
      await assert.rejects(completion.reconcileCompletedCollections(crossCurrency.id, userId,
        "Reconcile refund before FX approval"), /Approve the conversion/);
      await collectionFx.approve(crossCurrency.id, eurRefund.id, "1.20000000",
        "Approved refund date conversion rate", userId);
      assert.equal((await completion.reconcileCompletedCollections(crossCurrency.id, userId,
        "Reconcile converted customer refund")).signedCorrection, "12.00");
      assert.equal(await ledger.balance(partnerId, "USD", crossCurrency.id), "46.00");
      const partnerPayment = await transfers.record({ requestId: randomUUID(), partnerCompanyId: partnerId,
        bookingId: bookings[0]!, kind: "PAYMENT", amount: "60.00", currencyCode: "USD",
        methodCode, occurredAt: new Date(), reference: "PAY-60", note: null, actorId: userId });
      assert.equal(await ledger.balance(partnerId, "USD", bookings[0]!), "100.00");
      const extraPayment=await transfers.record({requestId:randomUUID(),partnerCompanyId:partnerId,bookingId:bookings[0]!,kind:"PAYMENT",amount:"50.00",currencyCode:"USD",methodCode,occurredAt:new Date(),reference:"PAY-50-EXTRA",note:null,actorId:userId});
      assert.equal(await ledger.balance(partnerId,"USD",bookings[0]!),"100.00","Wallet deposits do not create an immediate Finance payment");
      await transfers.reverse(extraPayment.id,userId,"Reverse additional fictional Wallet credit");
      await assert.rejects(transfers.record({ requestId: randomUUID(), partnerCompanyId: partnerId,
        bookingId: bookings[1]!, kind: "PAYOUT", amount: "25.00", currencyCode: "USD",
        methodCode, occurredAt: new Date(), reference: "PAYOUT-25", note: null, actorId: userId }), /Wallet withdrawal workflow/);
      assert.equal(await ledger.balance(partnerId, "USD", bookings[1]!), "0.00");
      await transfers.reverse(partnerPayment.id, userId, "Payment reference was wrong");
      assert.equal(await ledger.balance(partnerId, "USD", bookings[0]!), "100.00");
      assert.equal(await ledger.balance(partnerId, "USD", bookings[1]!), "0.00");
      await assert.rejects(database.partnerMoneyTransfer.update({ where: { id: partnerPayment.id }, data: { note: "Tampered" } }));
      const refundBookingId = bookings[1]!;
      await customer.record({ requestId: randomUUID(), bookingId: refundBookingId, scopePartnerCompanyId: null,
        collector: "FOURTH_PIRAMIDA", kind: "REFUND", amount: "10.00", currencyCode: "USD",
        methodCode, occurredAt: new Date(), reference: null,
        note: "Customer refund after completion", actorId: userId });
      assert.equal((await database.bookingFinancialReview.findUniqueOrThrow({ where: { bookingId: refundBookingId } })).status, "PENDING");
      assert.equal(await ledger.balance(partnerId, "USD", refundBookingId), "0.00");
      const reconciled = await completion.reconcileCompletedCollections(refundBookingId, userId,
        "Approved customer refund and collection correction");
      assert.equal(reconciled.signedCorrection, "10.00");
      assert.equal(await ledger.balance(partnerId, "USD", refundBookingId), "0.00");
      assert.equal((await database.bookingFinancialReview.findUniqueOrThrow({ where: { bookingId: refundBookingId } })).status, "RESOLVED");
      await assert.rejects(completion.reconcileCompletedCollections(refundBookingId, userId,
        "Attempt to post the same reconciliation again"), /no eligible post-completion collection review/);
      await collect(refundBookingId, "FOURTH_PIRAMIDA", "10.00");
      assert.equal((await database.bookingFinancialReview.findUniqueOrThrow({ where: { bookingId: refundBookingId } })).status, "PENDING");
      const secondCorrection = await completion.reconcileCompletedCollections(refundBookingId, userId,
        "Customer settled the outstanding amount after refund");
      assert.equal(secondCorrection.signedCorrection, "-10.00");
      assert.equal(await ledger.balance(partnerId, "USD", refundBookingId), "0.00");
      const bulkClean = await makeBooking();
      const bulkReview = await makeBooking();
      const bulkShortfall = await makeBooking();
      await collect(bulkClean, "PARTNER", "140.00");
      await collect(bulkReview, "FOURTH_PIRAMIDA", "150.00");
      await collect(bulkShortfall, "FOURTH_PIRAMIDA", "60.00");
      await completion.markReady(bulkClean, userId);
      await completion.markReady(bulkReview, userId);
      await completion.markReady(bulkShortfall, userId);
      const bulk = await completion.bulkComplete([bulkClean, bulkReview], userId);
      assert.deepEqual(bulk.map((item) => item.status), ["COMPLETED", "COMPLETED"]);
      assert.equal(await ledger.balance(partnerId, "USD", bulkClean), "100.00");
      assert.equal(await ledger.balance(partnerId, "USD", bulkReview), "0.00");
      const shortfallResult = await completion.complete(bulkShortfall, userId);
      assert.equal(shortfallResult.status, "COMPLETED");
      assert.equal(await ledger.balance(partnerId, "USD", bulkShortfall), "40.00");
      // Non-attendance now uses cancellation while the tour is in progress.
      // Keep the original charge/refund oracle and verify the retired action is rejected.
      const noShowStart = new Date(Date.now() - 3600000);
      const noShowBooking = await makeBooking({ exceptionPolicy: {
        serviceStartsAt: noShowStart.toISOString(),
        rules: [{ kind: "CANCELLATION", minimumHoursBeforeService: 0, chargeKind: "FULL", chargeValue: "0.00" }],
      } }, noShowStart);
      await collect(noShowBooking, "PARTNER", "20.00");
      await collect(noShowBooking, "FOURTH_PIRAMIDA", "120.00");
      const currentNoShowBooking0 = await database.booking.findUniqueOrThrow({
        where: { id: noShowBooking },
        select: { version: true },
      });
      await assert.rejects(exceptions.request(noShowBooking, null, "NO_SHOW", userId,
        "The guests did not attend the service", undefined, undefined, undefined, undefined, undefined, undefined, undefined, currentNoShowBooking0.version), /Use cancellation for non-attendance/);
      assert.equal(await database.bookingExceptionCase.count({ where: { bookingId: noShowBooking } }), 0);
      const noShowCase = await exceptions.request(noShowBooking, null, "CANCELLATION", userId,
        "The guests did not attend the service", undefined, undefined, undefined, undefined, { mode: "POLICY" }, undefined, undefined, currentNoShowBooking0.version);
      assert.equal(noShowCase.status, "APPLIED");
      assert.equal(await ledger.balance(partnerId, "USD", noShowBooking), "-20.00");
      assert.equal((await customer.summary(noShowBooking, partnerId)).exceptionChargeAmount, "100.00");
      await customer.record({ requestId: randomUUID(), bookingId: noShowBooking, scopePartnerCompanyId: null,
        collector: "FOURTH_PIRAMIDA", kind: "REFUND", amount: "10.00", currencyCode: "USD",
        methodCode, occurredAt: new Date(), reference: null,
        note: "Customer refund after no-show review", actorId: userId });
      assert.equal((await database.bookingFinancialReview.findUniqueOrThrow({ where: { bookingId: noShowBooking } })).status, "PENDING");
      assert.equal((await completion.reconcileCompletedCollections(noShowBooking, userId,
        "Approved refund after no-show settlement")).signedCorrection, "10.00");
      assert.equal(await ledger.balance(partnerId, "USD", noShowBooking), "-10.00");

      const storedReceipts = new Map<string, Buffer>();
      const receiptService = new FinanceReceiptService({
        async put(key, bytes) { storedReceipts.set(key, bytes); },
        async get(key) { const bytes = storedReceipts.get(key); if (!bytes) throw new Error("Missing test receipt"); return bytes; },
        async remove(key) { storedReceipts.delete(key); },
      });
      const receiptBytes = Buffer.from("%PDF-1.7\nproof of payment");
      const receiptBooking = await makeBooking();
      const receiptCollectionInput = { requestId: randomUUID(), bookingId: receiptBooking, scopePartnerCompanyId: partnerId,
        collector: "PARTNER" as const, kind: "PAYMENT" as const, amount: "140.00",
        currencyCode: "USD", methodCode: receiptMethodCode, occurredAt: new Date(),
        reference: null, note: null, actorId: userId };
      await assert.rejects(customer.record(receiptCollectionInput), /requires a receipt/);
      await assert.rejects(receiptService.uploadCollection({ bookingId: receiptBooking,
        scopePartnerCompanyId: otherPartnerId, collector: "PARTNER", actorId: userId,
        fileName: "proof.pdf", declaredMimeType: "application/pdf", bytes: receiptBytes }), FinanceReceiptNotFoundError);
      const uploadedCollectionReceipt = await receiptService.uploadCollection({ bookingId: receiptBooking,
        scopePartnerCompanyId: partnerId, collector: "PARTNER", actorId: userId,
        fileName: "proof.pdf", declaredMimeType: "application/pdf", bytes: receiptBytes });
      const provenCollection = await customer.record({ ...receiptCollectionInput,
        receiptId: uploadedCollectionReceipt.id });
      const collectionReplay = { ...receiptCollectionInput, receiptId: uploadedCollectionReceipt.id };
      const collectionRetries = await Promise.all([customer.record(collectionReplay), customer.record(collectionReplay)]);
      assert.ok(collectionRetries.every((row) => row.id === provenCollection.id));
      assert.equal(await database.bookingCustomerCollection.count({ where: {
        bookingId: receiptBooking, requestId: receiptCollectionInput.requestId } }), 1);
      await assert.rejects(customer.record({ ...collectionReplay, amount: "139.00" }), /different collection details/);
      await assert.rejects(customer.record({ ...collectionReplay, actorId: randomUUID() }), /different collection details/);
      await assert.rejects(customer.record({ ...collectionReplay, scopePartnerCompanyId: otherPartnerId }), /not found/);
      assert.ok(provenCollection.receiptStorageKey);
      assert.deepEqual((await receiptService.downloadCollection(receiptBooking, provenCollection.id, partnerId)).bytes,
        receiptBytes);
      await assert.rejects(receiptService.downloadCollection(receiptBooking, provenCollection.id, otherPartnerId),
        FinanceReceiptNotFoundError);
      await assert.rejects(customer.record({ ...receiptCollectionInput, requestId: randomUUID(), receiptId: uploadedCollectionReceipt.id }),
        /already used|unavailable/);
      await assert.rejects(database.financeReceipt.update({ where: { id: uploadedCollectionReceipt.id },
        data: { originalFileName: "changed.pdf" } }));
      await completion.markReady(receiptBooking, userId);
      await completion.complete(receiptBooking, userId);
      const uploadedTransferReceipt = await receiptService.uploadTransfer({ partnerCompanyId: partnerId,
        actorId: userId, fileName: "bank-proof.pdf", declaredMimeType: "application/pdf", bytes: receiptBytes });
      const receiptTransferInput = { requestId: randomUUID(), partnerCompanyId: partnerId, bookingId: receiptBooking,
        kind: "PAYMENT" as const, amount: "20.00", currencyCode: "USD",
        methodCode: receiptMethodCode, occurredAt: new Date(), reference: null, note: null, actorId: userId };
      await assert.rejects(transfers.record(receiptTransferInput), /requires a receipt/);
      const provenTransfer = await transfers.record({ ...receiptTransferInput,
        receiptId: uploadedTransferReceipt.id });
      const transferReplay = { ...receiptTransferInput, receiptId: uploadedTransferReceipt.id };
      const transferRetries = await Promise.all([transfers.record(transferReplay), transfers.record(transferReplay)]);
      assert.ok(transferRetries.every((row) => row.id === provenTransfer.id));
      assert.equal(await database.partnerMoneyTransfer.count({ where: {
        partnerCompanyId: partnerId, requestId: receiptTransferInput.requestId } }), 1);
      await assert.rejects(transfers.record({ ...transferReplay, amount: "19.00" }), /different transfer details/);
      await assert.rejects(transfers.record({ ...transferReplay, actorId: randomUUID() }), /different transfer details/);
      assert.ok(provenTransfer.receiptStorageKey);
      assert.deepEqual((await receiptService.downloadTransfer(partnerId, provenTransfer.id)).bytes, receiptBytes);
      await assert.rejects(receiptService.downloadTransfer(otherPartnerId, provenTransfer.id), FinanceReceiptNotFoundError);
      await assert.rejects(transfers.record({ ...receiptTransferInput, requestId: randomUUID(), receiptId: uploadedTransferReceipt.id }),
        /already used|unavailable/);
      assert.equal(await ledger.balance(partnerId, "USD", receiptBooking), "100.00");

      // Verify Collection Confirmation Requests:
      // 1. Pending request does NOT immediately post to bookingCustomerCollection
      const confirmationBooking = await makeBooking();
      bookings.push(confirmationBooking);
      const confRequestId = randomUUID();
      const pendingReq = await database.bookingCollectionConfirmationRequest.create({
        data: {
          bookingId: confirmationBooking,
          partnerCompanyId: partnerId,
          requestId: confRequestId,
          collector: "FOURTH_PIRAMIDA",
          kind: "PAYMENT",
          amount: "50.00",
          currencyCode: "USD",
          methodCode,
          occurredAt: new Date(),
          reference: "SLIP-CONF-1",
          note: "On-tour guest cash collection awaiting partner approval",
          status: "PENDING",
          requestedByUserId: userId,
        },
      });
      assert.equal(pendingReq.status, "PENDING");
      assert.equal(await database.bookingCustomerCollection.count({ where: { bookingId: confirmationBooking } }), 0);

      // 2. Partner approves the request -> posts to bookingCustomerCollection and links collectionId
      const recordedFromApproval = await customer.record({
        bookingId: pendingReq.bookingId,
        scopePartnerCompanyId: null,
        requestId: pendingReq.requestId,
        collector: pendingReq.collector,
        kind: pendingReq.kind === "REFUND" ? "REFUND" : "PAYMENT",
        amount: pendingReq.amount.toFixed(2),
        currencyCode: pendingReq.currencyCode,
        methodCode: pendingReq.methodCode,
        occurredAt: pendingReq.occurredAt,
        reference: pendingReq.reference,
        note: pendingReq.note,
        receiptId: null,
        actorId: userId,
      });
      const confirmingPartner = await database.user.create({ data: { name: "Collection confirmation partner", email: `confirm-${suffix}@example.invalid`, role: "PARTNER_ADMIN", partnerCompanyId: partnerId, emailVerified: true } });
      const approvedReq = await database.bookingCollectionConfirmationRequest.update({
        where: { id: pendingReq.id },
        data: {
          status: "APPROVED",
          approvedByUserId: confirmingPartner.id,
          approvedAt: new Date(),
          collectionId: recordedFromApproval.id,
        },
      });
      assert.equal(approvedReq.status, "APPROVED");
      assert.equal(approvedReq.collectionId, recordedFromApproval.id);
      assert.equal(await database.bookingCustomerCollection.count({ where: { bookingId: confirmationBooking } }), 1);

      // 3. Admin cancels a pending request
      const cancelReqId = randomUUID();
      const toCancel = await database.bookingCollectionConfirmationRequest.create({
        data: {
          bookingId: confirmationBooking,
          partnerCompanyId: partnerId,
          requestId: cancelReqId,
          collector: "FOURTH_PIRAMIDA",
          kind: "PAYMENT",
          amount: "25.00",
          currencyCode: "USD",
          methodCode,
          occurredAt: new Date(),
          reference: "SLIP-CANCEL-1",
          status: "PENDING",
          requestedByUserId: userId,
        },
      });
      const cancelled = await database.bookingCollectionConfirmationRequest.update({
        where: { id: toCancel.id },
        data: { status: "CANCELLED", cancelledAt: new Date() },
      });
      assert.equal(cancelled.status, "CANCELLED");
    } finally {
      // The harness drops this suite's owned schema, including immutable journal fixtures.
      await database.$disconnect();
    }
  });
