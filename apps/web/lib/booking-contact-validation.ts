// Named copy is also included in the downloadable localization catalog.
const contactErrors = {
  WHATSAPP_REQUIRED: "Enter the guest's WhatsApp number.",
  WHATSAPP_FORMAT: "Enter a valid WhatsApp number with 7–15 digits including the country calling code (e.g. +20 100 000 0000).",
  COLLECTION_REQUIRED: "Enter the amount Fourth Piramida should collect.",
  COLLECTION_FORMAT: "Enter a valid amount using numbers and a decimal point, with up to 12 digits before the decimal point and 2 decimal places (e.g. 150.00).",
  COLLECTION_POSITIVE: "The amount to collect must be greater than 0.",
  COLLECTION_OPTIONAL_POSITIVE: "The amount to collect must be greater than 0. Leave it blank if no collection is needed.",
} as const;

export function normalizeWhatsAppNumber(value: string): string {
  return value.replace(/[\u0660-\u0669]/g, digit => String(digit.charCodeAt(0) - 0x0660))
    .replace(/[\u06f0-\u06f9]/g, digit => String(digit.charCodeAt(0) - 0x06f0))
    .replace(/[\s().-]/g, "");
}

export function validateWhatsAppNumber(value: string, required = false): string | null {
  const normalized = normalizeWhatsAppNumber(value);
  if (!normalized) return required ? contactErrors.WHATSAPP_REQUIRED : null;
  return /^\+[1-9]\d{6,14}$/.test(normalized) ? null
    : contactErrors.WHATSAPP_FORMAT;
}

export function validateCollectionAmount(value: string, required = false): string | null {
  if (!value) return required ? contactErrors.COLLECTION_REQUIRED : null;
  if (!/^\d{1,12}(?:\.\d{1,2})?$/.test(value))
    return contactErrors.COLLECTION_FORMAT;
  return /[1-9]/.test(value) ? null : required ? contactErrors.COLLECTION_POSITIVE : contactErrors.COLLECTION_OPTIONAL_POSITIVE;
}
