/**
 * Room number validation rules for Fourth Piramida.
 * Supports Unicode alphanumeric characters (English, Arabic, etc.),
 * numbers, spaces, and standard room delimiters (-, #, ., /).
 * Requires at least one numeric digit (e.g. 402, 12B, Suite 301, غرفة ١٠٤).
 */
export function validateRoomNumber(value: string | null | undefined, required = false): string | null {
  if (value === null || value === undefined) {
    return required ? "Room number is required." : null;
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return required ? "Room number is required." : null;
  }

  if (trimmed.length > 50) {
    return "Room number cannot exceed 50 characters.";
  }

  // Must contain at least one digit (Western 0-9 or Arabic-Indic ٠-٩)
  const hasDigit = /[\d\p{Nd}]/u.test(trimmed);
  if (!hasDigit) {
    return "Enter a valid room number containing numbers (e.g. 402, 12B, Suite 301).";
  }

  // Only allowed characters: letters, digits, spaces, -, #, ., /
  const roomPattern = /^[\p{L}\p{Nd}\d\s\-#./]+$/u;
  if (!roomPattern.test(trimmed)) {
    return "Enter a valid room number (e.g. 402, 12B, Suite 301).";
  }

  return null;
}
