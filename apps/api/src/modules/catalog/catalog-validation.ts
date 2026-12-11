import type { ZodError } from "zod";

const labels: Record<string, string> = {
  name: "Tour name", label: "Title", title: "Document title", code: "Code", categoryId: "Tour category",
  serviceLocation: "Service location", bookingCutoffMinutes: "Booking cutoff", durationMinutes: "Tour duration",
  amount: "USD price", shortDescription: "Short description", highlights: "Highlights", included: "Inclusions",
  notIncluded: "Exclusions", pickupInformation: "Pickup information", cancellationCopy: "Cancellation description",
  minAgeYears: "Minimum age", maxAgeYears: "Maximum age", maxSizeBytes: "Maximum file size", allowedMimeTypes: "Allowed file types",
  sourceUrl: "Image link", altText: "Photo caption", width: "Image width", height: "Image height", timeZone: "Time zone",
  startDate: "Start date", endDate: "End date", serviceDate: "Service date", localTime: "Tour Time Slot", weekdays: "Operating weekdays",
  minQuantity: "Minimum quantity", maxQuantity: "Maximum quantity", expectedUpdatedAt: "Loaded tour version",
  productId: "Tour", partnerCompanyId: "Partner company", selectionMode: "Choice selection mode", scope: "Document scope",
  serviceMode: "Service mode", capacityMode: "Capacity mode", localStartTime: "Start time", reason: "Reason",
};

/** Keep field paths for clients, but describe invalid catalog values in operator language. */
export function catalogValidation(error?: ZodError, fallback = "Select a valid tour and review the entered values.") {
  const issues = error?.issues.map(issue => {
    const field = [...issue.path].reverse().find(value => typeof value === "string") as string | undefined;
    const label = labels[field ?? ""] ?? (field ? field.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^./, value => value.toUpperCase()) : "This field");
    let message: string;
    if (field === "bookingCutoffMinutes") message = "Booking cutoff must be between 0 and 168 hours.";
    else if (field === "durationMinutes") message = "Tour duration must be between 1 minute and 168 hours.";
    else if (field === "amount" || issue.path.includes("passengerPrices")) message = "Enter a USD price of 0 or more with up to 2 decimal places.";
    else if (field === "maxSizeBytes") message = "Maximum file size must be greater than 0 and no more than 20 MB.";
    else if (issue.code === "unrecognized_keys") message = "Some fields are no longer supported. Refresh the editor and try again.";
    else if (issue.code === "too_small") message = issue.origin === "number" ? `${label} must be at least ${String(issue.minimum)}.` : `${label} must contain at least ${String(issue.minimum)} ${issue.origin === "array" ? "selection(s)" : "characters"}.`;
    else if (issue.code === "too_big") message = `${label} must be no more than ${String(issue.maximum)}${issue.origin === "number" ? "" : issue.origin === "array" ? " selection(s)" : " characters"}.`;
    else if (issue.code === "invalid_format" && !issue.message.startsWith("Invalid")) message = issue.message;
    else if (field === "sourceUrl") message = "Enter a valid public HTTPS image link or upload a photo.";
    else if (field === "code") message = "Code must start with a letter and contain only the permitted letters, numbers, underscores or hyphens.";
    else if (issue.code === "invalid_value") message = `Choose a valid ${label.toLowerCase()}.`;
    else if (issue.code === "invalid_type") message = `Enter a valid ${label.toLowerCase()}.`;
    else message = issue.message.startsWith("Invalid") ? `Review ${label.toLowerCase()} and enter a valid value.` : issue.message;
    const index = issue.path.find(value => typeof value === "number");
    return { path: issue.path.join("."), message: index === undefined ? message : `Rule ${Number(index) + 1}: ${message}` };
  }) ?? [];
  return { error: "VALIDATION_ERROR", message: issues.length ? [...new Set(issues.map(issue => issue.message))].slice(0, 3).join(" ") : fallback, issues };
}
