import { businessMessageId, isLanguageCode, localeCandidates, uiMessageId } from "@fourth-piramida/localization";
import { uiCatalog } from "@fourth-piramida/localization/catalog";
import { database } from "../../database.js";

const interfaceIds = new Set(uiCatalog.map(entry => entry.id));

export function requestedBusinessLocale(query: unknown, cookie: string | undefined): string | undefined {
  if (typeof query === "string" && isLanguageCode(query)) return query;
  const encoded = cookie?.match(/(?:^|;\s*)fp_locale=([^;]+)/)?.[1];
  try {
    const value = encoded && decodeURIComponent(encoded);
    return value && isLanguageCode(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

/** Load labels for source fields already selected by an authorized record query. */
export async function businessLabels(locale: string, fields: Record<string, readonly (string | null | undefined)[]>,
  reader: Pick<typeof database, "uiTranslation"> = database, allowLegacy = true) {
  const keys = new Set<string>();
  for (const [scope, values] of Object.entries(fields)) {
    for (const source of values) {
      if (!source?.trim()) continue;
      keys.add(businessMessageId(scope, source));
      const legacy = uiMessageId(source);
      if (allowLegacy && !interfaceIds.has(legacy)) keys.add(legacy);
    }
  }
  const codes = localeCandidates(locale);
  const rows = keys.size && codes.length ? await reader.uiTranslation.findMany({
    where: { languageCode: { in: codes }, key: { in: [...keys] } },
    select: { languageCode: true, key: true, value: true },
  }) : [];
  const translations = new Map(rows.map(row => [`${row.languageCode}:${row.key}`, row.value]));
  return (scope: string, source: string): string => {
    const key = businessMessageId(scope, source), legacy = uiMessageId(source);
    for (const code of codes) {
      const translated = translations.get(`${code}:${key}`)
        ?? (allowLegacy && !interfaceIds.has(legacy) ? translations.get(`${code}:${legacy}`) : undefined);
      if (translated) return translated;
    }
    return source;
  };
}

export async function withPaymentMethodNames<T extends { name: string }>(rows: readonly T[], locale: string | undefined) {
  if (!locale || !rows.length) return rows;
  const label = await businessLabels(locale, { "payment-method": rows.map(row => row.name) });
  return rows.map(row => ({ ...row, localizedName: label("payment-method", row.name) }));
}

export async function withTransferMethodNames<T extends { methodName: string }>(rows: readonly T[], locale: string | undefined) {
  if (!locale || !rows.length) return rows;
  const label = await businessLabels(locale, { "payment-method": rows.map(row => row.methodName) });
  return rows.map(row => ({ ...row, localizedMethodName: label("payment-method", row.methodName) }));
}

export async function withBusinessLabel<T, F extends keyof T, L extends string>(rows: readonly T[], locale: string | undefined,
  scope: string, field: F, label: L) {
  if (!locale || !rows.length) return rows;
  const sources = rows.map(row => typeof row[field] === "string" ? row[field] as string : null);
  const translate = await businessLabels(locale, { [scope]: sources });
  return rows.map((row, index) => ({ ...row, [label]: sources[index] ? translate(scope, sources[index]!) : null }));
}
