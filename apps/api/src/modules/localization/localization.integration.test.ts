import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import test from "node:test";

const testUrl = process.env["TEST_DATABASE_URL"];
const isolated = testUrl ? new URL(testUrl).searchParams.get("schema")?.startsWith("fp_test_") : false;

test("dynamic languages, JSON imports, revisions, preferences, and fallback", { skip: !isolated }, async () => {
  if (!testUrl) throw new Error("An isolated TEST_DATABASE_URL is required.");
  process.env["DATABASE_URL"] = testUrl;
  const { database } = await import("../../database.js");
  const { uiCatalog } = await import("@fourth-piramida/localization/catalog");
  const { createUiTranslator } = await import("@fourth-piramida/localization");
  const { LocalizationService, LocalizationError } = await import("./localization.service.js");
  const { withPaymentMethodNames } = await import("./business-labels.js");
  const service = new LocalizationService();
  const script = randomUUID().replaceAll("-", "").slice(0, 4)
    .replace(/[0-9]/g, (digit) => String.fromCharCode(97 + Number(digit)));
  const code = new Intl.Locale(`es-${script}-419`).toString();
  const methodCode = `LOC_${randomUUID().replaceAll("-", "").slice(0, 16).toUpperCase()}`;
  const user = await database.user.create({ data: {
    name: "Language Admin", email: `language-${randomUUID()}@example.invalid`, role: "PLATFORM_ADMIN",
  } });
  try {
    const created = await service.createLanguage({ code, name: "Spanish", nativeName: "Español", direction: "LTR" }, user.id);
    assert.equal(created.isEnabled, false);
    assert.equal(created.requireBusinessContent, true);
    await assert.rejects(service.setPreference(user.id, code), LocalizationError);

    const languageEntry = uiCatalog.find((entry) => entry.source === "Language");
    const parameterEntry = uiCatalog.find((entry) => entry.source === "Imported {count} translations.");
    assert.ok(languageEntry && parameterEntry);
    const template = await service.template(code, { missingOnly: true, limit: 200 });
    assert.equal(template.locale, code);
    assert.ok(Object.keys(template.messages).length <= 200);
    const partial = { format: "fourth-piramida-ui-v1" as const, locale: code,
      messages: { [languageEntry.id]: { source: languageEntry.source, translation: "Idioma" },
        [parameterEntry.id]: { source: parameterEntry.source,
          translation: "Se importaron {count} traducciones." } } };
    assert.deepEqual((await service.importJson(partial, user.id)).imported, 2);
    assert.equal((await service.importJson(partial, user.id)).imported, 0);
    await assert.rejects(service.importJson({ ...partial, messages: {
      [parameterEntry.id]: { source: parameterEntry.source, translation: "Importadas traducciones." },
    } }, user.id), LocalizationError);
    await assert.rejects(service.importJson({ ...partial, messages: {
      [languageEntry.id]: { source: "Outdated source", translation: "Idioma" },
    } }, user.id), LocalizationError);

    await assert.rejects(service.updateLanguage(code, { isEnabled: true }), (error: unknown) =>
      error instanceof LocalizationError && error.status === 409 && /interface translations/.test(error.message));
    await assert.rejects(service.updateLanguage(code, { isDefault: true }), LocalizationError);
    assert.equal((await database.platformLanguage.findUniqueOrThrow({ where: { code } })).isEnabled, false);
    const firstPage = await service.catalogPageFor(code, { search: "", missingOnly: false,
      page: 1, pageSize: 40 });
    assert.equal(firstPage.entries.length, 40);
    const missingPage = await service.catalogPageFor(code, { search: "", missingOnly: true, page: 1, pageSize: 40 });
    assert.equal(missingPage.matchingTotal, firstPage.total - 2);
    // The interface catalog exceeds one bounded import. Finish each missing-only
    // batch rather than assuming a 10,000-message template contains every key.
    for (let batch = 0; ; batch++) {
      assert.ok(batch < 10, "Missing translation batches must make progress");
      const complete = await service.template(code, { missingOnly: true, limit: 10000 });
      if (!Object.keys(complete.messages).length) break;
      await service.importJson({ ...complete, messages: Object.fromEntries(Object.entries(complete.messages)
        .map(([key, item]) => [key, { ...item, translation: `Traducción: ${item.source}` }])) }, user.id);
    }
    const total = (await service.catalogFor(code)).total;
    const revisions = await database.uiTranslationRevision.count({ where: { languageCode: code } });
    assert.equal((await service.catalogFor(code)).translated, total);
    await service.updateLanguage(code, { isEnabled: true });
    await service.setPreference(user.id, code);
    const boot = await service.bootstrap(null, user.id);
    assert.equal(boot.locale, code);
    assert.equal(boot.messages[languageEntry.id], "Idioma");
    const { createApp } = await import("../../app.js");
    const server = createServer(createApp());
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    try {
      const address = server.address() as AddressInfo;
      const response = await fetch(`http://127.0.0.1:${address.port}/api/localization/bootstrap`,
        { headers: { cookie: `fp_locale=${encodeURIComponent(code)}` } });
      assert.equal(response.status, 200);
      assert.equal(((await response.json()) as { data: { locale: string } }).data.locale, code);
      const normalized = await fetch(`http://127.0.0.1:${address.port}/api/localization/metadata?locale=${code.toUpperCase()}`);
      assert.equal(normalized.status, 200);
      assert.equal(((await normalized.json()) as { data: { locale: string } }).data.locale, code);
      const metadataResponse = await fetch(`http://127.0.0.1:${address.port}/api/localization/metadata?locale=${code}`);
      const metadata = (await metadataResponse.json()) as { data: { catalogVersion: string; messages?: unknown } };
      assert.equal(metadata.data.messages, undefined);
      const catalogResponse = await fetch(`http://127.0.0.1:${address.port}/api/localization/catalog?locale=${code}&version=${metadata.data.catalogVersion}`);
      assert.equal(catalogResponse.headers.get("cache-control"), "public, max-age=300, must-revalidate");
      assert.equal(((await catalogResponse.json()) as { data: { messages: Record<string, string> } }).data.messages[languageEntry.id], "Idioma");
    } finally { await new Promise<void>((resolve) => server.close(() => resolve())); }
    assert.equal((await service.catalogFor(code)).translated, total);
    assert.equal(firstPage.matchingTotal, firstPage.total);
    assert.ok(JSON.stringify(firstPage).length < JSON.stringify(await service.catalogFor(code)).length / 10);
    const searched = await service.catalogPageFor(code, { search: "Imported {count}", missingOnly: false,
      page: 1, pageSize: 40 });
    assert.deepEqual(searched.entries.map(entry => entry.source).sort(), ["Imported {count} translation.", "Imported {count} translations."]);
    assert.equal((await service.template(code, { missingOnly: false, limit: 10000 })).messages[languageEntry.id]?.translation, "Idioma");
    assert.equal((await database.uiTranslationRevision.count({ where: { languageCode: code } })), revisions);
    await service.saveTranslation(code, languageEntry.id, "Lengua", user.id);
    const revised = await service.metadata(code, user.id);
    assert.notEqual(revised.catalogVersion, boot.catalogVersion);
    await assert.rejects(service.messageCatalog(code, boot.catalogVersion), LocalizationError);
    assert.equal((await service.messageCatalog(code, revised.catalogVersion)).messages[languageEntry.id], "Lengua");
    assert.equal((await database.uiTranslationRevision.count({ where: { languageCode: code } })), revisions + 1);
    const methodName = `Local transfer ${methodCode}`;
    await database.paymentMethod.create({ data: { code: methodCode, name: methodName, createdByUserId: user.id } });
    const dynamic = (await service.catalogFor(code)).entries.find((entry) => entry.source === methodName);
    assert.ok(dynamic);
    assert.equal(dynamic.translation, null);
    assert.equal((await service.importJson({ format: "fourth-piramida-ui-v1", locale: code,
      messages: { [dynamic.id]: { source: methodName, translation: `Transferencia ${methodCode}` } } }, user.id)).imported, 1);
    assert.equal((await service.bootstrap(code, user.id)).messages[dynamic.id], undefined);
    assert.deepEqual(await withPaymentMethodNames([{ name: methodName }], code), [{ name: methodName, localizedName: `Transferencia ${methodCode}` }]);
    const originalDefault = (await service.languages()).find((item) => item.isDefault)?.code;
    assert.ok(originalDefault);
    await service.updateLanguage(code, { isDefault: true });
    const sourceCode = (await service.languages()).find((item) => item.isSource)?.code;
    assert.ok(sourceCode);
    const sourceBootstrap = await service.bootstrap(sourceCode, user.id);
    const translateSource = createUiTranslator(sourceBootstrap.messages, sourceBootstrap.templates);
    assert.equal(translateSource(languageEntry.source), languageEntry.source);
    assert.equal(translateSource("Imported 3 translations."), "Imported 3 translations.");
    assert.equal((await service.bootstrap(code, user.id)).messages[languageEntry.id], "Lengua");
    const newUser = await database.user.create({ data: {
      name: "New Language User", email: `new-language-${randomUUID()}@example.invalid`, role: "PLATFORM_ADMIN",
    } });
    assert.equal(newUser.preferredLanguageCode, code);
    await service.updateLanguage(originalDefault, { isDefault: true });
    await service.updateLanguage(code, { isEnabled: false });
    assert.equal((await service.bootstrap(null, user.id)).locale, originalDefault);
    assert.equal((await database.uiTranslation.count({ where: { languageCode: code } })), total + 1);
  } finally {
    await database.paymentMethod.deleteMany({ where: { code: methodCode } }).catch(() => undefined);
    await database.uiTranslationRevision.deleteMany({ where: { languageCode: code } }).catch(() => undefined);
    // Revision rows are intentionally immutable. Keep the language and user test records in the isolated schema.
    await database.$disconnect();
  }
});
