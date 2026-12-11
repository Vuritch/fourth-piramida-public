import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

const url = process.env["TEST_DATABASE_URL"];
const isolated = Boolean(url && new URL(url).searchParams.get("schema")?.startsWith("fp_test_"));

test("language publishing checks valid UI messages and all published product content", { skip: !isolated }, async () => {
  process.env["DATABASE_URL"] = url!;
  const { database } = await import("../../database.js");
  const { LocalizationService, LocalizationError } = await import("./localization.service.js");
  const { uiMessageId, canonicalLanguageCode } = await import("@fourth-piramida/localization");
  const service = new LocalizationService();
  const code = canonicalLanguageCode(`qab-${String(Math.floor(Math.random() * 1000)).padStart(3, "0")}`);
  const unique = randomUUID();
  const fixtureCode = `PUBLISH_${unique.replaceAll("-", "").toUpperCase()}`;
  const admin = await database.user.create({ data: { name: "Publishing fixture", email: `${unique}@example.invalid`, role: "PLATFORM_ADMIN" } });
  const source = await database.platformLanguage.findFirstOrThrow({ where: { isSource: true } });
  const category = await database.productCategory.create({ data: { code: fixtureCode, name: `Category ${unique}` } });
  const product = await database.product.create({ data: { code: fixtureCode, name: `Product ${unique}`, serviceLocation: "Cairo",
    categoryId: category.id, bookingUnit: "PER_GROUP", status: "PUBLISHED", translations: { create: {
      locale: source.code, name: `Product ${unique}`, shortDescription: "Short source",
      included: ["Lunch"], pickupInformation: "Lobby pickup", cancellationCopy: "Free until yesterday",
    } } } });
  try {
    await service.createLanguage({ code, name: "Publishing fixture", nativeName: "Fixture", direction: "RTL" }, admin.id);
    for (let batch = 0; ; batch++) {
      assert.ok(batch < 10, "Missing translation batches must make progress");
      const template = await service.template(code, { missingOnly: true, limit: 10000 });
      if (!Object.keys(template.messages).length) break;
      await service.importJson({ ...template, messages: Object.fromEntries(Object.entries(template.messages).map(([key, item]) =>
        [key, { ...item, translation: `ترجمة ${item.source}` }])) }, admin.id);
    }
    assert.equal((await service.catalogFor(code)).completenessPercent, 100);
    const saveKey = uiMessageId("Save");
    await service.saveTranslation(code, saveKey, "Save", admin.id);
    assert.equal((await service.catalogFor(code)).reviewRequired, 1);
    await assert.rejects(service.updateLanguage(code, { isEnabled: true }), /Review 1 translations/);
    await service.saveTranslation(code, saveKey, "Save", admin.id, "Save", true);
    assert.equal((await service.catalogFor(code)).reviewRequired, 0);
    await assert.rejects(service.updateLanguage(code, { isEnabled: true }), (error: unknown) =>
      error instanceof LocalizationError && /published products/.test(error.message));
    await database.productCategoryTranslation.create({ data: { categoryId: category.id, locale: code, name: "Translated category" } });
    await database.productTranslation.create({ data: { productId: product.id, locale: code,
      name: "Translated product", shortDescription: "Translated short" } });
    await assert.rejects(service.updateLanguage(code, { isDefault: true }), LocalizationError);
    await database.productTranslation.update({ where: { productId_locale: { productId: product.id, locale: code } }, data: {
      included: ["Translated lunch"], pickupInformation: "Translated pickup", cancellationCopy: "Translated cancellation",
    } });
    assert.equal((await service.catalogFor(code)).businessCoverage.complete, true);
    const key = uiMessageId("Imported {count} translations.");
    await database.uiTranslation.update({ where: { languageCode_key: { languageCode: code, key } }, data: { value: "Invalid legacy translation" } });
    assert.equal((await service.catalogFor(code)).translated, (await service.catalogFor(code)).total - 1);
    await assert.rejects(service.updateLanguage(code, { isEnabled: true }), LocalizationError);
    await service.saveTranslation(code, key, "Imported {count} fixture translations.", admin.id);
    await service.updateLanguage(code, { isEnabled: true });
    const bootstrap = await service.bootstrap(code, admin.id);
    assert.equal(bootstrap.messages[uiMessageId(product.name)], undefined);
    assert.equal(bootstrap.messages[uiMessageId(category.name)], undefined);
    assert.ok(bootstrap.templates.length > 0);
  } finally {
    await service.updateLanguage(code, { isEnabled: false }).catch(() => undefined);
    await database.productTranslation.deleteMany({ where: { productId: product.id } });
    await database.product.delete({ where: { id: product.id } });
    await database.productCategoryTranslation.deleteMany({ where: { categoryId: category.id } });
    await database.productCategory.delete({ where: { id: category.id } });
    await database.$disconnect();
  }
});
