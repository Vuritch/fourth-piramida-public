import { cleanupOwnedUsers } from "../../test-support/owned-user-cleanup.js";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

test("partner currency change request flow with instant and scheduled approvals", async () => {
  const { database } = await import("../../database.js");
  const { PartnerCurrencyRequestService, checkAndApplyScheduledCurrency, applyDueScheduledCurrencies } =
    await import("./partner-currency-request.service.js");
  const {
    PartnerCompanyContextService,
    PartnerCurrencyDirectChangeRestrictedError,
  } = await import("../partner-workspace/partner-company-context.service.js");
  const { PrismaPartnerCompanyContextRepository } = await import(
    "../partner-workspace/prisma-partner-company-context.repository.js"
  );

  const currencyService = new PartnerCurrencyRequestService();
  const contextRepo = new PrismaPartnerCompanyContextRepository();
  const contextService = new PartnerCompanyContextService(contextRepo);

  await database.settlementCurrency.upsert({
    where: { code: "EUR" },
    update: { isEnabled: true },
    create: { code: "EUR", displayName: "Euro", isEnabled: true },
  });
  await database.settlementCurrency.upsert({
    where: { code: "GBP" },
    update: { isEnabled: true },
    create: { code: "GBP", displayName: "British Pound", isEnabled: true },
  });

  const partnerId = randomUUID();
  const partnerUserId = randomUUID();
  const adminUserId = randomUUID();

  try {
    await database.partnerCompany.create({
      data: {
        id: partnerId,
        legalName: "Currency Test Travel Agency",
        displayName: "Currency Test",
        status: "ACTIVE",
        preferredSettlementCurrency: "USD",
      },
    });

    await database.user.create({
      data: {
        id: partnerUserId,
        name: "Partner Owner",
        email: `partner-${partnerId}@example.invalid`,
        role: "PARTNER_ADMIN",
        partnerCompanyId: partnerId,
      },
    });

    await database.user.create({
      data: {
        id: adminUserId,
        name: "Platform Admin",
        email: `admin-${adminUserId}@example.invalid`,
        role: "PLATFORM_ADMIN",
      },
    });

    // 1. Direct change restriction check:
    await assert.rejects(
      contextService.updateOwnProfile(partnerId, {
        preferredSettlementCurrency: "EUR",
      }),
      PartnerCurrencyDirectChangeRestrictedError,
    );

    // 2. Partner submits request for EUR
    const request1 = await currencyService.submitRequest(partnerId, partnerUserId, {
      requestedCurrency: "EUR",
      partnerNotes: "We are expanding to European clients.",
    });

    assert.equal(request1.status, "PENDING");
    assert.equal(request1.requestedCurrency, "EUR");
    assert.equal(request1.currentCurrency, "USD");
    assert.equal(request1.partnerNotes, "We are expanding to European clients.");

    // Verify Admin was notified
    const adminNotice = await database.notification.findFirst({
      where: {
        recipientUserId: adminUserId,
        category: "FINANCE",
        sourceEntityType: "PARTNER_CURRENCY_REQUEST",
      },
    });
    assert.ok(adminNotice);
    assert.match(adminNotice.title, /Currency change requested/i);

    // 3. Admin decides: Approve Scheduled (tomorrow)
    const tomorrow = new Date(Date.now() + 86400000);
    const decidedScheduled = await currencyService.decideRequest(
      request1.id,
      adminUserId,
      {
        decision: "APPROVE_SCHEDULED",
        effectiveDate: tomorrow,
        adminNotes: "Approved to take effect tomorrow.",
      },
    );

    assert.equal(decidedScheduled.status, "APPROVED");
    assert.equal(decidedScheduled.appliedAt, null);
    assert.ok(decidedScheduled.effectiveDate);

    // Partner company has scheduled settlement currency
    const partnerAfterScheduled = await database.partnerCompany.findUniqueOrThrow({
      where: { id: partnerId },
    });
    assert.equal(partnerAfterScheduled.preferredSettlementCurrency, "USD");
    assert.equal(partnerAfterScheduled.scheduledSettlementCurrency, "EUR");
    assert.ok(partnerAfterScheduled.scheduledSettlementCurrencyEffectiveAt);

    // Verify partner was notified
    const partnerNotice = await database.notification.findFirst({
      where: {
        recipientUserId: partnerUserId,
        category: "FINANCE",
        sourceEntityType: "PARTNER_CURRENCY_REQUEST",
      },
    });
    assert.ok(partnerNotice);
    assert.match(partnerNotice.title, /Currency change scheduled/i);

    // 4. Partner submits another request for GBP (overriding)
    const request2 = await currencyService.submitRequest(partnerId, partnerUserId, {
      requestedCurrency: "GBP",
      partnerNotes: "Need GBP urgently.",
    });

    // 5. Admin decides: Approve Instant
    const decidedInstant = await currencyService.decideRequest(
      request2.id,
      adminUserId,
      {
        decision: "APPROVE_INSTANT",
        adminNotes: "Approved immediately.",
      },
    );

    assert.equal(decidedInstant.status, "APPROVED");
    assert.ok(decidedInstant.appliedAt);

    // Partner company immediately switches to GBP and scheduled is cleared
    const partnerAfterInstant = await database.partnerCompany.findUniqueOrThrow({
      where: { id: partnerId },
    });
    assert.equal(partnerAfterInstant.preferredSettlementCurrency, "GBP");
    assert.equal(partnerAfterInstant.scheduledSettlementCurrency, null);
    assert.equal(partnerAfterInstant.scheduledSettlementCurrencyEffectiveAt, null);

    // 6. Test automatic promotion when past effective date:
    await database.partnerCompany.update({
      where: { id: partnerId },
      data: {
        scheduledSettlementCurrency: "EUR",
        scheduledSettlementCurrencyEffectiveAt: new Date(Date.now() - 1000), // in the past
      },
    });

    await checkAndApplyScheduledCurrency(partnerId);

    const partnerAfterAutoApply = await database.partnerCompany.findUniqueOrThrow({
      where: { id: partnerId },
    });
    assert.equal(partnerAfterAutoApply.preferredSettlementCurrency, "EUR");
    assert.equal(partnerAfterAutoApply.scheduledSettlementCurrency, null);

    // Test applyDueScheduledCurrencies background sweeper
    await database.partnerCompany.update({
      where: { id: partnerId },
      data: {
        scheduledSettlementCurrency: "USD",
        scheduledSettlementCurrencyEffectiveAt: new Date(Date.now() - 5000), // in the past
      },
    });

    const sweepResult = await applyDueScheduledCurrencies();
    assert.ok(sweepResult.partnerIds.includes(partnerId));

    const partnerAfterSweep = await database.partnerCompany.findUniqueOrThrow({
      where: { id: partnerId },
    });
    assert.equal(partnerAfterSweep.preferredSettlementCurrency, "USD");
    assert.equal(partnerAfterSweep.scheduledSettlementCurrency, null);
    assert.equal(partnerAfterSweep.scheduledSettlementCurrencyEffectiveAt, null);

    // 7. Test Admin Apply Scheduled Currency Instantly (applyScheduledCurrencyNow):
    await database.partnerCompany.update({
      where: { id: partnerId },
      data: {
        scheduledSettlementCurrency: "GBP",
        scheduledSettlementCurrencyEffectiveAt: new Date(Date.now() + 864000000), // 10 days in future
      },
    });

    const appliedInstantly = await currencyService.applyScheduledCurrencyNow(partnerId, adminUserId, {
      adminNotes: "Applied immediately by admin upon verbal request.",
    });
    assert.equal(appliedInstantly.preferredSettlementCurrency, "GBP");
    assert.equal(appliedInstantly.scheduledSettlementCurrency, null);
    assert.equal(appliedInstantly.scheduledSettlementCurrencyEffectiveAt, null);

    const partnerAppliedNotice = await database.notification.findFirst({
      where: {
        recipientUserId: partnerUserId,
        category: "FINANCE",
        title: { contains: "applied immediately" },
      },
    });
    assert.ok(partnerAppliedNotice);

    // 8. Test Admin Cancel Scheduled Currency Transition (cancelScheduledCurrency):
    await database.partnerCompany.update({
      where: { id: partnerId },
      data: {
        scheduledSettlementCurrency: "EUR",
        scheduledSettlementCurrencyEffectiveAt: new Date(Date.now() + 864000000), // 10 days in future
      },
    });

    const cancelledSchedule = await currencyService.cancelScheduledCurrency(partnerId, adminUserId, {
      adminNotes: "Cancelled by admin due to open pending invoices.",
    });
    assert.equal(cancelledSchedule.preferredSettlementCurrency, "GBP");
    assert.equal(cancelledSchedule.scheduledSettlementCurrency, null);
    assert.equal(cancelledSchedule.scheduledSettlementCurrencyEffectiveAt, null);

    const partnerCancelledNotice = await database.notification.findFirst({
      where: {
        recipientUserId: partnerUserId,
        category: "FINANCE",
        title: { contains: "cancelled" },
      },
    });
    assert.ok(partnerCancelledNotice);
    assert.match(partnerCancelledNotice.body, /cancelled by platform administration/i);
  } finally {
    await database.notification.deleteMany({
      where: { recipientUserId: { in: [partnerUserId, adminUserId] } },
    });
    await database.partnerCurrencyChangeRequest.deleteMany({
      where: { partnerCompanyId: partnerId },
    });
    await cleanupOwnedUsers(database, "deleteMany", {
      where: { id: { in: [partnerUserId, adminUserId] } },
    });
    await database.partnerCompany.deleteMany({
      where: { id: partnerId },
    });
  }
});
