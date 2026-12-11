const object = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === "object" && !Array.isArray(value));
const text = (value: unknown): value is string => typeof value === "string";
const count = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) >= 0;
const date = (value: unknown) => text(value) && Number.isFinite(Date.parse(value));
const rows = (value: unknown, valid: (row: Record<string, unknown>) => boolean) => Array.isArray(value) && value['every'](row => object(row) && valid(row));
const amount = (value: unknown) => text(value) && /^-?\d+(?:\.\d+)?$/.test(value);

export function validateReport<T>(value: unknown): T {
  if (!object(value) || !rows(value['bookingStates'], row => [row['approvalStatus'], row['completionStatus'], row['exceptionStatus'], row['readinessStatus'], row['cancellationStatus']].every(text) && count(row['count']) && count(row['passengers'])) ||
    !rows(value['topProducts'], row => text(row['productId']) && text(row['name']) && count(row['count'])) ||
    !rows(value['originalB2bByCurrency'], row => text(row['currencyCode']) && amount(row['amount'])) ||
    !rows(value['actualCollections'], row => text(row['currencyCode']) && text(row['collector']) && amount(row['signedAmount'])) ||
    !rows(value['ledgerActivity'], row => text(row['currencyCode']) && text(row['type']) && count(row['count']) && amount(row['signedAmount'])) ||
    !rows(value['closingBalances'], row => text(row['currencyCode']) && amount(row['signedBalance'])) || !count(value['pendingFinancialReviews']) || !date(value['generatedAt'])) {
    throw new Error("The service returned unexpected reporting data. Retry the report.");
  }
  return value as T;
}

export function validateNotificationFeed<T>(value: unknown): T {
  if (!object(value) || !count(value['unreadCount']) || !rows(value['rows'], row =>
    [row['id'], row['category'], row['title'], row['body'], row['deepLink']].every(text) && ["LOW", "NORMAL", "HIGH"].includes(String(row['priority'])) &&
    date(row['createdAt']) && (row['readAt'] === null || date(row['readAt'])) && (row['archivedAt'] === null || date(row['archivedAt']))) ||
    value['total'] !== undefined && !count(value['total']) || value['highCount'] !== undefined && !count(value['highCount']) ||
    value['nextCursor'] !== undefined && value['nextCursor'] !== null && !text(value['nextCursor'])) {
    throw new Error("The service returned unexpected notification data. Retry notifications.");
  }
  return value as T;
}

export function validateNotificationPreferences<T>(value: unknown): T {
  if (!rows(value, row => text(row['category']) && typeof row['enabled'] === "boolean")) throw new Error("Unable to read notification preferences. Retry preferences.");
  return value as T;
}
