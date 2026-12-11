import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
const url = process.env["TEST_DATABASE_URL"], schema = url ? new URL(url).searchParams.get("schema") : null;
const isolated = schema && /^fp_test_[a-z0-9_]+$/.test(schema);
test("daily FX freezes collections, preserves partner excess credit and rejects stale fallback rates", { skip: !isolated }, async () => {
  process.env["DATABASE_URL"] = url!;
  const { database } = await import("../../database.js");
  const { LiveFxService } = await import("./live-fx.service.js");
  const { CustomerCollectionService } = await import("./customer-collection.service.js");
  const { BookingCompletionService } = await import("./booking-completion.service.js");
  const suffix = randomUUID().replaceAll("-", "").toUpperCase(), providerName = `TEST_${suffix}`;
  const actor = await database.user.create({ data: { name: "FX admin", email: `fx-${suffix}@example.invalid`, role: "PLATFORM_ADMIN" } });
  const partner = await database.partnerCompany.create({ data: { legalName: `FX ${suffix}`, status: "ACTIVE" } });
  const method = await database.paymentMethod.create({ data: { code: `FX_${suffix}`, name: "FX collection", forCustomerCollection: true, createdByUserId: actor.id } });
  const at = new Date(), earlier = new Date(at.getTime() - 3600000);
  const booking = await database.booking.create({ data: { businessRulesVersion: 2, partnerCompanyId: partner.id,
    approvalStatus: "CONFIRMED", completionStatus: "COMPLETED", serviceStartsAt: new Date(at.getTime() - 86400000),
    serviceEndsAt: earlier, operationalCompletedAt: earlier, adultCount: 2, customerCollectionMode: "FOURTH_PIRAMIDA", customerCurrencyCode: "EUR", settlementCurrencyCode: "USD",
    expectedFpCollectionAmount: "126", createdByUserId: actor.id, updatedByUserId: actor.id } });
  await database.bookingCommercialSnapshot.create({ data: { bookingId: booking.id, baseUsdAmount: "100", addonUsdAmount: "0", discountUsdAmount: "0", finalUsdAmount: "100",
    settlementAmount: "100", settlementCurrencyCode: "USD", unitsPerUsd: "1", confirmedByUserId: actor.id, details: {} } });
  let fetched = 0;
  const fx = new LiveFxService({ async fetchRates(when) { fetched++; return { provider: providerName, source: "https://example.invalid/rates", base: "USD", rateTimestamp: earlier,
    fetchedAt: when, nextUpdateAt: new Date(when.getTime() + 86400000), rates: { EUR: "0.90000000", GBP: "0.80000000", EGP: "50.00000000" } }; } });
  const collections = new CustomerCollectionService(fx);
  try {
    await fx.refresh(at, true); await fx.refresh(at); assert.equal(fetched, 1);
    const bounded = new LiveFxService({ async fetchRates() { throw new Error("offline"); } }, 48);
    assert.ok(await bounded.rate("EUR", new Date(earlier.getTime() + 24 * 3600000)));
    await assert.rejects(bounded.rate("EUR", new Date(earlier.getTime() + 24 * 3600000 + 1)), /fresh FX rate/);
    const input = { requestId: randomUUID(), bookingId: booking.id, scopePartnerCompanyId: null,
      collector: "FOURTH_PIRAMIDA" as const, kind: "PAYMENT" as const, amount: "126.00", currencyCode: "EUR", methodCode: method.code,
      occurredAt: at, reference: null, note: null, actorId: actor.id };
    const collection = await collections.record(input);
    const conversion = await database.bookingCustomerCollectionConversion.findUniqueOrThrow({ where: { collectionId: collection.id } });
    assert.equal(conversion.settlementSignedAmount.toFixed(2), "140.00");
    assert.equal(conversion.unitsPerSource.toFixed(8), "1.11111111"); assert.ok(conversion.liveFxObservationId);
    assert.equal((await new BookingCompletionService().complete(booking.id, actor.id)).status, "COMPLETED");
    const ledger = await database.ledgerEntry.findMany({ where: { bookingId: booking.id } });
    assert.equal(ledger.reduce((sum, entry) => sum + Number(entry.signedAmount), 0), 0);
    await assert.rejects(fx.override("EUR", "1", "", actor.id));
    const override = await fx.override("EUR", "1.20000000", "Exceptional approved bank conversion", actor.id);
    assert.equal((await fx.rate("EUR", new Date())).id, override.id);
    const unavailable = new LiveFxService({ async fetchRates() { throw new Error("offline"); } });
    assert.equal((await unavailable.ensureRate("EUR")).id, override.id);
    assert.equal((await collections.record(input)).id, collection.id);
    assert.equal((await database.bookingCustomerCollectionConversion.findUniqueOrThrow({ where: { collectionId: collection.id } })).unitsPerSource.toFixed(8), "1.11111111");
    await assert.rejects(unavailable.rate("EUR", new Date(at.getTime() + 49 * 3600000)));
    await assert.rejects(database.liveFxObservation.update({ where: { id: override.id }, data: { unitsPerBase: "2" } }));
    await assert.rejects(database.bookingCustomerCollectionConversion.update({ where: { collectionId: collection.id }, data: { unitsPerSource: "2" } }));
    assert.equal(await database.administrativeAuditEvent.count({ where: { entityId: override.id, action: "FX_RATE_OVERRIDDEN" } }), 1);
    const corrected = await collections.correct(booking.id, collection.id, actor.id, { requestId: randomUUID(), amount: "27.00", reason: "Correct actual collection using the original frozen exchange rate" }) as { replacementCollectionId: string };
    const correctedFx = await database.bookingCustomerCollectionConversion.findUniqueOrThrow({ where: { collectionId: corrected.replacementCollectionId } });
    assert.equal(correctedFx.unitsPerSource.toFixed(8), "1.11111111");
    assert.equal(correctedFx.settlementSignedAmount.toFixed(2), "30.00");
    assert.equal((await database.ledgerEntry.aggregate({ where: { bookingId: booking.id }, _sum: { signedAmount: true } }))._sum.signedAmount?.toFixed(2), "70.00");
  } finally {
      // The harness drops this suite's owned schema, including immutable journal fixtures.
      await database.$disconnect();
    }
  });
