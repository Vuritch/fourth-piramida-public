export type TranslationImport = Readonly<{
  format: "fourth-piramida-ui-v1" | "fourth-piramida-localization-v2";
  locale: string;
  messages: Record<string, { source: string; translation: string; expectedValue?: string | null; reviewedSource?: boolean }>;
  products?: Record<string, { source?: { name: string }; translation: { name: string } }>;
  categories?: Record<string, { source?: { name: string }; translation: { name: string } }>;
}>;

export type TranslationImportValidation = {
  validCount: number;
  newCount: number;
  changedCount: number;
  placeholderErrors: Array<{ key: string; source: string; translation: string; expected: string[]; actual: string[] }>;
};

function placeholders(text: string) {
  return [...text.matchAll(/\{([A-Za-z][\w]*)\}/g)].map(match => match[1] ?? "").sort();
}

export function inspectTranslationImport(raw: string, locale: string) {
  let value: TranslationImport;
  try { value = JSON.parse(raw) as TranslationImport; }
  catch { return { error: "json" } as const; }

  const validContentSection = (section: unknown) => section && typeof section === "object" && !Array.isArray(section)
    && Object.values(section).every(item => item && typeof item === "object" && item.translation
      && typeof item.translation === "object" && typeof item.translation.name === "string");
  if (!value || typeof value !== "object" || !["fourth-piramida-ui-v1", "fourth-piramida-localization-v2"].includes(value.format)
    || value.locale !== locale || !value.messages || typeof value.messages !== "object" || Array.isArray(value.messages)
    || (value.format === "fourth-piramida-localization-v2" && (!validContentSection(value.products) || !validContentSection(value.categories)))
    || Object.values(value.messages).some(item => !item || typeof item.source !== "string" || typeof item.translation !== "string")) {
    return { error: "template" } as const;
  }

  const validation: TranslationImportValidation = { validCount: 0, newCount: 0, changedCount: 0, placeholderErrors: [] };
  for (const [key, item] of Object.entries(value.messages)) {
    const translation = item.translation.trim();
    if (!translation) continue;
    const expected = placeholders(item.source);
    const actual = placeholders(translation);
    if (expected.join("|") !== actual.join("|")) {
      validation.placeholderErrors.push({ key, source: item.source, translation, expected, actual });
      continue;
    }
    validation.validCount++;
    if (item.expectedValue == null) validation.newCount++;
    else if (item.expectedValue !== translation) validation.changedCount++;
  }
  return { value, validation, batches: translationImportBatches(value) };
}

const encoder = new TextEncoder();
const bytes = (value: string) => encoder.encode(value).length;
const maxContentRecords = 10_000;

export function translationImportBatches(file: TranslationImport, maxBytes = 9_000_000): string[] | null {
  const encoded = JSON.stringify(file);
  if (bytes(encoded) <= maxBytes && Object.keys(file.products ?? {}).length + Object.keys(file.categories ?? {}).length <= maxContentRecords) return [encoded];

  const emptyBatch = (): TranslationImport => ({ format: file.format, locale: file.locale, messages: {},
    ...(file.format === "fourth-piramida-localization-v2" ? { products: {}, categories: {} } : {}) });
  const emptySize = bytes(JSON.stringify(emptyBatch()));
  const batches: string[] = [];
  let batch = emptyBatch(), size = emptySize, contentRecords = 0;
  function addSection<T>(section: "messages" | "products" | "categories", entries: Record<string, T>, target: (batch: TranslationImport) => Record<string, T>) {
    for (const [key, value] of Object.entries(entries)) {
      const recordSize = bytes(JSON.stringify(key)) + bytes(JSON.stringify(value)) + 2;
      if (recordSize + emptySize > maxBytes) return false;
      if (size + recordSize > maxBytes || (section !== "messages" && contentRecords >= maxContentRecords)) {
        batches.push(JSON.stringify(batch));
        batch = emptyBatch(); size = emptySize; contentRecords = 0;
      }
      Object.defineProperty(target(batch), key, { value, enumerable: true });
      size += recordSize;
      if (section !== "messages") contentRecords++;
    }
    return true;
  }
  if (!addSection("messages", file.messages, current => current.messages) ||
    !addSection("products", file.products ?? {}, current => current.products!) ||
    !addSection("categories", file.categories ?? {}, current => current.categories!)) return null;
  batches.push(JSON.stringify(batch));
  return batches;
}
