import { cleanupOwnedUsers } from "../../test-support/owned-user-cleanup.js";
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

test("complete translation packages preserve content, reject stale changes, and roll back atomically", async t => {
  const url = process.env["TEST_DATABASE_URL"];
  if (!url || !/^fp_test_[a-z0-9_]+$/.test(new URL(url).searchParams.get("schema") ?? "")) throw new Error("An owned isolated test schema is required.");
  process.env["DATABASE_URL"] = url;
  const { database: db } = await import("../../database.js");
  const { LocalizationService, LocalizationError } = await import("./localization.service.js");
  const { exportTranslationPackage, importTranslationPackage } = await import("./translation-package.service.js");
  const { uiMessageId, businessMessageId, canonicalLanguageCode } = await import("@fourth-piramida/localization");
  const service = new LocalizationService(), tag = randomUUID(), language = canonicalLanguageCode(`fr-${String(Math.floor(Math.random() * 1000)).padStart(3, "0")}`);
  const admin = await db.user.create({ data: { name: "Settings language fixture", email: `settings-${tag}@example.invalid`, role: "PLATFORM_ADMIN" } });
  const source = await db.platformLanguage.findFirstOrThrow({ where: { isSource: true } });
  const fixtureCode = `SET_${tag.replaceAll("-", "").toUpperCase()}`;
  const category = await db.productCategory.create({ data: { code: fixtureCode, name: `Source category ${tag}` } });
  const product = await db.product.create({ data: { code: fixtureCode, name: "Save", categoryId: category.id, bookingUnit: "PER_PERSON", status: "PUBLISHED", serviceLocation: "Cairo", translations: { create: { locale: source.code, name: "Save", shortDescription: "A full tour", pickupInformation: "Meet at {time}", cancellationCopy: "Source cancellation", highlights: ["First sight", "Second sight"], included: ["Lunch"], notIncluded: ["Drinks"] } } } });
  const conflict = (error: unknown) => error instanceof LocalizationError && error.status === 409;
  try {
    await service.createLanguage({ code: language, name: "French fixture", nativeName: "Français", direction: "LTR" }, admin.id);
    await t.test("export includes every structured field and keeps names in content sections", async () => {
      const pack = await exportTranslationPackage(language);
      assert.equal(pack.products[product.id]!.source.pickupInformation, "Meet at {time}");
      assert.deepEqual(pack.products[product.id]!.source.notIncluded, ["Drinks"]);
      assert.deepEqual(pack.products[product.id]!.source.highlights, ["First sight", "Second sight"]);
      assert.equal(pack.products[product.id]!.expectedUpdatedAt, null);
      assert.ok(pack.messages[uiMessageId("Invalid code")]);
      assert.equal(pack.messages[uiMessageId("Save")]?.source, "Save");
      assert.equal(pack.products[product.id]!.source.name, "Save");
      await assert.rejects(service.updateLanguage(language, { isEnabled: true }), conflict);
    });
    await t.test("a combined import translates live content independently of interface labels and source columns", async () => {
      const pack = await exportTranslationPackage(language);
      pack.products = { [product.id]: { ...pack.products[product.id]!, translation: { name: "Visite française", shortDescription: "Une visite complète", pickupInformation: "Rendez-vous à {time}", cancellationCopy: "Conditions d’annulation", highlights: ["Premier site", "Deuxième site"], included: ["Déjeuner"], notIncluded: ["Boissons"] } } };
      pack.categories = { [category.id]: { ...pack.categories[category.id]!, translation: { name: "Catégorie française" } } };
      pack.messages = { [uiMessageId("Save")]: { ...pack.messages[uiMessageId("Save")]!, translation: "Enregistrer" } };
      const before = await db.product.findUniqueOrThrow({ where: { id: product.id } });
      const result = await importTranslationPackage(pack, admin.id);
      assert.deepEqual([result.imported, result.importedContent], [1, 2]);
      const translated = await db.productTranslation.findUniqueOrThrow({ where: { productId_locale: { productId: product.id, locale: language } } });
      assert.equal(translated.pickupInformation, "Rendez-vous à {time}");
      assert.deepEqual(translated.included, ["Déjeuner"]);
      const catalog = await service.catalogFor(language);
      assert.equal(catalog.entries.find(entry => entry.id === uiMessageId("Save"))?.translation, "Enregistrer");
      assert.deepEqual(await db.product.findUniqueOrThrow({ where: { id: product.id } }), before);
    });
    await t.test("a bad UI placeholder rolls back otherwise valid content changes", async () => {
      const pack = await exportTranslationPackage(language), before = await db.productTranslation.findUniqueOrThrow({ where: { productId_locale: { productId: product.id, locale: language } } });
      pack.products = { [product.id]: { ...pack.products[product.id]!, translation: { ...pack.products[product.id]!.translation, shortDescription: "Must roll back" } } }; pack.categories = {};
      const key = uiMessageId("Imported {count} translations."); pack.messages = { [key]: { ...pack.messages[key]!, translation: "Missing placeholder" } };
      await assert.rejects(importTranslationPackage(pack, admin.id), LocalizationError);
      assert.deepEqual(await db.productTranslation.findUniqueOrThrow({ where: { productId_locale: { productId: product.id, locale: language } } }), before);
    });
    await t.test("two concurrent edits with one expected value have one winner and truthful revision history", async () => {
      const key = uiMessageId("Save"), before = await db.uiTranslationRevision.count({ where: { languageCode: language, key } });
      const results = await Promise.allSettled(["Sauvegarder A", "Sauvegarder B"].map(value => service.saveTranslation(language, key, value, admin.id, "Enregistrer")));
      assert.equal(results.filter(row => row.status === "fulfilled").length, 1);
      assert.equal(results.filter(row => row.status === "rejected" && conflict(row.reason)).length, 1);
      assert.equal(await db.uiTranslationRevision.count({ where: { languageCode: language, key } }), before + 1);
      const latest = await db.uiTranslationRevision.findFirstOrThrow({ where: { languageCode: language, key }, orderBy: { createdAt: "desc" } });
      assert.equal(latest.previousValue, "Enregistrer");
    });
    await t.test("a stale UI batch fails atomically and does not save unrelated rows", async () => {
      const key = uiMessageId("Save"), other = uiMessageId("Retry");
      await assert.rejects(service.importJson({ format: "fourth-piramida-ui-v1", locale: language, messages: { [key]: { source: "Save", translation: "Stale overwrite", expectedValue: "Enregistrer" }, [other]: { source: "Retry", translation: "Réessayer", expectedValue: null } } }, admin.id), conflict);
      assert.equal(await db.uiTranslation.findUnique({ where: { languageCode_key: { languageCode: language, key: other } } }), null);
    });
    await t.test("stale tour translations and changed source content cannot be overwritten", async () => {
      const pack = await exportTranslationPackage(language); pack.messages = {}; pack.categories = {}; pack.products = { [product.id]: pack.products[product.id]! };
      pack.products[product.id]!.translation.shortDescription = "Stale proposed description";
      await db.productTranslation.update({ where: { productId_locale: { productId: product.id, locale: language } }, data: { shortDescription: "Newer saved description" } });
      await assert.rejects(importTranslationPackage(pack, admin.id), conflict);
      assert.equal((await db.productTranslation.findUniqueOrThrow({ where: { productId_locale: { productId: product.id, locale: language } } })).shortDescription, "Newer saved description");
      const fresh = await exportTranslationPackage(language); fresh.messages = {}; fresh.categories = {}; fresh.products = { [product.id]: fresh.products[product.id]! }; fresh.products[product.id]!.translation.shortDescription = "New proposal";
      await db.productTranslation.update({ where: { productId_locale: { productId: product.id, locale: source.code } }, data: { shortDescription: "Updated source description" } });
      await assert.rejects(importTranslationPackage(fresh, admin.id), conflict);
    });
    await t.test("concurrent content imports have one winner and keep publication protections", async () => {
      const packs = await Promise.all([exportTranslationPackage(language), exportTranslationPackage(language)]);
      packs.forEach((pack, index) => { pack.categories = {}; pack.messages = {}; pack.products = { [product.id]: pack.products[product.id]! }; pack.products[product.id]!.translation.shortDescription = `Concurrent translation ${index}`; });
      const results = await Promise.allSettled(packs.map(pack => importTranslationPackage(pack, admin.id)));
      assert.equal(results.filter(result => result.status === "fulfilled").length, 1);
      assert.equal(results.filter(result => result.status === "rejected" && conflict(result.reason)).length, 1);
      const saved = await db.productTranslation.findUniqueOrThrow({ where: { productId_locale: { productId: product.id, locale: language } } });
      assert.ok(packs.some(pack => pack.products[product.id]!.translation.shortDescription === saved.shortDescription));
      const fresh = await exportTranslationPackage(language); fresh.products = { [product.id]: fresh.products[product.id]! }; fresh.messages = {}; fresh.categories = {}; fresh.products[product.id]!.translation.shortDescription = "Must not edit archived content";
      await db.product.update({ where: { id: product.id }, data: { status: "ARCHIVED", archivedAt: new Date() } });
      await assert.rejects(importTranslationPackage(fresh, admin.id), conflict);
      assert.equal((await db.productTranslation.findUniqueOrThrow({ where: { productId_locale: { productId: product.id, locale: language } } })).shortDescription, saved.shortDescription);
    });
    await t.test("package and revision APIs require Admin authorization and reject invalid requests", async () => {
      const { createApp } = await import("../../app.js");
      const { auth } = await import("../../auth.js");
      const { env } = await import("../../env.js");
      const password = "settings-fixture-password-1234", passwordHash = await (await auth.$context).password.hash(password);
      const company = await db.partnerCompany.create({ data: { legalName: `API settings ${tag}`, status: "ACTIVE" } });
      const partner = await db.user.create({ data: { name: "Settings Partner", email: `settings-partner-${tag}@example.invalid`, role: "PARTNER_ADMIN", partnerCompanyId: company.id, emailVerified: true } });
      await db.user.update({ where: { id: admin.id }, data: { emailVerified: true } });
      for (const user of [admin, partner]) await db.account.create({ data: { userId: user.id, accountId: user.id, providerId: "credential", password: passwordHash } });
      const server = createServer(createApp()); server.listen(0, "127.0.0.1"); await once(server, "listening");
      const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`, path = `/api/platform/languages/${language}`, key = uiMessageId("Save");
      const login = async (email: string) => {
        const response = await fetch(base + "/api/auth/sign-in/email", { method: "POST", headers: { "content-type": "application/json", origin: env.WEB_ORIGIN }, body: JSON.stringify({ email, password }) });
        assert.equal(response.status, 200);
        return response.headers.getSetCookie().map(value => value.split(";", 1)[0]).join("; ");
      };
      try {
        const label = `Private translation ${tag}`;
        await db.uiTranslation.createMany({ data: [
          { languageCode: source.code, key: uiMessageId(label), value: label, updatedByUserId: admin.id },
          { languageCode: source.code, key: businessMessageId("partner-group-name", label), value: label, updatedByUserId: admin.id },
        ] });
        const metadata = await service.metadata(source.code, null);
        const publicDictionary = await fetch(base + `/api/localization/catalog?locale=${source.code}&version=${metadata.catalogVersion}`);
        assert.equal(publicDictionary.status, 200);
        assert.doesNotMatch(await publicDictionary.text(), new RegExp(label));
        for (const endpoint of [`${path}/package`, `${path}/history?key=${key}`]) assert.equal((await fetch(base + endpoint)).status, 401);
        const partnerCookie = await login(partner.email);
        for (const endpoint of [`${path}/package`, `${path}/history?key=${key}`]) assert.equal((await fetch(base + endpoint, { headers: { cookie: partnerCookie } })).status, 403);
        assert.equal((await fetch(base + path + "/package", { method: "POST", headers: { cookie: partnerCookie, "content-type": "application/json", origin: env.WEB_ORIGIN }, body: JSON.stringify({}) })).status, 403);
        const cookie = await login(admin.email), response = await fetch(base + path + "/package", { headers: { cookie } });
        assert.equal(response.status, 200); assert.match(response.headers.get("cache-control") ?? "", /no-store/);
        assert.equal((await response.json() as { format: string }).format, "fourth-piramida-localization-v2");
        const history = await fetch(base + path + `/history?key=${key}`, { headers: { cookie } });
        assert.equal(history.status, 200); assert.ok((await history.json() as { data: unknown[] }).data.length >= 2);
        assert.equal((await fetch(base + path + "/package", { method: "POST", headers: { cookie, "content-type": "application/json", origin: env.WEB_ORIGIN }, body: JSON.stringify({ format: "bad" }) })).status, 400);
      } finally { await new Promise<void>(resolve => server.close(() => resolve())); await cleanupOwnedUsers(db, "delete", { where: { id: partner.id } }); await db.partnerCompany.delete({ where: { id: company.id } }); }
    });
  } finally { await db.product.delete({ where: { id: product.id } }); await db.productCategory.delete({ where: { id: category.id } }); await db.$disconnect(); }
});
