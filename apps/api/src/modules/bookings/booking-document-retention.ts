/**
 * Document Retention Policy:
 * All bookings completed or cancelled remain accessible throughout their calendar month.
 * Associated documents are automatically scheduled for purge at 00:00:00 Cairo time
 * (Africa/Cairo) on the 7th of the following calendar month.
 */

export const DOCUMENT_RETENTION_TIMEZONE = "Africa/Cairo";
export const DOCUMENT_RETENTION_PURGE_DAY_OF_MONTH = 7;

export function computeMonthlyDocumentCleanupDueAt(
  at: Date = new Date(),
  timeZone: string = DOCUMENT_RETENTION_TIMEZONE
): Date {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(at);

  const year = parseInt(parts.find((p) => p.type === "year")!.value, 10);
  const month = parseInt(parts.find((p) => p.type === "month")!.value, 10);

  let nextYear = year;
  let nextMonth = month + 1;
  if (nextMonth > 12) {
    nextMonth = 1;
    nextYear += 1;
  }

  // Guess UTC midnight for day 7 of nextMonth
  const guess = new Date(Date.UTC(nextYear, nextMonth - 1, DOCUMENT_RETENTION_PURGE_DAY_OF_MONTH, 0, 0, 0));
  const formatter = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });

  const localParts = formatter.formatToParts(guess);
  const lDay = parseInt(localParts.find((p) => p.type === "day")!.value, 10);
  const lHour = parseInt(localParts.find((p) => p.type === "hour")!.value, 10);
  const lMin = parseInt(localParts.find((p) => p.type === "minute")!.value, 10);

  const diffHours = (lDay - DOCUMENT_RETENTION_PURGE_DAY_OF_MONTH) * 24 + lHour;
  const targetTime = guess.getTime() - diffHours * 3600000 - lMin * 60000;
  return new Date(targetTime);
}
