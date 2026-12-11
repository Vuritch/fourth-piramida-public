/** Stable business labels across adult/child/infant position remapping. */
export function travelerChangeValues(raw: unknown, counts?: Record<string, unknown>): Record<string, string | number | null> {
  const result: Record<string, string | number | null> = {};
  const validCounts = counts && ["adultCount", "childCount", "infantCount"].every(key => Number.isInteger(counts[key]) && Number(counts[key]) >= 0 && Number(counts[key]) <= 10000);
  const adults = Number(counts?.["adultCount"]), children = Number(counts?.["childCount"]), total = adults + children + Number(counts?.["infantCount"]);
  for (const item of (Array.isArray(raw) ? raw : []).slice(0, 100)) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const row = item as Record<string, unknown>, ordinal = Number(row["ordinal"]);
    if (typeof row["ordinal"] !== "number" || !Number.isInteger(ordinal) || ordinal < 0 || ordinal > 9999) continue;
    const kind = ordinal < adults ? "adult" : ordinal < adults + children ? "child" : "infant";
    const number = ordinal - (kind === "adult" ? 0 : kind === "child" ? adults : adults + children) + 1;
    const key = validCounts && ordinal < total ? `traveler:${kind}:${number}` : `traveler:${ordinal}`;
    if (row["name"] === null || typeof row["name"] === "string") result[`${key}:name`] = typeof row["name"] === "string" ? row["name"].slice(0, 200) : null;
    if (Number.isInteger(row["ageYears"]) && Number(row["ageYears"]) >= 0 && Number(row["ageYears"]) <= 120) result[`${key}:age`] = Number(row["ageYears"]);
  }
  return result;
}
