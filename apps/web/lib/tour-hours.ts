import { uiNumberFormat } from "@/lib/locale-format";

export const minutesToHours = (minutes: number): number => minutes / 60;
export const hoursToMinutes = (hours: number): number => Math.round(hours * 60);
export const formatTourHours = (minutes: number, locale: string): string =>
  uiNumberFormat(locale, { maximumFractionDigits: 3 }).format(minutesToHours(minutes));
