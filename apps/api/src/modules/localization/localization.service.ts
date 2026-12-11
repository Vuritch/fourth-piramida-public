import { recordAudit, auditEntityId } from "../audit/audit-recording.js";
import { uiCatalog } from "@fourth-piramida/localization/catalog";
import { builtInMessages, isIntentionalSourceMatch, storageDefaults, chatDefaults, financeDefaults, tourTimeSlotAliases, normalizeTourTimeSlotTranslation, walletCopy, walletDefaults, bookingDetailsCopy, bookingDetailsDefaults, uiMessageId, isLanguageCode, canonicalLanguageCode, extraServiceCopy, extraServiceDefaults, readinessCopy, readinessDefaults, delivery4Copy, delivery4Defaults, authErrorDefaults, platformDictionary, businessMessageId, localeCandidates, normalizeUiSource, type UiCatalogEntry } from "@fourth-piramida/localization";
import { createHash } from "node:crypto";

import { database } from "../../database.js";
import { hasTranslatedAdditionalContent } from "./business-content.js";

const CACHE_MS = 15_000;
type Cached = { expiresAt: number; value: Promise<unknown> };
const languageCache = new Map<string, Cached>();
const translationCache = new Map<string, Cached>();
const catalogCache = new Map<string, Cached>();
const runtimeCache = new Map<string, Cached>();
// The server-rendered catalog is persistently cached by this version. Include
// built-in translation values, not only message IDs, so copy-only deployments
// invalidate a previously cached fallback-language catalog as well.
const sourceVersion = createHash("sha256").update(JSON.stringify(["public-interface-v2", uiCatalog, extraServiceCopy, readinessCopy, delivery4Copy, bookingDetailsCopy, walletCopy, tourTimeSlotAliases,
  ["ar", "de", "pl"].map(locale => [authErrorDefaults(locale), financeDefaults(locale), walletDefaults(locale), chatDefaults(locale), storageDefaults(locale), platformDictionary(locale)])])).digest("hex").slice(0, 16);
const timeSlotMessageIds = new Map(Object.entries(tourTimeSlotAliases).map(([source, canonical]) => [uiMessageId(source), uiMessageId(canonical)]));
const canonicalTimeSlotMessageIds = new Set(timeSlotMessageIds.values());
const scriptOnlyEntries = uiCatalog.filter(entry => entry.locations.length && entry.locations.every(location => location.startsWith("apps/api/src/scripts/")));
const scriptOnlyIds = new Set(scriptOnlyEntries.map(entry => entry.id));
const interfaceEntries = uiCatalog.filter(entry => !scriptOnlyIds.has(entry.id));
const interfaceIds = new Set([...interfaceEntries.map(entry => entry.id), ...timeSlotMessageIds.keys()]);
const reservedUiIds = new Set(uiCatalog.map(entry => entry.id));

function applyInterfaceTranslations(messages: Record<string,string>, rows: readonly {key:string;value:string}[]) {
  const explicit = new Set(rows.map(row => row.key));
  for (const row of rows) {
    if (!interfaceIds.has(row.key)) continue;
    messages[row.key] = canonicalTimeSlotMessageIds.has(row.key) ? normalizeTourTimeSlotTranslation(row.value) : row.value;
    const canonical = timeSlotMessageIds.get(row.key);
    if (canonical && !explicit.has(canonical)) messages[canonical] = normalizeTourTimeSlotTranslation(row.value);
  }
}
let observedVersion = "";
async function localizationVersion(): Promise<string> {
  const row = await database.localizationRevision.findUniqueOrThrow({ where: { id: 1 } });
  const version = `${row.revision}-${sourceVersion}`;
  if (version !== observedVersion) { invalidateLocalization(); observedVersion = version; }
  return version;
}
function cached<T>(cache: Map<string, Cached>, key: string, load: () => Promise<T>): Promise<T> {
  const current = cache.get(key);
  if (current && current.expiresAt > Date.now()) return current.value as Promise<T>;
  const value = load().catch((error) => { cache.delete(key); throw error; });
  cache.set(key, { value, expiresAt: Date.now() + CACHE_MS });
  return value;
}
function invalidateLocalization(): void {
  languageCache.clear(); translationCache.clear(); catalogCache.clear(); runtimeCache.clear();
}
function invalidateTranslations(): void {
  translationCache.clear(); catalogCache.clear();
}

export class LocalizationError extends Error {
  constructor(message: string, readonly status = 400) { super(message); this.name = "LocalizationError"; }
}

async function runtimeCatalog() {
  return cached(runtimeCache, await localizationVersion(), () => buildRuntimeCatalog());
}
type CatalogClient = Pick<typeof database, "productOptionGroup" | "productOptionChoice" | "productPriceComponent" |
  "productMedia" | "productDocumentRequirement" | "paymentMethod" |
  "product" | "productCategory" | "promotion" | "platformLanguage" | "uiTranslation" | "partnerGroup" | "bookingTag" | "settlementCurrency">;
type RuntimeEntry = UiCatalogEntry & { legacyId?: string };
async function buildRuntimeCatalog(client: CatalogClient = database) {
  const entries = new Map<string, RuntimeEntry>(interfaceEntries.map((entry) => [entry.id, entry]));
  const [groups, choices, components, media, documents, paymentMethods, promotions, partnerGroups, bookingTags, currencies] = await Promise.all([
    client.productOptionGroup.findMany({ select: { label: true } }),
    client.productOptionChoice.findMany({ select: { label: true, description: true } }),
    client.productPriceComponent.findMany({ select: { label: true } }),
    client.productMedia.findMany({ select: { altText: true } }),
    client.productDocumentRequirement.findMany({ select: { title: true } }),
    client.paymentMethod.findMany({ select: { name: true } }),
    client.promotion.findMany({ select: { name: true } }),
    client.partnerGroup.findMany({ where: { isArchived: false }, select: { name: true, description: true } }),
    client.bookingTag.findMany({select:{label:true}}),
    client.settlementCurrency.findMany({ select: { displayName: true } }),
  ]);
  const add = (source: string | null, scope: string) => {
    const value = source && normalizeUiSource(source);
    if (!value || !/[\p{L}]/u.test(value) || value.length > 10000) return;
    const id = businessMessageId(scope, value);
    const oldId = uiMessageId(value);
    if (!entries.has(id)) entries.set(id, { id, source: value, locations: [`business:${scope}`],
      ...(!reservedUiIds.has(oldId) ? { legacyId: oldId } : {}) });
  };
  for (const row of groups) add(row.label, "option-group");
  for (const row of choices) { add(row.label, "option-choice"); add(row.description, "extra-service-description"); }
  for (const row of components) add(row.label, "price-component");
  for (const row of media) add(row.altText, "image-alt");
  for (const row of documents) add(row.title, "document-title");
  for (const row of paymentMethods) add(row.name, "payment-method");
  for (const row of promotions) add(row.name, "promotion-name");
  for (const row of partnerGroups) { add(row.name, "partner-group-name"); add(row.description, "partner-group-description"); }
  for (const row of bookingTags) add(row.label,"booking-tag");
  for (const row of currencies) add(row.displayName, "currency-name");
  return entries;
}
async function businessCoverage(client: CatalogClient, code: string) {
  const sourceLanguage = await client.platformLanguage.findFirst({ where: { isSource: true }, select: { code: true } });
  const products = await client.product.findMany({ where: { status: "PUBLISHED" }, select: {
    id: true, categoryId: true, translations: { where: { locale: { in: [code, sourceLanguage?.code ?? code] } } },
    category: { select: { translations: { where: { locale: code }, select: { name: true } } } },
  } });
  const categories = new Set(products.map((row) => row.categoryId));
  const missingCategories = new Set(products.filter((row) => !row.category.translations[0]?.name.trim()).map((row) => row.categoryId));
  const missingProducts = products.filter((row) => {
    const target = row.translations.find((item) => item.locale === code);
    if (!target?.name.trim() || !target.shortDescription?.trim()) return true;
    const source = row.translations.find((item) => item.locale === sourceLanguage?.code);
    return !hasTranslatedAdditionalContent(source, target);
  }).length;
  return { totalProducts: products.length, totalCategories: categories.size, missingProducts,
    missingCategories: missingCategories.size, complete: missingProducts === 0 && missingCategories.size === 0 };
}
function placeholders(value: string): string {
  return [...value.matchAll(/\{([A-Za-z][\w]*)\}/g)].map((match) => match[1]).sort().join("|");
}
function requireMatchingPlaceholders(source: string, value: string, key: string): void {
  if (placeholders(source) !== placeholders(value)) {
    throw new LocalizationError(`Translation ${key} must keep the same {placeholders} as its source.`);
  }
}
const languageSelect = { code: true, name: true, nativeName: true, direction: true,
  isEnabled: true, isDefault: true, isSource: true, requireBusinessContent: true } as const;

export type UiImport = Readonly<{ format: "fourth-piramida-ui-v1"; locale: string;
  messages: Record<string, Readonly<{ source: string; translation: string; expectedValue?: string | null | undefined;
    reviewedSource?: boolean | undefined }>> }>;
export type LocalizationTransaction = Pick<typeof database, "uiTranslation" | "uiTranslationRevision" | "platformLanguage" | "$executeRaw" | "administrativeAuditEvent">;
export async function lockLanguage(tx: LocalizationTransaction, code: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`localization:${code}`}, 0))`;
}
export async function writeUiTranslations(tx: LocalizationTransaction, input: UiImport, actorId: string, currentCatalog: Map<string, { source: string }>) {
  if (!await tx.platformLanguage.findUnique({ where: { code: input.locale } })) throw new LocalizationError("Language not found.", 404);
  const items = Object.entries(input.messages);
  if (items.length > currentCatalog.size) throw new LocalizationError("The translation file contains too many messages.");
  for (const [key, item] of items) {
    if (!currentCatalog.has(key) || item.source !== currentCatalog.get(key)?.source) throw new LocalizationError(`Unknown or outdated source text for ${key}. Download a current template.`);
    if (item.translation.length > 10000) throw new LocalizationError(`Translation ${key} exceeds 10,000 characters.`);
    if (item.translation.trim()) requireMatchingPlaceholders(item.source, item.translation, key);
  }
  const filled = items.filter(([, item]) => item.translation.trim());
  const existing = await tx.uiTranslation.findMany({ where: { languageCode: input.locale, key: { in: filled.map(([key]) => key) } }, select: { key: true, value: true, reviewedSource: true } });
  const previous = new Map(existing.map(row => [row.key, row]));
  const changes = filled.flatMap(([key, item]) => {
    const before = previous.get(key), value = item.translation.trim();
    const same = normalizeUiSource(value) === normalizeUiSource(item.source);
    const reviewedSource = same && (item.reviewedSource ?? (before?.value === value && before.reviewedSource));
    if (before?.value === value && before.reviewedSource === reviewedSource) return [];
    if (item.expectedValue !== undefined && (before?.value ?? null) !== item.expectedValue) throw new LocalizationError("A translation changed since you downloaded or edited it. Reload the current values and review your changes.", 409);
    return [{ key, value, reviewedSource }];
  });
  const inserts = changes.filter(({ key }) => !previous.has(key));
  if (inserts.length) await tx.uiTranslation.createMany({ data: inserts.map(item => ({ languageCode: input.locale, ...item, updatedByUserId: actorId })) });
  const updates = changes.filter(({ key }) => previous.has(key));
  if (updates.length) {
    const chunkSize = 20;
    for (let i = 0; i < updates.length; i += chunkSize) {
      await Promise.all(
        updates.slice(i, i + chunkSize).map(({ key, ...item }) =>
          tx.uiTranslation.update({
            where: { languageCode_key: { languageCode: input.locale, key } },
            data: { ...item, updatedByUserId: actorId },
          })
        )
      );
    }
  }
  if (changes.length) await tx.uiTranslationRevision.createMany({ data: changes.map(({ key, value }) => ({ languageCode: input.locale, key, previousValue: previous.get(key)?.value ?? null, newValue: value, actorId })) });
  if(changes.length)await recordAudit(tx,{category:"LOCALIZATION",entityType:"LANGUAGE",entityId:auditEntityId(input.locale),action:"TRANSLATIONS_IMPORTED",actorId,after:{languageCode:input.locale,imported:changes.length},context:{messageKeys:changes.map(item=>item.key),reviewedSourceKeys:changes.filter(item=>item.reviewedSource).map(item=>item.key)}});
  return { imported: changes.length, unchanged: filled.length - changes.length };
}
export { invalidateLocalization, invalidateTranslations, buildRuntimeCatalog };

function validCode(code: string): boolean {
  return isLanguageCode(code);
}

type SavedMessage = { key: string; value: string; reviewedSource: boolean };
function translationCoverage(catalog: Map<string, RuntimeEntry>, rows: SavedMessage[], code: string, isSource: boolean) {
  const stored = new Map(rows.map(row => [row.key, row]));
  const builtIns = builtInMessages(code, interfaceIds);
  const entries = [...catalog.values()].map(entry => {
    const saved = stored.get(entry.id) ?? (entry.legacyId ? stored.get(entry.legacyId) : undefined);
    const valid = (value: string | undefined): value is string => Boolean(value?.trim() && placeholders(entry.source) === placeholders(value));
    const same = (value: string) => normalizeUiSource(value) === normalizeUiSource(entry.source);
    const isPurePlaceholder = !/[\p{L}]/u.test(entry.source.replace(/\{[A-Za-z][\w]*\}/g, ""));
    const builtIn = builtIns[entry.id];
    const reviewedSource = saved?.reviewedSource ?? false;
    const translated = saved?.value;
    const persisted = valid(translated);
    const hasValidBuiltIn = !isSource && !persisted && valid(builtIn);
    const builtInMatchesSource = hasValidBuiltIn && same(builtIn);
    const intentionalBuiltIn = builtInMatchesSource && (isPurePlaceholder || isIntentionalSourceMatch(entry.source));
    const builtInNeedsReview = builtInMatchesSource && !reviewedSource && !intentionalBuiltIn;
    const usesBuiltIn = hasValidBuiltIn && (!builtInMatchesSource || intentionalBuiltIn);
    const needsReview = !isSource && ((persisted && same(translated) && !reviewedSource && !isPurePlaceholder) || builtInNeedsReview);
    const isComplete = isSource || (persisted && !needsReview) || usesBuiltIn;
    return { ...entry, translation: saved?.value ?? (isSource ? entry.source : usesBuiltIn || builtInNeedsReview ? builtIn : null),
      expectedValue: stored.get(entry.id)?.value ?? null, persisted, usesBuiltIn, needsReview, reviewedSource, isComplete };
  });
  const ready = entries.filter(entry => entry.isComplete).length;
  return { entries, ready, total: entries.length,
    translated: isSource ? entries.length : entries.filter(entry => entry.persisted && !entry.needsReview).length,
    builtIn: entries.filter(entry => entry.usesBuiltIn).length,
    fallback: entries.filter(entry => !entry.isComplete && !entry.needsReview).length,
    reviewRequired: entries.filter(entry => entry.needsReview).length };
}

export class LocalizationService {
  async languages() {
    return cached(languageCache, await localizationVersion(), () => database.platformLanguage.findMany({
      select: languageSelect, orderBy: [{ isDefault: "desc" }, { name: "asc" }] }));
  }

  async bootstrap(requested: string | null, userId: string | null) {
    const metadata = await this.metadata(requested, userId);
    const catalog = await this.messageCatalog(metadata.locale, metadata.catalogVersion);
    return { ...metadata, messages: catalog.messages, templates: catalog.templates };
  }

  async metadata(requested: string | null, userId: string | null) {
    const [languages, user] = await Promise.all([
      this.languages(),
      userId ? database.user.findUnique({ where: { id: userId }, select: { preferredLanguageCode: true } }) : null,
    ]);
    const available = languages.filter((language) => language.isEnabled);
    const fallback = languages.find((language) => language.isDefault)?.code;
    if (!fallback) throw new LocalizationError("No default language is configured.", 500);
    const desired = requested ?? user?.preferredLanguageCode ?? fallback;
    const active = localeCandidates(desired).find(code => available.some(language => language.code === code)) ?? fallback;
    return { locale: active, defaultLocale: fallback,
      direction: available.find((language) => language.code === active)?.direction ?? "LTR",
      languages: available, catalogVersion: await localizationVersion() };
  }

  async messageCatalog(active: string, version: string) {
    if (version !== await localizationVersion()) throw new LocalizationError("The translation catalog changed. Reload languages.", 409);
    return cached(translationCache, `${version}:${active}`, () => database.$transaction(async (tx) => {
      const revision = await tx.localizationRevision.findUniqueOrThrow({ where: { id: 1 } });
      if (`${revision.revision}-${sourceVersion}` !== version) throw new LocalizationError("The translation catalog changed. Reload languages.", 409);
      const languages = await tx.platformLanguage.findMany({ select: languageSelect });
      const fallback = languages.find((language) => language.isDefault)?.code;
      const activeLanguage = languages.find((language) => language.code === active && language.isEnabled);
      if (!fallback || !activeLanguage) {
        throw new LocalizationError("That language is not available.", 404);
      }
      const activeCandidates = localeCandidates(active).filter(code => languages.some(language => language.code === code && language.isEnabled)).reverse();
      const rows = await tx.uiTranslation.findMany({ where: {
        languageCode: { in: [...new Set([fallback, ...activeCandidates])] },
      }, select: { languageCode: true, key: true, value: true } });
      const messages: Record<string, string> = {};
      // Source copy is already complete. A translated platform default must not replace it.
      if (!activeLanguage.isSource) applyInterfaceTranslations(messages, rows.filter(row => row.languageCode === fallback));
      Object.assign(messages, builtInMessages(active, interfaceIds));
      for (const code of activeCandidates) applyInterfaceTranslations(messages, rows.filter(row => row.languageCode === code));
      const templates = interfaceEntries.filter((entry) => /\{[A-Za-z][\w]*\}/.test(entry.source) && messages[entry.id])
        .map((entry) => ({ source: entry.source, translation: messages[entry.id]! }));
      for (const [source, canonical] of Object.entries(tourTimeSlotAliases)) {
        if (/\{[A-Za-z][\w]*\}/.test(source)) templates.push({source,translation:messages[uiMessageId(canonical)] ?? canonical});
      }
      return { locale: active, defaultLocale: fallback, catalogVersion: version, messages, templates };
    }, { isolationLevel: "RepeatableRead" }));
  }
  async createLanguage(input: { code: string; name: string; nativeName: string; direction: "LTR" | "RTL" }, actorId: string) {
    if (!validCode(input.code)) throw new LocalizationError("Use a valid language code such as fr or pt-BR.");
    const code = canonicalLanguageCode(input.code);
    const exists = await database.platformLanguage.findUnique({ where: { code } });
    if (exists) throw new LocalizationError("That language code already exists.", 409);
    // The actor is checked by the route. Created languages start disabled while translations are prepared.
    const created = await database.$transaction(async tx=>{
      const after=await tx.platformLanguage.create({ data: { ...input, code, isEnabled: false, requireBusinessContent: true }, select: languageSelect });
      await recordAudit(tx,{category:"LOCALIZATION",entityType:"LANGUAGE",entityId:auditEntityId(code),action:"LANGUAGE_CREATED",actorId,after});return after;
    });
    invalidateLocalization();
    return created;
  }

  async updateLanguage(code: string, input: { name?: string; nativeName?: string;
    direction?: "LTR" | "RTL"; isEnabled?: boolean; isDefault?: boolean;
    requireBusinessContent?: boolean }) {
    const updated = await database.$transaction(async (tx) => {
      await lockLanguage(tx, code);
      const current = await tx.platformLanguage.findUnique({ where: { code } });
      if (!current) throw new LocalizationError("Language not found.", 404);
      if (input.isEnabled === false && current.isDefault && input.isDefault !== false) {
        throw new LocalizationError("Choose another default language before disabling this one.");
      }
      if (input.isDefault === false && current.isDefault) {
        throw new LocalizationError("Choose a replacement default language first.");
      }
      if (input.isDefault && input.isEnabled === false) {
        throw new LocalizationError("The default language must be enabled.");
      }
      if (!current.isSource && (input.isEnabled === true || input.isDefault === true ||
        (current.isEnabled && input.requireBusinessContent === true))) {
        const catalog = await buildRuntimeCatalog(tx);
        const rows = await tx.uiTranslation.findMany({ where: { languageCode: code }, select: { key: true, value: true, reviewedSource: true } });
        const coverage = translationCoverage(catalog, rows, code, false);
        if (coverage.fallback) throw new LocalizationError(`Complete ${coverage.fallback} missing or invalid interface translations before enabling this language.`, 409);
        if (coverage.reviewRequired) throw new LocalizationError(`Review ${coverage.reviewRequired} translations that match the source before enabling this language.`, 409);
        if (input.requireBusinessContent ?? current.requireBusinessContent) {
          const content = await businessCoverage(tx, code);
          if (!content.complete) throw new LocalizationError(`Translate ${content.missingProducts} published products and ${content.missingCategories} categories before enabling this language.`, 409);
        }
      }
      if (input.isDefault) {
        const previousDefaults=await tx.platformLanguage.findMany({where:{isDefault:true}});
        await tx.platformLanguage.updateMany({ where: { isDefault: true }, data: { isDefault: false } });
        for(const previous of previousDefaults) if(previous.code!==code) await recordAudit(tx,{category:"LOCALIZATION",entityType:"LANGUAGE",entityId:auditEntityId(previous.code),action:"LANGUAGE_UPDATED",before:{code:previous.code,isDefault:true},after:{code:previous.code,isDefault:false}});
      }
      const after = await tx.platformLanguage.update({ where: { code }, data: { ...input,
        ...(input.isDefault ? { isEnabled: true } : {}) }, select: languageSelect });
      const keys=Object.keys(after);
      await recordAudit(tx,{category:"LOCALIZATION",entityType:"LANGUAGE",entityId:auditEntityId(code),action:"LANGUAGE_UPDATED",before:Object.fromEntries(Object.entries(current).filter(([key])=>keys.includes(key))),after});
      return after;
    }, { timeout: 30000 });
    invalidateLocalization();
    return updated;
  }

  async setPreference(userId: string, code: string) {
    const language = await database.platformLanguage.findUnique({ where: { code }, select: { isEnabled: true } });
    if (!language?.isEnabled) throw new LocalizationError("Choose an enabled language.");
    await database.$transaction(async tx=>{const before=await tx.user.findUnique({where:{id:userId},select:{preferredLanguageCode:true}});const after=await tx.user.update({ where: { id: userId }, data: { preferredLanguageCode: code },select:{preferredLanguageCode:true} });await recordAudit(tx,{category:"SETTINGS",entityType:"USER",entityId:userId,actorId:userId,action:"LANGUAGE_PREFERENCE_CHANGED",before,after});});
    return { locale: code };
  }

  async catalogFor(code: string) {
    return cached(catalogCache, `${await localizationVersion()}:${code}`, () => this.buildCatalog(code));
  }

  private async buildCatalog(code: string) {
    const currentCatalog = await runtimeCatalog();
    const language = await database.platformLanguage.findUnique({ where: { code }, select: languageSelect });
    if (!language) throw new LocalizationError("Language not found.", 404);
    const translations = await database.uiTranslation.findMany({ where: { languageCode: code },
      select: { key: true, value: true, reviewedSource: true } });
    const coverage = translationCoverage(currentCatalog, translations, code, language.isSource);
    const { entries, ready, total } = coverage;
    entries.sort((a, b) => a.source.localeCompare(b.source) || a.id.localeCompare(b.id));
    return { language, ...coverage,
      scriptOnly: scriptOnlyEntries.length,
      identicalToSource: language.isSource ? 0 : entries.filter(entry => entry.translation && normalizeUiSource(entry.translation) === normalizeUiSource(entry.source)).length,
      completenessPercent: total ? Math.round(ready * 10000 / total) / 100 : 100,
      businessCoverage: await businessCoverage(database, code),
      entries };
  }

  async catalogPageFor(code: string, options: { search: string; missingOnly: boolean; reviewOnly?: boolean;
    page: number; pageSize: number }) {
    const full = await this.catalogFor(code);
    const search = options.search.trim().toLocaleLowerCase();
    const matching = full.entries.filter((entry) =>
      (!options.missingOnly || !entry.isComplete) &&
      (!options.reviewOnly || entry.needsReview) &&
      (!search || entry.source.toLocaleLowerCase().includes(search) || entry.id.includes(search)));
    const page = Math.min(options.page, Math.max(1, Math.ceil(matching.length / options.pageSize)));
    return { language: full.language, total: full.total, translated: full.translated,
      completenessPercent: full.completenessPercent, matchingTotal: matching.length,
      identicalToSource: full.identicalToSource,
      ready: full.ready, fallback: full.fallback, builtIn: full.builtIn, reviewRequired: full.reviewRequired, scriptOnly: full.scriptOnly,
      businessCoverage: full.businessCoverage,
      page, pageSize: options.pageSize,
      entries: matching.slice((page - 1) * options.pageSize, page * options.pageSize)
        .map(({ id, source, translation, expectedValue, needsReview, usesBuiltIn, reviewedSource }) =>
          ({ id, source, translation, expectedValue, needsReview, usesBuiltIn, reviewedSource })) };
  }

  async template(code: string, options: { missingOnly: boolean; limit?: number }): Promise<UiImport> {
    const { entries } = await this.catalogFor(code);
    const selected = (options.missingOnly ? entries.filter((entry) => !entry.isComplete) : entries)
      .slice(0, options.limit);
    return { format: "fourth-piramida-ui-v1", locale: code,
      messages: Object.fromEntries(selected.map((entry) => [entry.id,
        { source: entry.source, translation: entry.translation ?? "", expectedValue: entry.expectedValue,
          ...(entry.reviewedSource ? { reviewedSource: true } : {}) }])) };
  }

  async saveTranslation(code: string, key: string, value: string, actorId: string, expectedValue?: string | null, reviewedSource?: boolean) {
    const entry = (await runtimeCatalog()).get(key);
    if (!entry) throw new LocalizationError("Unknown interface message key.");
    if (!value.trim() || value.length > 10000) throw new LocalizationError("Translation must contain 1 to 10,000 characters.");
    requireMatchingPlaceholders(entry.source, value, key);
    const language = await database.platformLanguage.findUnique({ where: { code }, select: { code: true } });
    if (!language) throw new LocalizationError("Language not found.", 404);
    const result = await database.$transaction(async (tx) => {
      await lockLanguage(tx, code);
      const where = { languageCode_key: { languageCode: code, key } };
      const previous = await tx.uiTranslation.findUnique({ where });
      const same = normalizeUiSource(entry.source) === normalizeUiSource(value);
      const reviewed = same && (reviewedSource ?? (previous?.value === value.trim() && previous.reviewedSource));
      if (previous?.value === value.trim() && previous.reviewedSource === reviewed) return { changed: false };
      if (expectedValue !== undefined && (previous?.value ?? null) !== expectedValue) throw new LocalizationError("A translation changed since you downloaded or edited it. Reload the current values and review your changes.", 409);
      await tx.uiTranslation.upsert({ where, create: { languageCode: code, key,
        value: value.trim(), reviewedSource: reviewed, updatedByUserId: actorId }, update: { value: value.trim(), reviewedSource: reviewed, updatedByUserId: actorId } });
      await tx.uiTranslationRevision.create({ data: { languageCode: code, key,
        previousValue: previous?.value ?? null, newValue: value.trim(), actorId } });
      if (reviewed) await recordAudit(tx, { category: "LOCALIZATION", entityType: "LANGUAGE", entityId: auditEntityId(code),
        action: "SOURCE_TRANSLATION_REVIEWED", actorId, context: { messageKey: key } });
      return { changed: true };
    });
    invalidateTranslations();
    return result;
  }

  async importJson(input: UiImport, actorId: string) {
    const currentCatalog = await runtimeCatalog();
    const result = await database.$transaction(async (tx) => {
      await lockLanguage(tx, input.locale);
      return writeUiTranslations(tx, input, actorId, currentCatalog);
    }, { timeout: 120000 });
    if (result.imported) invalidateTranslations();
    const coverage = await this.catalogFor(input.locale);
    return { ...result,
      missing: coverage.total - coverage.ready, total: coverage.total };
  }
}
