import { cleanupOwnedUsers } from "../../test-support/owned-user-cleanup.js";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

const testDatabaseUrl = process.env["TEST_DATABASE_URL"];
const isolatedSchema = testDatabaseUrl
  ? new URL(testDatabaseUrl).searchParams.get("schema")?.startsWith("fp_test_")
  : false;

test("commercial rates remain dated versions and settlement currencies require an effective rate", {
  skip: !isolatedSchema,
}, async () => {
  if (!testDatabaseUrl) throw new Error("TEST_DATABASE_URL is required.");
  process.env["DATABASE_URL"] = testDatabaseUrl;

  const { database } = await import("../../database.js");
  const { PrismaCommercialFxRepository } = await import("./prisma-commercial-fx.repository.js");
  const { CommercialFxService, FxConfigurationError, PersistedCommercialRateProvider, convertUsdCents } =
    await import("./commercial-fx.service.js");
  const repository = new PrismaCommercialFxRepository();
  const service = new CommercialFxService(repository);
  const provider = new PersistedCommercialRateProvider(repository);
  const suffix = randomUUID().slice(0, 12);
  let actorId: string | undefined;

  try {
    const actor = await database.user.create({
      data: { name: "FX test admin", email: `fx-${suffix}@example.invalid`, role: "PLATFORM_ADMIN" },
    });
    actorId = actor.id;
    assert.equal((await provider.resolve("USD", new Date())).unitsPerUsd, "1.00000000");
    assert.equal((await service.listCurrencies()).find((item) => item.code === "EUR")?.isEnabled, false);
    await assert.rejects(service.setEnabled("EUR", true), FxConfigurationError);
    await assert.rejects(service.setRate("EUR", "0.91", "0.90", null, actorId), FxConfigurationError);

    const first = await service.setRate("EUR", "0.91000000", "0.90000000", "Test reference", actorId);
    assert.equal(first.unitsPerUsd, "0.91000000");
    assert.equal(first.referenceRate, "0.90000000");
    await service.setEnabled("EUR", true);
    const firstSnapshot = await provider.resolve("EUR", first.effectiveFrom);
    assert.equal(firstSnapshot.rateVersionId, first.id);
    assert.equal(convertUsdCents(10000, firstSnapshot.unitsPerUsd), 9100);

    const second = await service.setRate("EUR", "0.92000000", null, null, actorId);
    assert.notEqual(second.id, first.id);
    const versions = await service.history("EUR");
    assert.equal(versions.length, 2);
    assert.equal(versions[1]?.id, first.id);
    assert.equal(versions[1]?.effectiveTo?.getTime(), second.effectiveFrom.getTime());
    assert.equal((await provider.resolve("EUR", first.effectiveFrom)).rateVersionId, first.id);
    assert.equal((await provider.resolve("EUR", second.effectiveFrom)).rateVersionId, second.id);
    assert.equal(convertUsdCents(10000, (await provider.resolve("EUR", second.effectiveFrom)).unitsPerUsd), 9200);

    await service.setEnabled("EUR", false);
    await assert.rejects(provider.resolve("EUR", new Date()), FxConfigurationError);
    assert.equal((await service.history("EUR")).length, 2);
  } finally {
    await database.settlementCurrency.update({ where: { code: "EUR" }, data: { isEnabled: false } });
    await database.commercialFxRate.deleteMany({ where: { currencyCode: "EUR", createdByUserId: actorId ?? randomUUID() } });
    if (actorId) await cleanupOwnedUsers(database, "delete", { where: { id: actorId } });
    await database.$disconnect();
  }
});
