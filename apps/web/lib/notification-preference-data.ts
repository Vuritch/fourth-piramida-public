export type NotificationPreference = { category: string; enabled: boolean };
export function isNotificationPreference(value: unknown): value is NotificationPreference {
  return Boolean(value && typeof value === "object" && "category" in value && typeof value.category === "string" && "enabled" in value && typeof value.enabled === "boolean");
}
export function isNotificationPreferenceList(value: unknown, required: readonly string[]): value is NotificationPreference[] {
  return Array.isArray(value) && value.every(isNotificationPreference) &&
    new Set(value.map(row => row.category)).size === value.length && required.every(category => value.some(row => row.category === category));
}
