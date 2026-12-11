export type RecordedValue = string | number | boolean | null | string[] | Record<string, number> | Record<string, { adultCount: number; childCount: number; infantCount: number }>;
export type RecordedValues = Record<string, RecordedValue>;
export function travelerField(key: string) {
  const category = /^traveler:(adult|child|infant):(\d+):(name|age)$/.exec(key);
  if (category) return { kind: category[1]!, number: Number(category[2]), field: category[3]! };
  const legacy = /^traveler:(\d+):(name|age)$/.exec(key);
  return legacy ? { kind: "traveler", number: Number(legacy[1]) + 1, field: legacy[2]! } : null;
}
type ImpactRow = { key: string; before: string; after: string; difference: string };
type PriceLine = { label: string; choiceId?: string; chargeUnit?: string; quantity: number; amountUsd: string; totalUsd: string; source: string };
const canonical = (value: unknown): string | undefined => JSON.stringify(value, (_key, item: unknown) =>
  item && typeof item === "object" && !Array.isArray(item) ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b))) : item);

/** Keep the backend's comparison authoritative, including changes to policy or currency. */
export function changedImpactRows(rows: readonly ImpactRow[]) { return rows.filter(row => row.difference !== "Unchanged"); }
export function recordedFieldChanges(before: RecordedValues | null, after: RecordedValues | null) {
  const comparable = (key: string, value: RecordedValue | undefined) => Array.isArray(value) && ["selectedOptionChoiceIds", "consumedOptionChoiceIds", "tagIds", "customTags"].includes(key) ? [...value].sort() :
    key === "selectedOptionQuantities" && value && typeof value === "object" && !Array.isArray(value) ? Object.fromEntries(Object.entries(value).filter(([, count]) => count !== 0)) : value;
  return [...new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})])]
    .filter(key => !["bookingVersion", "reviewVersion", "selectedOptionChoiceIds"].includes(key) && canonical(comparable(key, before?.[key])) !== canonical(comparable(key, after?.[key])))
    .map(key => ({ key, before: before?.[key], after: after?.[key], hasBefore: Boolean(before && key in before) }));
}
/** Pair stored lines by label and occurrence, never calculate a new price. */
export function changedPriceLines(before: readonly PriceLine[], after: readonly PriceLine[]) {
  const keyLines = (lines: readonly PriceLine[]) => {
    const seen = new Map<string, number>();
    return new Map(lines.map(line => { const index = seen.get(line.label) ?? 0; seen.set(line.label, index + 1);
      return [line.choiceId ? JSON.stringify([line.choiceId, line.chargeUnit ?? "PERSON"]) : JSON.stringify([line.label, index]), line]; }));
  };
  const old = keyLines(before), next = keyLines(after);
  return [...new Set([...old.keys(), ...next.keys()])].flatMap(key => {
    const a = old.get(key), b = next.get(key), same = a && b && a.quantity === b.quantity && a.amountUsd === b.amountUsd && a.totalUsd === b.totalUsd;
    return same ? [] : [{ key, label: b?.label ?? a!.label, before: a, after: b }];
  });
}

export function getBookingSearchRank(
  row: { officialReference?: string | null | undefined; id: string; partnerReference?: string | null | undefined; leadGuestName?: string | null | undefined },
  searchTerm: string
): number {
  const query = searchTerm.trim().toLowerCase();
  if (!query) return 100;

  const ref = (row.officialReference ?? "").trim().toLowerCase();
  const id = row.id.toLowerCase();
  const partnerRef = (row.partnerReference ?? "").trim().toLowerCase();
  const guest = (row.leadGuestName ?? "").trim().toLowerCase();

  // Rank 0: Exact match on officialReference, ID, or partnerReference
  if (ref === query || id === query || partnerRef === query) {
    return 0;
  }

  // Rank 1: Normalized exact reference match without "fp-" prefix (e.g. searched "2026-89" for "FP-2026-89")
  if (ref === `fp-${query}` || (query.startsWith("fp-") && ref === query.slice(3))) {
    return 1;
  }

  // Rank 2: Ends with "-query" on officialReference (e.g. searched "89" for "FP-2026-89")
  if (ref.endsWith(`-${query}`)) {
    return 2;
  }

  // Rank 3: Starts with query on officialReference or partnerReference
  if (ref.startsWith(query) || partnerRef.startsWith(query)) {
    return 10 + Math.min(ref.length - query.length, 20);
  }

  // Suffix number starts with query (e.g. reference is FP-2026-89 and query is "8")
  const suffix = ref.split("-").pop() ?? "";
  if (suffix && suffix.startsWith(query)) {
    return 15 + Math.min(suffix.length - query.length, 10);
  }

  // Rank 4: Exact match on lead guest name
  if (guest === query) {
    return 35;
  }

  // Rank 5: Starts with query on lead guest name
  if (guest.startsWith(query)) {
    return 40;
  }

  // Rank 6: Contains query anywhere
  return 50;
}

export function compareBookingReferencesAscending(
  a: { officialReference?: string | null | undefined; id?: string | null | undefined; createdAt?: Date | string | null | undefined; submittedAt?: Date | string | null | undefined },
  b: { officialReference?: string | null | undefined; id?: string | null | undefined; createdAt?: Date | string | null | undefined; submittedAt?: Date | string | null | undefined }
): number {
  const refA = (a.officialReference ?? "").trim();
  const refB = (b.officialReference ?? "").trim();
  if (refA && refB) {
    const cmp = refA.localeCompare(refB, undefined, { numeric: true, sensitivity: "base" });
    if (cmp !== 0) return cmp;
  } else if (refA) {
    return -1;
  } else if (refB) {
    return 1;
  }
  const idA = (a.id ?? "").trim();
  const idB = (b.id ?? "").trim();
  if (idA && idB) {
    const cmp = idA.localeCompare(idB, undefined, { numeric: true, sensitivity: "base" });
    if (cmp !== 0) return cmp;
  }
  const timeA = a.createdAt ? new Date(a.createdAt).getTime() : a.submittedAt ? new Date(a.submittedAt).getTime() : 0;
  const timeB = b.createdAt ? new Date(b.createdAt).getTime() : b.submittedAt ? new Date(b.submittedAt).getTime() : 0;
  return timeA - timeB;
}

