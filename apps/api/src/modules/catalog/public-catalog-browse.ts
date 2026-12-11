import * as z from "zod";
import { canonicalLanguageCode, isLanguageCode, localeCandidates } from "@fourth-piramida/localization";
import { database } from "../../database.js";
import { formatPublicTrip, getPublicProductSelect } from "./public-catalog-format.js";
import { businessLabels } from "../localization/business-labels.js";

export const publicLocaleSchema = z.string().refine(isLanguageCode, "Choose a valid language.").transform(canonicalLanguageCode);
export const publicBrowseSchema = z.object({
  locale: publicLocaleSchema.optional(),
  query: z.string().trim().max(200).default(""), category: z.string().max(100).default("ALL"),
  city: z.string().max(200).default(""), duration: z.enum(["", "UP_TO_2H", "2_TO_4H", "4H_PLUS"]).default(""),
  min: z.coerce.number().finite().min(0).max(9999999).optional(), max: z.coerce.number().finite().min(0).max(9999999).optional(),
  sort: z.enum(["RECOMMENDED", "PRICE_ASC", "PRICE_DESC", "DURATION_ASC", "NAME_ASC"]).default("RECOMMENDED"),
  page: z.coerce.number().int().min(1).max(100000).default(1), limit: z.coerce.number().int().min(1).max(48).default(12),
  relatedTo: z.string().max(100).optional(),
}).refine(value => value.min === undefined || value.max === undefined || value.min <= value.max, "Minimum price must not exceed maximum price.");
type Filter = z.infer<typeof publicBrowseSchema>;
type Trip = ReturnType<typeof formatPublicTrip>;
type Category = Trip["category"] & { count: number };
type City = { name: string; count: number; image: Trip["coverImage"] };
type Index = { cards: Trip[]; categories: Category[]; cities: City[]; cheapest: Trip | null; expires: number };
type Language = { code: string; isEnabled: boolean; isDefault: boolean };
const price = (trip: Trip) => trip.fromPrice ? Number(trip.fromPrice.amount) : null;
const indexes = new Map<string, Index>();
const pending = new Map<string, Promise<Index>>();
let catalogLanguages: { revision: bigint; rows: Promise<Language[]> } | undefined;

// Prices use the same option/component rules as the detail view. A short lived,
// bounded-locale index avoids repeating that work per filter request. Only cards
// survive each batch; full options/descriptions are never cached here.
async function catalogIndex(locale: string, defaultLocale: string, revision: bigint) {
  const key = `${revision}:${defaultLocale}:${locale}`;
  const hit = indexes.get(key);
  if (hit && hit.expires > Date.now()) return { index: hit, cache: "hit" };
  const running = pending.get(key);
  if (running) return { index: await running, cache: "shared" };
  if (pending.size >= 4) throw new Error("The catalog is busy; please retry.");
  const batchSize = 250;
  const work = (async () => {
    const now = new Date();
    const cards: Trip[] = [];
    const productSelect = getPublicProductSelect(now);
    let cursor: string | undefined;
    await database.$transaction(async tx => {
      for (;;) {
        const products = await tx.product.findMany({
          where: { status: "PUBLISHED", partnerAccessMode: "PUBLIC", category: { isActive: true } },
          select: { ...productSelect, publishedAt: true, ageBands: false,
            translations: { select: { locale: true, name: true, shortDescription: true } },
            optionGroups: { ...productSelect.optionGroups, where: { ...productSelect.optionGroups.where, isRequired: true } },
          }, orderBy: { id: "asc" }, take: batchSize,
          ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
        });
        const t = await businessLabels(locale, { "image-alt": products.map(item => item.media[0]?.altText) }, tx, false);
        for (const product of products) {
          const trip = formatPublicTrip(product, locale, defaultLocale);
          cards.push({ ...trip, highlights: [], included: [], notIncluded: [], pickupInformation: null,
            coverImage: trip.coverImage && { ...trip.coverImage, altText: t("image-alt", trip.coverImage.altText) },
            cancellationCopy: null, prices: [], ageBands: [], options: [],
            ...{ publishedAt: product.publishedAt?.getTime() ?? 0 } });
        }
        if (products.length < batchSize) break;
        cursor = products.at(-1)!.id;
      }
    }, { isolationLevel: "RepeatableRead", timeout: 15000 });
    cards.sort((a, b) => (b as Trip & { publishedAt: number }).publishedAt - (a as Trip & { publishedAt: number }).publishedAt || a.id.localeCompare(b.id));
    const categories = new Map<string, Category>();
    const cities = new Map<string, City>();
    let cheapest: Trip | null = null;
    for (const card of cards) {
      const category = categories.get(card.category.code);
      if (category) category.count++; else categories.set(card.category.code, { ...card.category, count: 1 });
      const city = cities.get(card.serviceLocation);
      if (city) city.count++; else cities.set(card.serviceLocation, { name: card.serviceLocation, count: 1, image: card.coverImage });
      const amount = price(card);
      if (amount !== null && (cheapest === null || amount < price(cheapest)!)) cheapest = card;
    }
    const value = { cards, expires: Date.now() + 60000, cheapest,
      categories: [...categories.values()].sort((a, b) => a.sortOrder - b.sortOrder || a.code.localeCompare(b.code)),
      cities: [...cities.values()].sort((a, b) => a.name.localeCompare(b.name)) };
    indexes.delete(key);
    indexes.set(key, value);
    while (indexes.size > 8) indexes.delete(indexes.keys().next().value!);
    return value;
  })();

  pending.set(key, work);
  try {
    return { index: await work, cache: "miss" };
  } finally {
    pending.delete(key);
  }
}

export async function browsePublicCatalog(filter: Filter) {
  const started = performance.now();
  const { revision } = await database.localizationRevision.findUniqueOrThrow({ where: { id: 1 }, select: { revision: true } });
  if (catalogLanguages?.revision !== revision) {
    const rows = database.platformLanguage.findMany({
      where: { OR: [{ isEnabled: true }, { isDefault: true }] }, select: { code: true, isEnabled: true, isDefault: true },
    }).catch(error => {
      if (catalogLanguages?.rows === rows) catalogLanguages = undefined;
      throw error;
    });
    catalogLanguages = { revision, rows };
  }
  const languages = await catalogLanguages.rows;
  const defaultLocale = languages.find(language => language.isDefault)?.code;
  if (!defaultLocale) throw new Error("A default platform language must be configured.");
  const requested = filter.locale ?? defaultLocale;
  // Unknown languages use the configured default instead of building an entire
  // catalog index for every arbitrary, otherwise well-formed language tag.
  const enabled = languages.filter(language => language.isEnabled);
  const locale = localeCandidates(requested).find(code => enabled.some(item => item.code === code)) ?? defaultLocale;
  const indexStarted = performance.now();
  const { index: { cards, categories, cities, cheapest }, cache } = await catalogIndex(locale, defaultLocale, revision);
  const timing = { metadataMs: indexStarted - started, indexMs: performance.now() - indexStarted, cache };
  const query = filter.query.toLocaleLowerCase();
  const related = filter.relatedTo ? cards.find(trip => trip.code === filter.relatedTo) : null;
  const start = (filter.page - 1) * filter.limit;
  const page = (items: Trip[]) => ({ timing, data: { items: items.slice(start, start + filter.limit), total: items.length, catalogTotal: cards.length,
    nextPage: start + filter.limit < items.length ? filter.page + 1 : null, categories, cities, cheapest } });
  if (!related && !query && filter.category === "ALL" && !filter.city && !filter.duration &&
    filter.min === undefined && filter.max === undefined && filter.sort === "RECOMMENDED") return page(cards);
  const items = cards.filter(trip => (!related || trip.id !== related.id) &&
    (filter.category === "ALL" || trip.category.code === filter.category) && (!filter.city || trip.serviceLocation === filter.city) &&
    (!filter.duration || trip.durationMinutes !== null && (filter.duration === "UP_TO_2H" ? trip.durationMinutes <= 120 : filter.duration === "2_TO_4H" ? trip.durationMinutes > 120 && trip.durationMinutes < 240 : trip.durationMinutes >= 240)) &&
    (filter.min === undefined || (price(trip) ?? -1) >= filter.min) &&
    (filter.max === undefined || price(trip) !== null && price(trip)! <= filter.max) &&
    (!query || [trip.name, trip.serviceLocation, trip.category.name, trip.shortDescription ?? ""].some(value => value.toLocaleLowerCase().includes(query))));
  const name = (a: Trip, b: Trip) => a.name.localeCompare(b.name, locale === "und" ? "en" : locale) || a.id.localeCompare(b.id);
  if (related) items.sort((a, b) => Number(b.category.code === related.category.code) - Number(a.category.code === related.category.code));
  else if (filter.sort.startsWith("PRICE_")) items.sort((a, b) => price(a) === null ? (price(b) === null ? name(a, b) : 1) : price(b) === null ? -1 : (price(a)! - price(b)!) * (filter.sort === "PRICE_ASC" ? 1 : -1) || name(a, b));
  else if (filter.sort === "DURATION_ASC") items.sort((a, b) => (a.durationMinutes ?? Infinity) - (b.durationMinutes ?? Infinity) || name(a, b));
  else if (filter.sort === "NAME_ASC") items.sort(name);
  return page(items);
}
