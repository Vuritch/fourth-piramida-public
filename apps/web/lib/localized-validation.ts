type Translate = (source: string, values?: Record<string, string | number>) => string;
type FormControl = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
const owned = new WeakMap<FormControl, string>();
export function clearLocalizedValidity(input: FormControl) {
  const previous = owned.get(input);
  if (previous === undefined) return;
  if (previous === input.validationMessage) input.setCustomValidity("");
  owned.delete(input);
}
export function localizeValidity(input: FormControl, t: Translate) {
  if (input.validity.customError) {
    // A caller's business validation retains precedence over native validation.
    if (owned.get(input) !== input.validationMessage) { owned.delete(input); return; }
    clearLocalizedValidity(input);
  }
  const value = input.validity;
  let message = "";
  if (value.valueMissing) message = t("Please fill out this field.");
  else if (value.typeMismatch) message = input.getAttribute("type") === "email" ? t("Enter a valid email address.") : t("Enter a valid website URL.");
  else if (value.tooShort) message = t("Use at least {count} characters.", { count: input.getAttribute("minlength") ?? "" });
  else if (value.tooLong) message = t("Use no more than {count} characters.", { count: input.getAttribute("maxlength") ?? "" });
  else if (value.rangeUnderflow) message = t("Enter a value of at least {minimum}.", { minimum: input.getAttribute("min") ?? "" });
  else if (value.rangeOverflow) message = t("Enter a value no greater than {maximum}.", { maximum: input.getAttribute("max") ?? "" });
  else if (value.stepMismatch || value.badInput) message = t("Enter a valid value for this field.");
  else if (value.patternMismatch) message = t("Use the format shown for this field.");
  if (message) { input.setCustomValidity(message); owned.set(input, message); }
}
