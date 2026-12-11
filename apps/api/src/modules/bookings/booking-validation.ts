import type { ZodError } from "zod";

const labels: Record<string,string> = { adultCount: "Adult count", childCount: "Child count", infantCount: "Infant count", serviceDate: "Tour date",
  departureLocalTime: "Tour Time Slot", partnerCompanyId: "Partner company", productId: "Tour", expectedVersion: "Reviewed booking version", version: "Booking version",
  travelerOrdinals: "Guest selection", caseId: "Cancellation request", note: "Reason", reason: "Reason", leadGuestName: "Lead guest name",
  leadGuestPhone: "WhatsApp number", leadGuestEmail: "Email address", pickupHotelName: "Hotel name", roomNumber: "Room number", value: "Cancellation fee",
  adultFeeUsd: "Adult fee in USD", childFeeUsd: "Child fee in USD", infantFeeUsd: "Infant fee in USD", revisedExpectedFpCollection: "Revised amount to collect" };
export function bookingValidation(error?: ZodError, fallback = "Review the booking details and correct the highlighted fields.") {
  const issues = error?.issues.map(issue => {
    const field = [...issue.path].reverse().find(value => typeof value === "string") as string | undefined;
    const label = labels[field ?? ""] ?? "This field";
    let message: string;
    if (field?.endsWith("Count")) message = `${label} must be a whole number between 0 and 10000.`;
    else if (["value", "adultFeeUsd", "childFeeUsd", "infantFeeUsd", "revisedExpectedFpCollection"].includes(field ?? "")) message = `${label} must be 0 or more with no more than 2 decimal places.`;
    else if (field === "expectedVersion" || field === "version") message = "Reload the current booking before submitting this action.";
    else if (field === "travelerOrdinals") message = "Select at least one guest from the current booking, up to 30000 guests.";
    else if (issue.code === "unrecognized_keys") message = "Some fields are no longer supported. Refresh the booking and try again.";
    else if (issue.code === "too_small") message = `${label} must contain at least ${String(issue.minimum)} ${issue.origin === "array" ? "selection(s)" : "characters"}.`;
    else if (issue.code === "too_big") message = `${label} must contain no more than ${String(issue.maximum)} ${issue.origin === "array" ? "selection(s)" : "characters"}.`;
    else if (issue.code === "invalid_format" && !issue.message.startsWith("Invalid")) message = issue.message;
    else if (field === "leadGuestEmail") message = "Enter a valid email address.";
    else if (field === "serviceDate") message = "Choose a valid tour date.";
    else if (field === "departureLocalTime") message = "Choose a valid tour time slot.";
    else message = `Enter a valid ${label.toLowerCase()}.`;
    return { path: issue.path.join("."), message };
  }) ?? [];
  return { error: "VALIDATION_ERROR", message: issues.length ? [...new Set(issues.map(issue => issue.message))].slice(0,3).join(" ") : fallback, issues };
}
