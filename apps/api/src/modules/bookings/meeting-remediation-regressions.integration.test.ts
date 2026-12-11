import { cleanupOwnedUsers } from "../../test-support/owned-user-cleanup.js";
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import express from "express";

const url = process.env["TEST_DATABASE_URL"];
test("Meeting remediation: scoped ranked search, guarded decisions and localized mail", {
  skip: !url || !/^fp_test_[a-z0-9_]+$/.test(new URL(url).searchParams.get("schema") ?? ""),
}, async t => {
  process.env["DATABASE_URL"] = url!;
  process.env["SMTP_HOST"] = "127.0.0.1";
  process.env["SMTP_PORT"] = "1";
  process.env["SMTP_FROM"] = "fixture@example.invalid";
  const { database: db, databaseSchemaSql } = await import("../../database.js");
  const { BookingLifecycleService } = await import("./booking-lifecycle.service.js");
  const { BookingExceptionService } = await import("./booking-exception-workflow.service.js");
  const { BookingQuoteService } = await import("./booking-quote.service.js");
  const { notifyBookingEvent } = await import("./booking-notifications.js");
  const { getPublicProductSelect, formatPublicTrip } = await import("../catalog/public-catalog.routes.js");
  const { mailDeliveryRoutes } = await import("../notifications/mail-delivery.routes.js");
  const { openData } = await import("../../sealed-data.js");
  const { uiMessageId } = await import("@fourth-piramida/localization");
  const tag = "R3_" + randomUUID().slice(0, 8).toUpperCase();
  const actor = await db.user.create({ data: { name: tag, email: `${tag}@example.invalid`, role: "PLATFORM_ADMIN" } });
  const company = await db.partnerCompany.create({ data: { legalName: tag, status: "ACTIVE" } });
  const other = await db.partnerCompany.create({ data: { legalName: tag + " other", status: "ACTIVE" } });
  const category = await db.productCategory.create({ data: { code: tag, name: tag } });
  await db.settlementCurrency.upsert({ where: { code: "USD" }, update: {}, create: { code: "USD", displayName: "US Dollar", isEnabled: true } });
  const product = await db.product.create({ data: { code: tag, name: tag, categoryId: category.id,
    serviceLocation: "Cairo", bookingUnit: "PER_PERSON", status: "PUBLISHED",
    basePrices: { create: { chargeUnit: "ADULT", amount: "80", createdByUserId: actor.id } } } });
  let sequence = 0;
  const booking = (extra: Record<string, unknown> = {}) => db.booking.create({ data: {
    partnerCompanyId: company.id, productId: product.id, officialReference: `${tag}-${++sequence}`,
    approvalStatus: "CONFIRMED", adultCount: 1, settlementCurrencyCode: "USD",
    createdByUserId: actor.id, updatedByUserId: actor.id, ...extra,
  } });
  const lifecycle = new BookingLifecycleService();
  const mailIds: string[] = [];
  const locale = "qa-" + tag.slice(3, 10).toLowerCase();
  let server: ReturnType<typeof createServer> | undefined;
  try {
    await t.test("exact matches rank before broad matches on both paged endpoints", async () => {
      const needle = tag + "rank";
      await db.booking.createMany({ data: Array.from({ length: 31 }, (_, i) => ({
        partnerCompanyId: company.id, productId: product.id, officialReference: `${tag}-AAA-${i}`,
        approvalStatus: "SUBMITTED", leadGuestName: needle + " guest", createdByUserId: actor.id, updatedByUserId: actor.id,
      })) });
      const exact = await booking({ officialReference: `${tag}-ZZZ`, partnerReference: needle, approvalStatus: "SUBMITTED" });
      await booking({ partnerCompanyId: other.id, partnerReference: needle });
      assert.equal((await lifecycle.unifiedPage(company.id, null, 10, { search: needle })).order[0], exact.id);
      assert.equal((await lifecycle.cursorPage(company.id, null, 10, true, { search: needle })).items[0]?.id, exact.id);
      const seen: string[] = [];
      let cursor: string | null = null;
      do {
        const page = await lifecycle.unifiedPage(company.id, cursor, 10, { search: needle });
        assert.equal(page.total, 32); seen.push(...page.order); cursor = page.nextCursor;
      } while (cursor);
      assert.equal(seen.length, 32); assert.equal(new Set(seen).size, 32);
      await assert.rejects(lifecycle.unifiedPage(other.id, exact.id, 10, { search: needle }), /page changed/);
      assert.equal((await lifecycle.unifiedPage(company.id, null, 10, { search: exact.id })).total, 1);
    });
    await t.test("all 1001 matches remain reachable, scoped filters agree with counts", async () => {
      const needle = tag + "large";
      await db.booking.createMany({ data: Array.from({ length: 1001 }, (_, i) => ({
        partnerCompanyId: company.id, productId: product.id, officialReference: `${tag}-LARGE-${i}`,
        leadGuestName: needle, approvalStatus: i % 2 ? "SUBMITTED" : "CONFIRMED",
        serviceDate: new Date("2099-01-01"), createdByUserId: actor.id, updatedByUserId: actor.id,
      })) });
      const seen = new Set<string>(); let count = 0, cursor: string | null = null;
      do {
        const page = await lifecycle.unifiedPage(company.id, cursor, 100, { search: needle });
        assert.equal(page.total, 1001); count += page.order.length; page.order.forEach(id => seen.add(id)); cursor = page.nextCursor;
      } while (cursor);
      assert.equal(count, 1001); assert.equal(seen.size, 1001);
      for (const status of ["CONFIRMED", "REVIEW", "DRAFTS", "COMPLETED", "EXCEPTIONS"] as const) {
        const page = await lifecycle.unifiedPage(company.id, null, 1000, { search: needle, status, serviceFrom: "2099-01-01", serviceTo: "2099-01-01" });
        assert.equal(page.order.length, page.total);
      }
    });
    await t.test("missing metadata, replaced case and stale booking version cannot decide", async () => {
      const start = new Date(Date.now() - 3600000);
      const row = await booking({ businessRulesVersion: 2, serviceStartsAt: start, serviceEndsAt: new Date(Date.now() + 3600000) });
      await db.bookingCommercialSnapshot.create({ data: { bookingId: row.id, baseUsdAmount: "80", addonUsdAmount: "0", discountUsdAmount: "0",
        finalUsdAmount: "80", settlementCurrencyCode: "USD", settlementAmount: "80", unitsPerUsd: "1", confirmedByUserId: actor.id,
        details: { requirements: { documents: [], roomNumber: false }, exceptionPolicy: { serviceStartsAt: start.toISOString(),
          rules: [{ kind: "CANCELLATION", minimumHoursBeforeService: 0, chargeKind: "FULL", chargeValue: "0.00" }] } } } });
      const service = new BookingExceptionService();
      const request = () => service.request(row.id, company.id, "CANCELLATION", actor.id, "Fictional late cancellation for concurrency verification", undefined, new Date(), undefined, undefined, undefined, undefined, undefined, row.version);
      const first = await request(); await service.withdraw(row.id, company.id, actor.id, "Replace this fictional request", { caseId: first.id, expectedVersion: row.version });
      const second = await request();
      await assert.rejects(
        // @ts-expect-error Exercise a legacy runtime caller rather than a valid typed call.
        service.decide(row.id, actor.id, "APPLY", null, null), /specific case ID/);
      await assert.rejects(service.decide(row.id, actor.id, "APPLY", null, null, undefined, { caseId: first.id, expectedVersion: row.version }), /no longer pending/);
      await db.booking.update({ where: { id: row.id }, data: { version: { increment: 1 } } });
      await assert.rejects(service.decide(row.id, actor.id, "APPLY", null, null, undefined, { caseId: second.id, expectedVersion: row.version }), /version has changed/);
      assert.equal((await db.bookingExceptionCase.findUniqueOrThrow({ where: { id: second.id } })).status, "PENDING");
      const decided = await service.decide(row.id, actor.id, "APPLY", null, null, undefined, { caseId: second.id, expectedVersion: row.version + 1 });
      assert.equal(decided.id, second.id); assert.notEqual(decided.status, "PENDING");
    });
    await t.test("public mandatory option total equals the actual booking quote", async () => {
      const group = await db.productOptionGroup.create({ data: { productId: product.id, code: "ENTRY", label: "Entry", isRequired: true, selectionMode: "SINGLE" } });
      const choice = await db.productOptionChoice.create({ data: { groupId: group.id, code: "ONLY", label: "Entry", basePrices: { create: [
        { unit: "ADULT", amount: "15", createdByUserId: actor.id }, { unit: "BOOKING", amount: "10", createdByUserId: actor.id },
      ] } } });
      const row = await booking({ serviceDate: new Date("2099-01-01"), selectedOptionChoiceIds: [choice.id] });
      const quoted = await new BookingQuoteService().quote(row.id, null);
      const shown = formatPublicTrip(await db.product.findUniqueOrThrow({ where: { id: product.id }, select: getPublicProductSelect() }), "en", "en");
      assert.equal(quoted.finalUsdAmount, "105.00"); assert.equal(shown.fromPrice?.amount, quoted.finalUsdAmount);
    });
    await t.test("localized pickup producer and purged sent list retain canonical category", async () => {
      await db.platformLanguage.upsert({ where: { code: "en" }, update: {}, create: { code: "en", name: "English", nativeName: "English", isSource: true, isDefault: true, isEnabled: true } });
      await db.platformLanguage.create({ data: { code: locale, name: "Test locale", nativeName: "Test locale", isEnabled: true } });
      const recipient = await db.user.create({ data: { name: tag + " recipient", email: `${tag}-recipient@example.invalid`, role: "PARTNER_ADMIN", partnerCompanyId: company.id, preferredLanguageCode: locale } });
      const subject = "موعد التجمع للمغادرة";
      await db.uiTranslation.create({ data: { languageCode: locale, key: uiMessageId("Pickup arranged by admin"), value: subject, updatedByUserId: actor.id } });
      const row = await booking();
      const before = await db.outboundMail.findMany({ select: { id: true } });
      await db.$transaction(tx => notifyBookingEvent(tx, row, randomUUID(), "Pickup arranged by admin", "PARTNER", "Fictional guest instructions", false, "PICKUP"));
      const pending = await db.outboundMail.findMany({ where: { id: { notIn: before.map(mail => mail.id) }, envelope: { not: null } } });
      const matches = pending.filter(mail => JSON.parse(openData(mail.envelope!, "mail-outbox")).to === recipient.email);
      assert.equal(matches.length, 1);
      const mail = matches[0]!;
      mailIds.push(mail.id);
      const envelope = JSON.parse(openData(mail.envelope!, "mail-outbox"));
      assert.equal(envelope.to, recipient.email); assert.equal(envelope.subject, subject);
      assert.equal(envelope.classification, "OPERATIONAL"); assert.equal(envelope.businessCategory, "PICKUP");
      const app = express(); app.use((_req, res, next) => { res.locals["authSession"] = { user: actor, session: { id: "test" } }; next(); }); app.use("/mail", mailDeliveryRoutes);
      server = createServer(app); await new Promise<void>(resolve => server!.listen(0, "127.0.0.1", resolve));
      const endpoint = `http://127.0.0.1:${(server.address() as { port: number }).port}/mail`;
      const listed = async () => { const response = await fetch(endpoint); assert.equal(response.status, 200); return (await response.json() as { data: { items: { id: string; category: string; classification: string }[] } }).data.items.find(item => item.id === mail.id)!; };
      assert.equal((await listed()).category, "PICKUP");
      assert.equal((await (await fetch(`${endpoint}/${mail.id}/preview`)).json() as { data: { category: string } }).data.category, "PICKUP");
      await db.administrativeAuditEvent.create({ data: { entityType: "OUTBOUND_MAIL", entityId: mail.id, category: "COMMUNICATIONS", action: "EMAIL_SENT", detail: JSON.stringify({ to: envelope.to, subject, classification: "OPERATIONAL", businessCategory: envelope.businessCategory }) } });
      await db.outboundMail.update({ where: { id: mail.id }, data: { status: "SENT", envelope: null } });
      assert.equal((await listed()).category, "PICKUP"); assert.equal((await listed()).classification, "OPERATIONAL");
      assert.equal((await (await fetch(`${endpoint}/${mail.id}/preview`)).json() as { data: { category: string } }).data.category, "PICKUP");
    });
  } finally {
    if (server) await new Promise<void>(resolve => server!.close(() => resolve()));
    await db.outboundMail.deleteMany({ where: { id: { in: mailIds } } });
    // Cleanup only these fixtures in the disposable schema. Keep immutable
    // guards and cleanup in one transaction so a failure restores every guard.
    const bookingIds = (await db.booking.findMany({ where: { partnerCompanyId: { in: [company.id, other.id] } }, select: { id: true } })).map(row => row.id);
    await db.$transaction(async tx => {
      const guards = [
        ["ledger_entries", "ledger_entries_immutable_guard"],
        ["booking_commercial_snapshots", "booking_financial_snapshot_no_update_delete"],
        ["booking_exception_cases", "booking_exception_case_final_guard"],
      ] as const;
      for (const [table, trigger] of guards) await tx.$executeRawUnsafe(`ALTER TABLE ${databaseSchemaSql}.${table} DISABLE TRIGGER ${trigger}`);
      await tx.ledgerEntry.deleteMany({ where: { bookingId: { in: bookingIds } } });
      await tx.bookingExceptionCase.deleteMany({ where: { bookingId: { in: bookingIds } } });
      await tx.bookingCommercialSnapshot.deleteMany({ where: { bookingId: { in: bookingIds } } });
      for (const [table, trigger] of guards) await tx.$executeRawUnsafe(`ALTER TABLE ${databaseSchemaSql}.${table} ENABLE TRIGGER ${trigger}`);
    });
    await db.booking.deleteMany({ where: { partnerCompanyId: { in: [company.id, other.id] } } });
    await db.productOptionBasePrice.deleteMany({ where: { choice: { group: { productId: product.id } } } });
    await db.productOptionChoice.deleteMany({ where: { group: { productId: product.id } } });
    await db.productOptionGroup.deleteMany({ where: { productId: product.id } });
    await db.productBasePrice.deleteMany({ where: { productId: product.id } });
    await db.product.deleteMany({ where: { categoryId: category.id } });
    await db.productCategory.delete({ where: { id: category.id } });
    await db.uiTranslation.deleteMany({ where: { languageCode: locale } });
    await cleanupOwnedUsers(db, "deleteMany", { where: { OR: [{ id: actor.id }, { partnerCompanyId: company.id }] } });
    await db.partnerCompany.deleteMany({ where: { id: { in: [company.id, other.id] } } });
    await db.platformLanguage.deleteMany({ where: { code: locale } });
    await db.$disconnect();
  }
});
